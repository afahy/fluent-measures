import { describe, expect, it } from 'vitest';
import { parseMeasurement } from '../src';

describe('unsupported weight units', () => {
  it.each([
    '12st 4lb',
    '12 stone 4 pounds',
    'twelve stone four pounds',
    '7 lb 8 oz',
    '7lbs 8oz',
    '3 kg 400 g',
    '11st 4lb',
    '12 stones 4 lb',
    '7 pounds 8 ounces',
    '7 lb 1 ounce',
    '3 kg 1 gram',
    '3 kg 400 grams',
    '12 STONE 4 LB',
    '12;st 4lb',
    '8 oz 7 lb',
    '7 lb; 8 oz',
    '8 oz; 7 lb',
    '12st; 4lb',
    '12 st 4;lb',
    'baby: 7 lb 8 oz',
    '10.1st 4lb',
    '1.1st 4lb',
    '111st 4lb',
    'stone 12, 4 lb',
    'oz 8, 7 lb',
    'kg 3, 400 g',
    'lb 7, 8 oz',
    'Stone: 12, lb: 4',
    'stone twelve, four pounds',
    'ounces 8; 7 lb',
    'stone 12 and 4 lb',
    '7 lb, oz 8',
    'lb 7; oz 8',
  ])('returns null instead of a partial weight in %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it('returns null when the weight type is given', () => {
    expect(parseMeasurement('12 st 4lb', { type: 'weight' })).toBeNull();
  });

  it('returns null with fuzzy too', () => {
    expect(parseMeasurement('7 lb 8 oz', { fuzzy: true })).toBeNull();
  });

  it('still returns null for an unsupported unit on its own', () => {
    expect(parseMeasurement('12 stone')).toBeNull();
  });

  it.each([
    '70 kg 5 days ago',
    'Oct 1st: 180 lbs',
    '21st birthday, 180 lbs',
    'May 31st, 180 lbs',
    'the 101st, 180 lbs',
  ])('rejects the complete entry %s (AFA-250)', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each([
    'stone age, 180 lbs',
    '2 big dogs, 180 lbs',
    '12 steps, 180 lbs',
    'I drink 8 oz of water, weight 180 lbs',
    'weight 180 lbs, ate 200 g of rice',
    '5G phone, 180 lbs',
    '16 oz steak; 180 lbs',
    'ate 200 g, then 3 times, 180 lbs',
    'Day 3 log: 180 lbs',
    '180 lbs, 5G phone',
    '180 lbs, 4G signal',
    '180 lbs, stone wall',
    'Water (oz): 64, weight 180 lbs',
    'Main St 12, 180 lbs',
    'Block G 5, 180 lbs',
  ])('rejects the complete entry %s (AFA-250)', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it('rejects unrelated unsupported-unit prose', () => {
    expect(parseMeasurement('gravel and stone, 50 lb bag')).toBeNull();
  });

  it('rejects unsupported fragments even with a height selector', () => {
    const raw = '12st 4lb, 5\'11"';
    expect(parseMeasurement(raw)).toBeNull();
    expect(parseMeasurement('180 cm, 7 lb 8 oz')).toBeNull();
  });

  it.each([
    '5 ft 8 oz',
    "5' 8 oz",
    '5 ft 8 ounces',
    '5 ft 8 g',
    '5 ft 8 st',
    '5 ft eight oz',
    '5 ft 1st place',
    '5 ft 11st',
  ])('rejects the complete entry %s (AFA-250)', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });
  it.each([
    ['5 ft 8', 68, 'in'],
    ['5 ft 8 in', 68, 'in'],
  ] as const)('reads %s as %s %s', (raw, value, unit) => {
    expect(parseMeasurement(raw)).toMatchObject({ value, unit });
  });

  it.each(['5 ft 8 oz 3 in', '5 ft 8 g 11 in'])('rejects the complete entry %s (AFA-250)', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each(['0 ft 8 oz', '5 ft 8 oz; 68 in', '5 ft 8 grams, 68 in'])('returns null for %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });
});

describe('a weight with a half before a part in an unsupported unit', () => {
  it.each(['kg 3 and a half, 400 g', 'lb 7 and a half, 8 oz'])('returns null for %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });
});
