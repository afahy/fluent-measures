import { describe, expect, it } from 'vitest';
import { parseMeasurement, type ParseOptions } from '../src';
import { parseWithin, underStryker } from './timing';

const unicode = (raw: string): string => raw.replace(/-(?=[\d.])/g, '−');

describe('signed parts', () => {
  it.each([
    '150 lbs-180 lbs',
    '70 kg-80 kg',
    '5 ft 11 in-6 ft 1 in',
    "5'-6'",
    '72"-74"',
    '5\'11"-6\'1"',
  ])('returns null for the range %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each(['5"-5 in', '5″-5 in', '5”-5 in', '5＂-5 in', '5 "-5 in'])(
    'rejects equal independent heights in %s',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
    }
  );

  it('rejects a signed weight after a height', () => {
    expect(parseMeasurement('6\'1"-185 lbs', { type: 'weight' })).toBeNull();
  });

  it('reads 1 m-80 cm as one height', () => {
    expect(parseMeasurement('1 m-80 cm')).toMatchObject({
      value: 180,
      unit: 'cm',
      matches: [
        { value: 1, unit: 'm' },
        { value: 80, unit: 'cm' },
      ],
    });
  });

  const signed = [
    '150 lbs -180 lbs',
    '[-5 kg] 70 kg',
    '180 lbs, -2 kg',
    'Height: 180 cm (-2 cm)',
    'lost -5 lbs, now 180 lbs',
    '-12st 4lb',
    '-12 st 4 lb',
    '-10 stone 4 pounds',
    'stone -12, 4 lb',
    '-1 m 80 cm',
    '-2 m 5 cm',
    '-70 kg (154 lbs)',
    '-1.8 m (5 ft 11 in)',
    '-5 ft 6 ft',
    'kg -5 (was 75 kg)',
    'delta -2 kg, weight 70 kg',
    'delta kg -2, weight 70 kg',
    'age 28, kg: -5, 180 lbs',
    'record 0; kg -5, now 70 kg',
    'age 28 kg: -5',
    'age 28 (kg) -5',
    '-5 kg, 180;lbs',
    'kg; 70, -5 kg',
    '-12;st 4lb',
    '7 lb -8;oz',
    'kg 3, -400 g',
    '--12 st 4 lb',
    'stone --12, 4 lb',
    '1 m -80 cm',
    '5 ft -11 in',
    '5" -5 in',
  ];
  it.each(signed)('returns null for %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each(signed.map(unicode).filter(raw => /^\D*−/.test(raw)))(
    'returns null for the Unicode form %s',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
    }
  );

  it('rejects a signed height before a weight', () => {
    expect(parseMeasurement('-5 ft, 150 lbs')).toBeNull();
  });

  it.each([
    ['-5 feet', {}],
    ['kg-70.5', {}],
    ['150 lbs - 180 lbs', {}],
    ['150-180 lbs', {}],
    ['72" - 74"', {}],
    ['-5;feet 11 inches', {}],
  ] as const)('keeps returning null for %s with %o', (raw, options: ParseOptions) => {
    expect(parseMeasurement(raw, options)).toBeNull();
  });

  it.each([
    ['record 0; kg 70', {}],
    ['0 feet; actual 1.8 meters', {}],
    ['invalid -5 ft; actual 180 cm', {}],
    ['temp -5, weight 70 kg', {}],
    ['in -5 degrees, 70 kg', {}],
    ['temp=-5, kg=72', {}],
    ['Change: -2, kg: 70', {}],
    ['score -2, in: 72', {}],
    ['Delta: -2; lbs: 180', {}],
    ['-3 kg=70', {}],
    ['offset -3 (kg) 70', {}],
    ['Main St -12, 180 lbs', {}],
    ['g -2, 70 kg', {}],
    ['-x st 4 lb', {}],
    ['-approx kg, 70 kg', {}],
    ['-1st 70 kg', {}],
    ['-8 oz of water, 70 kg', {}],
    ['5 and ft -11', {}],
  ] as const)('rejects the complete entry %s (AFA-250)', (raw, options) => {
    expect(parseMeasurement(raw, options)).toBeNull();
  });
  it.each([
    ['5 ft-11', {}, 71, 'in'],
    ['5\'-11"', {}, 71, 'in'],
    ['5-foot-11', {}, 71, 'in'],
  ] as const)('keeps reading %s with %o as %s %s', (raw, options: ParseOptions, value, unit) => {
    expect(parseMeasurement(raw, options)).toMatchObject({ value, unit });
  });

  it('rejects a signed weight before a height', () => {
    expect(parseMeasurement('-12 st, 6 ft')).toBeNull();
  });

  it('returns null for a signed part across a semicolon', () => {
    expect(parseMeasurement('6 ft -5;ft')).toBeNull();
  });

  it('rejects unknown signed fragments before weight', () => {
    expect(parseMeasurement('x--5 kg, 70 kg')).toBeNull();
  });

  it.each(['180 cm = -82 kg', '72 in: -180 lbs', '1;m-80 cm', '1;;m-80 cm', '5 ft 11; -2 cm'])(
    'rejects the complete entry %s (AFA-250)',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
    }
  );

  it('rejects equal independent weights with a semicolon before the unit', () => {
    expect(parseMeasurement('180;lbs-180 lbs')).toBeNull();
  });

  it.skipIf(underStryker)('reads many signed label values quickly', () => {
    expect(parseWithin('kg: -5 '.repeat(20_000), 4000, { maxLength: Infinity })).toBeNull();
  });

  it('rejects negative bare inches instead of retaining the feet', () => {
    expect(parseMeasurement('5 ft -11')).toBeNull();
  });

  describe('marked labels with signed values of the other type', () => {
    it.each([
      ['Height (in): -82 kg, 72 in', {}],
      ['Height (in): -82 kg, 72 in', { type: 'height' }],
      ['in: -180 lbs, 72 in', {}],
      ['Weigh in: -180 lbs, 72 in', {}],
      ['cm: -5 lbs, 180 cm', {}],
      ['kg: -6 ft, 70 kg', {}],
      ['kg: -6 ft, 70 kg', { type: 'weight' }],
    ] as const)('rejects the complete entry %s (AFA-250)', (raw, options) => {
      expect(parseMeasurement(raw, options)).toBeNull();
    });
  });

  describe('semicolon joins before a number', () => {
    it.each([
      ['70 kg;5 ft-11 in', {}],
      ['1 ; m-80 cm', {}],
      [';1 m-80 cm', {}],
      ['180 ; lbs-180 lbs', {}],
    ] as const)('rejects the complete entry %s (AFA-250)', (raw, options) => {
      expect(parseMeasurement(raw, options)).toBeNull();
    });
    it.each([['70 kg;5 ft-11 in', { type: 'height' }, 71, 'in']] as const)(
      'reads %s with %o as %s %s',
      (raw, options: ParseOptions, value, unit) => {
        expect(parseMeasurement(raw, options)).toMatchObject({ value, unit });
      }
    );
  });

  it('returns null for 70 kg;180 lbs-180 lbs', () => {
    expect(parseMeasurement('70 kg;180 lbs-180 lbs')).toBeNull();
  });

  describe('signed number words after labels', () => {
    it.each([
      ['180 cm = -twenty five kg', {}],
      ['180 cm = -twenty five kg', { type: 'height' }],
      ['72 in: -one eighty lbs', {}],
    ] as const)('rejects the complete entry %s (AFA-250)', (raw, options) => {
      expect(parseMeasurement(raw, options)).toBeNull();
    });
  });

  it.each([
    'age 28 kg: -1000000000000000000000',
    '-twenty five kg',
    '-forty-five kg',
    '-one hundred eighty lbs',
    'stone -twenty five, 4 lb',
    'age 28 kg: --5',
    '"kg-70"',
  ])('returns null for %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });
});

describe('a sign on the first word of a phrase', () => {
  it.each([
    '-a hundred kg',
    '-an eighty kg',
    'stone -a hundred, 4 lb',
    'age 28 kg: -a hundred',
    '12 lb -twenty five oz',
    '70 kg -5 hundred g',
    '12 lb -a hundred oz',
    '12 lbs -5 and a half oz',
    '−a hundred kg',
    '﹣an eighty kg',
    '−a-hundred kg',
    '-a hundred kg, 70 kg',
    'kg -a hundred, 70 kg',
    '70 kg, kg -a hundred',
    '70 kg -a hundred; kg',
  ])('returns null for %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each([
    '-a lbs five',
    '-a 12 lb',
    '-a; hundred kg',
    '-5 12 kg',
    '-and 5 kg',
    'kg twenty -five',
    '-a hundred kg; 70 kg',
    '70 kg one; -eighty kg',
  ])('rejects the complete entry %s (AFA-250)', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });
  it.each([['a hundred kg', 100, 'kg']] as const)('reads %s as %s %s', (raw, value, unit) => {
    expect(parseMeasurement(raw)).toMatchObject({ value, unit });
  });
});
