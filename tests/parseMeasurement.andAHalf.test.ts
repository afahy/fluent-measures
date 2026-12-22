import { describe, expect, it } from 'vitest';
import { parseMeasurement } from '../src';

describe('and a half', () => {
  it.each([
    ['5 foot 10 and a half', 70.5, 'in'],
    ['1 and a half meters', 1.5, 'm'],
    ['six and a half feet', 6.5, 'ft'],
    ['5 foot 10 and a half inches', 70.5, 'in'],
    ['five foot eleven and a half', 71.5, 'in'],
    ['seventy and a half kg', 70.5, 'kg'],
  ] as const)('reads %s as %s %s', (raw, value, unit) => {
    expect(parseMeasurement(raw)).toMatchObject({ value, unit });
  });

  it.each([
    '5 ft and a half-hour walk',
    '5 ft 10 and a hat',
    '5 ft 10 and the half',
    '5 ft 10 a half',
  ])('rejects the complete entry %s (AFA-250 policy revision)', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });
  it.each([
    ['one hundred and 50 pounds', 150, 'lb'],
    ['5 foot 10 inches', 70, 'in'],
    ['a hundred and sixty pounds', 160, 'lb'],
  ] as const)('keeps reading %s as %s %s', (raw, value, unit) => {
    expect(parseMeasurement(raw)).toMatchObject({ value, unit });
  });

  it.each(['1.5 and a half m', 'a half inch', 'and a half feet'])('returns null for %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it('returns null for many copies of "and a half"', () => {
    expect(
      parseMeasurement(`1${' and a half'.repeat(10_000)} m`, { maxLength: Infinity })
    ).toBeNull();
  });

  it.each([
    'two and a half thousand; lbs',
    '5 ft 10 and a half, hundred eighty lbs',
    'two and a half; thousand lbs',
    '6 and a half; ft',
    'and a half thousand pounds',
  ])('rejects the complete entry %s (AFA-250 policy revision)', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });
  it.each([
    ['two and a half thousand pounds', 2500, 'lb'],
    ['2 and a half thousand lbs', 2500, 'lb'],
    ['five and a half hundred pounds', 550, 'lb'],
    ['two and a half hundred thousand pounds', 250_000, 'lb'],
    ['one hundred and a half thousand lbs', 100_500, 'lb'],
  ] as const)('reads %s as %s %s', (raw, value, unit) => {
    expect(parseMeasurement(raw)).toMatchObject({ value, unit });
  });

  it.each([
    'two thousand and a half hundred lbs',
    'one thousand and a half thousand pounds',
    'two and a half thousand thousand lbs',
    'two and a half thousand hundred lbs',
    '1.5 and a half thousand lbs',
    '-2 and a half thousand lbs',
    '-2; and a half thousand lbs',
  ])('returns null for %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each([
    '-2 and a half ft 4',
    '-2 and a half thousand ft 4',
    '70 kg -2 and a half thousand lbs',
  ])('returns null for the signed part in %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each([
    'five and a ft',
    'five and a hundred ft',
    'one hundred and a five ft',
    '5 and a 6 ft',
    'ft five and a hundred',
    'five point zero and a ft',
    'ft five point zero and a 6',
  ])('returns null for an article without half in %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it('rejects the malformed half phrase instead of borrowing the final value', () => {
    expect(parseMeasurement('1.5 and a half thousand ft 4')).toBeNull();
  });

  it('returns null for a stone amount before another weight part', () => {
    expect(parseMeasurement('stone two and a half thousand lb')).toBeNull();
  });
});
