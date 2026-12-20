import { describe, expect, it, vi } from 'vitest';
import { parseMeasurement, type ParseOptions } from '../src';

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

  it('does not leak bareNumber from an unqualified input into a following defaultUnit call', () => {
    expect(parseMeasurement('80')).toBeNull();
    expect(parseMeasurement('hello', { defaultUnit: 'kg' })).toBeNull();
    expect(parseMeasurement('72,5')).toBeNull();
    expect(parseMeasurement('hello', { defaultUnit: 'kg' })).toBeNull();
    expect(parseMeasurement('80', { defaultUnit: 'kg' })).toMatchObject({
      value: 80,
      unit: 'kg',
      type: 'weight',
    });
    expect(parseMeasurement('hello', { defaultUnit: 'kg' })).toBeNull();
    expect(parseMeasurement('72,5', { defaultUnit: 'kg' })).toMatchObject({
      value: 72.5,
      unit: 'kg',
      type: 'weight',
    });
    expect(parseMeasurement('hello', { defaultUnit: 'kg' })).toBeNull();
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

  it.each([
    ['5 ft 11 in', '180 lbs'],
    ['about 5 ft 11 in', 'about 180 lbs'],
  ] as const)(
    'restores outer parser state on re-entrant calls during token processing (%s)',
    (outerRaw, innerRaw) => {
      const original = Number.isInteger;
      const nestedResults: ReturnType<typeof parseMeasurement>[] = [];
      const spy = vi.spyOn(Number, 'isInteger').mockImplementationOnce(value => {
        nestedResults.push(parseMeasurement(innerRaw, { normalizedUnit: 'kg', fuzzy: true }));
        return original(value);
      });
      try {
        const outer = parseMeasurement(outerRaw, { normalizedUnit: 'cm' });
        expect(outer).toMatchObject({
          unit: 'cm',
          type: 'height',
          raw: outerRaw,
          matches: [
            { value: 5, unit: 'ft' },
            { value: 11, unit: 'in' },
          ],
        });
        expect(outer?.value).toBeCloseTo(180.34, 10);
        expect(nestedResults).toHaveLength(1);
        expect(nestedResults[0]).toMatchObject({ unit: 'kg', type: 'weight', raw: innerRaw });
        expect(nestedResults[0]?.value).toBeCloseTo(81.6466266, 6);
        expect(parseMeasurement('5 foots 10 inc')).toBeNull();
      } finally {
        spy.mockRestore();
      }
    }
  );

  it('restores lazy tokenizer state when outer input has unscanned tokens after a re-entrant call', () => {
    const original = Number.isInteger;
    const nestedResults: ReturnType<typeof parseMeasurement>[] = [];
    const spy = vi.spyOn(Number, 'isInteger').mockImplementationOnce(value => {
      nestedResults.push(parseMeasurement('about 180 lbs', { normalizedUnit: 'kg' }));
      return original(value);
    });
    try {
      expect(parseMeasurement('about 5 ft 11 in, 70 kg', { type: 'weight' })).toEqual({
        value: 70,
        unit: 'kg',
        type: 'weight',
        raw: 'about 5 ft 11 in, 70 kg',
        matches: [{ value: 70, unit: 'kg' }],
      });
      expect(nestedResults).toHaveLength(1);
      expect(nestedResults[0]).toMatchObject({ unit: 'kg', type: 'weight', raw: 'about 180 lbs' });
      expect(nestedResults[0]?.value).toBeCloseTo(81.6466266, 6);
    } finally {
      spy.mockRestore();
    }
  });

  it('restores number-reading state on re-entrant calls inside readNumber', () => {
    const original = Number.isInteger;
    const nestedResults: ReturnType<typeof parseMeasurement>[] = [];
    const spy = vi.spyOn(Number, 'isInteger').mockImplementationOnce(value => {
      nestedResults.push(parseMeasurement('ft five eleven and weight 70 kg', { type: 'height' }));
      return original(value);
    });
    try {
      expect(parseMeasurement('5 ft one point five and 70 kg', { type: 'height' })).toEqual({
        value: 61.5,
        unit: 'in',
        type: 'height',
        raw: '5 ft one point five and 70 kg',
        matches: [
          { value: 5, unit: 'ft' },
          { value: 1.5, unit: 'in' },
        ],
      });
      expect(nestedResults).toEqual([
        {
          value: 71,
          unit: 'in',
          type: 'height',
          raw: 'ft five eleven and weight 70 kg',
          matches: [
            { value: 5, unit: 'ft' },
            { value: 11, unit: 'in' },
          ],
        },
      ]);
    } finally {
      spy.mockRestore();
    }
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

  it('keeps parser registers isolated during re-entrant calls triggered by normalization', () => {
    const origFromCharCode = String.fromCharCode;
    let nested1: ReturnType<typeof parseMeasurement> | undefined;
    const fromSpy = vi.spyOn(String, 'fromCharCode').mockImplementation((...args: number[]) => {
      if (nested1 === undefined) {
        nested1 = parseMeasurement('about 180 lbs');
      }
      return origFromCharCode(...args);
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
    const fromSpy2 = vi.spyOn(String, 'fromCharCode').mockImplementation((...args: number[]) => {
      if (nested2 === undefined) {
        nested2 = parseMeasurement('175 cm');
      }
      return origFromCharCode(...args);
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
    'keeps parser registers isolated during slice-triggered re-entry on %j',
    (outer, opts, nested, expected, expectedNested) => {
      let nestedResult: ReturnType<typeof parseMeasurement> | undefined;
      const sliceSpy = vi.spyOn(String.prototype, 'slice').mockImplementation(function (
        this: string,
        start?: number,
        end?: number
      ) {
        if (this === outer && nestedResult === undefined) {
          nestedResult = parseMeasurement(nested);
        }
        return this.substring(start ?? 0, end);
      });
      try {
        expect(parseMeasurement(outer, opts)).toEqual(expected);
        expect(nestedResult).toEqual(expectedNested);
      } finally {
        sliceSpy.mockRestore();
      }
    }
  );

  it('does not leave the lexer active when openTokens throws while slicing leading spaces', () => {
    const throwingInput = ' ５ kg';
    const origSlice = Object.getOwnPropertyDescriptor(String.prototype, 'slice')!.value as (
      this: string,
      start?: number,
      end?: number
    ) => string;
    const sliceSpy = vi.spyOn(String.prototype, 'slice').mockImplementation(function (
      this: string,
      start?: number,
      end?: number
    ) {
      if (this === throwingInput) throw new Error('slice-boom');
      return origSlice.call(this, start, end);
    });
    try {
      expect(() => parseMeasurement(throwingInput)).toThrow('slice-boom');
    } finally {
      sliceSpy.mockRestore();
    }

    const pushSpy = vi.spyOn(Array.prototype, 'push');
    try {
      expect(parseMeasurement('5’11”')).toMatchObject({ value: 71, unit: 'in' });
      expect(pushSpy).not.toHaveBeenCalled();
    } finally {
      pushSpy.mockRestore();
    }
  });
});
