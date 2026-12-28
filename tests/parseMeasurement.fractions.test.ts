import { describe, expect, it, vi } from 'vitest';
import { parseMeasurement } from '../src';
import { RATIO } from '../src/patterns';
import { parseWithin, underStryker } from './timing';

describe('fractions', () => {
  it.each([
    ['150 1/2 lbs', 150.5, 'lb'],
    ['5 1/2 feet', 5.5, 'ft'],
    ['72 1/2 inches', 72.5, 'in'],
    ['5 feet 3 1/2 inches', 63.5, 'in'],
    ['5 feet 8 3/4 inches', 68.75, 'in'],
    ['5½ ft', 5.5, 'ft'],
    ['5 ½ feet', 5.5, 'ft'],
    ['5\' 7½"', 67.5, 'in'],
    ['72½ kg', 72.5, 'kg'],
    ['5⅒ kg', 5.1, 'kg'],
    ['⅒ kg', 0.1, 'kg'],
    ['5′ 11½″', 71.5, 'in'],
    ['154¼ lbs', 154.25, 'lb'],
    ['5ft 10½in', 70.5, 'in'],
  ] as const)('reads %s as %s %s', (raw, value, unit) => {
    expect(parseMeasurement(raw)).toMatchObject({ value, unit });
  });

  it.each([
    ['1,000 1/2 lbs', 1000.5, 'lb'],
    ['68 11/16 in', 68.6875, 'in'],
    ['5 11⁄16 in', 5.6875, 'in'],
    ['５ １１／１６ in', 5.6875, 'in'],
  ] as const)('reads the whole number and fraction in %s as %s %s', (raw, value, unit) => {
    expect(parseMeasurement(raw)).toMatchObject({ value, unit });
  });

  it.each([
    ['Kg: 1/2', 0.5, 'kg'],
    ['inch: 3/8', 0.375, 'in'],
    ['Kg ½', 0.5, 'kg'],
    ['inch ⅜', 0.375, 'in'],
  ] as const)('reads the fraction after the unit in %s', (raw, value, unit) => {
    expect(parseMeasurement(raw)).toMatchObject({ value, unit });
  });

  it.each([
    ['in', '1/2', 0.5],
    ['in', '½', 0.5],
    ['m', '3/8', 0.375],
    ['m', '⅜', 0.375],
  ] as const)(
    'requires label punctuation before the fraction in %s %s',
    (unit, fraction, value) => {
      expect(parseMeasurement(`${unit} ${fraction}`)).toBeNull();
      expect(parseMeasurement(`${unit}: ${fraction}`)).toMatchObject({ value, unit });
    }
  );

  it.each(['1/2¾ kg', '5/6 ½ in', '1/123456789 kg'])(
    'preserves the fraction boundaries in %j',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
    }
  );

  it('selects either part of a pair with both fraction forms', () => {
    const raw = '5⅞ in, 1⁄2 lb';
    expect(parseMeasurement(raw, { type: 'height' })).toMatchObject({ value: 5.875, unit: 'in' });
    expect(parseMeasurement(raw, { type: 'weight' })).toMatchObject({ value: 0.5, unit: 'lb' });
  });

  it('skips the ratio pattern for comma numbers and fraction glyphs without a slash', () => {
    const matches = vi.spyOn(RegExp.prototype, 'exec');
    const ranRatio = (): boolean =>
      matches.mock.contexts.some(
        pattern => pattern instanceof RegExp && pattern.source === RATIO.source
      );
    try {
      expect(parseMeasurement('1,234 lbs')?.value).toBe(1234);
      expect(parseMeasurement('5⅒ kg')?.value).toBe(5.1);
      expect(ranRatio()).toBe(false);
      expect(parseMeasurement('5 11/16 in')?.value).toBe(5.6875);
      expect(ranRatio()).toBe(true);
    } finally {
      matches.mockRestore();
    }
  });

  it.each(['5/2 lbs', '3/0 lbs', '1/1 lbs', '150 5/2 lbs', 'feet 150 5/2'])(
    'returns null for a slash that is not a proper fraction in %s',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
    }
  );

  it.each([
    '5.25 1/2 ft',
    'feet 5.25 1/2',
    '.5 1/2 ft',
    ',5 1/2 ft',
    '.5/2 lbs',
    '1.25/2 lbs',
    '1/2.25 lbs',
    '1/2000000 lbs',
    '1000000000000000000000 1/2 lbs',
  ])('returns null for %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each(['180/120', '1/2 cup of flour', 'blood pressure 120/80'])('returns null for %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each(['blood pressure 120/80, weight 180 lbs', '12/25/2020, 180 lbs'])(
    'rejects the complete entry %s (AFA-250)',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
    }
  );
  it.each([['1,234,56 kg', 1234.56, 'kg']] as const)(
    'keeps reading %s as %s %s',
    (raw, value, unit) => {
      expect(parseMeasurement(raw)).toMatchObject({ value, unit });
    }
  );

  it.each([
    ["5'10/180", {}],
    ['5 ft 10/180 lbs', {}],
  ] as const)('rejects the complete entry %s (AFA-250)', (raw, options) => {
    expect(parseMeasurement(raw, options)).toBeNull();
  });
  it.each([
    ['5ft10/180lbs', { type: 'weight' }, 180, 'lb'],
    ['5ft10/72kg', { type: 'weight' }, 72, 'kg'],
    ['5 ft 10/180 lbs', { type: 'weight' }, 180, 'lb'],
    ['5ft 10/180lbs', { type: 'weight' }, 180, 'lb'],
    ["6'1/200 lbs", { type: 'height' }, 73, 'in'],
    ["6'1/200 lbs", { type: 'weight' }, 200, 'lb'],
  ] as const)('reads %s with %o as %s %s', (raw, options, value, unit) => {
    expect(parseMeasurement(raw, options)).toMatchObject({ value, unit });
  });

  it.each(['5 1 ↉/2 ft', '5 1 ↉⁄2 ft', '5 1 ↉/2 kg'])(
    'rejects a slash after a zero fraction in %s',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
      expect(parseMeasurement(raw, { fuzzy: true })).toBeNull();
    }
  );

  it('returns null for a negative Unicode fraction', () => {
    expect(parseMeasurement('-½ lb')).toBeNull();
  });

  it.skipIf(underStryker)('rejects a very long number in under a second', () => {
    expect(parseWithin(`1${'0'.repeat(100_000)} lbs`, 1000, { maxLength: Infinity })).toBeNull();
  });

  it('keeps the shorthand and range rules in PARSING.md', () => {
    expect(parseMeasurement('5-11', { type: 'height' })).toMatchObject({ value: 71, unit: 'in' });
    expect(parseMeasurement('150-180 lbs')).toBeNull();
  });
});
