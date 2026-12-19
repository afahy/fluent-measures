import { describe, expect, it } from 'vitest';
import { parseMeasurement, type ParseOptions } from '../src';

describe('call isolation across hoisted parser state', () => {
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
  });

  it('does not leak bareNumber from an unqualified input into a following defaultUnit call', () => {
    expect(parseMeasurement('80')).toBeNull();
    expect(parseMeasurement('hello', { defaultUnit: 'kg' })).toBeNull();
    expect(parseMeasurement('80', { defaultUnit: 'kg' })).toMatchObject({
      value: 80,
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

  it('keeps state isolated when an options getter throws or calls parseMeasurement', () => {
    expect.assertions(7);
    const throwingOptions = {
      fuzzy: true,
      normalizedUnit: 'kg' as const,
      get defaultUnit(): never {
        throw new Error('getter failed');
      },
    };
    expect(() => parseMeasurement('180 lbs', throwingOptions)).toThrow('getter failed');
    expect(parseMeasurement('5 foots 10 inc')).toBeNull();
    expect(parseMeasurement('180 lbs')).toMatchObject({ value: 180, unit: 'lb' });

    const reentrantOptions: ParseOptions = {
      get type(): 'weight' {
        expect(parseMeasurement('5 foots 10 inc', { fuzzy: true })).toMatchObject({
          value: 70,
          unit: 'in',
        });
        return 'weight';
      },
      normalizedUnit: 'kg',
    };
    const result = parseMeasurement('6 ft, 180 lbs', reentrantOptions);
    expect(result).toMatchObject({ unit: 'kg', type: 'weight' });
    expect(result?.value).toBeCloseTo(81.6466266, 6);
    expect(parseMeasurement('5 foots 10 inc')).toBeNull();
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
});
