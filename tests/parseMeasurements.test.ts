import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { env } from 'node:process';
import { describe, expect, it, vi } from 'vitest';
import {
  parseMeasurement,
  parseMeasurements,
  parseMeasurementsColumnar,
  TYPE_CODES,
  UNIT_CODES,
  type MeasurementColumns,
  type MeasurementType,
  type ParseOptions,
  type ParsedValue,
  type Unit,
} from '../src';
import { wordTable } from './wordTable';

interface CorpusMeasurement {
  value: number;
  unit: Unit;
  type: MeasurementType;
}

type CorpusOutcome = CorpusMeasurement | null;

interface CorpusEntry {
  id: string;
  input: string;
  options?: ParseOptions;
  expected: CorpusOutcome | CorpusOutcome[];
}

interface NormalizedColumnRow {
  value: number;
  unit: number;
  type: number;
}

const RELATIVE_TOLERANCE = 1e-9;

function closeTo(actual: number, expected: number): boolean {
  const scale = Math.max(Math.abs(actual), Math.abs(expected));
  return Math.abs(actual - expected) <= RELATIVE_TOLERANCE * scale;
}

function outcomeMatchesParsed(expected: CorpusOutcome, parsed: ParsedValue | null): boolean {
  if (expected === null || parsed === null) return expected === parsed;
  return (
    expected.unit === parsed.unit &&
    expected.type === parsed.type &&
    closeTo(parsed.value, expected.value)
  );
}

function outcomeMatchesColumn(
  expected: CorpusOutcome,
  value: number,
  unit: number,
  type: number
): boolean {
  if (expected === null) {
    return Number.isNaN(value) && unit === UNIT_CODES.none && type === TYPE_CODES.none;
  }
  return (
    unit === UNIT_CODES[expected.unit] &&
    type === TYPE_CODES[expected.type] &&
    closeTo(value, expected.value)
  );
}

function assertCorpusAgreement(
  entries: readonly CorpusEntry[],
  objects: readonly (ParsedValue | null)[],
  columns: MeasurementColumns
): void {
  const objectMismatches: string[] = [];
  const columnMismatches: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const outcomes = Array.isArray(entry.expected) ? entry.expected : [entry.expected];
    if (!outcomes.some(outcome => outcomeMatchesParsed(outcome, objects[i]))) {
      objectMismatches.push(entry.id);
    }
    if (
      !outcomes.some(outcome =>
        outcomeMatchesColumn(outcome, columns.values[i], columns.units[i], columns.types[i])
      )
    ) {
      columnMismatches.push(entry.id);
    }
  }
  expect(objectMismatches).toEqual([]);
  expect(columnMismatches).toEqual([]);
}

function runWithReentrantMapGet<T>(nestedInput: string, fn: () => T): T {
  const original = Reflect.get(Map.prototype, 'get') as (
    this: Map<unknown, unknown>,
    key: unknown
  ) => unknown;
  let fired = false;
  const spy = vi.spyOn(Map.prototype, 'get').mockImplementation(function (
    this: Map<unknown, unknown>,
    key: unknown
  ): unknown {
    if (!fired) {
      fired = true;
      parseMeasurement(nestedInput);
    }
    return original.call(this, key);
  });
  try {
    return fn();
  } finally {
    spy.mockRestore();
    expect(fired).toBe(true);
  }
}

function runWithReentrantToLowerCase<T>(nestedInput: string, fn: () => T): T {
  const original = Reflect.get(String.prototype, 'toLowerCase');
  let fired = false;
  const spy = vi.spyOn(String.prototype, 'toLowerCase').mockImplementation(function (
    this: string
  ): string {
    if (!fired) {
      fired = true;
      parseMeasurement(nestedInput);
    }
    return original.call(this);
  });
  try {
    return fn();
  } finally {
    spy.mockRestore();
    expect(fired).toBe(true);
  }
}

function runWithReentrantExec<T>(nestedInput: string, fn: () => T, tokenText?: string): T {
  const original = Reflect.get(RegExp.prototype, 'exec');
  let fired = false;
  const spy = vi.spyOn(RegExp.prototype, 'exec').mockImplementation(function (
    this: RegExp,
    text: string
  ): RegExpExecArray | null {
    if (!fired && (tokenText === undefined || (this.global && text === tokenText))) {
      fired = true;
      parseMeasurement(nestedInput);
    }
    return original.call(this, text);
  });
  try {
    return fn();
  } finally {
    spy.mockRestore();
    expect(fired).toBe(true);
  }
}

function toColumnRows(columns: MeasurementColumns): NormalizedColumnRow[] {
  const rows: NormalizedColumnRow[] = [];
  for (let i = 0; i < columns.values.length; i++) {
    rows.push({
      value: columns.values[i],
      unit: columns.units[i],
      type: columns.types[i],
    });
  }
  return rows;
}

function expectedColumnRow(parsed: ParsedValue | null): NormalizedColumnRow {
  if (parsed === null) {
    return { value: NaN, unit: UNIT_CODES.none, type: TYPE_CODES.none };
  }
  return {
    value: parsed.value,
    unit: UNIT_CODES[parsed.unit!],
    type: TYPE_CODES[parsed.type],
  };
}

function assertExactColumnParity(
  columns: MeasurementColumns,
  expected: readonly (ParsedValue | null)[]
): void {
  expect(columns.values).toBeInstanceOf(Float64Array);
  expect(columns.units).toBeInstanceOf(Uint8Array);
  expect(columns.types).toBeInstanceOf(Uint8Array);
  expect(columns.values.length).toBe(expected.length);
  expect(columns.units.length).toBe(expected.length);
  expect(columns.types.length).toBe(expected.length);
  const actualRows = toColumnRows(columns);
  const expectedRows = expected.map(expectedColumnRow);
  expect(actualRows).toEqual(expectedRows);
}

function makeBoundedInputs(items: readonly string[]): readonly string[] {
  const oobKey = String(items.length);
  return new Proxy(items, {
    get(target, prop, receiver): unknown {
      if (prop === oobKey) throw new Error('out-of-bounds read');
      return Reflect.get(target, prop, receiver);
    },
  });
}

const PROPERTY_RUNS = {
  numRuns: env.STRYKER_MUTATOR_WORKER === undefined ? 150 : 20,
  seed: 20261220,
};

describe('UNIT_CODES and TYPE_CODES', () => {
  it('exposes frozen unit and type code tables with expected numeric codes', () => {
    expect(UNIT_CODES).toEqual({
      none: 0,
      ft: 1,
      in: 2,
      cm: 3,
      m: 4,
      lb: 5,
      kg: 6,
    });
    expect(TYPE_CODES).toEqual({
      none: 0,
      height: 1,
      weight: 2,
    });
    expect(Object.isFrozen(UNIT_CODES)).toBe(true);
    expect(Object.isFrozen(TYPE_CODES)).toBe(true);
  });

  it('preserves runtime arity of 1 for batch functions', () => {
    expect(parseMeasurements.length).toBe(1);
    expect(parseMeasurementsColumnar.length).toBe(1);
  });
});

describe('input and option validation', () => {
  it.each([null, undefined, '6 ft', 72, true, {}, { length: 1, 0: '6 ft' }, new Set(['6 ft'])])(
    'throws TypeError for non-array inputs %o before reading options',
    badInputs => {
      const unreadOptions = {
        get maxLength(): never {
          throw new Error('options were read');
        },
      } as ParseOptions;
      expect(() =>
        parseMeasurements(badInputs as unknown as readonly string[], unreadOptions)
      ).toThrow(new TypeError('inputs must be an array'));
      expect(() =>
        parseMeasurementsColumnar(badInputs as unknown as readonly string[], unreadOptions)
      ).toThrow(new TypeError('inputs must be an array'));
    }
  );

  it.each([
    [null, TypeError, 'options must be an object'],
    [[], TypeError, 'options must be an object'],
    ['height', TypeError, 'options must be an object'],
    [{ maxLength: 0 }, Error, 'maxLength must be a number of at least 1'],
    [{ maxLength: NaN }, Error, 'maxLength must be a number of at least 1'],
    [{ type: 'length' }, TypeError, 'type must be height or weight'],
    [{ normalizedUnit: 'oz' }, TypeError, 'normalizedUnit must be ft, in, cm, m, lb or kg'],
    [{ defaultUnit: null }, TypeError, 'defaultUnit must be ft, in, cm, m, lb or kg'],
    [{ fuzzy: 'yes' }, TypeError, 'fuzzy must be true or false'],
    [{ allowUnqualified: true }, Error, 'allowUnqualified was removed; use defaultUnit'],
    [{ inferUnit: false }, Error, 'inferUnit was removed; use defaultUnit'],
    [{ fuzziness: 0 }, Error, 'fuzziness was removed; use fuzzy: true or remove it'],
    [{ type: 'height', normalizedUnit: 'kg' }, Error, 'normalizedUnit kg is not a height unit'],
    [
      { type: 'weight', defaultUnit: 'cm' },
      Error,
      'defaultUnit must match the requested measurement type',
    ],
  ] as const)(
    'rejects invalid options %o even for empty and non-string batches',
    (badOptions, errorType, message) => {
      const opts = badOptions as unknown as ParseOptions;
      expect(() => parseMeasurements([], opts)).toThrow(errorType);
      expect(() => parseMeasurements([], opts)).toThrow(message);
      expect(() => parseMeasurementsColumnar([], opts)).toThrow(errorType);
      expect(() => parseMeasurementsColumnar([], opts)).toThrow(message);
      expect(() => parseMeasurements([123 as unknown as string], opts)).toThrow(message);
      expect(() => parseMeasurementsColumnar([123 as unknown as string], opts)).toThrow(message);
    }
  );

  it('validates option getters exactly once per batch in the same order as parseMeasurement', () => {
    const runBatch = (
      fn: (inputs: readonly string[], options?: ParseOptions) => unknown
    ): string[] => {
      const accessed: string[] = [];
      const tracked: ParseOptions = {
        get maxLength(): number {
          accessed.push('maxLength');
          return 1000;
        },
        get type(): 'height' {
          accessed.push('type');
          return 'height';
        },
        get normalizedUnit(): 'cm' {
          accessed.push('normalizedUnit');
          return 'cm';
        },
        get defaultUnit(): 'in' {
          accessed.push('defaultUnit');
          return 'in';
        },
        get fuzzy(): boolean {
          accessed.push('fuzzy');
          return true;
        },
      };
      Object.defineProperties(tracked, {
        allowUnqualified: {
          enumerable: true,
          get(): undefined {
            accessed.push('allowUnqualified');
            return undefined;
          },
        },
        inferUnit: {
          enumerable: true,
          get(): undefined {
            accessed.push('inferUnit');
            return undefined;
          },
        },
        fuzziness: {
          enumerable: true,
          get(): undefined {
            accessed.push('fuzziness');
            return undefined;
          },
        },
      });
      fn(['175 cm', '5\'11"', '72', '5 foots 10 inc', 'bad'], tracked);
      return accessed;
    };

    const expectedOrder = [
      'maxLength',
      'type',
      'normalizedUnit',
      'defaultUnit',
      'fuzzy',
      'allowUnqualified',
      'inferUnit',
      'fuzziness',
    ];
    expect(runBatch(parseMeasurements)).toEqual(expectedOrder);
    expect(runBatch(parseMeasurementsColumnar)).toEqual(expectedOrder);
  });

  it('supports null-prototype options objects and null/empty sentinel values', () => {
    const nullProto = Object.assign(Object.create(null) as Record<string, unknown>, {
      type: '',
      normalizedUnit: null,
      defaultUnit: 'kg',
    }) as unknown as ParseOptions;
    expect(parseMeasurements(['80', '175 cm'], nullProto)).toEqual([
      {
        value: 80,
        unit: 'kg',
        type: 'weight',
        raw: '80',
        matches: [{ value: 80, unit: 'kg' }],
      },
      {
        value: 175,
        unit: 'cm',
        type: 'height',
        raw: '175 cm',
        matches: [{ value: 175, unit: 'cm' }],
      },
    ]);
    assertExactColumnParity(parseMeasurementsColumnar(['80', '175 cm'], nullProto), [
      parseMeasurement('80', nullProto),
      parseMeasurement('175 cm', nullProto),
    ]);
  });
});

describe('batch and columnar parsing behavior', () => {
  it('applies a default unit to ordinary and maximum-length numbers', () => {
    const inputs = ['175', '172.5', '60,5', '175'.padStart(1000, '0'), '1'.repeat(1000)];
    const options = { defaultUnit: 'cm' } as const;
    const expected = [175, 172.5, 60.5, 175, null];
    expect(parseMeasurements(inputs, options).map(row => row?.value ?? null)).toEqual(expected);
    const columns = parseMeasurementsColumnar(inputs, options);
    expect([...columns.values]).toEqual([175, 172.5, 60.5, 175, NaN]);
    expect([...columns.units]).toEqual([
      UNIT_CODES.cm,
      UNIT_CODES.cm,
      UNIT_CODES.cm,
      UNIT_CODES.cm,
      UNIT_CODES.none,
    ]);
    expect([...columns.types]).toEqual([
      TYPE_CODES.height,
      TYPE_CODES.height,
      TYPE_CODES.height,
      TYPE_CODES.height,
      TYPE_CODES.none,
    ]);
  });

  it('keeps exact decimal precision when switching from whole feet and inches', () => {
    const height = '5 ft 11 in';
    const weight = '72.1111111111111111 kg';
    expect(parseMeasurements([height, '0 ft 11 in'])).toMatchObject([
      { value: 71, unit: 'in' },
      {
        value: 11,
        matches: [
          { value: 0, unit: 'ft' },
          { value: 11, unit: 'in' },
        ],
      },
    ]);
    expect(parseMeasurements([weight])).toEqual([
      {
        value: 72.11111111111111,
        unit: 'kg',
        type: 'weight',
        raw: weight,
        matches: [{ value: 72.11111111111111, unit: 'kg' }],
      },
    ]);
  });

  it('handles empty arrays cleanly', () => {
    expect(parseMeasurements([])).toEqual([]);
    const cols = parseMeasurementsColumnar([]);
    expect(cols.values).toBeInstanceOf(Float64Array);
    expect(cols.units).toBeInstanceOf(Uint8Array);
    expect(cols.types).toBeInstanceOf(Uint8Array);
    expect(cols.values.length).toBe(0);
    expect(cols.units.length).toBe(0);
    expect(cols.types.length).toBe(0);
  });

  it('parses all six units, compounds, non-ASCII, words, and invalid rows identically', () => {
    const inputs = [
      '6 ft',
      '72 in',
      '175 cm',
      '1.8 m',
      '180 lbs',
      '72.5 kg',
      '5\'11"',
      '5 ft 11 in',
      '1 m 80 cm',
      '0 ft 11 in',
      '5 ft 0 in',
      '0 m 80 cm',
      '1 m 0 cm',
      '5’11”',
      '72,5 kg',
      'five foot ten',
      'about 180 cm',
      'not a measurement',
      '',
      '0 kg',
      '0 ft 0 in',
    ];
    const objectResults = parseMeasurements(inputs);
    const expected = inputs.map(input => parseMeasurement(input));
    expect(objectResults).toEqual(expected);

    const cols = parseMeasurementsColumnar(inputs);
    assertExactColumnParity(cols, expected);
    expect(cols.values[0]).toBe(6);
    expect(cols.units[0]).toBe(UNIT_CODES.ft);
    expect(cols.types[0]).toBe(TYPE_CODES.height);
    expect(cols.values[1]).toBe(72);
    expect(cols.units[1]).toBe(UNIT_CODES.in);
    expect(cols.types[1]).toBe(TYPE_CODES.height);
    expect(cols.values[2]).toBe(175);
    expect(cols.units[2]).toBe(UNIT_CODES.cm);
    expect(cols.types[2]).toBe(TYPE_CODES.height);
    expect(cols.values[3]).toBe(1.8);
    expect(cols.units[3]).toBe(UNIT_CODES.m);
    expect(cols.types[3]).toBe(TYPE_CODES.height);
    expect(cols.values[4]).toBe(180);
    expect(cols.units[4]).toBe(UNIT_CODES.lb);
    expect(cols.types[4]).toBe(TYPE_CODES.weight);
    expect(cols.values[5]).toBe(72.5);
    expect(cols.units[5]).toBe(UNIT_CODES.kg);
    expect(cols.types[5]).toBe(TYPE_CODES.weight);
    expect(cols.values[6]).toBe(71);
    expect(cols.units[6]).toBe(UNIT_CODES.in);
    expect(cols.types[6]).toBe(TYPE_CODES.height);
    expect(cols.values[8]).toBe(180);
    expect(cols.units[8]).toBe(UNIT_CODES.cm);
    expect(cols.types[8]).toBe(TYPE_CODES.height);
    expect(Number.isNaN(cols.values[17])).toBe(true);
    expect(cols.units[17]).toBe(UNIT_CODES.none);
    expect(cols.types[17]).toBe(TYPE_CODES.none);
  });

  it('handles non-string elements and sparse array holes safely as dense outputs', () => {
    const sparse = new Array<string>(11);
    sparse[0] = '175 cm';
    sparse[1] = null as unknown as string;
    sparse[2] = undefined as unknown as string;
    sparse[3] = 72 as unknown as string;
    sparse[4] = {} as unknown as string;
    sparse[5] = ['6 ft'] as unknown as string;
    sparse[6] = true as unknown as string;
    sparse[7] = Symbol('6 ft') as unknown as string;
    sparse[8] = new String('6 ft') as unknown as string;
    sparse[10] = '180 lbs';

    const objs = parseMeasurements(sparse);
    expect(objs).toHaveLength(11);
    expect(9 in objs).toBe(true);
    expect(objs[0]).toEqual({
      value: 175,
      unit: 'cm',
      type: 'height',
      raw: '175 cm',
      matches: [{ value: 175, unit: 'cm' }],
    });
    expect(objs.slice(1, 10)).toEqual(new Array(9).fill(null));
    expect(objs[10]).toEqual({
      value: 180,
      unit: 'lb',
      type: 'weight',
      raw: '180 lbs',
      matches: [{ value: 180, unit: 'lb' }],
    });

    const cols = parseMeasurementsColumnar(sparse);
    expect(toColumnRows(cols)).toEqual([
      { value: 175, unit: UNIT_CODES.cm, type: TYPE_CODES.height },
      { value: NaN, unit: 0, type: 0 },
      { value: NaN, unit: 0, type: 0 },
      { value: NaN, unit: 0, type: 0 },
      { value: NaN, unit: 0, type: 0 },
      { value: NaN, unit: 0, type: 0 },
      { value: NaN, unit: 0, type: 0 },
      { value: NaN, unit: 0, type: 0 },
      { value: NaN, unit: 0, type: 0 },
      { value: NaN, unit: 0, type: 0 },
      { value: 180, unit: UNIT_CODES.lb, type: TYPE_CODES.weight },
    ]);
  });

  it.each([
    ['parseMeasurements', parseMeasurements],
    ['parseMeasurementsColumnar', parseMeasurementsColumnar],
  ])('reads the length and each index once and in order in %s', (_name, run) => {
    const reads: PropertyKey[] = [];
    const inputs = new Proxy(['175 cm', 'bad', '5’11”'], {
      get(target, key, receiver): unknown {
        reads.push(key);
        return Reflect.get(target, key, receiver);
      },
    });
    run(inputs);
    expect(reads).toEqual(['length', '0', '1', '2']);

    const failing = ['175 cm', '180 lbs'];
    Object.defineProperty(failing, 1, {
      get(): never {
        throw new Error('index 1');
      },
    });
    expect(() => run(failing)).toThrow('index 1');
    expect(parseMeasurement('about 5 ft')).toMatchObject({ value: 5, unit: 'ft' });
  });

  it('reads owned inputs and writes owned results even with an inherited index', () => {
    const inputs = ['5 ft', '62 kg'];
    const inherited = (): never => {
      throw new Error('Accessed an inherited index');
    };
    let rows: (ParsedValue | null)[];
    Object.defineProperty(Object.prototype, '0', {
      configurable: true,
      get: inherited,
      set: inherited,
    });
    try {
      rows = parseMeasurements(inputs);
    } finally {
      Reflect.deleteProperty(Object.prototype, '0');
    }
    expect(Object.getPrototypeOf(rows)).toBe(Array.prototype);
    expect(rows.map(row => row?.value)).toEqual([5, 62]);
  });

  it.each([
    [2.5, [175, null]],
    [-1, []],
    [NaN, []],
  ] as const)('uses the array length of %s once for object results', (length, expected) => {
    const reads: PropertyKey[] = [];
    const inputs = new Proxy(['175 cm', 'bad', '180 lbs'], {
      get(target, key, receiver): unknown {
        reads.push(key);
        return key === 'length' ? length : Reflect.get(target, key, receiver);
      },
    });
    const rows = parseMeasurements(inputs);
    expect(reads).toEqual(['length', ...expected.map((_, i) => String(i))]);
    expect(rows.map(row => row?.value ?? null)).toEqual(expected);
  });

  it('stops reading at the allocated column length for a fractional proxy length', () => {
    const reads: PropertyKey[] = [];
    const inputs = new Proxy(['175 cm', 'bad', '180 lbs'], {
      get(target, key, receiver): unknown {
        reads.push(key);
        return key === 'length' ? 2.5 : Reflect.get(target, key, receiver);
      },
    });
    const columns = parseMeasurementsColumnar(inputs);
    expect(reads).toEqual(['length', '0', '1']);
    expect(toColumnRows(columns)).toEqual([
      { value: 175, unit: UNIT_CODES.cm, type: TYPE_CODES.height },
      { value: NaN, unit: UNIT_CODES.none, type: TYPE_CODES.none },
    ]);
  });

  it('enforces maxLength per element on both default and custom limits', () => {
    const exactDefault = '5 ft' + ' '.repeat(996);
    const overDefault = '5 ft' + ' '.repeat(997);
    expect(parseMeasurements([exactDefault, overDefault])).toEqual([
      {
        value: 5,
        unit: 'ft',
        type: 'height',
        raw: exactDefault,
        matches: [{ value: 5, unit: 'ft' }],
      },
      null,
    ]);
    expect(toColumnRows(parseMeasurementsColumnar([exactDefault, overDefault]))).toEqual([
      { value: 5, unit: UNIT_CODES.ft, type: TYPE_CODES.height },
      { value: NaN, unit: 0, type: 0 },
    ]);

    expect(parseMeasurements(['5 ft', '5 ft '], { maxLength: 4 })).toEqual([
      {
        value: 5,
        unit: 'ft',
        type: 'height',
        raw: '5 ft',
        matches: [{ value: 5, unit: 'ft' }],
      },
      null,
    ]);
    expect(toColumnRows(parseMeasurementsColumnar(['5 ft', '5 ft '], { maxLength: 4 }))).toEqual([
      { value: 5, unit: UNIT_CODES.ft, type: TYPE_CODES.height },
      { value: NaN, unit: 0, type: 0 },
    ]);
    expect(toColumnRows(parseMeasurementsColumnar([overDefault], { maxLength: Infinity }))).toEqual(
      [{ value: 5, unit: UNIT_CODES.ft, type: TYPE_CODES.height }]
    );
  });

  it('matches documented README batch and columnar examples with hand-calculated values', () => {
    expect(
      parseMeasurements(['175 cm', '5\' 11"', 'invalid'], {
        type: 'height',
        normalizedUnit: 'cm',
      })
    ).toEqual([
      {
        value: 175,
        unit: 'cm',
        type: 'height',
        matches: [{ value: 175, unit: 'cm' }],
        raw: '175 cm',
      },
      {
        value: 180.34,
        unit: 'cm',
        type: 'height',
        matches: [
          { value: 5, unit: 'ft' },
          { value: 11, unit: 'in' },
        ],
        raw: '5\' 11"',
      },
      null,
    ]);

    const cols = parseMeasurementsColumnar(['175 cm', '180 lbs', 'invalid']);
    expect(toColumnRows(cols)).toEqual([
      { value: 175, unit: UNIT_CODES.cm, type: TYPE_CODES.height },
      { value: 180, unit: UNIT_CODES.lb, type: TYPE_CODES.weight },
      { value: NaN, unit: UNIT_CODES.none, type: TYPE_CODES.none },
    ]);
  });

  it('matches every unit conversion bit-for-bit across all 14 scalar pairs and compounds', () => {
    expect.hasAssertions();
    const heightInputs = [
      '7 ft',
      '7 in',
      '175 cm',
      '1.8 m',
      '5\'11"',
      '5 ft 0 in',
      '0 ft 11 in',
      '1 m 80 cm',
      '1 m 0 cm',
      '0 m 80 cm',
    ];
    const handHeightByTarget: Record<'ft' | 'in' | 'cm' | 'm', readonly number[]> = {
      ft: [
        7,
        7 / 12,
        175 / (12 * 2.54),
        (1.8 * 100) / (12 * 2.54),
        5 + 11 / 12,
        5,
        11 / 12,
        (1 * 100) / (12 * 2.54) + 80 / (12 * 2.54),
        (1 * 100) / (12 * 2.54),
        80 / (12 * 2.54),
      ],
      in: [
        7 * 12,
        7,
        175 / 2.54,
        (1.8 * 100) / 2.54,
        5 * 12 + 11,
        5 * 12,
        11,
        (1 * 100) / 2.54 + 80 / 2.54,
        (1 * 100) / 2.54,
        80 / 2.54,
      ],
      cm: [
        7 * 12 * 2.54,
        7 * 2.54,
        175,
        1.8 * 100,
        5 * 12 * 2.54 + 11 * 2.54,
        5 * 12 * 2.54,
        11 * 2.54,
        1 * 100 + 80,
        1 * 100,
        80,
      ],
      m: [
        (7 * 12 * 2.54) / 100,
        (7 * 2.54) / 100,
        175 / 100,
        1.8,
        (5 * 12 * 2.54) / 100 + (11 * 2.54) / 100,
        (5 * 12 * 2.54) / 100,
        (11 * 2.54) / 100,
        1 + 80 / 100,
        1,
        80 / 100,
      ],
    };
    for (const target of ['ft', 'in', 'cm', 'm'] as const) {
      const opts: ParseOptions = { normalizedUnit: target };
      const objects = parseMeasurements(heightInputs, opts);
      const cols = parseMeasurementsColumnar(heightInputs, opts);
      const expected = heightInputs.map(input => parseMeasurement(input, opts));
      expect(objects).toEqual(expected);
      assertExactColumnParity(cols, expected);
      expect(toColumnRows(cols)).toEqual(
        handHeightByTarget[target].map(value => ({
          value,
          unit: UNIT_CODES[target],
          type: TYPE_CODES.height,
        }))
      );
    }

    expect(parseMeasurements(['17 ft'], { normalizedUnit: 'in' })[0]?.value).toBe(204);
    expect(parseMeasurementsColumnar(['17 ft'], { normalizedUnit: 'in' }).values[0]).toBe(204);
    expect(parseMeasurements(['5 in'], { normalizedUnit: 'ft' })[0]?.value).toBe(5 / 12);
    expect(parseMeasurementsColumnar(['5 in'], { normalizedUnit: 'ft' }).values[0]).toBe(5 / 12);
    expect(parseMeasurements(['123456789012345 kg', '1234567890123456kg'])).toEqual([
      {
        value: 123456789012345,
        unit: 'kg',
        type: 'weight',
        raw: '123456789012345 kg',
        matches: [{ value: 123456789012345, unit: 'kg' }],
      },
      {
        value: 1234567890123456,
        unit: 'kg',
        type: 'weight',
        raw: '1234567890123456kg',
        matches: [{ value: 1234567890123456, unit: 'kg' }],
      },
    ]);

    const weightInputs = ['180 lbs', '72.5 kg', '175 cm', '5\'11"'];
    const handWeightByTarget: Record<'lb' | 'kg', readonly NormalizedColumnRow[]> = {
      lb: [
        { value: 180, unit: UNIT_CODES.lb, type: TYPE_CODES.weight },
        { value: 72.5 / 0.45359237, unit: UNIT_CODES.lb, type: TYPE_CODES.weight },
        { value: NaN, unit: UNIT_CODES.none, type: TYPE_CODES.none },
        { value: NaN, unit: UNIT_CODES.none, type: TYPE_CODES.none },
      ],
      kg: [
        { value: 180 * 0.45359237, unit: UNIT_CODES.kg, type: TYPE_CODES.weight },
        { value: 72.5, unit: UNIT_CODES.kg, type: TYPE_CODES.weight },
        { value: NaN, unit: UNIT_CODES.none, type: TYPE_CODES.none },
        { value: NaN, unit: UNIT_CODES.none, type: TYPE_CODES.none },
      ],
    };
    for (const target of ['lb', 'kg'] as const) {
      const opts: ParseOptions = { normalizedUnit: target };
      const objects = parseMeasurements(weightInputs, opts);
      const cols = parseMeasurementsColumnar(weightInputs, opts);
      const expected = weightInputs.map(input => parseMeasurement(input, opts));
      expect(objects).toEqual(expected);
      assertExactColumnParity(cols, expected);
      expect(toColumnRows(cols)).toEqual(handWeightByTarget[target]);
    }
  });

  it('supports type filtering, defaultUnit, fuzzy matching, and height/weight pairs', () => {
    expect.hasAssertions();
    const inputs = [
      '175 cm',
      '180 lbs',
      '5\'11", 180 lbs',
      '5-11',
      '72',
      '5 foots 10 inc',
      'about 70 kg',
    ];
    const invalidRow: NormalizedColumnRow = {
      value: NaN,
      unit: UNIT_CODES.none,
      type: TYPE_CODES.none,
    };
    const cases: readonly { options: ParseOptions; rows: readonly NormalizedColumnRow[] }[] = [
      {
        options: { type: 'height' },
        rows: [
          { value: 175, unit: UNIT_CODES.cm, type: TYPE_CODES.height },
          invalidRow,
          { value: 71, unit: UNIT_CODES.in, type: TYPE_CODES.height },
          { value: 71, unit: UNIT_CODES.in, type: TYPE_CODES.height },
          invalidRow,
          invalidRow,
          invalidRow,
        ],
      },
      {
        options: { type: 'weight' },
        rows: [
          invalidRow,
          { value: 180, unit: UNIT_CODES.lb, type: TYPE_CODES.weight },
          { value: 180, unit: UNIT_CODES.lb, type: TYPE_CODES.weight },
          invalidRow,
          invalidRow,
          invalidRow,
          { value: 70, unit: UNIT_CODES.kg, type: TYPE_CODES.weight },
        ],
      },
      {
        options: { type: 'height', normalizedUnit: 'cm', defaultUnit: 'in' },
        rows: [
          { value: 175, unit: UNIT_CODES.cm, type: TYPE_CODES.height },
          invalidRow,
          { value: 5 * 12 * 2.54 + 11 * 2.54, unit: UNIT_CODES.cm, type: TYPE_CODES.height },
          { value: 5 * 12 * 2.54 + 11 * 2.54, unit: UNIT_CODES.cm, type: TYPE_CODES.height },
          { value: 72 * 2.54, unit: UNIT_CODES.cm, type: TYPE_CODES.height },
          invalidRow,
          invalidRow,
        ],
      },
      {
        options: { type: 'weight', normalizedUnit: 'kg', defaultUnit: 'lb' },
        rows: [
          invalidRow,
          { value: 180 * 0.45359237, unit: UNIT_CODES.kg, type: TYPE_CODES.weight },
          { value: 180 * 0.45359237, unit: UNIT_CODES.kg, type: TYPE_CODES.weight },
          invalidRow,
          { value: 72 * 0.45359237, unit: UNIT_CODES.kg, type: TYPE_CODES.weight },
          invalidRow,
          { value: 70, unit: UNIT_CODES.kg, type: TYPE_CODES.weight },
        ],
      },
      {
        options: { fuzzy: true },
        rows: [
          { value: 175, unit: UNIT_CODES.cm, type: TYPE_CODES.height },
          { value: 180, unit: UNIT_CODES.lb, type: TYPE_CODES.weight },
          invalidRow,
          invalidRow,
          invalidRow,
          { value: 70, unit: UNIT_CODES.in, type: TYPE_CODES.height },
          { value: 70, unit: UNIT_CODES.kg, type: TYPE_CODES.weight },
        ],
      },
      {
        options: { fuzzy: true, type: 'height', normalizedUnit: 'm' },
        rows: [
          { value: 1.75, unit: UNIT_CODES.m, type: TYPE_CODES.height },
          invalidRow,
          {
            value: (5 * 12 * 2.54) / 100 + (11 * 2.54) / 100,
            unit: UNIT_CODES.m,
            type: TYPE_CODES.height,
          },
          {
            value: (5 * 12 * 2.54) / 100 + (11 * 2.54) / 100,
            unit: UNIT_CODES.m,
            type: TYPE_CODES.height,
          },
          invalidRow,
          {
            value: (5 * 12 * 2.54) / 100 + (10 * 2.54) / 100,
            unit: UNIT_CODES.m,
            type: TYPE_CODES.height,
          },
          invalidRow,
        ],
      },
    ];
    for (const { options, rows } of cases) {
      const expected = inputs.map(input => parseMeasurement(input, options));
      const objects = parseMeasurements(inputs, options);
      const cols = parseMeasurementsColumnar(inputs, options);
      expect(objects).toEqual(expected);
      assertExactColumnParity(cols, expected);
      expect(toColumnRows(cols)).toEqual(rows);
    }
  });

  it('matches recorded corpus outcomes and parseMeasurement across all 3,565 entries', () => {
    expect.hasAssertions();
    const rawLines = readFileSync(new URL('./corpus/measurements.jsonl', import.meta.url), 'utf8')
      .trim()
      .split('\n');
    const groups = new Map<string, { options?: ParseOptions; entries: CorpusEntry[] }>();
    for (const line of rawLines) {
      const entry = JSON.parse(line) as CorpusEntry;
      const key = JSON.stringify(entry.options ?? null);
      const bucket = groups.get(key) ?? { options: entry.options, entries: [] };
      bucket.entries.push(entry);
      groups.set(key, bucket);
    }
    expect(rawLines.length).toBeGreaterThanOrEqual(3565);
    for (const { options, entries } of groups.values()) {
      const inputs = entries.map(entry => entry.input);
      const objects = parseMeasurements(inputs, options);
      const cols = parseMeasurementsColumnar(inputs, options);
      assertCorpusAgreement(entries, objects, cols);
      const expected = inputs.map(input => parseMeasurement(input, options));
      expect(objects).toEqual(expected);
      assertExactColumnParity(cols, expected);
    }
  });

  it('matches parseMeasurement across generated mixed batches and options', () => {
    expect.hasAssertions();
    const unitsByType: Record<MeasurementType, readonly Unit[]> = {
      height: ['ft', 'in', 'cm', 'm'],
      weight: ['lb', 'kg'],
    };
    const elementArb = fc.oneof(
      fc.constantFrom(
        '175 cm',
        '180 lbs',
        '5\'11"',
        '72.5 kg',
        '5 ft 11 in',
        '1 m 80 cm',
        '1.8 m',
        '72',
        '0',
        '0 ft 11 in',
        '5 ft 0 in',
        '5’11”',
        '72,5 kg',
        'about 180 cm',
        '5 foots 10 inc',
        '5\'11", 180 lbs',
        '5-11',
        'not a measurement',
        ''
      ),
      fc.constantFrom(null, undefined, 42, {}) as fc.Arbitrary<unknown> as fc.Arbitrary<string>
    );
    const optsArb = fc.oneof(
      fc.constant(undefined),
      fc
        .record({
          type: fc.option(fc.constantFrom<MeasurementType>('height', 'weight'), { nil: undefined }),
          unitType: fc.constantFrom<MeasurementType>('height', 'weight'),
          normIdx: fc.nat(3),
          useNorm: fc.boolean(),
          defIdx: fc.nat(3),
          useDef: fc.boolean(),
          fuzzy: fc.option(fc.boolean(), { nil: undefined }),
        })
        .map(({ type, unitType, normIdx, useNorm, defIdx, useDef, fuzzy }): ParseOptions => {
          const pool = unitsByType[type ?? unitType];
          return {
            type,
            normalizedUnit: useNorm ? pool[normIdx % pool.length] : undefined,
            defaultUnit: useDef ? pool[defIdx % pool.length] : undefined,
            fuzzy,
          };
        })
    );

    fc.assert(
      fc.property(fc.array(elementArb, { maxLength: 16 }), optsArb, (batch, opts) => {
        const expected = batch.map(item => parseMeasurement(item, opts));
        expect(parseMeasurements(batch, opts)).toEqual(expected);
        assertExactColumnParity(parseMeasurementsColumnar(batch, opts), expected);
      }),
      PROPERTY_RUNS
    );
  });
});

describe('batch call isolation and re-entrancy', () => {
  it('does not leak batch options into subsequent calls', () => {
    const fullOptions: ParseOptions = {
      maxLength: 20,
      type: 'height',
      fuzzy: true,
      defaultUnit: 'in',
      normalizedUnit: 'cm',
    };
    expect(parseMeasurements(['5 foots 10 inc'], fullOptions)[0]).toMatchObject({
      unit: 'cm',
      type: 'height',
    });
    expect(parseMeasurementsColumnar(['5 foots 10 inc'], fullOptions).units[0]).toBe(UNIT_CODES.cm);
    const over20 = '6 ft' + ' '.repeat(25);
    const followUpInputs = [over20, '5-11', '5 foots 10 inc', '180 lbs', '72', '6 ft'];
    const expectedFollowUp: (ParsedValue | null)[] = [
      {
        value: 6,
        unit: 'ft',
        type: 'height',
        raw: over20,
        matches: [{ value: 6, unit: 'ft' }],
      },
      null,
      null,
      {
        value: 180,
        unit: 'lb',
        type: 'weight',
        raw: '180 lbs',
        matches: [{ value: 180, unit: 'lb' }],
      },
      null,
      {
        value: 6,
        unit: 'ft',
        type: 'height',
        raw: '6 ft',
        matches: [{ value: 6, unit: 'ft' }],
      },
    ];
    expect(parseMeasurement('5 foots 10 inc')).toBeNull();
    expect(parseMeasurements(followUpInputs)).toEqual(expectedFollowUp);
    assertExactColumnParity(parseMeasurementsColumnar(followUpInputs), expectedFollowUp);
  });

  it('stays isolated when options getters, array getters, or token lookups re-enter', () => {
    expect.assertions(11);
    const reentrantOpts = {
      type: 'height' as const,
      normalizedUnit: 'cm' as const,
      get fuzzy(): boolean {
        expect(parseMeasurementsColumnar(['180 lbs'], { normalizedUnit: 'kg' }).units[0]).toBe(
          UNIT_CODES.kg
        );
        return false;
      },
    } as ParseOptions;
    const colsFromOpts = parseMeasurementsColumnar(['5\'11"'], reentrantOpts);
    expect(colsFromOpts.values[0]).toBeCloseTo(180.34, 10);
    expect(colsFromOpts.units[0]).toBe(UNIT_CODES.cm);

    const dynamicInputs: string[] = ['5 ft 11 in', '72.5 kg'];
    Object.defineProperty(dynamicInputs, 0, {
      configurable: true,
      enumerable: true,
      get(): string {
        expect(parseMeasurements(['180 lbs'], { normalizedUnit: 'kg' })[0]?.unit).toBe('kg');
        dynamicInputs.push('999 cm');
        return '5 ft 11 in';
      },
    });
    const dynamicCols = parseMeasurementsColumnar(dynamicInputs, { normalizedUnit: 'cm' });
    expect(dynamicCols.values.length).toBe(2);
    expect(dynamicCols.values[0]).toBeCloseTo(180.34, 10);
    expect(Number.isNaN(dynamicCols.values[1])).toBe(true);

    const bounded = makeBoundedInputs(['175 cm']);
    expect(toColumnRows(parseMeasurementsColumnar(bounded))).toEqual([
      { value: 175, unit: UNIT_CODES.cm, type: TYPE_CODES.height },
    ]);

    const original = wordTable.get.bind(wordTable);
    const nested: MeasurementColumns[] = [];
    const spy = vi.spyOn(wordTable, 'get').mockImplementationOnce(word => {
      nested.push(parseMeasurementsColumnar(['1 m 80 cm']));
      return original(word);
    });
    try {
      const outer = parseMeasurements(['5 ft 11 in.']);
      expect(outer).toEqual([
        {
          value: 71,
          unit: 'in',
          type: 'height',
          raw: '5 ft 11 in.',
          matches: [
            { value: 5, unit: 'ft' },
            { value: 11, unit: 'in' },
          ],
        },
      ]);
      expect(nested).toHaveLength(1);
      expect(toColumnRows(nested[0])).toEqual([
        { value: 180, unit: UNIT_CODES.cm, type: TYPE_CODES.height },
      ]);
    } finally {
      spy.mockRestore();
    }
  });

  it('leaves later calls unaffected after an option getter throws in a batch call', () => {
    const throwingOptions: ParseOptions = {
      maxLength: 5,
      type: 'height',
      normalizedUnit: 'cm',
      defaultUnit: 'in',
      get fuzzy(): boolean {
        throw new Error('batch getter failed');
      },
    };
    expect(() => parseMeasurements(['6 ft'], throwingOptions)).toThrow('batch getter failed');
    expect(() => parseMeasurementsColumnar(['6 ft'], throwingOptions)).toThrow(
      'batch getter failed'
    );

    const followUp = ['180 lbs', '72', '5 ft' + ' '.repeat(12)];
    expect(parseMeasurements(followUp)).toEqual([
      {
        value: 180,
        unit: 'lb',
        type: 'weight',
        raw: '180 lbs',
        matches: [{ value: 180, unit: 'lb' }],
      },
      null,
      {
        value: 5,
        unit: 'ft',
        type: 'height',
        raw: followUp[2],
        matches: [{ value: 5, unit: 'ft' }],
      },
    ]);
    expect(toColumnRows(parseMeasurementsColumnar(followUp))).toEqual([
      { value: 180, unit: UNIT_CODES.lb, type: TYPE_CODES.weight },
      { value: NaN, unit: UNIT_CODES.none, type: TYPE_CODES.none },
      { value: 5, unit: UNIT_CODES.ft, type: TYPE_CODES.height },
    ]);
  });

  it.each(['', '.'])('preserves unit names ending in %j during a nested parse', suffix => {
    const pounds = '180 pounds' + suffix;
    const feet = '6 feet' + suffix;
    const lookup = suffix ? runWithReentrantMapGet : runWithReentrantExec;
    expect(lookup('999 kg', () => parseMeasurement(pounds))).toEqual({
      value: 180,
      unit: 'lb',
      type: 'weight',
      raw: pounds,
      matches: [{ value: 180, unit: 'lb' }],
    });
    expect(lookup('900 kg', () => parseMeasurements([feet, pounds]))).toEqual([
      {
        value: 6,
        unit: 'ft',
        type: 'height',
        raw: feet,
        matches: [{ value: 6, unit: 'ft' }],
      },
      {
        value: 180,
        unit: 'lb',
        type: 'weight',
        raw: pounds,
        matches: [{ value: 180, unit: 'lb' }],
      },
    ]);
    expect(toColumnRows(lookup('999 kg', () => parseMeasurementsColumnar([pounds])))).toEqual([
      { value: 180, unit: UNIT_CODES.lb, type: TYPE_CODES.weight },
    ]);

    const lower = suffix ? runWithReentrantToLowerCase : runWithReentrantExec;
    const input = '5 feet' + suffix;
    expect(lower('999 kg', () => parseMeasurement(input))).toEqual({
      value: 5,
      unit: 'ft',
      type: 'height',
      raw: input,
      matches: [{ value: 5, unit: 'ft' }],
    });
  });

  it('preserves fast-path values and scan position when spied builtins re-enter the parser', () => {
    expect(
      runWithReentrantToLowerCase('1800000000000 kg', () => parseMeasurement('5 feet 11 inches'))
    ).toEqual({
      value: 71,
      unit: 'in',
      type: 'height',
      raw: '5 feet 11 inches',
      matches: [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    });
    expect(
      toColumnRows(
        runWithReentrantToLowerCase(' '.repeat(23) + '180 lbs', () =>
          parseMeasurementsColumnar(['5 feet 11 inches extra garbage'])
        )
      )
    ).toEqual([{ value: NaN, unit: UNIT_CODES.none, type: TYPE_CODES.none }]);
    expect(
      toColumnRows(
        runWithReentrantToLowerCase(' '.repeat(23) + '180 lbs', () =>
          parseMeasurementsColumnar(['5 feet 11 inches extra garbage'], { fuzzy: true })
        )
      )
    ).toEqual([{ value: NaN, unit: UNIT_CODES.none, type: TYPE_CODES.none }]);

    expect(runWithReentrantExec('8 kg', () => parseMeasurement('6 ft'))).toEqual({
      value: 6,
      unit: 'ft',
      type: 'height',
      raw: '6 ft',
      matches: [{ value: 6, unit: 'ft' }],
    });
    expect(
      runWithReentrantExec('8 kg', () => parseMeasurement('72 ', { defaultUnit: 'in' }))
    ).toEqual({
      value: 72,
      unit: 'in',
      type: 'height',
      raw: '72 ',
      matches: [{ value: 72, unit: 'in' }],
    });
    expect(
      toColumnRows(
        runWithReentrantExec('8 kg', () =>
          parseMeasurementsColumnar(['72 '], { defaultUnit: 'in' })
        )
      )
    ).toEqual([{ value: 72, unit: UNIT_CODES.in, type: TYPE_CODES.height }]);
  });

  it('keeps the default unit when a nested parse runs while reading a bare number', () => {
    const options = { defaultUnit: 'in' } as const;
    const raw = ' 72';
    expect(runWithReentrantExec('8 kilograms', () => parseMeasurement(raw, options), '72')).toEqual(
      {
        value: 72,
        unit: 'in',
        type: 'height',
        raw,
        matches: [{ value: 72, unit: 'in' }],
      }
    );
    const columns = runWithReentrantExec(
      '8 kilograms',
      () => parseMeasurementsColumnar([raw], options),
      '72'
    );
    expect(toColumnRows(columns)).toEqual([
      { value: 72, unit: UNIT_CODES.in, type: TYPE_CODES.height },
    ]);
  });
});
