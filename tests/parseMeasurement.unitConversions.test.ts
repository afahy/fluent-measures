import { describe, expect, it } from 'vitest';
import { parseMeasurement, type ParseOptions, type Unit } from '../src';

const SIZES: Array<Partial<Record<Unit, number>>> = [
  { ft: 30.48, in: 2.54, cm: 1, m: 100 },
  { lb: 0.45359237, kg: 1 },
];
const PAIRS = SIZES.flatMap(sizes =>
  Object.entries(sizes).flatMap(([from, fromSize]) =>
    Object.entries(sizes).map(([to, toSize]) => [from, to as Unit, fromSize / toSize] as const)
  )
);

describe('unit conversions', () => {
  it.each([
    ['6 ft', { normalizedUnit: 'm' }, 1.8288, 'm'],
    ['5\' 11"', { normalizedUnit: 'm' }, 1.8034, 'm'],
    ['1.8 m', { normalizedUnit: 'in' }, 180 / 2.54, 'in'],
    ['1 m 80 cm', {}, 180, 'cm'],
  ] as const)('reads %s with %o as %s %s', (raw, options, value, unit) => {
    const result = parseMeasurement(raw, options);
    expect(result?.unit).toBe(unit);
    expect(result?.value).toBeCloseTo(value, 10);
  });

  it.each(PAIRS)('converts 1 %s to %s', (from, to, factor) => {
    const result = parseMeasurement(`1 ${from}`, { normalizedUnit: to });
    expect(result?.unit).toBe(to);
    expect(result?.value).toBeCloseTo(factor, 10);
  });

  it.each([
    ['2 meters 5 centimeters', 205, 'cm'],
    ['5 ft 11 in', 71, 'in'],
    ['5 ft 0 in', 60, 'in'],
  ] as const)('reads %s as %s %s', (raw, value, unit) => {
    expect(parseMeasurement(raw)).toMatchObject({ value, unit, type: 'height' });
  });

  it.each([
    ['6 ft', 'kg'],
    ['180 lbs', 'cm'],
    ['72 in', 'lb'],
  ] as const)('returns null for %s with normalizedUnit %s', (raw, normalizedUnit) => {
    expect(parseMeasurement(raw, { normalizedUnit })).toBeNull();
  });

  it.each([
    ['6 ft, 80 kg', 'kg', 80, 'weight'],
    ['6 ft, 180 lbs', 'kg', 81.6466266, 'weight'],
    ['80 kg, 6 ft', 'cm', 182.88, 'height'],
  ] as const)('reads %s with normalizedUnit %s as %s', (raw, normalizedUnit, value, type) => {
    const result = parseMeasurement(raw, { normalizedUnit });
    expect(result).toMatchObject({ unit: normalizedUnit, type });
    expect(result?.value).toBeCloseTo(value, 10);
  });

  it.each([
    ['6 ft', { type: 'height', normalizedUnit: 'kg' }, 'normalizedUnit kg is not a height unit'],
    ['hello', { type: 'height', normalizedUnit: 'kg' }, 'normalizedUnit kg is not a height unit'],
    ['80 kg', { type: 'weight', normalizedUnit: 'cm' }, 'normalizedUnit cm is not a weight unit'],
  ] as const)('throws for %s with %o', (raw, options: ParseOptions, message) => {
    expect(() => parseMeasurement(raw, options)).toThrow(message);
  });

  it.each([
    ['hello', { allowUnqualified: true }],
    ['72', { allowUnqualified: true, normalizedUnit: 'cm' }],
  ] as const)('throws for %s with retired options %o', (raw, options) => {
    expect(() => parseMeasurement(raw, options as unknown as ParseOptions)).toThrow(Error);
    expect(() => parseMeasurement(raw, options as unknown as ParseOptions)).toThrow(
      /allowUnqualified/
    );
    expect(() => parseMeasurement(raw, options as unknown as ParseOptions)).toThrow(/defaultUnit/);
  });

  it('reports contradicting options when the complete-entry stream retains a comma', () => {
    expect(() => parseMeasurement(',', { type: 'height', normalizedUnit: 'kg' })).toThrow(
      'normalizedUnit kg is not a height unit'
    );
  });

  it('still rejects a lone comma with default options', () => {
    expect(parseMeasurement(',')).toBeNull();
  });

  it('validates contradictory options before empty input', () => {
    expect(() => parseMeasurement('', { type: 'height', normalizedUnit: 'kg' })).toThrow(
      'normalizedUnit kg is not a height unit'
    );
  });

  it('rejects an unselected pair when type is empty', () => {
    const options = { type: '', normalizedUnit: 'kg' } as unknown as ParseOptions;
    expect(parseMeasurement('6 ft', options)).toBeNull();
  });

  it('rejects an invalid normalizedUnit before parsing', () => {
    const options = { normalizedUnit: 'st' } as unknown as ParseOptions;
    expect(() => parseMeasurement('6 ft', options)).toThrow(TypeError);
    expect(() => parseMeasurement('6 ft', options)).toThrow(/normalizedUnit/);
  });

  it('keeps a normalizedUnit of the requested type', () => {
    const result = parseMeasurement('80 kg', { type: 'weight', normalizedUnit: 'lb' });
    expect(result?.unit).toBe('lb');
    expect(result?.value).toBeCloseTo(80 / 0.45359237, 10);
  });
});
