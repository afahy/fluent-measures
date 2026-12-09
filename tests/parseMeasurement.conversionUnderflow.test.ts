import { describe, expect, it } from 'vitest';
import { parseMeasurement } from '../src';

const tiny = `0.${'0'.repeat(322)}1`;
const smallest = `0.${'0'.repeat(323)}5`;

describe('conversion underflow', () => {
  describe.each([false, true])('default-unit underflow with explicit type: %s', withType => {
    it.each([
      [tiny, 'height', 'ft'],
      [tiny, 'height', 'm'],
      [smallest, 'height', 'ft'],
      [smallest, 'height', 'm'],
      [smallest, 'weight', 'kg'],
    ] as const)('rejects %s (%s to %s)', (raw, type, normalizedUnit) => {
      expect(Number(raw)).toBeGreaterThan(0);
      expect(
        parseMeasurement(raw, {
          type: withType ? type : undefined,
          defaultUnit: type === 'height' ? 'in' : 'lb',
          normalizedUnit,
        })
      ).toBeNull();
    });
  });

  it.each([false, true])('preserves positive results with explicit type: %s', withType => {
    expect.assertions(3);
    for (const [normalizedUnit, expected, unit] of [
      [undefined, 1e-323, 'in'],
      ['in', 1e-323, 'in'],
      ['cm', 2.5e-323, 'cm'],
    ] as const) {
      expect(
        parseMeasurement(tiny, {
          type: withType ? 'height' : undefined,
          defaultUnit: 'in',
          normalizedUnit,
        })
      ).toEqual({
        value: expected,
        unit,
        type: 'height',
        matches: [{ value: 1e-323, unit: 'in' }],
        raw: tiny,
      });
    }
  });

  it.each([
    [`0.${'0'.repeat(322)}35`, 'height', 'ft'],
    [`0.${'0'.repeat(321)}1`, 'height', 'm'],
    [tiny, 'weight', 'kg'],
  ] as const)(
    'preserves a smallest positive converted result in %s (%s to %s)',
    (raw, type, normalizedUnit) => {
      expect(
        parseMeasurement(raw, {
          type,
          defaultUnit: type === 'height' ? 'in' : 'lb',
          normalizedUnit,
        })?.value
      ).toBe(Number.MIN_VALUE);
    }
  );

  it('preserves tiny values with an explicit meter default', () => {
    expect(
      parseMeasurement(tiny, {
        type: 'height',
        defaultUnit: 'm',
        normalizedUnit: 'cm',
      })
    ).toEqual({
      value: 200 * Number.MIN_VALUE,
      unit: 'cm',
      type: 'height',
      matches: [{ value: 1e-323, unit: 'm' }],
      raw: tiny,
    });
  });

  it.each(['in', 'inch', 'inches', '"'] as const)('keeps explicit %s underflow rejected', unit => {
    expect.assertions(2);
    for (const normalizedUnit of ['ft', 'm'] as const) {
      expect(parseMeasurement(`${tiny} ${unit}`, { normalizedUnit })).toBeNull();
    }
  });

  it('keeps explicit weight underflow rejected', () => {
    expect(parseMeasurement(`${smallest} lb`, { normalizedUnit: 'kg' })).toBeNull();
  });

  it('rejects standalone zero height before a valid weight', () => {
    expect(parseMeasurement('0 feet 0 inches; weight 70 kg')).toBeNull();
  });
});
