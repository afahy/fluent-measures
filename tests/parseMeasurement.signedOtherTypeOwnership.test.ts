import { describe, expect, it } from 'vitest';
import { parseMeasurement, type ParseOptions } from '../src';

const weightOptions: ParseOptions[] = [{}, { type: 'weight' }, { normalizedUnit: 'kg' }];

describe.each(weightOptions)('signed other-type ownership with %o', options => {
  it.each(['kg -6 ft, 70 kg', 'kilograms -6 ft, 70 kg'])(
    'rejects the complete entry %s (AFA-250)',
    raw => {
      expect(parseMeasurement(raw, options)).toBeNull();
    }
  );

  it.each([
    'kg -six feet, 70 kg',
    'kg -six and a half feet, 70 kg',
    'kg -6.5 ft, 70 kg',
    'kg -1/2 ft, 70 kg',
    "kg -6', 70 kg",
    'pounds -180 cm, 70 kg',
    'kg; -6 ft, 70 kg',
    'kg -6; ft, 70 kg',
    'kg -6 ft; actual 70 kg',
    'record kg -6 ft, weight 70 kg',
  ])('rejects the complete entry %s (AFA-250)', raw => {
    expect(parseMeasurement(raw, options)).toBeNull();
  });
});

describe('signed other-type ownership controls', () => {
  it.each([
    ['70 kg; kg -6 ft, 80 kg', {}],
    ['70 kg; kg -6 ft, 80 kg', { type: 'weight' }],
    ['180 cm; centimeters -180 lbs, 190 cm', {}],
    ['180 cm; centimeters -180 lbs, 190 cm', { type: 'height' }],
  ] as const)('retains the disagreement in %s with %o', (raw, options) => {
    expect(parseMeasurement(raw, options)).toBeNull();
  });

  it.each([
    'kg 6 ft, 70 kg',
    'kilograms 6 ft, 70 kg',
    '-5 ft, 150 lbs',
    'kg: -6 ft, 70 kg',
    'in: -180 lbs, 72 in',
    'centimeters -180 lbs, 180 cm',
    'feet -70 kg, 6 ft',
    'in -5 degrees, 70 kg',
    'record 0; kg 70',
    'kg -5; actual 70 kg',
    '70 kg, kg; -5 lb; actual 80 kg',
  ])('rejects the complete entry %s (AFA-250)', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each([
    'kg -6, 70 kg',
    'kg -6 kg, 70 kg',
    'kg -6 pounds, 70 kg',
    'kg -6 grams, 70 kg',
    'kg -6 ft, -70 kg',
    'feet -5 inches, 6 ft',
  ])('rejects the signed field in %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it('keeps a rejected height rejected when height is requested', () => {
    expect(parseMeasurement('kg -6 ft, 70 kg', { type: 'height' })).toBeNull();
  });

  it('rejects signed fragments even with fuzzy units', () => {
    expect(parseMeasurement('kg -6 foots, 70 kg', { fuzzy: true })).toBeNull();
  });

  it('rejects an owned signed value without a following unit with fuzzy on', () => {
    expect(parseMeasurement('pound-0.75', { fuzzy: true })).toBeNull();
  });

  it('rejects signed other-type fragments before conversion', () => {
    expect(parseMeasurement('kg -6 ft, 150 lbs', { normalizedUnit: 'kg' })).toBeNull();
  });

  it.each([
    [{}, 1000, 'ft'],
    [{ type: 'height' }, 1000, 'ft'],
    [{ normalizedUnit: 'cm' }, 30480, 'cm'],
    [{ fuzzy: true }, 1000, 'ft'],
    [{ type: 'height', defaultUnit: 'cm' }, 1000, 'ft'],
  ] as const)('rejects the signed fragment with %o', (options, _value, _unit) => {
    expect(parseMeasurement("1000,' ′-11pound", options)).toBeNull();
  });
});
