import { describe, expect, it } from 'vitest';
import { parseMeasurement } from '../src';

describe('spoken numbers', () => {
  it.each([
    ['one-eighty pounds', {}, 180, 'lb'],
    ['one sixty lbs', {}, 160, 'lb'],
    ['two twenty-five lbs', {}, 225, 'lb'],
    ['five-eleven', { type: 'height' }, 71, 'in'],
    ['six-two', { type: 'height' }, 74, 'in'],
  ] as const)('reads %s with %o as %s %s', (raw, options, value, unit) => {
    expect(parseMeasurement(raw, options)).toMatchObject({ value, unit });
  });

  it.each([
    ['one hundred fifty pounds', {}, 150, 'lb'],
    ['seventy-two inches', {}, 72, 'in'],
    ['five foot ten', { type: 'height' }, 70, 'in'],
    ['twenty one kg', {}, 21, 'kg'],
    ['10-5', { type: 'height' }, 125, 'in'],
  ] as const)('keeps reading %s with %o as %s %s', (raw, options, value, unit) => {
    expect(parseMeasurement(raw, options)).toMatchObject({ value, unit });
  });

  it.each([
    ['five-eleven', {}],
    ['5-11', {}],
    ['five-twelve', { type: 'height' }],
    ['twenty-one', { type: 'height' }],
    ['two-ten', { type: 'height' }],
    ['nine-eleven', { type: 'height' }],
    ['three-and', { type: 'height' }],
    ['5.0-11', { type: 'height' }],
    ['five-eleven-two', { type: 'height' }],
  ] as const)('returns null for %s with %o', (raw, options) => {
    expect(parseMeasurement(raw, options)).toBeNull();
  });
});
