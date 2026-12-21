import { describe, it, expect, vi } from 'vitest';
import { parseMeasurement } from '../src';
import * as numberSpan from '../src/numberSpan';
import * as tokenizer from '../src/tokenize';
import { closeTokens, curKind, openTokens } from '../src/tokenize';

describe('measurement number phrases', () => {
  it.each([
    ['one hundred fifty pounds', 150],
    ['one hundred and 50 pounds', 150],
    ['twenty-one pounds', 21],
    ['ten and one pounds', 11],
    ['1 hundred and fifty pounds', 150],
    ['one thousand two hundred and fifty pounds', 1250],
    ['a thousand pounds', 1000],
    ['thousand pounds', 1000],
    ['five point-five pounds', 5.5],
    ['five point 5000000000000000 pounds', 5.5],
    ['one and a half-hundred pounds', 150],
    ['1-hundred pounds', 100],
    ['1-point-5 pounds', 1.5],
    ['I weigh one hundred fifty pounds', 150],
  ])('parses the complete phrase in %s', (raw, value) => {
    expect(parseMeasurement(raw)).toEqual({
      value,
      unit: 'lb',
      type: 'weight',
      raw,
      matches: [{ value, unit: 'lb' }],
    });
  });

  it.each([
    '140 and 150 pounds',
    '5 11 inches',
    '20 and 5 pounds',
    'one and two pounds',
    'one hundred and 150 pounds',
    'one hundred and two hundred pounds',
    '5 hundred and 6 hundred pounds',
    'one thousand and two thousand pounds',
    'ten twenty pounds',
    'five twenty hundred pounds',
    'one hundred 100 pounds',
    'one a pounds',
    'one an pounds',
    'one and a half five pounds',
  ])('rejects the complete entry %s (AFA-250)', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each([
    ['one hundred and .5 pounds', 100.5],
    ['.5 hundred pounds', 50],
    ['one hundred and .25 pounds', 100.25],
    ['.5 pounds', 0.5],
  ])('includes leading-dot decimals in %s', (raw, value) => {
    expect(parseMeasurement(raw)).toEqual({
      value,
      unit: 'lb',
      type: 'weight',
      raw,
      matches: [{ value, unit: 'lb' }],
    });
  });

  it('stops at an already matched unit', () => {
    const result = parseMeasurement('1 meter twenty one centimeters');
    expect(result?.value).toBe(121);
    expect(result?.unit).toBe('cm');
    expect(result?.matches).toEqual([
      { value: 1, unit: 'm' },
      { value: 21, unit: 'cm' },
    ]);
  });

  it('keeps adjacent digits and the number after a unit working', () => {
    expect(parseMeasurement('72.5 kg')?.value).toBe(72.5);
    expect(parseMeasurement('pounds 50')?.value).toBe(50);
    expect(parseMeasurement('zero pounds')).toBeNull();
    expect(parseMeasurement('zero and zero pounds')).toBeNull();
    expect(parseMeasurement('-5 feet')).toBeNull();
  });

  it.each([
    ['1 hundred fifty', 150],
    ['.5 hundred', 50],
    ['one hundred thousand two hundred fifty', 100250],
  ])('parses complete unqualified phrases in %s', (raw, value) => {
    expect(parseMeasurement(raw, { type: 'weight', defaultUnit: 'lb' })?.value).toBe(value);
  });

  it.each([
    ['1 ', '1 '.repeat(1000) + '1 pounds'],
    ['1 and ', '1 ' + 'and '.repeat(1000) + '1 pounds'],
  ])('bounds phrase parsing work for a long run of %s', (_label, raw) => {
    const parser = vi.spyOn(numberSpan, 'readNumberSpan');
    const adv = vi.spyOn(tokenizer, 'advance');
    try {
      expect(parseMeasurement(raw, { maxLength: Infinity })).toBeNull();
      expect(parser.mock.calls.length).toBeGreaterThan(0);
      expect(parser.mock.calls.length).toBeLessThanOrEqual(2);
      expect(adv.mock.calls.length).toBeLessThan(20);
    } finally {
      parser.mockRestore();
      adv.mockRestore();
    }
  });

  it('rejects a leading run of and without calling readNumberSpan', () => {
    const raw = 'and '.repeat(1000) + '1 pounds';
    const parser = vi.spyOn(numberSpan, 'readNumberSpan');
    try {
      expect(parseMeasurement(raw, { maxLength: Infinity })).toBeNull();
      expect(parser).not.toHaveBeenCalled();
    } finally {
      parser.mockRestore();
    }
  });

  it('handles single-token boundaries and nested cursor frames in readNumberSpan', () => {
    expect(parseMeasurement('a-five pounds')?.value).toBe(5);
    openTokens('a', false, 0);
    try {
      expect(curKind()).toBeGreaterThan(0);
      expect(numberSpan.readNumberSpan(false)).toBeNull();
    } finally {
      closeTokens();
    }
    expect(parseMeasurement('a five pounds')?.value).toBe(5);
    openTokens('a', false, 0);
    try {
      expect(curKind()).toBeGreaterThan(0);
      expect(numberSpan.readNumberSpan(false)).toBeNull();
    } finally {
      closeTokens();
    }
    expect(parseMeasurement('5-hundred pounds')?.value).toBe(500);
    expect(parseMeasurement('5-', { defaultUnit: 'lb' })).toBeNull();
    openTokens('half', false, 0);
    try {
      expect(curKind()).toBeGreaterThan(0);
      expect(numberSpan.readNumberSpan(false)).toBeNull();
      openTokens('5', false, 0);
      try {
        expect(curKind()).toBeGreaterThan(0);
        expect(numberSpan.readNumberSpan(false)).toBe(5);
      } finally {
        closeTokens();
      }
    } finally {
      closeTokens();
    }
  });

  it('handles streaming decimal, half, and hyphenated phrase edge cases', () => {
    expect(parseMeasurement('ft five-.')?.value).toBe(5);
    expect(parseMeasurement('ft five point 0 and a half')?.value).toBe(5.5);
    expect(parseMeasurement('ft five point 5 and a half')).toBeNull();
    expect(parseMeasurement('ft five point and a half')).toBeNull();
    expect(parseMeasurement('ft five half')).toBeNull();
    expect(parseMeasurement('ft five a half')).toBeNull();
    expect(parseMeasurement('ft five a two')?.value).toBe(62);
    expect(parseMeasurement('ft five a foo')).toBeNull();
    expect(parseMeasurement('ft five point five half')).toBeNull();
    expect(parseMeasurement('ft five point five a half')).toBeNull();
    expect(parseMeasurement('ft five and a half thousand')?.value).toBe(5500);
    expect(parseMeasurement('ft five and a half thousand 5 in')?.value).toBe(66005);
    expect(parseMeasurement('ft five and a half thousand in')).toBeNull();
    expect(parseMeasurement('ft five and a half 5')).toBeNull();
    expect(parseMeasurement('ft five point five 5')?.value).toBe(5.55);
    expect(parseMeasurement('ft five point five twenty')).toBeNull();
    expect(parseMeasurement('ft five point five and 70 kg', { type: 'height' })?.value).toBe(5.5);
    expect(
      parseMeasurement('ft five point 0 and a half and 70 kg', { type: 'height' })?.value
    ).toBe(5.5);
    expect(parseMeasurement('ft 5.-5')).toBeNull();
    expect(parseMeasurement('ft 5.-five')?.value).toBe(65);
    expect(parseMeasurement('ft 5-5.')).toBeNull();
    expect(parseMeasurement('ft five-5.')?.value).toBe(65);
    expect(parseMeasurement('ft one hundred 5.-5')).toBeNull();
    expect(parseMeasurement('ft one hundred 5-5.')).toBeNull();
    expect(parseMeasurement('ft five and a two')?.value).toBe(62);
    expect(parseMeasurement('0.0003 thousand 0.7 point 5 lb')?.value).toBe(1.5);
    expect(parseMeasurement('one hundred and a five pounds')).toBeNull();
    expect(parseMeasurement('five point 0 twenty a half lb')).toBeNull();
    expect(parseMeasurement('5 -ft')).toBeNull();
    expect(parseMeasurement('70 kg (1.80 m) tall', { type: 'height' })?.value).toBe(1.8);
    expect(parseMeasurement('5 ft (kg) 70', { type: 'weight' })?.value).toBe(70);
    expect(parseMeasurement('5 ft 11 (kg 70)', { type: 'height' })?.value).toBe(71);
    expect(parseMeasurement('5 ft point five')?.value).toBe(60.5);
    expect(parseMeasurement(`1${'0'.repeat(308)} ft, 70 kg`, { normalizedUnit: 'kg' })?.value).toBe(
      70
    );
    expect(parseMeasurement('5 ft (180', { defaultUnit: 'cm' })).toBeNull();
    expect(parseMeasurement('29. kg')?.value).toBe(29);
    expect(parseMeasurement("1,234,567''")?.value).toBe(1234567);
  });

  it('validates bare weigh-in labels, prefix-unit pairs, and unit dashes', () => {
    expect(parseMeasurement('weigh m: 180 lbs')).toBeNull();
    expect(parseMeasurement('weigh inches: 180 lbs')).toBeNull();
    expect(parseMeasurement('weigh ": 180 lbs')).toBeNull();
    expect(parseMeasurement('weigh in.: 180 lbs')).toBeNull();
    expect(parseMeasurement('weigh x: 180 lbs')).toBeNull();
    expect(parseMeasurement('weigh x in: 180 lbs')).toBeNull();
    expect(parseMeasurement('lb one hundred and 5 ft', { type: 'weight' })?.value).toBe(100);
    expect(parseMeasurement('5-(lb)')).toBeNull();
    expect(parseMeasurement('5-#')).toBeNull();
    expect(parseMeasurement('180 (#)')?.value).toBe(180);
    expect(parseMeasurement('180 ( # )')).toBeNull();
    expect(parseMeasurement('(#) 180')).toBeNull();
    expect(parseMeasurement('weight 5 ft')).toBeNull();
    expect(parseMeasurement('5 ft. .')).toBeNull();
    expect(parseMeasurement('ft one hundred and')).toBeNull();
    expect(parseMeasurement('kg one thousand and')).toBeNull();
    expect(parseMeasurement('lb: two hundred and')).toBeNull();
    expect(parseMeasurement('m: one hundred and')).toBeNull();
    expect(parseMeasurement('kg 70 point 0 and a half (cm) 180', { type: 'height' })).toBeNull();
    expect(parseMeasurement('kg 70 point 0 and a half (cm) 180', { type: 'weight' })).toBeNull();
    expect(parseMeasurement('ft 5 point 0 and a half hundred in: 1')).toBeNull();
    expect(
      parseMeasurement('kg one hundred and 5 point 0 and a half cm', { type: 'weight' })?.value
    ).toBe(100);
    expect(
      parseMeasurement('70 point 0 and a half kg, m: 1 cm: 80', { type: 'height' })?.value
    ).toBe(180);
  });
});
