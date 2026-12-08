import { describe, expect, it } from 'vitest';
import { parseMeasurement, type ParseOptions } from '../src';

describe('extra text after a number', () => {
  it.each([
    ['180 lbs', { type: 'height', defaultUnit: 'in' }],
    ['180 cm', { type: 'weight', defaultUnit: 'lb' }],
    ['180 giraffes', { type: 'weight', defaultUnit: 'lb' }],
    ['5 11', { type: 'height', defaultUnit: 'in' }],
    ['1e3', { type: 'weight', defaultUnit: 'lb' }],
    ['5.5.5 kg', {}],
    ['5.5.5', { type: 'weight', defaultUnit: 'lb' }],
  ] as const)('returns null for %s with %o', (raw, options: ParseOptions) => {
    expect(parseMeasurement(raw, options)).toBeNull();
  });

  it.each([
    ['72', { type: 'height', defaultUnit: 'in' }, 72, 'in', 'height'],
    ['180', { type: 'weight', defaultUnit: 'kg' }, 180, 'kg', 'weight'],
    ['180 lbs', { type: 'weight', defaultUnit: 'kg' }, 180, 'lb', 'weight'],
  ] as const)('reads %s with %o as %s %s', (raw, options: ParseOptions, value, unit, type) => {
    expect(parseMeasurement(raw, options)).toMatchObject({ value, unit, type });
  });
});
