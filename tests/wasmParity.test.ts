import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseMeasurement, type ParseOptions, type ParsedValue } from '../src';
import {
  CODE_TO_TYPE,
  CODE_TO_UNIT,
  getWasmBinary,
  isWasmSupported,
  parseMeasurementWasm,
  parseMeasurementsColumnarWasm,
  parseMeasurementsWasm,
  type ColumnarMeasurements,
} from '../src/wasm';

interface CorpusEntry {
  id: string;
  input: string;
  options?: ParseOptions;
}

const CORPUS: CorpusEntry[] = readFileSync('tests/corpus/measurements.jsonl', 'utf8')
  .split('\n')
  .filter(Boolean)
  .map(line => JSON.parse(line) as CorpusEntry);

function materializeColumnar(
  columnar: ColumnarMeasurements
): ({ value: number; unit: string | null; type: string | null } | null | 'bad-empty-slot')[] {
  const out: (
    | { value: number; unit: string | null; type: string | null }
    | null
    | 'bad-empty-slot'
  )[] = [];
  for (let i = 0; i < columnar.length; i++) {
    if (columnar.valid[i] === 0) {
      out.push(
        Number.isNaN(columnar.values[i]) && columnar.units[i] === 0 && columnar.types[i] === 0
          ? null
          : 'bad-empty-slot'
      );
    } else {
      out.push({
        value: columnar.values[i],
        unit: CODE_TO_UNIT[columnar.units[i]],
        type: CODE_TO_TYPE[columnar.types[i]],
      });
    }
  }
  return out;
}

function summarizeParsed(
  results: (ParsedValue | null)[]
): ({ value: number; unit: string | null; type: string | null } | null)[] {
  return results.map(entry =>
    entry ? { value: entry.value, unit: entry.unit, type: entry.type } : null
  );
}

describe('WASM subpath public contract and corpus parity', () => {
  it('exposes a synchronous < 4,096-byte WebAssembly binary compatible with WebAssembly APIs', async () => {
    const binary = getWasmBinary();
    expect(binary.byteLength).toBeGreaterThan(0);
    expect(binary.byteLength).toBeLessThan(4096);
    expect(Array.from(binary.slice(0, 8))).toEqual([
      0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ]);
    expect(new WebAssembly.Module(binary)).toBeInstanceOf(WebAssembly.Module);
    await expect(WebAssembly.compile(binary)).resolves.toBeInstanceOf(WebAssembly.Module);
    expect(isWasmSupported()).toBe(true);
  });

  it('matches documented README examples and hand-calculated fallback results independently', () => {
    expect(parseMeasurementWasm('5\' 11"', { normalizedUnit: 'cm' })).toEqual({
      value: 5 * 12 * 2.54 + 11 * 2.54,
      unit: 'cm',
      type: 'height',
      matches: [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
      raw: '5\' 11"',
    });

    expect(parseMeasurementsWasm(['175 cm', '180 lbs', 'five foot ten'])).toEqual([
      {
        value: 175,
        unit: 'cm',
        type: 'height',
        matches: [{ value: 175, unit: 'cm' }],
        raw: '175 cm',
      },
      {
        value: 180,
        unit: 'lb',
        type: 'weight',
        matches: [{ value: 180, unit: 'lb' }],
        raw: '180 lbs',
      },
      {
        value: 70,
        unit: 'in',
        type: 'height',
        matches: [
          { value: 5, unit: 'ft' },
          { value: 10, unit: 'in' },
        ],
        raw: 'five foot ten',
      },
    ]);

    const columnar = parseMeasurementsColumnarWasm(['175 cm', '180 lbs', 'invalid']);
    expect(columnar.length).toBe(3);
    expect(columnar.values[0]).toBe(175);
    expect(columnar.values[1]).toBe(180);
    expect(Number.isNaN(columnar.values[2])).toBe(true);
    expect(Array.from(columnar.units)).toEqual([3, 5, 0]);
    expect(CODE_TO_UNIT[columnar.units[0]]).toBe('cm');
    expect(Array.from(columnar.types)).toEqual([1, 2, 0]);
    expect(CODE_TO_TYPE[columnar.types[0]]).toBe('height');
    expect(Array.from(columnar.valid)).toEqual([1, 1, 0]);

    expect(parseMeasurementWasm('72,5 kg')?.value).toBe(72.5);
    expect(parseMeasurementWasm('5’11”')?.value).toBe(71);
    expect(parseMeasurementWasm('1m.80')?.value).toBe(180);
    expect(parseMeasurementWasm('5ft.5')?.value).toBe(65);
    expect(parseMeasurementWasm('5 foots 10 inc', { fuzzy: true })?.value).toBe(70);
  });

  it(`matches parseMeasurement across all ${CORPUS.length} corpus entries in single-call mode`, () => {
    const expected = CORPUS.map(entry => parseMeasurement(entry.input, entry.options));
    const actual = CORPUS.map(entry => parseMeasurementWasm(entry.input, entry.options));
    expect(actual).toEqual(expected);
  });

  it('matches parseMeasurement across all corpus option groups in batch and columnar modes', () => {
    const groups = new Map<string, { options?: ParseOptions; inputs: string[] }>();
    for (const entry of CORPUS) {
      const key = JSON.stringify(entry.options ?? null);
      const bucket = groups.get(key);
      if (bucket) bucket.inputs.push(entry.input);
      else groups.set(key, { options: entry.options, inputs: [entry.input] });
    }

    const batchDiffs: string[] = [];
    const columnarDiffs: string[] = [];
    for (const [key, { options, inputs }] of groups) {
      const expected = inputs.map(input => parseMeasurement(input, options));
      const batchActual = parseMeasurementsWasm(inputs, options);
      if (JSON.stringify(batchActual) !== JSON.stringify(expected)) {
        batchDiffs.push(key);
      }
      const columnar = parseMeasurementsColumnarWasm(inputs, options);
      if (
        JSON.stringify(materializeColumnar(columnar)) !== JSON.stringify(summarizeParsed(expected))
      ) {
        columnarDiffs.push(key);
      }
    }

    expect(batchDiffs).toEqual([]);
    expect(columnarDiffs).toEqual([]);
  });
});
