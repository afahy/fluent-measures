import { describe, expect, it } from 'vitest';
import { parseMeasurement, type ParseOptions } from '../src';

const weightOptions: ParseOptions[] = [{}, { type: 'weight' }];

describe.each(weightOptions)('weight number ownership across comma boundaries with %o', options => {
  it('rejects a signed part before another field', () => {
    const raw = 'stone -5 lb; actual 70 kg';
    expect(parseMeasurement(raw, options)).toBeNull();
  });

  it.each([
    'stone twenty, 4 lb',
    'stone one hundred, 4 lb',
    'stone twenty, 4 pounds',
    'grams twenty, 4 kg',
    'stone twenty, 4lb',
    'stone twenty, 1/2 lb',
    'stone twenty, 1 lb',
    'stone twenty, 9 lb',
    'stone one hundred, 50 lb',
    'stone: twenty, 4 lb',
  ])('rejects both parts in %s', raw => {
    expect(parseMeasurement(raw, options)).toBeNull();
  });

  it.each([
    'kg -twenty, 5 grams; actual 70 kg',
    'kg -twenty five, 5 grams; actual 70 kg',
    'kg -a hundred, 5 grams; actual 70 kg',
    'kg: -twenty, 5 grams; actual 70 kg',
    'lb -one hundred, 5 oz; actual 70 kg',
    'kg -twenty, 5; grams; actual 70 kg',
  ])('keeps a signed unit-first weight connected in %s', raw => {
    expect(parseMeasurement(raw, options)).toBeNull();
  });

  it.each([
    'kg -twenty five 5 grams; actual 70 kg',
    'kg -20 5 grams; actual 70 kg',
    'kg -twenty five,5 grams; actual 70 kg',
    'kg -twenty five; 5 grams; actual 70 kg',
  ])('rejects the incomplete weight without a comma boundary in %s', raw => {
    expect(parseMeasurement(raw, options)).toBeNull();
  });
});
