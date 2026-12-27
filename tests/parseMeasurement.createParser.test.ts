import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  createMeasurementParser,
  parseMeasurement,
  type CreateMeasurementParserOptions,
  type MeasurementParser,
  type MeasurementType,
  type ParsedValue,
  type ParseOptions,
  type Unit,
} from '../src';
import { wordTable } from './wordTable';

interface ExpectedMeasurement {
  value: number;
  unit: Unit;
  type: MeasurementType;
}

interface CorpusEntry {
  id: string;
  input: string;
  options?: ParseOptions;
  expected: ExpectedMeasurement | null | Array<ExpectedMeasurement | null>;
}

const CORPUS_ENTRIES: CorpusEntry[] = readFileSync('tests/corpus/measurements.jsonl', 'utf8')
  .split('\n')
  .filter(Boolean)
  .map(line => JSON.parse(line) as CorpusEntry);

const RELATIVE_TOLERANCE = 1e-9;

function matchesExpected(actual: ParsedValue | null, expected: CorpusEntry['expected']): boolean {
  const allowed = Array.isArray(expected) ? expected : [expected];
  return allowed.some(target => {
    if (target === null) return actual === null;
    if (actual === null) return false;
    return (
      actual.unit === target.unit &&
      actual.type === target.type &&
      Math.abs(actual.value - target.value) <=
        RELATIVE_TOLERANCE * Math.max(1, Math.abs(target.value))
    );
  });
}

function corpusKey(options?: ParseOptions): string {
  return JSON.stringify(options ?? null, (_key, value: unknown) =>
    typeof value === 'number' && !Number.isFinite(value) ? String(value) : value
  );
}

describe('createMeasurementParser API and option validation', () => {
  it('returns complete rows when Array.map passes the index and array', () => {
    const parse = createMeasurementParser();
    expect(['bad', '175 cm', '5 ft 1 in'].map(parse)).toEqual([
      null,
      {
        raw: '175 cm',
        value: 175,
        unit: 'cm',
        type: 'height',
        matches: [{ value: 175, unit: 'cm' }],
      },
      {
        raw: '5 ft 1 in',
        value: 61,
        unit: 'in',
        type: 'height',
        matches: [
          { value: 5, unit: 'ft' },
          { value: 1, unit: 'in' },
        ],
      },
    ]);
  });

  it('preserves runtime arity of 1 for factory and created parsers', () => {
    const uncached: MeasurementParser = createMeasurementParser();
    const cached: MeasurementParser = createMeasurementParser({ cacheSize: 8 });
    expect(createMeasurementParser.length).toBe(1);
    expect(uncached.length).toBe(1);
    expect(cached.length).toBe(1);
  });

  it('matches the README createMeasurementParser usage example', () => {
    const parseWeight = createMeasurementParser({
      type: 'weight',
      normalizedUnit: 'kg',
      cacheSize: 256,
    });
    const expected: ParsedValue = {
      value: 81.6466266,
      unit: 'kg',
      type: 'weight',
      matches: [{ value: 180, unit: 'lb' }],
      raw: '180 lbs',
    };
    expect(parseWeight('180 lbs')).toEqual(expected);
    expect(parseWeight('180 lbs')).toEqual(expected);
  });

  it('creates equivalent default parsers for omitted, undefined, and empty options', () => {
    const omitted = createMeasurementParser();
    const explicitUndefined = createMeasurementParser(undefined);
    const empty = createMeasurementParser({});
    const exact = '5 ft' + ' '.repeat(996);
    const overlong = '5 ft' + ' '.repeat(997);
    const expected: ParsedValue = {
      value: 5,
      unit: 'ft',
      type: 'height',
      matches: [{ value: 5, unit: 'ft' }],
      raw: exact,
    };
    expect(omitted(exact)).toEqual(expected);
    expect(explicitUndefined(exact)).toEqual(expected);
    expect(empty(exact)).toEqual(expected);
    expect(omitted(overlong)).toBeNull();
    expect(explicitUndefined(overlong)).toBeNull();
    expect(empty(overlong)).toBeNull();
  });

  it.each([null, false, true, 0, 1, 'kg', [], (): void => undefined])(
    'rejects invalid options container %o',
    options => {
      expect(() =>
        createMeasurementParser(options as unknown as CreateMeasurementParserOptions)
      ).toThrow(new TypeError('options must be an object'));
    }
  );

  it.each([
    [{ maxLength: 0 }, Error, 'maxLength must be a number of at least 1'],
    [{ maxLength: -1 }, Error, 'maxLength must be a number of at least 1'],
    [{ maxLength: NaN }, Error, 'maxLength must be a number of at least 1'],
    [{ maxLength: '10' }, Error, 'maxLength must be a number of at least 1'],
    [{ type: 'length' }, TypeError, 'type must be height or weight'],
    [{ normalizedUnit: 'st' }, TypeError, 'normalizedUnit must be ft, in, cm, m, lb or kg'],
    [{ defaultUnit: null }, TypeError, 'defaultUnit must be ft, in, cm, m, lb or kg'],
    [{ defaultUnit: '' }, TypeError, 'defaultUnit must be ft, in, cm, m, lb or kg'],
    [{ fuzzy: 1 }, TypeError, 'fuzzy must be true or false'],
    [{ allowUnqualified: false }, Error, 'allowUnqualified was removed; use defaultUnit'],
    [{ inferUnit: false }, Error, 'inferUnit was removed; use defaultUnit'],
    [{ fuzziness: 0 }, Error, 'fuzziness was removed; use fuzzy: true or remove it'],
    [{ type: 'height', normalizedUnit: 'kg' }, Error, 'normalizedUnit kg is not a height unit'],
    [
      { type: 'weight', defaultUnit: 'cm' },
      Error,
      'defaultUnit must match the requested measurement type',
    ],
    [
      { normalizedUnit: 'kg', defaultUnit: 'cm' },
      Error,
      'defaultUnit must match the requested measurement type',
    ],
  ] as const)(
    'rejects invalid ParseOptions %o at creation time',
    (options, errorClass, message) => {
      let caught: unknown;
      try {
        createMeasurementParser(options as unknown as CreateMeasurementParserOptions);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(errorClass);
      expect((caught as Error).constructor).toBe(errorClass);
      expect((caught as Error).message).toBe(message);
    }
  );

  it.each([
    -1,
    -100,
    0.5,
    1.5,
    NaN,
    Infinity,
    -Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    0n,
    1n,
    '10',
    null,
    true,
    false,
    {},
    [],
    Symbol('private cacheSize'),
  ])('rejects invalid cacheSize %o without repeating its value', cacheSize => {
    const options = { cacheSize } as unknown as CreateMeasurementParserOptions;
    let caught: unknown;
    try {
      createMeasurementParser(options);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).constructor).toBe(Error);
    expect((caught as Error).message).toBe('cacheSize must be a non-negative safe integer');
  });

  it.each([
    0,
    -0,
    -1,
    0.5,
    1.5,
    NaN,
    Infinity,
    -Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    0n,
    1n,
    '64',
    null,
    true,
    false,
    {},
    [],
    Symbol('private maxCachedInputLength'),
  ])(
    'rejects invalid maxCachedInputLength %o without repeating its value',
    maxCachedInputLength => {
      const options = { maxCachedInputLength } as unknown as CreateMeasurementParserOptions;
      let caught: unknown;
      try {
        createMeasurementParser(options);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(Error);
      expect((caught as Error).constructor).toBe(Error);
      expect((caught as Error).message).toBe(
        'maxCachedInputLength must be a positive safe integer'
      );
    }
  );

  it('accepts boundary values for cacheSize and maxCachedInputLength', () => {
    const zero = createMeasurementParser({ cacheSize: 0 });
    const negZero = createMeasurementParser({ cacheSize: -0 });
    const maxSafe = createMeasurementParser({
      cacheSize: Number.MAX_SAFE_INTEGER,
      maxCachedInputLength: Number.MAX_SAFE_INTEGER,
    });
    const minCached = createMeasurementParser({ cacheSize: 1, maxCachedInputLength: 1 });
    expect(zero('6 ft')).toMatchObject({ value: 6, unit: 'ft', type: 'height' });
    expect(negZero('6 ft')).toMatchObject({ value: 6, unit: 'ft', type: 'height' });
    expect(maxSafe('6 ft')).toMatchObject({ value: 6, unit: 'ft', type: 'height' });
    expect(minCached('6 ft')).toMatchObject({ value: 6, unit: 'ft', type: 'height' });
  });

  it('validates maxCachedInputLength even when cacheSize is omitted or 0', () => {
    expect(() => createMeasurementParser({ maxCachedInputLength: 0 })).toThrow(
      'maxCachedInputLength must be a positive safe integer'
    );
    expect(() => createMeasurementParser({ cacheSize: 0, maxCachedInputLength: -5 })).toThrow(
      'maxCachedInputLength must be a positive safe integer'
    );
  });

  it('supports runtime null/empty sentinels for type and normalizedUnit and null-prototype options', () => {
    const sentinel = createMeasurementParser({
      type: null,
      normalizedUnit: '',
      defaultUnit: 'kg',
      cacheSize: 4,
    } as unknown as CreateMeasurementParserOptions);
    expect(sentinel('80')).toEqual({
      value: 80,
      unit: 'kg',
      type: 'weight',
      matches: [{ value: 80, unit: 'kg' }],
      raw: '80',
    });

    const nullProto = Object.assign(Object.create(null) as Record<string, unknown>, {
      type: 'height',
      normalizedUnit: 'cm',
      cacheSize: 4,
      maxCachedInputLength: 32,
    }) as CreateMeasurementParserOptions;
    const parser = createMeasurementParser(nullProto);
    expect(parser('5\' 11"')).toEqual({
      value: 180.34,
      unit: 'cm',
      type: 'height',
      matches: [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
      raw: '5\' 11"',
    });
  });

  it('reads each option property once in validation order and stops on the first error', () => {
    const accessed: string[] = [];
    const tracked: CreateMeasurementParserOptions = {
      get maxLength(): number {
        accessed.push('maxLength');
        return 1000;
      },
      get type(): 'weight' {
        accessed.push('type');
        return 'weight';
      },
      get normalizedUnit(): 'kg' {
        accessed.push('normalizedUnit');
        return 'kg';
      },
      get defaultUnit(): 'lb' {
        accessed.push('defaultUnit');
        return 'lb';
      },
      get fuzzy(): boolean {
        accessed.push('fuzzy');
        return false;
      },
      get cacheSize(): number {
        accessed.push('cacheSize');
        return 4;
      },
      get maxCachedInputLength(): number {
        accessed.push('maxCachedInputLength');
        return 32;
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
    const parser = createMeasurementParser(tracked);
    expect(accessed).toEqual([
      'maxLength',
      'type',
      'normalizedUnit',
      'defaultUnit',
      'fuzzy',
      'allowUnqualified',
      'inferUnit',
      'fuzziness',
      'cacheSize',
      'maxCachedInputLength',
    ]);
    const callsAfterCreate = accessed.length;
    expect(parser('180')?.value).toBeCloseTo(81.6466266, 6);
    expect(parser('180')?.value).toBeCloseTo(81.6466266, 6);
    expect(accessed).toHaveLength(callsAfterCreate);

    const conflictOrder: string[] = [];
    const conflicting: CreateMeasurementParserOptions = {
      get type(): 'height' {
        conflictOrder.push('type');
        return 'height';
      },
      get normalizedUnit(): 'kg' {
        conflictOrder.push('normalizedUnit');
        return 'kg';
      },
      get cacheSize(): number {
        conflictOrder.push('cacheSize');
        return -1;
      },
    };
    expect(() => createMeasurementParser(conflicting)).toThrow(
      'normalizedUnit kg is not a height unit'
    );
    expect(conflictOrder).toEqual(['type', 'normalizedUnit']);

    const cacheOrder: string[] = [];
    const badCacheSize: CreateMeasurementParserOptions = {
      get cacheSize(): number {
        cacheOrder.push('cacheSize');
        return -1;
      },
      get maxCachedInputLength(): number {
        cacheOrder.push('maxCachedInputLength');
        return 0;
      },
    };
    expect(() => createMeasurementParser(badCacheSize)).toThrow(/cacheSize/);
    expect(cacheOrder).toEqual(['cacheSize']);
  });

  it('ignores mutations to the options object after parser creation', () => {
    const mutableUncached: CreateMeasurementParserOptions = {
      type: 'height',
      normalizedUnit: 'cm',
      defaultUnit: 'in',
      fuzzy: false,
      maxLength: 100,
      cacheSize: 0,
      maxCachedInputLength: 64,
    };
    const uncached = createMeasurementParser(mutableUncached);
    mutableUncached.type = 'weight';
    mutableUncached.normalizedUnit = 'kg';
    mutableUncached.defaultUnit = 'lb';
    mutableUncached.fuzzy = true;
    mutableUncached.maxLength = 1;
    mutableUncached.cacheSize = 100;
    mutableUncached.maxCachedInputLength = 1;

    const mutableCached: CreateMeasurementParserOptions = {
      cacheSize: 4,
      maxCachedInputLength: 16,
    };
    const cached = createMeasurementParser(mutableCached);
    mutableCached.cacheSize = 0;
    mutableCached.maxCachedInputLength = 1;

    const setSpy = vi.spyOn(Map.prototype, 'set');
    let uncachedSets: number;
    let cachedSets: number;
    let res72: ParsedValue | null;
    let resTypo: ParsedValue | null;
    try {
      res72 = uncached('72');
      uncached('72');
      resTypo = uncached('5 foots');
      uncachedSets = setSpy.mock.calls.length;
      setSpy.mockClear();
      cached('about 5 ft 11 in');
      cached('about 5 ft 11 in');
      cachedSets = setSpy.mock.calls.length;
    } finally {
      setSpy.mockRestore();
    }

    expect(res72).toEqual({
      value: 182.88,
      unit: 'cm',
      type: 'height',
      matches: [{ value: 72, unit: 'in' }],
      raw: '72',
    });
    expect(resTypo).toBeNull();
    expect(uncachedSets).toBe(0);
    expect(cachedSets).toBe(1);
  });
});

describe('createMeasurementParser uncached behavior', () => {
  it.each<{ input: unknown }>([
    { input: ['6 ft'] },
    { input: 72 },
    { input: {} },
    { input: null },
    { input: undefined },
    { input: true },
    { input: Symbol('6 ft') },
    { input: 72n },
    { input: Object('6 ft') as unknown },
  ])('returns null for non-string input $input', ({ input }) => {
    const parser = createMeasurementParser({ type: 'height', normalizedUnit: 'cm' });
    expect(parser(input as string)).toBeNull();
  });

  it('does not read properties of a non-string input on an uncached parser', () => {
    const parser = createMeasurementParser({ type: 'height', normalizedUnit: 'cm' });
    const throwingInput: unknown = {
      get length(): never {
        throw new Error('length was read');
      },
      get trim(): never {
        throw new Error('trim was read');
      },
    };
    expect(parser(throwingInput as string)).toBeNull();
  });

  it('does not cache when cacheSize is omitted or 0', () => {
    const omitted = createMeasurementParser();
    const zero = createMeasurementParser({ cacheSize: 0 });
    const setSpy = vi.spyOn(Map.prototype, 'set');
    const getSpy = vi.spyOn(Map.prototype, 'get');
    let setCalls: number;
    let getCalls: number;
    let r1: ParsedValue | null;
    let r2: ParsedValue | null;
    try {
      r1 = omitted('6 ft');
      omitted('6 ft');
      r2 = zero('6 ft');
      zero('6 ft');
      setCalls = setSpy.mock.calls.length;
      getCalls = getSpy.mock.contexts.filter(map => map !== wordTable).length;
    } finally {
      setSpy.mockRestore();
      getSpy.mockRestore();
    }
    expect(r1).toMatchObject({ value: 6, unit: 'ft' });
    expect(r2).toMatchObject({ value: 6, unit: 'ft' });
    expect(setCalls).toBe(0);
    expect(getCalls).toBe(0);
  });

  it('applies all pre-validated options cleanly', () => {
    const heightParser = createMeasurementParser({
      type: 'height',
      normalizedUnit: 'cm',
      defaultUnit: 'in',
      fuzzy: true,
      maxLength: 30,
    });
    expect(heightParser('5-11')).toEqual({
      value: 180.34,
      unit: 'cm',
      type: 'height',
      matches: [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
      raw: '5-11',
    });
    expect(heightParser('5 foots 10 inc')?.value).toBeCloseTo(177.8, 10);
    expect(heightParser('72')?.value).toBeCloseTo(182.88, 10);
    expect(heightParser('5\'11", 180 lbs')?.value).toBeCloseTo(180.34, 10);
    expect(heightParser('180 lbs')).toBeNull();
    expect(heightParser('6 ft' + ' '.repeat(27))).toBeNull();
  });
});

describe('createMeasurementParser bounded clone-safe cache', () => {
  it('serves repeated valid and null inputs from cache without re-parsing', () => {
    const parser = createMeasurementParser({ cacheSize: 8 });
    const getSpy = vi.spyOn(Map.prototype, 'get');
    const setSpy = vi.spyOn(Map.prototype, 'set');
    let hitGetDelta: number;
    let setCalls: number;
    let r1: ParsedValue | null;
    let r2: ParsedValue | null;
    let n1: ParsedValue | null;
    let n2: ParsedValue | null;
    try {
      r1 = parser('about 5 ft 11 in');
      const getsBeforeHit = getSpy.mock.calls.length;
      r2 = parser('about 5 ft 11 in');
      hitGetDelta = getSpy.mock.calls.length - getsBeforeHit;
      n1 = parser('not a measurement');
      n2 = parser('not a measurement');
      setCalls = setSpy.mock.calls.length;
    } finally {
      getSpy.mockRestore();
      setSpy.mockRestore();
    }
    expect(r1).toEqual({
      value: 71,
      unit: 'in',
      type: 'height',
      matches: [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
      raw: 'about 5 ft 11 in',
    });
    expect(r2).toEqual(r1);
    expect(n1).toBeNull();
    expect(n2).toBeNull();
    expect(hitGetDelta).toBe(1);
    expect(setCalls).toBe(2);
  });

  it('returns fresh deep-isolated clones on miss and hit for scalar results', () => {
    const parser = createMeasurementParser({ cacheSize: 8 });
    const first = parser('180 lbs');
    expect(first).toEqual({
      value: 180,
      unit: 'lb',
      type: 'weight',
      matches: [{ value: 180, unit: 'lb' }],
      raw: '180 lbs',
    });
    first!.value = 999;
    first!.unit = 'kg';
    first!.type = 'height';
    first!.raw = 'corrupted';
    first!.matches[0].value = 999;
    first!.matches[0].unit = 'kg';
    first!.matches.push({ value: 1, unit: 'm' });

    const second = parser('180 lbs');
    expect(second).toEqual({
      value: 180,
      unit: 'lb',
      type: 'weight',
      matches: [{ value: 180, unit: 'lb' }],
      raw: '180 lbs',
    });
    expect(second).not.toBe(first);
    expect(second!.matches).not.toBe(first!.matches);
    expect(second!.matches[0]).not.toBe(first!.matches[0]);

    second!.value = 123;
    second!.unit = 'cm';
    second!.type = 'height';
    second!.raw = 'changed again';
    second!.matches[0].value = 123;
    second!.matches[0].unit = 'cm';
    second!.matches.pop();

    const third = parser('180 lbs');
    expect(third).toEqual({
      value: 180,
      unit: 'lb',
      type: 'weight',
      matches: [{ value: 180, unit: 'lb' }],
      raw: '180 lbs',
    });
    expect(third).not.toBe(second);
    expect(third!.matches).not.toBe(second!.matches);
    expect(third!.matches[0]).not.toBe(second!.matches[0]);
  });

  it('returns fresh deep-isolated clones on miss and hit for compound results', () => {
    const parser = createMeasurementParser({ normalizedUnit: 'cm', cacheSize: 8 });
    const first = parser('5\' 11"');
    expect(first).toEqual({
      value: 180.34,
      unit: 'cm',
      type: 'height',
      matches: [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
      raw: '5\' 11"',
    });
    first!.value = 0;
    first!.unit = 'm';
    first!.type = 'weight';
    first!.raw = 'mutated';
    first!.matches[0].value = 99;
    first!.matches[0].unit = 'm';
    first!.matches[1].value = 88;
    first!.matches[1].unit = 'cm';
    first!.matches.push({ value: 7, unit: 'kg' });

    const second = parser('5\' 11"');
    expect(second).toEqual({
      value: 180.34,
      unit: 'cm',
      type: 'height',
      matches: [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
      raw: '5\' 11"',
    });
    expect(second).not.toBe(first);
    expect(second!.matches).not.toBe(first!.matches);
    expect(second!.matches[0]).not.toBe(first!.matches[0]);
    expect(second!.matches[1]).not.toBe(first!.matches[1]);

    second!.matches[1].value = 42;
    second!.matches[1].unit = 'ft';

    const third = parser('5\' 11"');
    expect(third).toEqual({
      value: 180.34,
      unit: 'cm',
      type: 'height',
      matches: [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
      raw: '5\' 11"',
    });
  });

  it('enforces oldest-first FIFO eviction for cacheSize 1 and cacheSize 2', () => {
    const single = createMeasurementParser({ cacheSize: 1 });
    const setSpy1 = vi.spyOn(Map.prototype, 'set');
    const delSpy1 = vi.spyOn(Map.prototype, 'delete');
    let singleSets: number[];
    let singleDeleted: unknown[];
    try {
      single('5 ft');
      single('5 ft');
      const afterHit = setSpy1.mock.calls.length;
      single('6 ft');
      const afterEvict = setSpy1.mock.calls.length;
      single('5 ft');
      const afterReinsert = setSpy1.mock.calls.length;
      singleSets = [afterHit, afterEvict, afterReinsert];
      singleDeleted = delSpy1.mock.calls.map(([key]): unknown => key);
    } finally {
      setSpy1.mockRestore();
      delSpy1.mockRestore();
    }
    expect(singleSets).toEqual([1, 2, 3]);
    expect(singleDeleted).toEqual(['5 ft', '6 ft']);

    const pair = createMeasurementParser({ cacheSize: 2 });
    const setSpy2 = vi.spyOn(Map.prototype, 'set');
    const delSpy2 = vi.spyOn(Map.prototype, 'delete');
    let pairSets: number[];
    let pairDeleted: unknown[];
    try {
      pair('5 ft');
      pair('6 ft');
      pair('5 ft');
      const afterHitA = setSpy2.mock.calls.length;
      pair('7 ft');
      const afterInsertC = setSpy2.mock.calls.length;
      pair('6 ft');
      pair('7 ft');
      const afterHitBAndC = setSpy2.mock.calls.length;
      pair('5 ft');
      const afterReinsertA = setSpy2.mock.calls.length;
      pairSets = [afterHitA, afterInsertC, afterHitBAndC, afterReinsertA];
      pairDeleted = delSpy2.mock.calls.map(([key]): unknown => key);
    } finally {
      setSpy2.mockRestore();
      delSpy2.mockRestore();
    }
    expect(pairSets).toEqual([2, 3, 3, 4]);
    expect(pairDeleted).toEqual(['5 ft', '6 ft']);
  });

  it('evicts the empty string cleanly when it is the oldest cached entry', () => {
    const parser = createMeasurementParser({ cacheSize: 1 });
    const deleteSpy = vi.spyOn(Map.prototype, 'delete');
    const setSpy = vi.spyOn(Map.prototype, 'set');
    let deletedKeys: unknown[];
    let setCalls: number;
    try {
      expect(parser('')).toBeNull();
      expect(parser('')).toBeNull();
      expect(parser('6 ft')).toMatchObject({ value: 6, unit: 'ft' });
      expect(parser('6 ft')).toMatchObject({ value: 6, unit: 'ft' });
      deletedKeys = deleteSpy.mock.calls.map(([key]): unknown => key);
      setCalls = setSpy.mock.calls.length;
    } finally {
      deleteSpy.mockRestore();
      setSpy.mockRestore();
    }
    expect(deletedKeys).toEqual(['']);
    expect(setCalls).toBe(2);
  });

  it('preserves exact UTF-16 code units for sliced inputs, lone surrogates, and emoji', () => {
    const parser = createMeasurementParser({ cacheSize: 8 });
    const sliced = ('5\' 11"            ' + 'x'.repeat(1024)).slice(0, 18);
    expect(parser(sliced)).toEqual({
      value: 71,
      unit: 'in',
      type: 'height',
      matches: [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
      raw: sliced,
    });
    expect(parser(sliced)).toEqual({
      value: 71,
      unit: 'in',
      type: 'height',
      matches: [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
      raw: sliced,
    });
    expect(parser('\ud800')).toBeNull();
    expect(parser('\ud800')).toBeNull();
    expect(parser('\udfff')).toBeNull();
    expect(parser('📏 180 cm')).toBeNull();
  });

  it('caches up to default maxCachedInputLength of 64 and bypasses 65-char inputs', () => {
    const parser = createMeasurementParser({ cacheSize: 1 });
    const exact64 = 'about 5 ft 11 in' + ' '.repeat(48);
    const over65 = 'about 5 ft 11 in' + ' '.repeat(49);
    expect(exact64.length).toBe(64);
    expect(over65.length).toBe(65);

    const setSpy = vi.spyOn(Map.prototype, 'set');
    const delSpy = vi.spyOn(Map.prototype, 'delete');
    let sets: number[];
    let deletes: number;
    let r64: ParsedValue | null;
    let r65: ParsedValue | null;
    try {
      r64 = parser(exact64);
      parser(exact64);
      const after64Hit = setSpy.mock.calls.length;
      r65 = parser(over65);
      parser(over65);
      const after65Bypass = setSpy.mock.calls.length;
      parser(exact64);
      const after64StillCached = setSpy.mock.calls.length;
      sets = [after64Hit, after65Bypass, after64StillCached];
      deletes = delSpy.mock.calls.length;
    } finally {
      setSpy.mockRestore();
      delSpy.mockRestore();
    }
    expect(r64).toMatchObject({ value: 71, unit: 'in', raw: exact64 });
    expect(r65).toMatchObject({ value: 71, unit: 'in', raw: over65 });
    expect(sets).toEqual([1, 1, 1]);
    expect(deletes).toBe(0);
  });

  it('respects custom maxCachedInputLength and maxLength boundaries without polluting cache', () => {
    const customCap = createMeasurementParser({ cacheSize: 1, maxCachedInputLength: 16 });
    const exact16 = 'about 5 ft 11 in';
    const over17 = 'about 5 ft 11 in ';
    expect(exact16.length).toBe(16);
    expect(over17.length).toBe(17);

    const setSpy = vi.spyOn(Map.prototype, 'set');
    let capSets: number[];
    let overResult: ParsedValue | null;
    try {
      customCap(exact16);
      customCap(exact16);
      const hit16 = setSpy.mock.calls.length;
      overResult = customCap(over17);
      customCap(over17);
      const bypass17 = setSpy.mock.calls.length;
      customCap(exact16);
      const stillCached = setSpy.mock.calls.length;
      capSets = [hit16, bypass17, stillCached];
    } finally {
      setSpy.mockRestore();
    }
    expect(overResult).toMatchObject({ value: 71, unit: 'in', raw: over17 });
    expect(capSets).toEqual([1, 1, 1]);

    const shortMax = createMeasurementParser({
      cacheSize: 1,
      maxLength: 16,
      maxCachedInputLength: 64,
    });
    const setSpy2 = vi.spyOn(Map.prototype, 'set');
    let shortSets: number;
    let overMaxResult: ParsedValue | null;
    try {
      shortMax(exact16);
      overMaxResult = shortMax(over17);
      shortMax(exact16);
      shortSets = setSpy2.mock.calls.length;
    } finally {
      setSpy2.mockRestore();
    }
    expect(overMaxResult).toBeNull();
    expect(shortSets).toBe(1);

    const fractionalMax = createMeasurementParser({
      cacheSize: 1,
      maxLength: 4.5,
      maxCachedInputLength: 64,
    });
    const setSpy3 = vi.spyOn(Map.prototype, 'set');
    let fracSets: number;
    let ok4: ParsedValue | null;
    let rej5: ParsedValue | null;
    try {
      ok4 = fractionalMax('6 ft');
      rej5 = fractionalMax('6 ft ');
      fractionalMax('6 ft');
      fracSets = setSpy3.mock.calls.length;
    } finally {
      setSpy3.mockRestore();
    }
    expect(ok4).toMatchObject({ value: 6, unit: 'ft' });
    expect(rej5).toBeNull();
    expect(fracSets).toBe(1);

    const infiniteMax = createMeasurementParser({
      cacheSize: 1,
      maxLength: Infinity,
      maxCachedInputLength: 64,
    });
    const huge = '6 ft' + ' '.repeat(1000);
    expect(infiniteMax(huge)).toMatchObject({ value: 6, unit: 'ft', raw: huge });
  });

  it('ignores non-string inputs without reading properties or polluting the cache', () => {
    const parser = createMeasurementParser({ cacheSize: 1 });
    const throwingInput: unknown = {
      get length(): never {
        throw new Error('length was read');
      },
    };
    const boxed: unknown = Object('6 ft');
    const setSpy = vi.spyOn(Map.prototype, 'set');
    const getSpy = vi.spyOn(Map.prototype, 'get');
    let setCalls: number;
    let getCalls: number;
    let cachedResult: ParsedValue | null;
    let badResults: (ParsedValue | null)[];
    try {
      cachedResult = parser('6 ft');
      badResults = [
        parser(null as unknown as string),
        parser(undefined as unknown as string),
        parser(72 as unknown as string),
        parser({ length: 1 } as unknown as string),
        parser(['6 ft'] as unknown as string),
        parser(boxed as string),
        parser(throwingInput as string),
      ];
      parser('6 ft');
      setCalls = setSpy.mock.calls.length;
      getCalls = getSpy.mock.contexts.filter(map => map !== wordTable).length;
    } finally {
      setSpy.mockRestore();
      getSpy.mockRestore();
    }
    expect(cachedResult).toMatchObject({ value: 6, unit: 'ft' });
    expect(badResults).toEqual([null, null, null, null, null, null, null]);
    expect(setCalls).toBe(1);
    expect(getCalls).toBe(2);
  });

  it('handles Object.prototype property names safely in cache', () => {
    const parser = createMeasurementParser({ cacheSize: 10 });
    expect(parser('__proto__')).toBeNull();
    expect(parser('__proto__')).toBeNull();
    expect(parser('constructor')).toBeNull();
    expect(parser('toString')).toBeNull();
    expect(parser('hasOwnProperty')).toBeNull();
    expect(parser('valueOf')).toBeNull();
    expect(parser('180 lbs')).toMatchObject({ value: 180, unit: 'lb' });
  });

  it('isolates caches across distinct parser instances and during re-entrant calls', () => {
    const toKg = createMeasurementParser({ normalizedUnit: 'kg', cacheSize: 4 });
    const toLb = createMeasurementParser({ normalizedUnit: 'lb', cacheSize: 4 });
    const fuzzyOn = createMeasurementParser({ fuzzy: true, cacheSize: 4 });
    const fuzzyOff = createMeasurementParser({ fuzzy: false, cacheSize: 4 });

    expect(toKg('180 lbs')?.unit).toBe('kg');
    expect(toKg('180 lbs')?.value).toBeCloseTo(81.6466266, 6);
    expect(toLb('180 lbs')).toMatchObject({ value: 180, unit: 'lb' });
    expect(fuzzyOn('150 ponds')).toMatchObject({ value: 150, unit: 'lb' });
    expect(fuzzyOff('150 ponds')).toBeNull();

    const cachedA = createMeasurementParser({ cacheSize: 1 });
    const cachedB = createMeasurementParser({ cacheSize: 1 });
    const setSpy = vi.spyOn(Map.prototype, 'set');
    const delSpy = vi.spyOn(Map.prototype, 'delete');
    let crossSets: number;
    let crossDeletes: number;
    try {
      expect(cachedA('6 ft')).toMatchObject({ value: 6, unit: 'ft' });
      expect(cachedB('7 ft')).toMatchObject({ value: 7, unit: 'ft' });
      expect(cachedA('6 ft')).toMatchObject({ value: 6, unit: 'ft' });
      crossSets = setSpy.mock.calls.length;
      crossDeletes = delSpy.mock.calls.length;
    } finally {
      setSpy.mockRestore();
      delSpy.mockRestore();
    }
    expect(crossSets).toBe(2);
    expect(crossDeletes).toBe(0);

    const original = wordTable.get.bind(wordTable);
    const nested: (ParsedValue | null)[] = [];
    const reentrant = createMeasurementParser({ normalizedUnit: 'cm', cacheSize: 1 });
    const spy = vi.spyOn(wordTable, 'get').mockImplementationOnce(word => {
      nested.push(reentrant('about 6 ft 2 in'));
      nested.push(parseMeasurement('180 lbs', { normalizedUnit: 'kg' }));
      return original(word);
    });
    try {
      const outer = reentrant('about 5 ft 11 in');
      expect(outer).toMatchObject({
        unit: 'cm',
        type: 'height',
        raw: 'about 5 ft 11 in',
        matches: [
          { value: 5, unit: 'ft' },
          { value: 11, unit: 'in' },
        ],
      });
      expect(outer?.value).toBeCloseTo(180.34, 10);
      expect(nested).toHaveLength(2);
      expect(nested[0]?.value).toBeCloseTo(187.96, 10);
      expect(nested[1]?.value).toBeCloseTo(81.6466266, 6);
      expect(reentrant('about 5 ft 11 in')?.value).toBeCloseTo(180.34, 10);
    } finally {
      spy.mockRestore();
    }
  });

  it('does not evict an unrelated entry on same-key re-entrancy', () => {
    const parser = createMeasurementParser({ cacheSize: 2 });
    const original = wordTable.get.bind(wordTable);
    const getSpy = vi.spyOn(wordTable, 'get');
    const delSpy = vi.spyOn(Map.prototype, 'delete');
    const setSpy = vi.spyOn(Map.prototype, 'set');
    let deletes: number;
    let setsAfterWarmA: number;
    let outer: ParsedValue | null;
    let nested: ParsedValue | null = null;
    try {
      expect(parser('5 ft')).toMatchObject({ value: 5, unit: 'ft' });
      getSpy.mockImplementationOnce(word => {
        nested = parser('about 5 ft 2 in');
        return original(word);
      });
      outer = parser('about 5 ft 2 in');
      expect(parser('5 ft')).toMatchObject({ value: 5, unit: 'ft' });
      deletes = delSpy.mock.calls.length;
      setsAfterWarmA = setSpy.mock.calls.length;
    } finally {
      getSpy.mockRestore();
      delSpy.mockRestore();
      setSpy.mockRestore();
    }
    expect(outer).toMatchObject({ value: 62, unit: 'in' });
    expect(nested).toMatchObject({ value: 62, unit: 'in' });
    expect(deletes).toBe(0);
    expect(setsAfterWarmA).toBe(3);
  });
});

describe('createMeasurementParser corpus specification and parity', () => {
  it('agrees with corpus expected outcomes and matches parseMeasurement on all entries', () => {
    expect.hasAssertions();
    const uncachedParsers = new Map<string, MeasurementParser>();
    const cachedParsers = new Map<string, MeasurementParser>();
    for (const { input, options, expected } of CORPUS_ENTRIES) {
      const key = corpusKey(options);
      const uncached = uncachedParsers.get(key) ?? createMeasurementParser(options);
      uncachedParsers.set(key, uncached);
      const cached =
        cachedParsers.get(key) ?? createMeasurementParser({ ...options, cacheSize: 64 });
      cachedParsers.set(key, cached);

      const uncachedResult = uncached(input);
      const firstCachedResult = cached(input);
      const secondCachedResult = cached(input);
      const directResult = parseMeasurement(input, options);

      expect(matchesExpected(uncachedResult, expected)).toBe(true);
      expect(matchesExpected(firstCachedResult, expected)).toBe(true);
      expect(matchesExpected(secondCachedResult, expected)).toBe(true);
      expect(uncachedResult).toEqual(directResult);
      expect(firstCachedResult).toEqual(directResult);
      expect(secondCachedResult).toEqual(directResult);
    }
  });
});
