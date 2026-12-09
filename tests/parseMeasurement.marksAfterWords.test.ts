import { describe, expect, it } from 'vitest';
import { parseMeasurement } from '../src';

describe('a mark right after a word', () => {
  it.each([
    [`5' 10 and a half"`, 70.5, 'in'],
    [`5'10 and a half"`, 70.5, 'in'],
    [`5 ft 10 and a half"`, 70.5, 'in'],
    [`six and a half'`, 6.5, 'ft'],
    [`5′ 10 and a half″`, 70.5, 'in'],
    [`5' ten"`, 70, 'in'],
    [`five' ten"`, 70, 'in'],
    [`5 foot ten"`, 70, 'in'],
    [`six foot two"`, 74, 'in'],
    [`5' ten and a half"`, 70.5, 'in'],
    [`I'm five' ten"`, 70, 'in'],
    [`six'`, 6, 'ft'],
    [`ten"`, 10, 'in'],
    [`twenty-five"`, 25, 'in'],
    [`six-and-a-half'`, 6.5, 'ft'],
    [`6-and-a-half"`, 6.5, 'in'],
    [`twenty-five-and-a-half'`, 25.5, 'ft'],
    [`five'-10"`, 70, 'in'],
  ] as const)('reads %s as %s %s', (raw, value, unit) => {
    expect(parseMeasurement(raw)).toMatchObject({ value, unit });
  });

  it.each([
    "tone' 5 ft",
    "don't 5 ft",
    "one's 180 lbs",
    'size and a half\' 5"',
    '"it\'s five" 5 ft',
  ])('rejects the complete entry %s (AFA-250)', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });
  it.each([
    [`5' 10.5"`, 70.5, 'in'],
    [`5' 10 1/2"`, 70.5, 'in'],
    [`5' 10 and a half in`, 70.5, 'in'],
  ] as const)('keeps reading %s as %s %s', (raw, value, unit) => {
    expect(parseMeasurement(raw)).toMatchObject({ value, unit });
  });

  it.each([
    `model "one" 180`,
    `"ten" 5`,
    `'one' 5`,
    `half' 5`,
    `the other half' 5`,
    `half" 5`,
    `"twenty five"`,
    `'twenty five' 7`,
    `model "one hundred" 180`,
    `he said "about ten" 5`,
    `"it's five"`,
    `"ten"-5 kg`,
    `−five'`,
    `﹣five"`,
    `−five feet`,
  ])('returns null for %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });
});
