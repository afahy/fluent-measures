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
): ({ value: number; unit: string | null; type: string | null } | null)[] {
  const out: ({ value: number; unit: string | null; type: string | null } | null)[] = [];
  for (let i = 0; i < columnar.length; i++) {
    if (columnar.valid[i] === 0) {
      out.push(null);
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
  it('exposes a synchronous < 4 kB WebAssembly binary and reports support', () => {
    const binary = getWasmBinary();
    expect(binary.byteLength).toBeGreaterThan(0);
    expect(binary.byteLength).toBeLessThan(4096);
    expect(Array.from(binary.slice(0, 8))).toEqual([
      0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ]);
    expect(isWasmSupported()).toBe(true);
  });

  it('matches parseMeasurement across all 3,565 corpus entries in single-call mode', () => {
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
