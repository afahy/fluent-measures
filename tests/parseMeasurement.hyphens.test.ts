import { describe, it, expect } from 'vitest';
import { parseMeasurement } from '../src';

describe('hyphenated heights', () => {
  it('reads bare shorthand only with an explicit height type', () => {
    expect(parseMeasurement('5-11', { type: 'height' })).toEqual({
      value: 71,
      unit: 'in',
      type: 'height',
      raw: '5-11',
      matches: [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    });
    expect(parseMeasurement('5-11')).toBeNull();
    expect(parseMeasurement('5-11', { normalizedUnit: 'in' })).toBeNull();
    expect(parseMeasurement('5-11', { type: 'weight' })).toBeNull();
    expect(parseMeasurement('5-11', { type: 'weight', defaultUnit: 'lb' })).toBeNull();
  });

  it('reads the feet unit and trailing inches in 5-foot-11', () => {
    expect(parseMeasurement('5-foot-11')).toEqual({
      value: 71,
      unit: 'in',
      type: 'height',
      raw: '5-foot-11',
      matches: [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    });
  });

  it.each([
    ['5-0', 60, 5, 0],
    ['0-11', 11, 0, 11],
    ['5-11.5', 71.5, 5, 11.5],
    ['  6-2  ', 74, 6, 2],
  ])('handles the components and preserves raw input in %s', (raw, value, feet, inches) => {
    expect(parseMeasurement(raw, { type: 'height' })).toEqual({
      value,
      unit: 'in',
      type: 'height',
      raw,
      matches: [
        { value: feet, unit: 'ft' },
        { value: inches, unit: 'in' },
      ],
    });
  });

  it('normalizes both shorthand components', () => {
    const result = parseMeasurement('5-11', { type: 'height', normalizedUnit: 'cm' });
    expect(result?.value).toBeCloseTo(180.34);
    expect(result?.unit).toBe('cm');
    expect(parseMeasurement('5-11', { type: 'height', normalizedUnit: 'ft' })?.value).toBeCloseTo(
      71 / 12
    );
    expect(parseMeasurement('5-11', { type: 'height', defaultUnit: 'cm' })?.unit).toBe('in');
  });

  it.each(['5-12', '5-13', '0-0'])(
    'rejects invalid shorthand even with unqualified input enabled: %s',
    raw => {
      expect(parseMeasurement(raw, { type: 'height' })).toBeNull();
      expect(parseMeasurement(raw, { type: 'height', defaultUnit: 'in' })).toBeNull();
    }
  );

  it('rejects shorthand with a non-finite feet component', () => {
    expect(parseMeasurement(`${'9'.repeat(400)}-11`, { type: 'height' })).toBeNull();
  });

  it.each(['-5 feet', ' -5feet', 'height -5 feet', '\t-5.5 ft', '-5-11', '5--11'])(
    'preserves rejection of negative heights in %s',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
      expect(parseMeasurement(raw, { type: 'height' })).toBeNull();
    }
  );

  it.each(['5 11', 'prefix5-11', '5-11suffix', '5-11-2'])(
    'requires the whole input to be bare shorthand: %s',
    raw => {
      expect(parseMeasurement(raw, { type: 'height' })).toBeNull();
    }
  );

  it.each(['5 ft- 11 in', '5 ft- 11', '5 ft-11 in'])(
    'reads a hyphen next to the feet in %s',
    raw => {
      expect(parseMeasurement(raw)).toMatchObject({ value: 71, unit: 'in' });
    }
  );

  it.each(['5 ft - 11 in', '5 ft -11 in', '5- ft', '5 - ft', '5 -ft', 'five- ft'])(
    'returns null for the spaced hyphen in %s',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
    }
  );

  it.each(['5 -11', '5- 11', '5-11.', 'five - eleven', 'five-eleven.'])(
    'requires the hyphen to join the feet and the inches with nothing after them: %s',
    raw => {
      expect(parseMeasurement(raw, { type: 'height' })).toBeNull();
    }
  );

  it.each([
    ['5. ft-11', 71, 'in'],
    ['1. m-80 cm', 180, 'cm'],
  ] as const)('joins the parts of %s', (raw, value, unit) => {
    expect(parseMeasurement(raw)).toMatchObject({ value, unit });
  });

  it.each([
    ['5 ft\u{058A}11', 71, 'in', 5, 'ft', 11],
    ['5 ft–11', 71, 'in', 5, 'ft', 11],
    ['5 ft—11', 71, 'in', 5, 'ft', 11],
    ['5 ft\u{10D6E}11', 71, 'in', 5, 'ft', 11],
    ['5 ft\u{10EAD}11', 71, 'in', 5, 'ft', 11],
    ['1 m\u{10EAD}80', 180, 'cm', 1, 'm', 80],
  ] as const)(
    'joins compound parts across BMP and astral Unicode dashes in %s',
    (raw, value, unit, firstValue, firstUnit, secondValue) => {
      expect(parseMeasurement(raw)).toEqual({
        value,
        unit,
        type: 'height',
        raw,
        matches: [
          { value: firstValue, unit: firstUnit },
          { value: secondValue, unit },
        ],
      });
    }
  );

  it.each(['5 ft °11', '5 ft €11', '1 m °80'])(
    'does not treat non-ASCII non-dash tokens as compound dashes in %s',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
    }
  );
});
