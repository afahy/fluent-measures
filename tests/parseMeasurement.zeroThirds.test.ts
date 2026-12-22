import { describe, expect, it } from 'vitest';
import { type MeasurementType, parseMeasurement, type ParsedValue, type Unit } from '../src';

const summary = (result: ParsedValue | null): string | null =>
  result && [result.value, result.unit].join(' ');
const SLASHES = ['/', '⁄'];

describe('zero thirds before a slash', () => {
  it.each(SLASHES)('starts a new number after a space, with the slash %s', slash => {
    const read = (raw: string): string | null => summary(parseMeasurement(raw.replace('/', slash)));
    expect(read('ft 5 1 ↉/2 in')).toBe('60.5 in');
    expect(read('ft:5 1 ↉/2')).toBe('60.5 in');
    expect(read('ft:5 1 ↉↉/20')).toBe('60.5 in');
    expect(read('ft:5 1 ↉↉↉/200')).toBe('60.5 in');
    expect(read('1 ↉/2 kg')).toBe('0.5 kg');
    expect(read('5 1 ↉/2 ft')).toBeNull();
    expect(read('5 1 ↉↉/20 kg')).toBeNull();
    expect(read('5 1 ↉↉/20 ft')).toBeNull();
    expect(read('5 1 ↉↉↉/200 kg')).toBeNull();
    expect(read('1 ↉ 1 ↉/2 kg')).toBeNull();
  });

  it.each(SLASHES)('starts it before every digit of the number, with the slash %s', slash => {
    const read = (raw: string, type?: MeasurementType): string | null =>
      summary(parseMeasurement(raw.replace('↉/', `↉${slash}`), { type }));
    expect(read('ft:5 10 ↉/20')).toBe('60.5 in');
    expect(read('ft:5 100 ↉/200')).toBe('60.5 in');
    expect(read('ft 5 11 ↉/20 in')).toBe('60.55 in');
    expect(read('5 10 ↉/20 kg')).toBeNull();
    expect(read('5 100 ↉/200 kg')).toBeNull();
    expect(read('5 ft / 11 ↉/20 kg', 'height')).toBeNull();
    expect(read('5 ft / 11 ↉/20 kg', 'weight')).toBeNull();
    expect(read('5 ft, 11 ↉/20 kg', 'height')).toBe('5 ft');
    expect(read('5 ft, 11 ↉/20 kg', 'weight')).toBe('0.55 kg');
  });

  it.each(SLASHES)('continues the number without a space, with the slash %s', slash => {
    expect(summary(parseMeasurement(`5 1↉${slash}2 ft`))).toBe('5.5 ft');
    expect(summary(parseMeasurement(`5 1${slash}2 ft`))).toBe('5.5 ft');
    expect(summary(parseMeasurement(`ft:5 1${slash}2`))).toBe('5.5 ft');
    expect(summary(parseMeasurement(`ft:5 1 1${slash}2`))).toBe('61.5 in');
    expect(parseMeasurement(`5 1 1${slash}2 ft`)).toBeNull();
  });

  it('keeps the matches of the two numbers', () => {
    const part = (value: number, unit: Unit): { value: number; unit: Unit } => ({ value, unit });
    expect(parseMeasurement('ft:5 1 ↉/2')?.matches).toEqual([part(5, 'ft'), part(0.5, 'in')]);
    expect(parseMeasurement('5 1↉/2 ft')?.matches).toEqual([part(5.5, 'ft')]);
  });

  it.each(SLASHES)('rejects it after a slash between two measurements, with %s', slash => {
    expect.assertions(8);
    for (const type of ['height', 'weight'] as const) {
      const fraction = `1${slash}2`;
      expect(parseMeasurement(`5 ft / 1 ↉${slash}2 kg`, { type })).toBeNull();
      expect(parseMeasurement(`5 ft / 1 ↉↉${slash}20 kg`, { type })).toBeNull();
      expect(summary(parseMeasurement(`5 ft / ${fraction} kg`, { type }))).toBe(
        type === 'height' ? '5 ft' : '0.5 kg'
      );
      expect(summary(parseMeasurement(`5 ft / 1 ${fraction} kg`, { type }))).toBe(
        type === 'height' ? '5 ft' : '1.5 kg'
      );
    }
  });

  it.each([',', ';'])('reads it after %s between two measurements', separator => {
    expect.assertions(6);
    for (const slash of SLASHES) {
      const raw = `5 ft${separator} 1 ↉${slash}2 kg`;
      expect(summary(parseMeasurement(raw, { type: 'height' }))).toBe('5 ft');
      expect(summary(parseMeasurement(raw, { type: 'weight' }))).toBe('0.5 kg');
      expect(parseMeasurement(raw)).toBeNull();
    }
  });
});
