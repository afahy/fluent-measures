import { describe, expect, it } from 'vitest';
import { parseMeasurement } from '../src';

describe('a zero before a unit', () => {
  it.each(['0 cm, 1.8 m', '0 kg, 80 lb', '0 lb 80 kg', '0 cm; 180 in', '0 kg 70 lb'])(
    'rejects the complete entry %s (AFA-250)',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
    }
  );

  it.each(['0 feet; actual 1.8 meters', 'record 0; kg 70', '0 kg 70', 'record 0; kg 70 lb'])(
    'rejects the complete entry %s (AFA-250)',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
    }
  );
  it.each([
    ['0-foot-11', 11, 'in'],
    ['5-foot-0-inches', 60, 'in'],
  ] as const)('keeps reading %s as %s %s', (raw, value, unit) => {
    expect(parseMeasurement(raw)).toMatchObject({ value, unit });
  });

  it('rejects two positive readings after an introductory word', () => {
    expect(parseMeasurement('about kg 72 lbs 159')).toBeNull();
  });

  it.each([
    ['1 m 0 cm 80 kg', {}],
    ['1 m 0 cm 80 kg', { type: 'height' }],
  ] as const)('rejects the complete entry %s (AFA-250)', (raw, options) => {
    expect(parseMeasurement(raw, options)).toBeNull();
  });

  it('returns null for a zero weight before a height, read as a weight', () => {
    expect(parseMeasurement('0 lbs 70 feet', { type: 'weight' })).toBeNull();
  });

  it('returns null for a zero weight before a part in stone', () => {
    expect(parseMeasurement('0 kg 70 st')).toBeNull();
  });
});
