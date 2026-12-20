import fc from 'fast-check';
import { env } from 'node:process';
import { describe, expect, it, vi } from 'vitest';
import {
  parseMeasurement,
  type MeasurementType,
  type ParseOptions,
  type ParsedValue,
  type Unit,
} from '../src';
import * as parser from '../src/parseMeasurement';
import * as tokenizer from '../src/tokenize';
import {
  CODE_TO_TYPE,
  CODE_TO_UNIT,
  getWasmBinary,
  isWasmSupported,
  parseMeasurementWasm,
  parseMeasurementsColumnarWasm,
  parseMeasurementsWasm,
} from '../src/wasm';
import { CHUNK_ITEMS, DATA_CAPACITY, MEMORY_BYTES, MEMORY_PAGES } from '../src/wasmEmitter';

const PARITY_RUNS = {
  numRuns: env.STRYKER_MUTATOR_WORKER === undefined ? 400 : 30,
  seed: 20261219,
};

function columnarEquals(
  inputs: readonly string[],
  options: ParseOptions | undefined
): { mismatches: number } {
  const columnar = parseMeasurementsColumnarWasm(inputs, options);
  let mismatches = 0;
  for (let i = 0; i < inputs.length; i++) {
    const expected = parseMeasurement(inputs[i], options);
    if (expected === null) {
      if (
        columnar.valid[i] !== 0 ||
        !Number.isNaN(columnar.values[i]) ||
        columnar.units[i] !== 0 ||
        columnar.types[i] !== 0
      ) {
        mismatches++;
      }
    } else if (
      columnar.valid[i] !== 1 ||
      columnar.values[i] !== expected.value ||
      CODE_TO_UNIT[columnar.units[i]] !== expected.unit ||
      CODE_TO_TYPE[columnar.types[i]] !== expected.type
    ) {
      mismatches++;
    }
  }
  return { mismatches };
}

describe('WASM binary emitter and bounded memory guarantees', () => {
  it('emits a deterministic, bounded-memory MVP module under 4 kB and returns defensive copies', () => {
    const first = getWasmBinary();
    const second = getWasmBinary();
    expect(first).toEqual(second);
    expect(first.byteLength).toBeGreaterThan(500);
    expect(first.byteLength).toBeLessThan(4096);
    expect(Array.from(first.slice(0, 8))).toEqual([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
    expect(isWasmSupported()).toBe(true);

    first[0] = 0xff;
    expect(getWasmBinary()[0]).toBe(0x00);

    const mod = new WebAssembly.Module(second);
    const instance = new WebAssembly.Instance(mod);
    const memory = instance.exports.memory as WebAssembly.Memory;
    expect(memory.buffer.byteLength).toBe(MEMORY_PAGES * 65536);
    expect(memory.buffer.byteLength).toBe(MEMORY_BYTES);
    expect(() => memory.grow(1)).toThrow(RangeError);
  });

  it('caches the compiled WebAssembly instance across calls and full chunks', async () => {
    vi.resetModules();
    const moduleSpy = vi.spyOn(WebAssembly, 'Module');
    try {
      const fresh = await import('../src/wasm');
      expect(fresh.isWasmSupported()).toBe(true);
      expect(fresh.parseMeasurementWasm('175 cm')?.value).toBe(175);
      const fullChunk = Array.from({ length: CHUNK_ITEMS }, () => '180 lbs');
      const chunkResults = fresh.parseMeasurementsWasm(fullChunk);
      expect(chunkResults[CHUNK_ITEMS - 1]?.value).toBe(180);
      expect(moduleSpy).toHaveBeenCalledTimes(1);
    } finally {
      moduleSpy.mockRestore();
      vi.resetModules();
    }
  });

  it('freezes unit and type code lookup tables', () => {
    expect(Object.isFrozen(CODE_TO_UNIT)).toBe(true);
    expect(Object.isFrozen(CODE_TO_TYPE)).toBe(true);
    expect(CODE_TO_UNIT).toEqual([null, 'ft', 'in', 'cm', 'm', 'lb', 'kg']);
    expect(CODE_TO_TYPE).toEqual([null, 'height', 'weight']);
  });
});

describe('parseMeasurementWasm scalar and compound ASCII parsing', () => {
  it.each([
    ['180 lbs', 180, 'lb', 'weight'],
    ['180lbs', 180, 'lb', 'weight'],
    ['180 lb', 180, 'lb', 'weight'],
    ['180 LB', 180, 'lb', 'weight'],
    ['180 LBS', 180, 'lb', 'weight'],
    ['180 pound', 180, 'lb', 'weight'],
    ['180 pounds', 180, 'lb', 'weight'],
    ['180 POUNDS', 180, 'lb', 'weight'],
    ['185#', 185, 'lb', 'weight'],
    ['185# ', 185, 'lb', 'weight'],
    ['175 cm', 175, 'cm', 'height'],
    ['175 CM', 175, 'cm', 'height'],
    ['175 cms', 175, 'cm', 'height'],
    ['175 CMS', 175, 'cm', 'height'],
    ['175 centimeter', 175, 'cm', 'height'],
    ['175 centimeters', 175, 'cm', 'height'],
    ['175 centimetre', 175, 'cm', 'height'],
    ['175 centimetres', 175, 'cm', 'height'],
    ['72.5 kg', 72.5, 'kg', 'weight'],
    ['72.25 KG', 72.25, 'kg', 'weight'],
    ['70 kgs', 70, 'kg', 'weight'],
    ['70 KGS', 70, 'kg', 'weight'],
    ['70 kilo', 70, 'kg', 'weight'],
    ['70 kilos', 70, 'kg', 'weight'],
    ['70 kilogram', 70, 'kg', 'weight'],
    ['70 kilograms', 70, 'kg', 'weight'],
    ['70 kilogramme', 70, 'kg', 'weight'],
    ['70 kilogrammes', 70, 'kg', 'weight'],
    ['1.80 m', 1.8, 'm', 'height'],
    ['2 M', 2, 'm', 'height'],
    ['1 meter', 1, 'm', 'height'],
    ['2 meters', 2, 'm', 'height'],
    ['1 metre', 1, 'm', 'height'],
    ['2 metres', 2, 'm', 'height'],
    ['.5 m', 0.5, 'm', 'height'],
    ['.125 m', 0.125, 'm', 'height'],
    ["6'", 6, 'ft', 'height'],
    ["6' ", 6, 'ft', 'height'],
    ["6 '", 6, 'ft', 'height'],
    ['6 ft', 6, 'ft', 'height'],
    ['6 FT', 6, 'ft', 'height'],
    ['6 foot', 6, 'ft', 'height'],
    ['6 feet', 6, 'ft', 'height'],
    ['72"', 72, 'in', 'height'],
    ['72 "', 72, 'in', 'height'],
    ["72''", 72, 'in', 'height'],
    ["72'' ", 72, 'in', 'height'],
    ['72 in', 72, 'in', 'height'],
    ['72 IN', 72, 'in', 'height'],
    ['72 inch', 72, 'in', 'height'],
    ['72 inches', 72, 'in', 'height'],
    ['\t\n\v\f\r 90\t\n\v\f\r kg\t\n\v\f\r ', 90, 'kg', 'weight'],
    ['999999999999999 kg', 999999999999999, 'kg', 'weight'],
    ['000000000000001 kg', 1, 'kg', 'weight'],
    ['.123456789012345 kg', 0.123456789012345, 'kg', 'weight'],
  ] as readonly (readonly [string, number, Unit, MeasurementType])[])(
    'parses scalar %j inside WASM without invoking JS parser fallback',
    (raw, value, unit, type) => {
      const parseSpy = vi.spyOn(parser, 'parseMeasurement');
      const tokenSpy = vi.spyOn(tokenizer, 'openTokens');
      try {
        expect(parseMeasurementWasm(raw)).toEqual({
          value,
          unit,
          type,
          raw,
          matches: [{ value, unit }],
        });
        expect(parseSpy).not.toHaveBeenCalled();
        expect(tokenSpy).not.toHaveBeenCalled();
      } finally {
        parseSpy.mockRestore();
        tokenSpy.mockRestore();
      }
    }
  );

  it.each([
    ['5\'11"', 5, 'ft', 11, 'in', 71],
    ['5\' 11"', 5, 'ft', 11, 'in', 71],
    ["5' 11 in", 5, 'ft', 11, 'in', 71],
    ['5 ft 11"', 5, 'ft', 11, 'in', 71],
    ["5'11''", 5, 'ft', 11, 'in', 71],
    ['5\'0"', 5, 'ft', 0, 'in', 60],
    ["5'.5", 5, 'ft', 0.5, 'in', 60.5],
    ['0\'11"', 0, 'ft', 11, 'in', 11],
    ['5 ft 11 in', 5, 'ft', 11, 'in', 71],
    ['5 ft 11', 5, 'ft', 11, 'in', 71],
    ['5ft11', 5, 'ft', 11, 'in', 71],
    ['5foot11', 5, 'ft', 11, 'in', 71],
    ['5ft11in', 5, 'ft', 11, 'in', 71],
    ['5 feet 11 inches', 5, 'ft', 11, 'in', 71],
    ['5.0ft11', 5, 'ft', 11, 'in', 71],
    ['5 ft 11.5 in', 5, 'ft', 11.5, 'in', 71.5],
    ['1 m 80 cm', 1, 'm', 80, 'cm', 180],
    ['1 m 80', 1, 'm', 80, 'cm', 180],
    ['1m80', 1, 'm', 80, 'cm', 180],
    ['1meter80', 1, 'm', 80, 'cm', 180],
    ['1m80cm', 1, 'm', 80, 'cm', 180],
    ['1 m 0 cm', 1, 'm', 0, 'cm', 100],
    ['1 m .80', 1, 'm', 0.8, 'cm', 100.8],
    ['0 m 80', 0, 'm', 80, 'cm', 80],
    ['1 meter 80 centimeters', 1, 'm', 80, 'cm', 180],
  ] as readonly (readonly [string, number, Unit, number, Unit, number])[])(
    'parses compound %j inside WASM without invoking JS parser fallback',
    (raw, v1, u1, v2, u2, value) => {
      const parseSpy = vi.spyOn(parser, 'parseMeasurement');
      const tokenSpy = vi.spyOn(tokenizer, 'openTokens');
      try {
        expect(parseMeasurementWasm(raw)).toEqual({
          value,
          unit: u2,
          type: 'height',
          raw,
          matches: [
            { value: v1, unit: u1 },
            { value: v2, unit: u2 },
          ],
        });
        expect(parseSpy).not.toHaveBeenCalled();
        expect(tokenSpy).not.toHaveBeenCalled();
      } finally {
        parseSpy.mockRestore();
        tokenSpy.mockRestore();
      }
    }
  );

  it.each([
    ['6 ft', 'ft', 6],
    ['6 ft', 'in', 72],
    ['6 ft', 'cm', 6 * 12 * 2.54],
    ['6 ft', 'm', (6 * 12 * 2.54) / 100],
    ['72 in', 'ft', 6],
    ['72 in', 'in', 72],
    ['72 in', 'cm', 72 * 2.54],
    ['72 in', 'm', (72 * 2.54) / 100],
    ['180 cm', 'ft', 180 / 30.48],
    ['180 cm', 'in', 180 / 2.54],
    ['180 cm', 'cm', 180],
    ['180 cm', 'm', 1.8],
    ['1.8 m', 'ft', (1.8 * 100) / 30.48],
    ['1.8 m', 'in', (1.8 * 100) / 2.54],
    ['1.8 m', 'cm', 180],
    ['1.8 m', 'm', 1.8],
    ['180 lbs', 'lb', 180],
    ['180 lbs', 'kg', 180 * 0.45359237],
    ['80 kg', 'lb', 80 / 0.45359237],
    ['80 kg', 'kg', 80],
    ['5\'11"', 'ft', 5 + 11 / 12],
    ['5\'11"', 'in', 71],
    ['5\'11"', 'cm', 5 * 12 * 2.54 + 11 * 2.54],
    ['5\'11"', 'm', (5 * 12 * 2.54) / 100 + (11 * 2.54) / 100],
    ['1 m 80 cm', 'ft', (1 * 100) / 30.48 + 80 / 30.48],
    ['1 m 80 cm', 'in', (1 * 100) / 2.54 + 80 / 2.54],
    ['1 m 80 cm', 'cm', 180],
    ['1 m 80 cm', 'm', 1 + 80 / 100],
    ['0 ft 11 in', 'cm', 11 * 2.54],
    ['5 ft 0 in', 'cm', 5 * 12 * 2.54],
  ] as readonly (readonly [string, Unit, number])[])(
    'computes bit-exact IEEE-754 conversion for %j -> %s',
    (raw, normalizedUnit, expectedValue) => {
      const actual = parseMeasurementWasm(raw, { normalizedUnit });
      expect(actual?.unit).toBe(normalizedUnit);
      expect(actual?.value).toBe(expectedValue);
      expect(actual).toEqual(parseMeasurement(raw, { normalizedUnit }));
    }
  );

  it.each([
    ['72', { defaultUnit: 'in' }, 72, 'in', 'height'],
    ['72', { defaultUnit: 'in', normalizedUnit: 'cm' }, 72 * 2.54, 'cm', 'height'],
    ['180', { defaultUnit: 'lb' }, 180, 'lb', 'weight'],
    ['180', { defaultUnit: 'lb', normalizedUnit: 'kg' }, 180 * 0.45359237, 'kg', 'weight'],
    ['0', { defaultUnit: 'kg' }, null, null, null],
  ] as readonly (readonly [
    string,
    ParseOptions,
    number | null,
    Unit | null,
    MeasurementType | null,
  ])[])('handles bare number %j with %j', (raw, options, value, unit, type) => {
    const actual = parseMeasurementWasm(raw, options);
    expect(actual).toEqual(
      value === null
        ? null
        : {
            value,
            unit,
            type,
            raw,
            matches: [{ value: Number(raw), unit: options.defaultUnit! }],
          }
    );
  });

  it.each([
    ['', undefined],
    ['   ', undefined],
    ['\t\n\v\f\r ', undefined],
    ['72', undefined],
    ['0 lbs', undefined],
    ['0.0 ft', undefined],
    ['180 lbs', { type: 'height' }],
    ['175 cm', { type: 'weight' }],
    ['5\'11"', { type: 'weight' }],
    ['5 ft 11', { type: 'weight' }],
    ['5.5 ft 6 in', undefined],
    ['1.5 m 20 cm', undefined],
    ['5 ft 12', undefined],
    ['5 ft 12 in', undefined],
    ['5 ft 0', undefined],
    ['1 m 100', undefined],
    ['1 m 100 cm', undefined],
    ['1 m 0', undefined],
    ['0 ft 0 in', undefined],
    ['0 m 0 cm', undefined],
    ['180 a', undefined],
    ['180 z', undefined],
    ['180 Z', undefined],
    ['180 A', undefined],
    ['180 lb@', undefined],
    ['180 lb[', undefined],
    ['180 lb`', undefined],
    ['180 lb{', undefined],
    ['180 lb_', undefined],
    ['180 lbx', undefined],
    ['180 lxs', undefined],
    ['180 xbs', undefined],
    ['180 lxx', undefined],
    ['175 cmx', undefined],
    ['175 cxs', undefined],
    ['175 xms', undefined],
    ['70 kgx', undefined],
    ['70 kxs', undefined],
    ['70 xgs', undefined],
    ['5 fts', undefined],
    ['5 fx', undefined],
    ['5 xt', undefined],
    ['5 ins', undefined],
    ['5 ix', undefined],
    ['5 xn', undefined],
    ['5 fooz', undefined],
    ['5 footz', undefined],
    ['175 centimetez', undefined],
    ['70 kilograz', undefined],
    ['180 poundz', undefined],
    ['185 #', undefined],
    ['185##', undefined],
    ["72 ''", undefined],
    ["72'''", undefined],
    ['5 ft 11 in extra', undefined],
    ['5 ft 11 lbs', undefined],
    ["5 ft 11 ''", undefined],
    ['.', undefined],
    ['1.2.3 kg', undefined],
    ['\x08180 lbs', undefined],
    ['\x0e180 lbs', undefined],
    ['180 lbs\x08', undefined],
    ['180 lbs\x0e', undefined],
    ['hello world nothing here', undefined],
  ] as readonly (readonly [string, ParseOptions | undefined])[])(
    'returns null for %j (%j) matching parseMeasurement',
    (raw, options) => {
      expect(parseMeasurementWasm(raw, options)).toBeNull();
      expect(parseMeasurement(raw, options)).toBeNull();
    }
  );

  it.each([
    ['1m.80', undefined],
    ['5ft.5', undefined],
    ['5. kg', undefined],
    ['180 lbs.', undefined],
    ['5 ft 11 in.', undefined],
    ['1000000000000000 kg', undefined],
    ['0000000000000001 kg', undefined],
    ['5\'11", 180 lbs', { type: 'weight' }],
    ['5\'11", 180 lbs', { type: 'height' }],
    ['five foot ten', { type: 'height' }],
    ['about 180 cm', undefined],
    ['kg 70', undefined],
    ['5-11', { type: 'height' }],
    ['5 foots 10 inc', { fuzzy: true }],
    ['1,000 lbs', undefined],
    ['72,5 kg', undefined],
    ['5’11”', undefined],
    ['5½ ft', undefined],
    ['\u00a0180 lbs', undefined],
    ['180 lbs\u00a0', undefined],
    ['60 k\u0167', undefined],
  ] as readonly (readonly [string, ParseOptions | undefined])[])(
    'falls back cleanly to parseMeasurement for %j (%j)',
    (raw, options) => {
      expect(parseMeasurementWasm(raw, options)).toEqual(parseMeasurement(raw, options));
    }
  );

  it('handles maxLength limits, exact DATA_CAPACITY boundary, and non-string runtime inputs', () => {
    const parseSpy = vi.spyOn(parser, 'parseMeasurement');
    try {
      expect(parseMeasurementWasm('')).toBeNull();
      expect(parseMeasurementWasm('5', { maxLength: 1, defaultUnit: 'ft' })).toEqual({
        value: 5,
        unit: 'ft',
        type: 'height',
        raw: '5',
        matches: [{ value: 5, unit: 'ft' }],
      });
      expect(parseMeasurementWasm('175 cm', { maxLength: 6 })).toEqual({
        value: 175,
        unit: 'cm',
        type: 'height',
        raw: '175 cm',
        matches: [{ value: 175, unit: 'cm' }],
      });
      expect(parseMeasurementWasm('175 cm', { maxLength: 5 })).toBeNull();

      const exactCapacity = `${' '.repeat(DATA_CAPACITY - 6)}175 cm`;
      expect(exactCapacity.length).toBe(DATA_CAPACITY);
      expect(parseMeasurementWasm(exactCapacity, { maxLength: Infinity })).toEqual({
        value: 175,
        unit: 'cm',
        type: 'height',
        raw: exactCapacity,
        matches: [{ value: 175, unit: 'cm' }],
      });
      expect(parseSpy).not.toHaveBeenCalled();

      const overCapacity = `${' '.repeat(DATA_CAPACITY - 5)}175 cm`;
      expect(overCapacity.length).toBe(DATA_CAPACITY + 1);
      expect(parseMeasurementWasm(overCapacity, { maxLength: Infinity })).toEqual({
        value: 175,
        unit: 'cm',
        type: 'height',
        raw: overCapacity,
        matches: [{ value: 175, unit: 'cm' }],
      });
      expect(parseSpy).toHaveBeenCalledTimes(1);
    } finally {
      parseSpy.mockRestore();
    }

    const brokenOptions = {
      get maxLength(): number {
        throw new Error('should not be read');
      },
    } as unknown as ParseOptions;
    expect(parseMeasurementWasm(null as unknown as string, brokenOptions)).toBeNull();
    expect(parseMeasurementWasm(undefined as unknown as string, brokenOptions)).toBeNull();
    expect(parseMeasurementWasm(123 as unknown as string, brokenOptions)).toBeNull();
  });
});

describe('WASM option validation parity', () => {
  it.each([
    [null, TypeError, 'options must be an object'],
    [123, TypeError, 'options must be an object'],
    [[], TypeError, 'options must be an object'],
    [{ maxLength: 0 }, Error, 'maxLength must be a number of at least 1'],
    [{ maxLength: NaN }, Error, 'maxLength must be a number of at least 1'],
    [{ maxLength: '10' }, Error, 'maxLength must be a number of at least 1'],
    [{ type: 'length' }, TypeError, 'type must be height or weight'],
    [{ normalizedUnit: 'oz' }, TypeError, 'normalizedUnit must be ft, in, cm, m, lb or kg'],
    [{ normalizedUnit: ['kg'] }, TypeError, 'normalizedUnit must be ft, in, cm, m, lb or kg'],
    [{ normalizedUnit: 123 }, TypeError, 'normalizedUnit must be ft, in, cm, m, lb or kg'],
    [{ normalizedUnit: '__proto__' }, TypeError, 'normalizedUnit must be ft, in, cm, m, lb or kg'],
    [{ defaultUnit: null }, TypeError, 'defaultUnit must be ft, in, cm, m, lb or kg'],
    [{ defaultUnit: '' }, TypeError, 'defaultUnit must be ft, in, cm, m, lb or kg'],
    [{ defaultUnit: ['kg'] }, TypeError, 'defaultUnit must be ft, in, cm, m, lb or kg'],
    [{ defaultUnit: 'oz' }, TypeError, 'defaultUnit must be ft, in, cm, m, lb or kg'],
    [{ defaultUnit: 123 }, TypeError, 'defaultUnit must be ft, in, cm, m, lb or kg'],
    [{ fuzzy: 'yes' }, TypeError, 'fuzzy must be true or false'],
    [{ allowUnqualified: false }, Error, 'allowUnqualified was removed; use defaultUnit'],
    [{ inferUnit: false }, Error, 'inferUnit was removed; use defaultUnit'],
    [{ fuzziness: 0 }, Error, 'fuzziness was removed; use fuzzy: true or remove it'],
    [{ type: 'height', normalizedUnit: 'kg' }, Error, 'normalizedUnit kg is not a height unit'],
    [{ type: 'weight', normalizedUnit: 'cm' }, Error, 'normalizedUnit cm is not a weight unit'],
    [
      { type: 'height', defaultUnit: 'lb' },
      Error,
      'defaultUnit must match the requested measurement type',
    ],
    [
      { normalizedUnit: 'kg', defaultUnit: 'in' },
      Error,
      'defaultUnit must match the requested measurement type',
    ],
  ] as const)('rejects invalid options %j across all WASM APIs', (bad, errorType, message) => {
    const opts = bad as unknown as ParseOptions;
    expect(() => parseMeasurementWasm('175 cm', opts)).toThrow(errorType);
    expect(() => parseMeasurementWasm('175 cm', opts)).toThrow(message);
    expect(() => parseMeasurementsWasm([], opts)).toThrow(errorType);
    expect(() => parseMeasurementsWasm([], opts)).toThrow(message);
    expect(() => parseMeasurementsColumnarWasm([], opts)).toThrow(errorType);
    expect(() => parseMeasurementsColumnarWasm([], opts)).toThrow(message);
  });

  it('treats null and empty string type/normalizedUnit as absent and reads option getters once', () => {
    expect(
      parseMeasurementWasm('175 cm', {
        type: '' as unknown as MeasurementType,
        normalizedUnit: '' as unknown as Unit,
      })
    ).toEqual({
      value: 175,
      unit: 'cm',
      type: 'height',
      raw: '175 cm',
      matches: [{ value: 175, unit: 'cm' }],
    });
    expect(
      parseMeasurementWasm('175 cm', {
        type: null as unknown as MeasurementType,
        normalizedUnit: null as unknown as Unit,
      })
    ).toEqual({
      value: 175,
      unit: 'cm',
      type: 'height',
      raw: '175 cm',
      matches: [{ value: 175, unit: 'cm' }],
    });

    let reads = 0;
    const opts: ParseOptions = {
      get normalizedUnit(): Unit {
        reads++;
        return 'cm';
      },
    };
    const batch = parseMeasurementsWasm(['5\'11"', 'five foot ten', '175 cm'], opts);
    expect(reads).toBe(1);
    expect(batch.map(r => r?.unit)).toEqual(['cm', 'cm', 'cm']);

    let colReads = 0;
    const colOpts: ParseOptions = {
      get normalizedUnit(): Unit {
        colReads++;
        return 'cm';
      },
    };
    const col = parseMeasurementsColumnarWasm(['5\'11"', 'five foot ten', '175 cm'], colOpts);
    expect(colReads).toBe(1);
    expect(Array.from(col.units)).toEqual([3, 3, 3]);
  });

  it('reads inherited retired option getters at most once and isolates null-prototype options', () => {
    let inheritedReads = 0;
    Object.defineProperty(Object.prototype, 'inferUnit', {
      configurable: true,
      get(): unknown {
        inheritedReads++;
        return inheritedReads === 1 ? undefined : true;
      },
    });
    try {
      expect(parseMeasurementWasm('five ft', {})).toEqual({
        value: 5,
        unit: 'ft',
        type: 'height',
        raw: 'five ft',
        matches: [{ value: 5, unit: 'ft' }],
      });
      expect(inheritedReads).toBe(1);

      const nullProto = Object.create(null) as ParseOptions;
      nullProto.normalizedUnit = 'cm';
      expect(parseMeasurementWasm('five ft', nullProto)?.value).toBe(5 * 12 * 2.54);
      expect(parseMeasurementsWasm(['five ft'], nullProto)[0]?.value).toBe(5 * 12 * 2.54);
      expect(parseMeasurementsColumnarWasm(['five ft'], nullProto).values[0]).toBe(5 * 12 * 2.54);
      expect(inheritedReads).toBe(1);
    } finally {
      delete (Object.prototype as Record<string, unknown>).inferUnit;
    }
  });
});

describe('parseMeasurementsWasm and parseMeasurementsColumnarWasm batch behavior', () => {
  it('handles re-entrant nested calls, single-read getters, throwing getters, proxy length, and sparse arrays', () => {
    let nestedSingleVal: number | undefined;
    const nestedSingle = ['175 cm', ''];
    Object.defineProperty(nestedSingle, 1, {
      enumerable: true,
      get(): string {
        nestedSingleVal = parseMeasurementWasm('999 kg')?.value;
        return '180 lbs';
      },
    });
    expect(parseMeasurementsWasm(nestedSingle)).toEqual([
      {
        value: 175,
        unit: 'cm',
        type: 'height',
        raw: '175 cm',
        matches: [{ value: 175, unit: 'cm' }],
      },
      {
        value: 180,
        unit: 'lb',
        type: 'weight',
        raw: '180 lbs',
        matches: [{ value: 180, unit: 'lb' }],
      },
    ]);
    expect(nestedSingleVal).toBe(999);

    let nestedColSingle: number | undefined;
    let nestedColBatch: number | undefined;
    let nestedColColumnar: number | undefined;
    const nestedCol = ['175 cm', ''];
    Object.defineProperty(nestedCol, 1, {
      enumerable: true,
      get(): string {
        nestedColSingle = parseMeasurementWasm('999 kg')?.value;
        nestedColBatch = parseMeasurementsWasm(['888 kg'])[0]?.value;
        nestedColColumnar = parseMeasurementsColumnarWasm(['777 kg', 'bad']).values[0];
        return '180 lbs';
      },
    });
    const colNested = parseMeasurementsColumnarWasm(nestedCol);
    expect(nestedColSingle).toBe(999);
    expect(nestedColBatch).toBe(888);
    expect(nestedColColumnar).toBe(777);
    expect(Array.from(colNested.values)).toEqual([175, 180]);
    expect(Array.from(colNested.units)).toEqual([3, 5]);
    expect(Array.from(colNested.types)).toEqual([1, 2]);
    expect(Array.from(colNested.valid)).toEqual([1, 1]);

    let asciiReads = 0;
    const changingAscii: string[] = [];
    Object.defineProperty(changingAscii, 0, {
      enumerable: true,
      get(): string {
        asciiReads++;
        return asciiReads === 1 ? '175 cm' : '180 lbs';
      },
    });
    expect(parseMeasurementsWasm(changingAscii)).toEqual([
      {
        value: 175,
        unit: 'cm',
        type: 'height',
        raw: '175 cm',
        matches: [{ value: 175, unit: 'cm' }],
      },
    ]);
    expect(asciiReads).toBe(1);

    let fallbackReads = 0;
    const changingFallback: string[] = [];
    Object.defineProperty(changingFallback, 0, {
      enumerable: true,
      get(): string {
        fallbackReads++;
        return fallbackReads === 1 ? 'five foot ten' : '180 lbs';
      },
    });
    const colFallback = parseMeasurementsColumnarWasm(changingFallback);
    expect(fallbackReads).toBe(1);
    expect(colFallback.values[0]).toBe(70);
    expect(colFallback.units[0]).toBe(2);

    let lengthReads = 0;
    const proxyInputs = new Proxy(['175 cm', '180 lbs'], {
      get(target, prop, receiver): unknown {
        if (prop === 'length') {
          lengthReads++;
          return lengthReads === 1 ? 2 : 5;
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    const proxyCol = parseMeasurementsColumnarWasm(proxyInputs);
    expect(lengthReads).toBe(1);
    expect(proxyCol.length).toBe(2);
    expect(Array.from(proxyCol.values)).toEqual([175, 180]);

    const throwing: string[] = ['175 cm', ''];
    Object.defineProperty(throwing, 1, {
      enumerable: true,
      get(): string {
        throw new Error('boom');
      },
    });
    expect(() => parseMeasurementsWasm(throwing)).toThrow('boom');
    const parseSpy = vi.spyOn(parser, 'parseMeasurement');
    try {
      expect(parseMeasurementWasm('175 cm')?.value).toBe(175);
      expect(parseSpy).not.toHaveBeenCalled();
    } finally {
      parseSpy.mockRestore();
    }

    const sparse = new Array<string>(3);
    sparse[1] = '175 cm';
    expect(parseMeasurementsWasm(sparse)).toEqual([
      null,
      {
        value: 175,
        unit: 'cm',
        type: 'height',
        raw: '175 cm',
        matches: [{ value: 175, unit: 'cm' }],
      },
      null,
    ]);
    const sparseCol = parseMeasurementsColumnarWasm(sparse);
    expect(Array.from(sparseCol.valid)).toEqual([0, 1, 0]);
    expect(Number.isNaN(sparseCol.values[0])).toBe(true);
    expect(sparseCol.values[1]).toBe(175);
    expect(Number.isNaN(sparseCol.values[2])).toBe(true);
  });
  it.each([null, undefined, '175 cm', 42, { length: 1 }])(
    'throws TypeError for non-array inputs %j',
    bad => {
      expect(() => parseMeasurementsWasm(bad as unknown as string[])).toThrow(TypeError);
      expect(() => parseMeasurementsWasm(bad as unknown as string[])).toThrow(
        'inputs must be an array'
      );
      expect(() => parseMeasurementsColumnarWasm(bad as unknown as string[])).toThrow(TypeError);
      expect(() => parseMeasurementsColumnarWasm(bad as unknown as string[])).toThrow(
        'inputs must be an array'
      );
    }
  );

  it('handles empty arrays cleanly', () => {
    expect(parseMeasurementsWasm([])).toEqual([]);
    const col = parseMeasurementsColumnarWasm([]);
    expect(col.length).toBe(0);
    expect(col.values.length).toBe(0);
    expect(col.units.length).toBe(0);
    expect(col.types.length).toBe(0);
    expect(col.valid.length).toBe(0);
  });

  it('handles mixed ASCII, non-ASCII, fallback, empty, over-maxLength, and non-string items', () => {
    const inputs = [
      '175 cm',
      '180 lbs',
      '5\'11"',
      '5’11”',
      '72,5 kg',
      'five foot ten',
      'invalid text',
      '',
      '   ',
      '180 lbs\u00a0',
      'x'.repeat(20),
      null as unknown as string,
      undefined as unknown as string,
      42 as unknown as string,
      '1 m 80 cm',
      '72',
    ];
    const opts: ParseOptions = { maxLength: 15, defaultUnit: 'in', normalizedUnit: 'cm' };
    const expected = inputs.map(raw => parseMeasurement(raw, opts));
    expect(parseMeasurementsWasm(inputs, opts)).toEqual(expected);
    expect(columnarEquals(inputs, opts)).toEqual({ mismatches: 0 });

    const noOptsExpected = inputs.map(raw => parseMeasurement(raw));
    expect(parseMeasurementsWasm(inputs)).toEqual(noOptsExpected);
    expect(columnarEquals(inputs, undefined)).toEqual({ mismatches: 0 });
  });

  it('runs pure ASCII batches inside WASM with zero JS fallbacks and exact fallback counts on mixed batches', () => {
    const pureAscii = ['175 cm', '180 lbs', '5\'11"', '', '   ', '0 kg', '1 m 80 cm'];
    const parseSpy = vi.spyOn(parser, 'parseMeasurement');
    try {
      const obj = parseMeasurementsWasm(pureAscii);
      const col = parseMeasurementsColumnarWasm(pureAscii);
      expect(parseSpy).not.toHaveBeenCalled();
      expect(obj.map(r => r?.value ?? null)).toEqual([175, 180, 71, null, null, null, 180]);
      expect(Array.from(col.valid)).toEqual([1, 1, 1, 0, 0, 0, 1]);

      const mixed = ['175 cm', '5’11”', 'five foot ten', '180 lbs', 'not valid', ''];
      const mixedObj = parseMeasurementsWasm(mixed);
      expect(parseSpy).toHaveBeenCalledTimes(3);
      parseSpy.mockClear();
      const mixedCol = parseMeasurementsColumnarWasm(mixed);
      expect(parseSpy).toHaveBeenCalledTimes(3);
      expect(mixedObj.map(r => r?.value ?? null)).toEqual([175, 71, 70, 180, null, null]);
      expect(Array.from(mixedCol.valid)).toEqual([1, 1, 1, 1, 0, 0]);
    } finally {
      parseSpy.mockRestore();
    }
  });

  it('chunks batches exceeding CHUNK_ITEMS without losing alignment or invoking JS fallback on ASCII', () => {
    const sample = ['175 cm', '180 lbs', '5\'11"', '1 m 80 cm'];
    const total = CHUNK_ITEMS + 17;
    const inputs = Array.from({ length: total }, (_, i) => sample[i % sample.length]);

    const parseSpy = vi.spyOn(parser, 'parseMeasurement');
    try {
      const batch = parseMeasurementsWasm(inputs);
      const col = parseMeasurementsColumnarWasm(inputs);
      expect(parseSpy).not.toHaveBeenCalled();
      expect(batch[0]?.value).toBe(175);
      expect(batch[CHUNK_ITEMS - 1]?.value).toBe(180);
      expect(batch[CHUNK_ITEMS]?.value).toBe(175);
      expect(batch[total - 1]?.value).toBe(175);
      expect(col.values[CHUNK_ITEMS - 1]).toBe(180);
      expect(col.values[CHUNK_ITEMS]).toBe(175);
    } finally {
      parseSpy.mockRestore();
    }
    expect(columnarEquals(inputs, undefined)).toEqual({ mismatches: 0 });
  });

  it('chunks batches at exact DATA_CAPACITY boundaries and handles > DATA_CAPACITY entries safely', () => {
    const halfA = `${' '.repeat(Math.floor(DATA_CAPACITY / 2) - 6)}175 cm`;
    const halfB = `${' '.repeat(DATA_CAPACITY - halfA.length - 7)}180 lbs`;
    expect(halfA.length + halfB.length).toBe(DATA_CAPACITY);

    const exactFit = `${' '.repeat(DATA_CAPACITY - 6)}175 cm`;
    expect(exactFit.length).toBe(DATA_CAPACITY);
    const overFit = `${' '.repeat(DATA_CAPACITY - 6)}180 lbs`;
    expect(overFit.length).toBe(DATA_CAPACITY + 1);

    const opts: ParseOptions = { maxLength: Infinity };
    const parseSpy = vi.spyOn(parser, 'parseMeasurement');
    try {
      const exactBatch = parseMeasurementsWasm([halfA, halfB, '', '5\'11"'], opts);
      expect(parseSpy).not.toHaveBeenCalled();
      expect(exactBatch.map(r => r?.value ?? null)).toEqual([175, 180, null, 71]);

      const boundaryBatch = parseMeasurementsWasm([exactFit, overFit, halfA, halfB, 'bad'], opts);
      expect(parseSpy).toHaveBeenCalledTimes(2);
      expect(boundaryBatch.map(r => r?.value ?? null)).toEqual([175, 180, 175, 180, null]);

      parseSpy.mockClear();
      const boundaryCol = parseMeasurementsColumnarWasm([exactFit, overFit, ''], opts);
      expect(parseSpy).toHaveBeenCalledTimes(1);
      expect(Array.from(boundaryCol.valid)).toEqual([1, 1, 0]);
      expect(boundaryCol.values[0]).toBe(175);
      expect(boundaryCol.values[1]).toBe(180);
      expect(Number.isNaN(boundaryCol.values[2])).toBe(true);
    } finally {
      parseSpy.mockRestore();
    }

    const padded = `${' '.repeat(794)}175 cm`;
    const count = Math.ceil(DATA_CAPACITY / padded.length) + 10;
    const many = Array.from({ length: count }, () => padded);
    expect(columnarEquals(many, opts)).toEqual({ mismatches: 0 });
  });

  it('matches parseMeasurement across generated inputs and options in all WASM APIs', () => {
    expect.hasAssertions();
    const space = fc.constantFrom('', ' ', '\t', '\n');
    const num = fc.oneof(
      fc.integer({ min: 0, max: 300 }).map(String),
      fc
        .tuple(fc.integer({ min: 0, max: 99 }), fc.integer({ min: 0, max: 99 }))
        .map(([whole, frac]) => `${whole}.${frac}`),
      fc.integer({ min: 0, max: 99 }).map(frac => `.${frac}`)
    );
    const unit = fc.constantFrom(
      'ft',
      'foot',
      'feet',
      "'",
      'in',
      'inch',
      'inches',
      '"',
      "''",
      'cm',
      'cms',
      'centimeter',
      'centimetres',
      'm',
      'meter',
      'metres',
      'lb',
      'lbs',
      'pound',
      'pounds',
      '#',
      'kg',
      'kgs',
      'kilo',
      'kilograms',
      'oz',
      'xyz'
    );
    const entry = fc.oneof(
      fc.tuple(space, num, space).map(([s0, n, s1]) => `${s0}${n}${s1}`),
      fc
        .tuple(space, num, space, unit, space)
        .map(([s0, n, s1, u, s2]) => `${s0}${n}${s1}${u}${s2}`),
      fc
        .tuple(space, num, space, unit, space, num, space, fc.option(unit, { nil: '' }))
        .map(([s0, n1, s1, u1, s2, n2, s3, u2]) => `${s0}${n1}${s1}${u1}${s2}${n2}${s3}${u2}`),
      fc.constantFrom('5’11”', '72,5 kg', 'five foot ten', 'about 180 cm', 'not valid', '')
    );
    const options = fc.constantFrom<ParseOptions | undefined>(
      undefined,
      {},
      { type: 'height' },
      { type: 'weight' },
      { defaultUnit: 'in' },
      { defaultUnit: 'kg' },
      { normalizedUnit: 'cm' },
      { normalizedUnit: 'kg' },
      { type: 'height', defaultUnit: 'in', normalizedUnit: 'cm' },
      { fuzzy: true }
    );

    fc.assert(
      fc.property(fc.array(entry, { minLength: 1, maxLength: 12 }), options, (inputs, opts) => {
        const expected: (ParsedValue | null)[] = inputs.map(raw => parseMeasurement(raw, opts));
        expect(inputs.map(raw => parseMeasurementWasm(raw, opts))).toEqual(expected);
        expect(parseMeasurementsWasm(inputs, opts)).toEqual(expected);
        expect(columnarEquals(inputs, opts)).toEqual({ mismatches: 0 });
      }),
      PARITY_RUNS
    );
  });
});
