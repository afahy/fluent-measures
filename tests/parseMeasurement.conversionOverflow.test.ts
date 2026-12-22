import { describe, expect, it } from 'vitest';
import { parseMeasurement } from '../src';

const big = `1${'0'.repeat(307)}`;
const bigger = `1${'0'.repeat(308)}`;
const smaller = `2${'0'.repeat(306)}`;

describe('finite conversions with overflowing intermediates', () => {
  it.each([
    ['ft', 'm', big, 1e307, 3.048e306],
    ['m', 'ft', big, 1e307, 3.280839895013123e307],
    ['in', 'm', bigger, 1e308, 2.54e306],
    ['m', 'in', smaller, 2e306, 7.874015748031496e307],
  ] as const)('converts large %s to %s', (from, to, digits, sourceValue, expected) => {
    const raw = `${digits} ${from}`;
    const result = parseMeasurement(raw, { normalizedUnit: to });
    expect(result).toMatchObject({
      unit: to,
      type: 'height',
      raw,
      matches: [{ value: sourceValue, unit: from }],
    });
    expect(Math.abs(result!.value / expected - 1)).toBeLessThan(1e-14);
  });

  it.each([false, true])('converts default inches with explicit type: %s', withType => {
    const result = parseMeasurement(bigger, {
      type: withType ? 'height' : undefined,
      defaultUnit: 'in',
      normalizedUnit: 'm',
    });
    expect(result).toMatchObject({
      unit: 'm',
      type: 'height',
      raw: bigger,
      matches: [{ value: 1e308, unit: 'in' }],
    });
    expect(Math.abs(result!.value / 2.54e306 - 1)).toBeLessThan(1e-14);
  });

  it.each([
    [`${big} m`, 'in'],
    [`${bigger} m`, 'ft'],
    [`${big} ft`, 'cm'],
    [`${bigger} in`, 'cm'],
  ] as const)('rejects an infinite target for %s to %s', (raw, normalizedUnit) => {
    expect(parseMeasurement(raw, { normalizedUnit })).toBeNull();
  });

  it.each([
    ['3 ft', 'm', (3 * 12 * 2.54) / 100],
    ['3 in', 'm', (3 * 2.54) / 100],
    ['1 m', 'ft', 100 / (12 * 2.54)],
    ['72 m', 'in', (72 * 100) / 2.54],
  ] as const)('preserves ordinary rounding for %s to %s', (raw, normalizedUnit, expected) => {
    expect(parseMeasurement(raw, { normalizedUnit })?.value).toBe(expected);
  });

  it.each([
    ['ft', 'm', 1e307 * ((12 * 2.54) / 100), big],
    ['in', 'm', 7.11e307 * (2.54 / 100), `711${'0'.repeat(305)}`],
    ['m', 'ft', 2e306 / ((12 * 2.54) / 100), smaller],
  ] as const)(
    'multiplies or divides once by the smaller factor for %s to %s',
    (from, normalizedUnit, expected, digits) => {
      expect(parseMeasurement(`${digits} ${from}`, { normalizedUnit })?.value).toBe(expected);
    }
  );
});
