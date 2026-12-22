import { describe, expect, it } from 'vitest';
import { parseMeasurement, parseMeasurements, parseMeasurementsColumnar } from '../src';

describe('dotted capital I in a unit after a closing quote', () => {
  it.each([
    ['five’İnch: 5', 65, 5],
    ['five’I\u0307nch: 5', 65, 5],
    ['five’i\u0307nch: 5', 65, 5],
    ['five’i\u0307nches 5', 65, 5],
    ['five’i\u0307ch: 5', 65, 5],
    ['six ’I\u0307nches 10', 82, 6],
  ])('reads %j as feet and inches with fuzzy only', (raw, value, feet) => {
    const expected = {
      value,
      unit: 'in',
      type: 'height',
      raw,
      matches: [
        { value: feet, unit: 'ft' },
        { value: value - feet * 12, unit: 'in' },
      ],
    };
    expect(parseMeasurement(raw, { fuzzy: true })).toEqual(expected);
    expect(parseMeasurements([raw], { fuzzy: true })).toEqual([expected]);
    expect(Array.from(parseMeasurementsColumnar([raw], { fuzzy: true }).values)).toEqual([value]);
    expect(parseMeasurement(raw)).toBeNull();
    expect(parseMeasurement(raw, { fuzzy: false })).toBeNull();
    expect(parseMeasurement(raw, { fuzzy: true, type: 'weight' })).toBeNull();
  });

  it('rejects the same words with two errors in the unit', () => {
    expect(parseMeasurement('five’i\u0307nchs: 5', { fuzzy: true })).toBeNull();
  });
});
