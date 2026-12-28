import { describe, expect, it, vi } from 'vitest';
import {
  createMeasurementParser,
  parseMeasurement,
  parseMeasurements,
  parseMeasurementsColumnar,
  TYPE_CODES,
  UNIT_CODES,
  type ParsedValue,
  type ParseOptions,
} from '../src';
import { wordTable } from './wordTable';

type Result = ParsedValue | null;
let readsBeforeError = Infinity;

function parseWithNestedCall(
  raw: string,
  options: ParseOptions | undefined,
  nested: () => Result,
  read: number
): [Result, Result[]] {
  const nestedResults: Result[] = [];
  let reads = 0;
  let inNested = false;
  const spy = vi.spyOn(wordTable, 'get').mockImplementation(word => {
    const known = Map.prototype.get.call(wordTable, word) as ReturnType<typeof wordTable.get>;
    return (
      known &&
      new Proxy(known, {
        get(target, key): unknown {
          if (inNested) {
            if (--readsBeforeError < 0) throw new Error('boom');
          } else if (++reads === read) {
            inNested = true;
            nestedResults.push(nested());
            inNested = false;
          }
          return Reflect.get(target, key);
        },
      })
    );
  });
  try {
    return [parseMeasurement(raw, options), nestedResults];
  } finally {
    spy.mockRestore();
  }
}

function expectSameWithNestedCalls(
  raw: string,
  options: ParseOptions | undefined,
  nested: () => Result,
  expected: Result,
  expectedNested: Result
): void {
  let read = 0;
  for (let calls = 1; calls; ) {
    const [result, nestedResults] = parseWithNestedCall(raw, options, nested, ++read);
    expect(result).toEqual(expected);
    calls = nestedResults.length;
    if (calls) expect(nestedResults).toEqual([expectedNested]);
  }
  expect(read).toBeGreaterThan(10);
}

describe('call isolation across hoisted parser state', () => {
  it('preserves runtime arity of 1 for parseMeasurement', () => {
    expect(parseMeasurement.length).toBe(1);
  });

  it('does not leak fuzzy matching into a following call without options', () => {
    expect(parseMeasurement('5 foots 10 inc', { fuzzy: true })).toMatchObject({
      value: 70,
      unit: 'in',
      type: 'height',
    });
    expect(parseMeasurement('5 foots 10 inc')).toBeNull();
    expect(parseMeasurement('5 foots 10 inc', undefined)).toBeNull();
    expect(parseMeasurement('5 foots 10 inc', {})).toBeNull();
  });

  it('does not leak normalizedUnit or type into a following call without options', () => {
    expect(parseMeasurement('180 lbs', { type: 'weight', normalizedUnit: 'kg' })).toMatchObject({
      unit: 'kg',
      type: 'weight',
    });
    expect(parseMeasurement('180 lbs')).toEqual({
      value: 180,
      unit: 'lb',
      type: 'weight',
      raw: '180 lbs',
      matches: [{ value: 180, unit: 'lb' }],
    });
    expect(parseMeasurement('5\' 11"')).toEqual({
      value: 71,
      unit: 'in',
      type: 'height',
      raw: '5\' 11"',
      matches: [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    });
    const heightNormalized = parseMeasurement('5 ft', { normalizedUnit: 'cm' });
    expect(heightNormalized).toMatchObject({ unit: 'cm', type: 'height' });
    expect(heightNormalized?.value).toBeCloseTo(152.4, 10);
    expect(parseMeasurement('5 ft, 180 lbs', { type: 'height' })).toEqual({
      value: 5,
      unit: 'ft',
      type: 'height',
      raw: '5 ft, 180 lbs',
      matches: [{ value: 5, unit: 'ft' }],
    });
  });

  it.each([
    ['80', 80],
    [' 80', 80],
    ['72,5', 72.5],
    [' 72,5', 72.5],
  ] as const)('does not leak the value of %j into a following defaultUnit call', (raw, value) => {
    const options = { defaultUnit: 'kg' } as const;
    expect(parseMeasurement(raw)).toBeNull();
    expect(parseMeasurement('hello', options)).toBeNull();
    expect(parseMeasurement(raw, options)).toMatchObject({
      value,
      unit: 'kg',
      type: 'weight',
      raw,
    });
    expect(parseMeasurement('hello', options)).toBeNull();
  });

  it('recovers cleanly after invalid options throw', () => {
    expect(() => parseMeasurement('180 lbs', { type: 'other' } as unknown as ParseOptions)).toThrow(
      TypeError
    );
    expect(() =>
      parseMeasurement('180 lbs', { allowUnqualified: true } as unknown as ParseOptions)
    ).toThrow(Error);
    expect(() => parseMeasurement('180 lbs', null as unknown as ParseOptions)).toThrow(TypeError);
    expect(parseMeasurement('180 lbs')).toEqual({
      value: 180,
      unit: 'lb',
      type: 'weight',
      raw: '180 lbs',
      matches: [{ value: 180, unit: 'lb' }],
    });
  });

  it('keeps state isolated when a late options getter throws or calls parseMeasurement', () => {
    expect.assertions(7);
    const throwingOptions = {
      type: 'weight' as const,
      normalizedUnit: 'kg' as const,
      defaultUnit: 'lb' as const,
      fuzzy: true,
      get allowUnqualified(): never {
        throw new Error('getter failed');
      },
    } as unknown as ParseOptions;
    expect(() => parseMeasurement('180 lbs', throwingOptions)).toThrow('getter failed');
    expect(parseMeasurement('5 foots 10 inc')).toBeNull();
    expect(parseMeasurement('180 lbs')).toMatchObject({ value: 180, unit: 'lb' });

    const reentrantOptions = {
      type: 'weight' as const,
      normalizedUnit: 'kg' as const,
      defaultUnit: 'lb' as const,
      fuzzy: false,
      get fuzziness(): undefined {
        expect(parseMeasurement('5 foots 10 inc', { fuzzy: true })).toMatchObject({
          value: 70,
          unit: 'in',
        });
        return undefined;
      },
    } as unknown as ParseOptions;
    const result = parseMeasurement('6 ft, 180 lbs', reentrantOptions);
    expect(result).toMatchObject({ unit: 'kg', type: 'weight' });
    expect(result?.value).toBeCloseTo(81.6466266, 6);
    expect(parseMeasurement('5 foots 10 inc')).toBeNull();
  });

  it('gives both results when a plain parse runs inside another plain parse', () => {
    const original = Object.getOwnPropertyDescriptor(RegExp.prototype, 'exec')!.value as (
      this: RegExp,
      value: string
    ) => RegExpExecArray | null;
    const nestedResults: Result[] = [];
    const spy = vi.spyOn(RegExp.prototype, 'exec').mockImplementationOnce(function (
      this: RegExp,
      value: string
    ) {
      nestedResults.push(parseMeasurement('180 lbs', { normalizedUnit: 'kg', fuzzy: true }));
      return original.call(this, value);
    });
    try {
      const outer = parseMeasurement('5 ft 11 in', { normalizedUnit: 'cm' });
      expect(outer).toMatchObject({
        unit: 'cm',
        type: 'height',
        raw: '5 ft 11 in',
        matches: [
          { value: 5, unit: 'ft' },
          { value: 11, unit: 'in' },
        ],
      });
      expect(outer?.value).toBeCloseTo(180.34, 10);
      expect(nestedResults).toHaveLength(1);
      expect(nestedResults[0]).toMatchObject({ unit: 'kg', type: 'weight', raw: '180 lbs' });
      expect(nestedResults[0]?.value).toBeCloseTo(81.6466266, 6);
      expect(parseMeasurement('5 foots 10 inc')).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it.each([
    ['175', '72,5', 175, 72.5],
    ['72,5', `${'0'.repeat(30)}175`, 72.5, 175],
    [`${'0'.repeat(30)}175`, '5 ft 11 in', 175, 71],
    ['5 ft 11 in', `5.${'0'.repeat(30)}1`, 71, 5],
    [`${'0'.repeat(30)}72,5 kg`, '175', 72.5, 175],
  ])(
    'keeps the number in %j when %j is parsed before or after the pattern runs',
    (raw, nested, value, nestedValue) => {
      expect.hasAssertions();
      const options = { defaultUnit: 'cm' } as const;
      const original = Object.getOwnPropertyDescriptor(RegExp.prototype, 'exec')!.value as (
        this: RegExp,
        text: string
      ) => RegExpExecArray | null;
      for (const before of [true, false]) {
        const nestedResults: Result[] = [];
        const nest = (): unknown => nestedResults.push(parseMeasurement(nested, options));
        const spy = vi.spyOn(RegExp.prototype, 'exec').mockImplementationOnce(function (
          this: RegExp,
          text: string
        ) {
          if (before) nest();
          const match = original.call(this, text);
          if (!before) nest();
          return match;
        });
        let outer: Result;
        try {
          outer = parseMeasurement(raw, options);
        } finally {
          spy.mockRestore();
        }
        expect(outer).toMatchObject({ value, raw });
        expect(nestedResults).toMatchObject([{ value: nestedValue, raw: nested }]);
      }
    }
  );

  it('restores outer parser state on a re-entrant call at each token read', () => {
    expect.hasAssertions();
    expectSameWithNestedCalls(
      'about 5 ft 11 in',
      { normalizedUnit: 'in' },
      () => parseMeasurement('about 70 kilos', { normalizedUnit: 'kg', fuzzy: true }),
      {
        value: 71,
        unit: 'in',
        type: 'height',
        raw: 'about 5 ft 11 in',
        matches: [
          { value: 5, unit: 'ft' },
          { value: 11, unit: 'in' },
        ],
      },
      {
        value: 70,
        unit: 'kg',
        type: 'weight',
        raw: 'about 70 kilos',
        matches: [{ value: 70, unit: 'kg' }],
      }
    );
    expect(parseMeasurement('5 foots 10 inc')).toBeNull();
  });

  it('restores tokens after a re-entrant call when the outer input has a second measurement', () => {
    expect.hasAssertions();
    expectSameWithNestedCalls(
      'about 5 ft 11 in, 70 kg',
      { type: 'weight' },
      () => parseMeasurement('about 180 lbs'),
      {
        value: 70,
        unit: 'kg',
        type: 'weight',
        raw: 'about 5 ft 11 in, 70 kg',
        matches: [{ value: 70, unit: 'kg' }],
      },
      {
        value: 180,
        unit: 'lb',
        type: 'weight',
        raw: 'about 180 lbs',
        matches: [{ value: 180, unit: 'lb' }],
      }
    );
  });

  it('restores number-reading state on re-entrant calls inside a number', () => {
    expect.hasAssertions();
    expectSameWithNestedCalls(
      '5 ft one point five and 70 kg',
      { type: 'height' },
      () => parseMeasurement('ft five eleven and weight 70 kg', { type: 'height' }),
      {
        value: 61.5,
        unit: 'in',
        type: 'height',
        raw: '5 ft one point five and 70 kg',
        matches: [
          { value: 5, unit: 'ft' },
          { value: 1.5, unit: 'in' },
        ],
      },
      {
        value: 71,
        unit: 'in',
        type: 'height',
        raw: 'ft five eleven and weight 70 kg',
        matches: [
          { value: 5, unit: 'ft' },
          { value: 11, unit: 'in' },
        ],
      }
    );
  });

  it('restores outer parser state after a nested call that throws', () => {
    expect.hasAssertions();
    expectSameWithNestedCalls(
      'about 6 ft',
      undefined,
      () => {
        readsBeforeError = 6;
        expect(() => parseMeasurement('about 70 kilos')).toThrow('boom');
        readsBeforeError = Infinity;
        return null;
      },
      {
        value: 6,
        unit: 'ft',
        type: 'height',
        raw: 'about 6 ft',
        matches: [{ value: 6, unit: 'ft' }],
      },
      null
    );
  });

  it('ignores inherited Object.prototype unit keys during compound unit lookups', () => {
    let getterCalls = 0;
    Object.defineProperty(Object.prototype, 'lb', {
      configurable: true,
      get(): undefined {
        getterCalls++;
        parseMeasurement('1 cm');
        return undefined;
      },
    });
    try {
      expect(parseMeasurement('180 lbs')).toEqual({
        value: 180,
        unit: 'lb',
        type: 'weight',
        raw: '180 lbs',
        matches: [{ value: 180, unit: 'lb' }],
      });
      expect(parseMeasurement('about 180 lbs')).toEqual({
        value: 180,
        unit: 'lb',
        type: 'weight',
        raw: 'about 180 lbs',
        matches: [{ value: 180, unit: 'lb' }],
      });
      expect(parseMeasurement('180 lbs 2')).toBeNull();
      expect(getterCalls).toBe(0);
    } finally {
      delete (Object.prototype as Record<string, unknown>).lb;
    }
  });

  it.each<[string, PropertyDescriptor]>([
    ['value', { value: 'kg' }],
    [
      'getter that throws',
      {
        get(): never {
          throw new Error('inherited unit');
        },
      },
    ],
  ])('reads # as pounds with an inherited Object.prototype.unit %s', (_kind, descriptor) => {
    const inputs = ['180#', '185#', '180 (#)'];
    const options = { normalizedUnit: 'kg' } as const;
    const cached = createMeasurementParser({ ...options, cacheSize: 4 });
    const read = (): Record<string, unknown> => ({
      pounds: inputs.map(input => parseMeasurement(input)),
      kilograms: inputs.map(input => parseMeasurement(input, options)?.value),
      misses: inputs.map(input => cached(input)?.value),
      hits: inputs.map(input => cached(input)?.value),
      batch: parseMeasurements(inputs, options).map(result => result?.value),
      columns: parseMeasurementsColumnar(inputs),
    });
    let results: Record<string, unknown>;
    Object.defineProperty(Object.prototype, 'unit', { configurable: true, ...descriptor });
    try {
      results = read();
    } finally {
      delete (Object.prototype as Record<string, unknown>).unit;
    }
    const kilograms = [180, 185, 180].map(pounds => pounds * 0.45359237);
    expect(results).toEqual({
      pounds: [180, 185, 180].map((value, i) => ({
        value,
        unit: 'lb',
        type: 'weight',
        raw: inputs[i],
        matches: [{ value, unit: 'lb' }],
      })),
      kilograms,
      misses: kilograms,
      hits: kilograms,
      batch: kilograms,
      columns: {
        values: new Float64Array([180, 185, 180]),
        units: new Uint8Array(3).fill(UNIT_CODES.lb),
        types: new Uint8Array(3).fill(TYPE_CODES.weight),
      },
    });
    expect(read()).toEqual(results);
  });

  it.each([
    ['type', 'weight'],
    ['normalizedUnit', 'kg'],
    ['defaultUnit', 'kg'],
    ['fuzzy', 7],
    ['maxLength', 1],
    ['cacheSize', -1],
    ['maxCachedInputLength', -1],
    ['fuzziness', 1],
  ])('ignores an inherited Object.prototype.%s in calls without options', (name, value) => {
    const expected = { value: 6, unit: 'ft', type: 'height' };
    Object.defineProperty(Object.prototype, name, { configurable: true, value });
    try {
      expect(parseMeasurement('6 ft')).toMatchObject(expected);
      expect(createMeasurementParser()('6 ft')).toMatchObject(expected);
      expect(parseMeasurements(['6 ft'])[0]).toMatchObject(expected);
      expect(parseMeasurementsColumnar(['6 ft']).values[0]).toBe(6);
    } finally {
      delete (Object.prototype as Record<string, unknown>)[name];
    }
  });

  it('handles explicit undefined options on length boundaries', () => {
    const exact = '5 ft' + ' '.repeat(996);
    const overlong = '5 ft' + ' '.repeat(997);
    expect(parseMeasurement(exact, undefined)).toMatchObject({ value: 5, unit: 'ft' });
    expect(parseMeasurement(overlong, undefined)).toBeNull();
  });

  it('reads each option property once in validation order and stops on the first error', () => {
    const accessed: string[] = [];
    const tracked: ParseOptions = {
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
    expect(parseMeasurement('180', tracked)).toMatchObject({ unit: 'kg', type: 'weight' });
    expect(accessed).toEqual([
      'maxLength',
      'type',
      'normalizedUnit',
      'defaultUnit',
      'fuzzy',
      'allowUnqualified',
      'inferUnit',
      'fuzziness',
    ]);

    const shortCircuit: string[] = [];
    const invalidEarly = {
      get maxLength(): number {
        shortCircuit.push('maxLength');
        return 0;
      },
      get type(): 'height' {
        shortCircuit.push('type');
        return 'height';
      },
    } as ParseOptions;
    expect(() => parseMeasurement('180 lbs', invalidEarly)).toThrow(/maxLength/);
    expect(shortCircuit).toEqual(['maxLength']);
  });

  it('supports null-prototype options objects and preserves retired option precedence', () => {
    const valid = Object.assign(Object.create(null) as Record<string, unknown>, {
      defaultUnit: 'kg',
    }) as ParseOptions;
    expect(parseMeasurement('80', valid)).toMatchObject({ value: 80, unit: 'kg' });

    const allRetired = Object.assign(Object.create(null) as Record<string, unknown>, {
      allowUnqualified: true,
      inferUnit: true,
      fuzziness: 1,
    }) as ParseOptions;
    expect(() => parseMeasurement('80 kg', allRetired)).toThrow(
      'allowUnqualified was removed; use defaultUnit'
    );

    const inferAndFuzziness = Object.assign(Object.create(null) as Record<string, unknown>, {
      inferUnit: true,
      fuzziness: 1,
    }) as ParseOptions;
    expect(() => parseMeasurement('80 kg', inferAndFuzziness)).toThrow(
      'inferUnit was removed; use defaultUnit'
    );
  });

  it('does not leak prefix-unit and-split mark state across calls or pairs', () => {
    expect(parseMeasurement('kg: one hundred and fifty')).toMatchObject({ value: 150, unit: 'kg' });
    expect(parseMeasurement('m: 1 cm: 80')).toMatchObject({
      value: 180,
      unit: 'cm',
      matches: [
        { value: 1, unit: 'm' },
        { value: 80, unit: 'cm' },
      ],
    });
    expect(parseMeasurement('kg: 5 and a half')).toMatchObject({ value: 5.5, unit: 'kg' });
    expect(parseMeasurement('m: 1 cm: 80')).toMatchObject({
      value: 180,
      unit: 'cm',
      matches: [
        { value: 1, unit: 'm' },
        { value: 80, unit: 'cm' },
      ],
    });
    expect(
      parseMeasurement('kg: one hundred and fifty, m: 1 cm: 80', { type: 'height' })
    ).toMatchObject({ value: 180, unit: 'cm' });
    expect(
      parseMeasurement('kg: one hundred and fifty, m: 1 cm: 80', { type: 'weight' })
    ).toMatchObject({ value: 150, unit: 'kg' });
    expect(
      parseMeasurement('lb: one hundred and eighty, ft: 5 in: 11', { type: 'height' })
    ).toMatchObject({ value: 71, unit: 'in' });
    expect(
      parseMeasurement('kg: seventy and a half (m: 1 cm: 80)', { type: 'weight' })
    ).toMatchObject({ value: 70.5, unit: 'kg' });
    expect(
      parseMeasurement('kg: one hundred and fifty / m: 1 cm: 80', { type: 'height' })
    ).toMatchObject({ value: 180, unit: 'cm' });
    expect(
      parseMeasurement('pounds: two and a half thousand; m: 1 cm: 80', { type: 'height' })
    ).toMatchObject({ value: 180, unit: 'cm' });
  });

  it('keeps parser state isolated during re-entrant calls triggered by normalization', () => {
    const original = Object.getOwnPropertyDescriptor(String.prototype, 'normalize')!.value as (
      this: string,
      form?: string
    ) => string;
    let nested1: ReturnType<typeof parseMeasurement> | undefined;
    const fromSpy = vi.spyOn(String.prototype, 'normalize').mockImplementation(function (
      this: string,
      form?: string
    ) {
      if (nested1 === undefined) {
        nested1 = parseMeasurement('about 180 lbs');
      }
      return original.call(this, form);
    });
    try {
      expect(parseMeasurement('5 ft １１ in')).toEqual({
        value: 71,
        unit: 'in',
        type: 'height',
        raw: '5 ft １１ in',
        matches: [
          { value: 5, unit: 'ft' },
          { value: 11, unit: 'in' },
        ],
      });
      expect(nested1).toMatchObject({ value: 180, unit: 'lb' });
    } finally {
      fromSpy.mockRestore();
    }

    let nested2: ReturnType<typeof parseMeasurement> | undefined;
    const fromSpy2 = vi.spyOn(String.prototype, 'normalize').mockImplementation(function (
      this: string,
      form?: string
    ) {
      if (nested2 === undefined) {
        nested2 = parseMeasurement('175 cm');
      }
      return original.call(this, form);
    });
    try {
      expect(parseMeasurement('70 kg (5 ft)．', { type: 'height' })).toEqual({
        value: 5,
        unit: 'ft',
        type: 'height',
        raw: '70 kg (5 ft)．',
        matches: [{ value: 5, unit: 'ft' }],
      });
      expect(nested2).toMatchObject({ value: 175, unit: 'cm' });
    } finally {
      fromSpy2.mockRestore();
    }
  });

  it.each([
    [
      '5 ft ５ in',
      undefined,
      'six ft',
      {
        value: 65,
        unit: 'in',
        type: 'height',
        raw: '5 ft ５ in',
        matches: [
          { value: 5, unit: 'ft' },
          { value: 5, unit: 'in' },
        ],
      },
      {
        value: 6,
        unit: 'ft',
        type: 'height',
        raw: 'six ft',
        matches: [{ value: 6, unit: 'ft' }],
      },
    ],
    [
      '70 kg (5 ft) ｔａｌｌ',
      { type: 'height' },
      '180 lbs',
      {
        value: 5,
        unit: 'ft',
        type: 'height',
        raw: '70 kg (5 ft) ｔａｌｌ',
        matches: [{ value: 5, unit: 'ft' }],
      },
      {
        value: 180,
        unit: 'lb',
        type: 'weight',
        raw: '180 lbs',
        matches: [{ value: 180, unit: 'lb' }],
      },
    ],
    [
      '70 kg (5 ft)．',
      { type: 'height' },
      '6 ft 2 in',
      {
        value: 5,
        unit: 'ft',
        type: 'height',
        raw: '70 kg (5 ft)．',
        matches: [{ value: 5, unit: 'ft' }],
      },
      {
        value: 74,
        unit: 'in',
        type: 'height',
        raw: '6 ft 2 in',
        matches: [
          { value: 6, unit: 'ft' },
          { value: 2, unit: 'in' },
        ],
      },
    ],
    [
      'ft ５-11 in',
      undefined,
      '5 ft',
      null,
      {
        value: 5,
        unit: 'ft',
        type: 'height',
        raw: '5 ft',
        matches: [{ value: 5, unit: 'ft' }],
      },
    ],
    [
      '5 ft ５ in',
      undefined,
      '5 (lb)',
      {
        value: 65,
        unit: 'in',
        type: 'height',
        raw: '5 ft ５ in',
        matches: [
          { value: 5, unit: 'ft' },
          { value: 5, unit: 'in' },
        ],
      },
      {
        value: 5,
        unit: 'lb',
        type: 'weight',
        raw: '5 (lb)',
        matches: [{ value: 5, unit: 'lb' }],
      },
    ],
  ] as [
    string,
    ParseOptions | undefined,
    string,
    ReturnType<typeof parseMeasurement>,
    ReturnType<typeof parseMeasurement>,
  ][])(
    'keeps parser state isolated during re-entry at each token read on %j',
    (outer, opts, nested, expected, expectedNested) => {
      expect.hasAssertions();
      expectSameWithNestedCalls(
        outer,
        opts,
        () => parseMeasurement(nested),
        expected,
        expectedNested
      );
    }
  );

  it('parses again after an error stops the first step of a parse', () => {
    const throwingInput = ' ５ kg';
    const original = Object.getOwnPropertyDescriptor(String.prototype, 'trim')!.value as (
      this: string
    ) => string;
    const trimSpy = vi.spyOn(String.prototype, 'trim').mockImplementation(function (this: string) {
      if (this === throwingInput) throw new Error('trim-boom');
      return original.call(this);
    });
    try {
      expect(() => parseMeasurement(throwingInput)).toThrow('trim-boom');
    } finally {
      trimSpy.mockRestore();
    }
    expect(parseMeasurement(throwingInput)).toMatchObject({ value: 5, unit: 'kg' });

    const pushSpy = vi.spyOn(Array.prototype, 'push');
    try {
      expect(parseMeasurement('5’11”')).toMatchObject({ value: 71, unit: 'in' });
      expect(pushSpy).not.toHaveBeenCalled();
    } finally {
      pushSpy.mockRestore();
    }
  });
});

const summary = (result: Result): string | null =>
  result && [result.value, result.unit, 'from', result.matches.length].join(' ');

it.each([
  ['eleven inches', '11 in from 1'],
  ['five feet eleven inches', '71 in from 2'],
  ['5\'11", 180 lbs', '71 in from 2'],
])('assembles %j without consulting a replaced array iterator', (input, expected) => {
  const parse = createMeasurementParser({ type: 'height' });
  const iterator = Object.getOwnPropertyDescriptor(Array.prototype, Symbol.iterator)!;
  let result: Result;
  Object.defineProperty(Array.prototype, Symbol.iterator, {
    configurable: true,
    get(): never {
      throw new Error('Unexpected iteration');
    },
  });
  try {
    result = parse(input);
  } finally {
    Object.defineProperty(Array.prototype, Symbol.iterator, iterator);
  }
  expect(summary(result)).toBe(expected);
});

function messageOf(run: () => string | null): string | null {
  try {
    return run();
  } catch (error) {
    return String(error);
  }
}

describe('numeric properties on built-in prototypes', () => {
  const ENTRIES: [string, ParseOptions, string | null][] = [
    ['5’', { normalizedUnit: 'in' }, '60 in from 1'],
    ['five’ eleven”', {}, '71 in from 2'],
    ['about 5 ft 11 in', {}, '71 in from 2'],
    ['5 ft (70 kg)', { type: 'weight' }, '70 kg from 1'],
    ['five point zero five kg', {}, '5.05 kg from 1'],
    ['five-eleven', { type: 'height' }, '71 in from 2'],
    ['ft: six.', {}, '6 ft from 1'],
    ['5⅘ ft', {}, '5.8 ft from 1'],
    ['68 11/16 in', {}, '68.6875 in from 1'],
    ['７ kg', {}, '7 kg from 1'],
    ['1½ ft, 5 1/2 kg', { type: 'weight' }, '5.5 kg from 1'],
    ['5 mete', { fuzzy: true }, '5 m from 1'],
    ['5 k', { fuzzy: true }, null],
    ['5 fo', { fuzzy: true }, null],
    ['fourty kilogrm', { fuzzy: true }, '40 kg from 1'],
  ];
  const PROPERTIES: [string, PropertyDescriptor][] = [
    ['letter', { value: 'o', writable: true }],
    ['boolean', { value: true, writable: true }],
    ['read-only number', { value: 7 }],
    [
      'getter that throws',
      {
        get(): never {
          throw new Error('The parser read an inherited property');
        },
      },
    ],
  ];
  const PROTOTYPES = { Object: Object.prototype, String: String.prototype, Array: Array.prototype };

  const makeReaders = (): (() => (string | null)[])[] =>
    ENTRIES.map(([raw, options]) => {
      const parse = createMeasurementParser({ ...options, cacheSize: 2 });
      const read = (run: () => Result): string | null => messageOf(() => summary(run()));
      return () => [
        read(() => parseMeasurement(raw, options)),
        read(() => parse(raw)),
        read(() => parse(raw)),
      ];
    });

  it.each(
    PROPERTIES.flatMap(([kind, property]) =>
      (['Object', 'String', 'Array'] as const).map(name => [kind, name, property] as const)
    )
  )('ignores a %s inherited from %s.prototype', (_kind, name, property) => {
    expect.hasAssertions();
    const prototype = PROTOTYPES[name];
    const expected = ENTRIES.map(([, , result]) => [result, result, result]);
    for (let index = 0; index < 8; index++) {
      expect(makeReaders().map(read => read())).toEqual(expected);
      const readers = makeReaders();
      let results: (string | null)[][];
      Object.defineProperty(prototype, index, { ...property, configurable: true });
      try {
        results = readers.map(read => read());
      } finally {
        Reflect.deleteProperty(prototype, index);
      }
      expect([index, results]).toEqual([index, expected]);
      expect(readers.map(read => read())).toEqual(expected);
    }
  });
});

it.each([
  ['5.5½ ft', null, 0],
  ['5½2 ft', null, 0],
  ['5.5½ '.repeat(200), null, 0],
  ['½1 '.repeat(333), null, 0],
  ['5½ ft', '5.5 ft from 1', 1],
  ['2⅒ kg', '2.1 kg from 1', 1],
] as const)('normalizes only usable fraction glyphs in case %#', (raw, expected, count) => {
  const normalize = vi.spyOn(String.prototype, 'normalize');
  let result: Result;
  let calls: number;
  try {
    result = parseMeasurement(raw);
    calls = normalize.mock.calls.length;
  } finally {
    normalize.mockRestore();
  }
  expect(summary(result)).toBe(expected);
  expect(calls).toBe(count);
});

describe('a parse inside a patched RegExp.prototype.exec', () => {
  const execute = Object.getOwnPropertyDescriptor(RegExp.prototype, 'exec')!.value as (
    this: RegExp,
    text: string
  ) => RegExpExecArray | null;

  it('only clears the last match above the default input limit, even on rejection', () => {
    const input = 'ABOUT ' + '0'.repeat(986) + '5 KG ???';
    const parse = createMeasurementParser({ maxLength: 1001 });
    let emptyMatches = 0;
    RegExp.prototype.exec = function (text): RegExpExecArray | null {
      const match = execute.call(this, text);
      if (match && !text) emptyMatches++;
      return match;
    };
    let before: Result;
    let after: Result;
    let count: number;
    try {
      before = parse(input);
      count = emptyMatches;
      after = parse(input + '?');
    } finally {
      RegExp.prototype.exec = execute;
    }
    expect([before, after]).toEqual([null, null]);
    expect(count).toBe(0);
    expect(emptyMatches).toBe(1);
  });

  it.each([
    ['five  kg', 'two  lb', '5 kg from 1', '2 lb from 1'],
    ['５ kg', '２ lb', '5 kg from 1', '2 lb from 1'],
    ['fourty kg', 'fourty lb', '40 kg from 1', '40 lb from 1'],
    ['five’', 'two’', '5 ft from 1', '2 ft from 1'],
    ['5´ 11"', '6´ 3"', '71 in from 2', '75 in from 2'],
    ['70ʺ', '62ʺ', '70 in from 1', '62 in from 1'],
    ['5½ ft', '2⅒ kg', '5.5 ft from 1', '2.1 kg from 1'],
    ['1 3/4 lb', '11⁄16 in', '1.75 lb from 1', '0.6875 in from 1'],
    ['ft:5 10 ↉/20', 'ft:4 10 ↉/20', '60.5 in from 2', '48.5 in from 2'],
  ])(
    'advances past each match when normalization of %j re-enters',
    (raw, inner, expected, other) => {
      const nested: (string | null)[] = [];
      let result: Result;
      RegExp.prototype.exec = function (text): RegExpExecArray | null {
        if (text === raw && this.lastIndex && nested.length < 3)
          nested.push(summary(parseMeasurement(inner, { fuzzy: true })));
        return execute.call(this, text);
      };
      try {
        result = parseMeasurement(raw, { fuzzy: true });
      } finally {
        RegExp.prototype.exec = execute;
      }
      expect(summary(result)).toBe(expected);
      expect(nested).toEqual([other]);
    }
  );

  it.each([
    ['５ kg', 'about １２ kg', 5],
    ['５ kg', '２ lb', 5],
    ['70\tkg', 'a\t\tb', 70],
    ['70\tkg', 'a\t\tkg', 70],
    ['70½ kg', '5⅘ ft', 70.5],
    ['70 1/2 kg', '5 3/8 ft', 70.5],
  ] as const)('preserves %j when a nested match on %j throws', (outer, inner, value) => {
    const failure = new Error('inner match');
    let caught: unknown;
    let result: Result;
    RegExp.prototype.exec = function (text): RegExpExecArray | null {
      if (text === outer && this.global && !caught) {
        try {
          parseMeasurement(inner);
        } catch (error) {
          caught = error;
        }
      }
      const match = execute.call(this, text);
      if (text === inner && this.lastIndex && match) throw failure;
      return match;
    };
    try {
      result = parseMeasurement(outer);
    } finally {
      RegExp.prototype.exec = execute;
    }
    expect(caught).toBe(failure);
    expect(result).toMatchObject({ value, unit: 'kg' });
  });

  it('resumes after the first word when a nested token match throws', () => {
    const failure = new Error('nested token');
    let caught: unknown;
    let result: Result;
    RegExp.prototype.exec = function (text): RegExpExecArray | null {
      const match = execute.call(this, text);
      if (match?.[0] === 'two') throw failure;
      if (match?.[0] === 'five') {
        try {
          parseMeasurement('two pounds');
        } catch (error) {
          caught = error;
        }
      }
      return match;
    };
    try {
      result = parseMeasurement('five feet eleven inches');
    } finally {
      RegExp.prototype.exec = execute;
    }
    expect(caught).toBe(failure);
    expect(summary(result)).toBe('71 in from 2');
  });

  function readInsideExec(
    call: number,
    before: boolean,
    outer: () => Result,
    nested: () => Result
  ): [string | null, (string | null)[]] {
    const nestedResults: (string | null)[] = [];
    let calls = 0;
    RegExp.prototype.exec = function (text): RegExpExecArray | null {
      const now = ++calls === call;
      const readNested = (): unknown => nestedResults.push(messageOf(() => summary(nested())));
      if (now && before) readNested();
      const match = execute.call(this, text);
      if (now && !before) readNested();
      return match;
    };
    try {
      return [messageOf(() => summary(outer())), nestedResults];
    } finally {
      RegExp.prototype.exec = execute;
    }
  }

  it('keeps the end of a long decimal when the match triggers a nested parse', () => {
    const raw = `5.${'0'.repeat(994)}1 cm`;
    const results = readInsideExec(
      1,
      false,
      () => parseMeasurement(raw),
      () => parseMeasurement('5 ft 11 in')
    );
    expect(results).toEqual(['5 cm from 1', ['71 in from 2']]);
  });

  it('starts at the first digit after a nested parse before the match', () => {
    const results = readInsideExec(
      1,
      true,
      () => parseMeasurement('1,234 lbs'),
      () => parseMeasurement('72 kg')
    );
    expect(results).toEqual(['1234 lb from 1', ['72 kg from 1']]);
  });

  it('keeps the unit position when a nested parse matches a longer number', () => {
    const results = readInsideExec(
      1,
      false,
      () => parseMeasurement(`${'1'.repeat(24)} m`),
      () => parseMeasurement(`5.${'0'.repeat(994)}1 cm`)
    );
    expect(results).toEqual(['1.1111111111111111e+23 m from 1', ['5 cm from 1']]);
  });

  it.each([
    ['5 ft —11 in', undefined, 71, 1],
    ['zebra', undefined, NaN, 0],
    ['zebra', { defaultUnit: 'kg' }, NaN, 1],
    ['５ zebra', undefined, NaN, 1],
  ] as const)(
    'checks dash pattern use across columnar rows for %j with %j',
    (raw, options, value, count) => {
      const patterns = new Set<RegExp>();
      const dash = /^\p{Dash}$/u;
      RegExp.prototype.exec = function (text): RegExpExecArray | null {
        if (this.source === dash.source) patterns.add(this);
        return execute.call(this, text);
      };
      let values: Float64Array;
      try {
        values = parseMeasurementsColumnar([raw, raw], options).values;
      } finally {
        RegExp.prototype.exec = execute;
      }
      expect([...values]).toEqual([value, value]);
      expect(patterns.size).toBe(count);
    }
  );

  it.each(['175', ' 175'])(
    'reuses regular expressions across unitless columnar rows for %j',
    raw => {
      const patterns = new Set<RegExp>();
      RegExp.prototype.exec = function (text): RegExpExecArray | null {
        if (text === raw || text === '175') patterns.add(this);
        return execute.call(this, text);
      };
      let first: number;
      let values: Float64Array;
      try {
        parseMeasurementsColumnar([raw], { defaultUnit: 'cm' });
        first = patterns.size;
        values = parseMeasurementsColumnar([raw, raw], { defaultUnit: 'cm' }).values;
      } finally {
        RegExp.prototype.exec = execute;
      }
      expect([...values]).toEqual([175, 175]);
      expect(first).toBeGreaterThan(0);
      expect(patterns.size).toBe(first);
    }
  );

  it.each([
    ['about 5 ft 11 in', {}, '71 in from 2'],
    ['5 ft.', {}, '5 ft from 1'],
    ['five’ eleven”', {}, '71 in from 2'],
    ['ft:5 10 ↉/20', {}, '60.5 in from 2'],
    ['−½ ft, 1,234.5 ㎏', { type: 'weight' }, null],
    ['1½ ft, 1,234.5 ㎏', { type: 'weight' }, '1234.5 kg from 1'],
    ['fourty kilogrm', { fuzzy: true }, '40 kg from 1'],
  ] as [string, ParseOptions, string | null][])(
    'keeps both results and the cache of %j',
    (raw, options, expected) => {
      expect.hasAssertions();
      for (const [nestedRaw, nestedExpected] of [
        ['about 70 kg', '70 kg from 1'],
        ['about 180 kilograms', '180 kg from 1'],
        ['six foot eleven', '83 in from 2'],
        ['6’ 1½”, １50 ㎏ ft5', null],
      ] as const)
        for (const before of [true, false]) {
          let call = 0;
          for (let nestedCalls = 1; nestedCalls; ) {
            const parse = createMeasurementParser({ ...options, cacheSize: 2 });
            const [result, nestedResults] = readInsideExec(
              ++call,
              before,
              () => parse(raw),
              () => parseMeasurement(nestedRaw)
            );
            nestedCalls = nestedResults.length;
            expect([result, summary(parse(raw)), ...nestedResults]).toEqual([
              expected,
              expected,
              ...(nestedCalls ? [nestedExpected] : []),
            ]);
          }
          expect(call).toBeGreaterThan(5);
        }
    }
  );
});
