import fc from 'fast-check';
import { env } from 'node:process';
import { describe, expect, it, vi } from 'vitest';
import { parseMeasurement, type MeasurementType, type ParseOptions, type Unit } from '../src';
import * as fastRegexModule from '../src/parseFastRegex';
import { parseFastRegex, type QualifiedMatch } from '../src/parseFastRegex';
import * as tokenizer from '../src/tokenize';
import * as numbers from '../src/wordsToNumber';
import { parseWithin, underStryker } from './timing';

const PARITY_RUNS = {
  numRuns: env.STRYKER_MUTATOR_WORKER === undefined ? 600 : 40,
  seed: 20261220,
};

describe('parseFastRegex direct behavior', () => {
  it.each([
    ['72,5 kg', [{ value: 72.5, unit: 'kg' }]],
    ['72,05 kg', [{ value: 72.05, unit: 'kg' }]],
    [',5 kg', [{ value: 0.5, unit: 'kg' }]],
    [',05 kg', [{ value: 0.05, unit: 'kg' }]],
    ['1,82 m', [{ value: 1.82, unit: 'm' }]],
    ['1,000 lbs', [{ value: 1000, unit: 'lb' }]],
    ['12,345 lbs', [{ value: 12345, unit: 'lb' }]],
    ['123,456 lbs', [{ value: 123456, unit: 'lb' }]],
    ['1,234,567 lbs', [{ value: 1234567, unit: 'lb' }]],
    ['1,234,56 kg', [{ value: 1234.56, unit: 'kg' }]],
    ['1,234,5 kg', [{ value: 1234.5, unit: 'kg' }]],
    ['1,234.56 kg', [{ value: 1234.56, unit: 'kg' }]],
    ['1234,5 kg', [{ value: 1234.5, unit: 'kg' }]],
    ['.5 m', [{ value: 0.5, unit: 'm' }]],
    ['6 ft.', [{ value: 6, unit: 'ft' }]],
    ['6 ft .', [{ value: 6, unit: 'ft' }]],
    ['6 ft. ', [{ value: 6, unit: 'ft' }]],
    ['6 FT.', [{ value: 6, unit: 'ft' }]],
    ['180 lbs.', [{ value: 180, unit: 'lb' }]],
    ['180-lbs', [{ value: 180, unit: 'lb' }]],
    ['180-cm.', [{ value: 180, unit: 'cm' }]],
    ['180\u00a0lbs', [{ value: 180, unit: 'lb' }]],
    ['180\u202fcm', [{ value: 180, unit: 'cm' }]],
    ['6’', [{ value: 6, unit: 'ft' }]],
    ['6 ’', [{ value: 6, unit: 'ft' }]],
    ['6′', [{ value: 6, unit: 'ft' }]],
    ['6 ′', [{ value: 6, unit: 'ft' }]],
    ['72”', [{ value: 72, unit: 'in' }]],
    ['72 ”', [{ value: 72, unit: 'in' }]],
    ['72″', [{ value: 72, unit: 'in' }]],
    ['72 ″', [{ value: 72, unit: 'in' }]],
    ["about 72''", [{ value: 72, unit: 'in' }]],
    ['about 72’’', [{ value: 72, unit: 'in' }]],
    ['about 72′′', [{ value: 72, unit: 'in' }]],
    ["about 72'’", [{ value: 72, unit: 'in' }]],
    ["about 72’'", [{ value: 72, unit: 'in' }]],
    ['weight 185#', [{ value: 185, unit: 'lb' }]],
    ['weight 185#.', [{ value: 185, unit: 'lb' }]],
    ['180 cm tall', [{ value: 180, unit: 'cm' }]],
    ['180 cm TALL', [{ value: 180, unit: 'cm' }]],
    ['180 cm tall.', [{ value: 180, unit: 'cm' }]],
    ['180 cm tall .', [{ value: 180, unit: 'cm' }]],
    ['180 cm tall   ', [{ value: 180, unit: 'cm' }]],
    ['180 cm. tall', [{ value: 180, unit: 'cm' }]],
    ['180 cm. tall.', [{ value: 180, unit: 'cm' }]],
    ['180 cm. tall .', [{ value: 180, unit: 'cm' }]],
    ["I'm 180 cm", [{ value: 180, unit: 'cm' }]],
    ["I'M 70 kg", [{ value: 70, unit: 'kg' }]],
    ['I’m 180 cm tall', [{ value: 180, unit: 'cm' }]],
    ['I am 180 cm tall.', [{ value: 180, unit: 'cm' }]],
    ['I am 70 kg.', [{ value: 70, unit: 'kg' }]],
    ['I weigh 180 lbs', [{ value: 180, unit: 'lb' }]],
    ['I WEIGH 72,5 kg.', [{ value: 72.5, unit: 'kg' }]],
    ['weigh in: 180 lbs', [{ value: 180, unit: 'lb' }]],
    ['WEIGH IN : 70 kg', [{ value: 70, unit: 'kg' }]],
    ['weigh-in: 180 lbs', [{ value: 180, unit: 'lb' }]],
    ['Weigh-In:70 kg', [{ value: 70, unit: 'kg' }]],
    ['height 180 cm', [{ value: 180, unit: 'cm' }]],
    ['HEIGHT: 180 cm', [{ value: 180, unit: 'cm' }]],
    ['height:180 cm', [{ value: 180, unit: 'cm' }]],
    ['height = 180 cm', [{ value: 180, unit: 'cm' }]],
    ['height=180 cm', [{ value: 180, unit: 'cm' }]],
    ['height is 180 cm', [{ value: 180, unit: 'cm' }]],
    ['my height 180 cm', [{ value: 180, unit: 'cm' }]],
    ['my height is 180 cm tall.', [{ value: 180, unit: 'cm' }]],
    ['my height: 180 cm', [{ value: 180, unit: 'cm' }]],
    ['my height = 180 cm', [{ value: 180, unit: 'cm' }]],
    ['weight 72,5 kg', [{ value: 72.5, unit: 'kg' }]],
    ['WEIGHT: 72,5 kg', [{ value: 72.5, unit: 'kg' }]],
    ['weight=72,5 kg', [{ value: 72.5, unit: 'kg' }]],
    ['weight:,5 kg', [{ value: 0.5, unit: 'kg' }]],
    ['my weight is 72 kg.', [{ value: 72, unit: 'kg' }]],
    ['my weight: 70 kg', [{ value: 70, unit: 'kg' }]],
    ['about 180 cm', [{ value: 180, unit: 'cm' }]],
    ['around 70 kg', [{ value: 70, unit: 'kg' }]],
    ['roughly 72,5 kg', [{ value: 72.5, unit: 'kg' }]],
    ['approximately 180 cm', [{ value: 180, unit: 'cm' }]],
    ['approx. 70 kg', [{ value: 70, unit: 'kg' }]],
    ['APPROX. 70 kg', [{ value: 70, unit: 'kg' }]],
    ['my weight is about 72,5 kg.', [{ value: 72.5, unit: 'kg' }]],
    ['weigh-in: approx. 180 lbs.', [{ value: 180, unit: 'lb' }]],
    ['180 cm.  ', [{ value: 180, unit: 'cm' }]],
    ['180  cm', [{ value: 180, unit: 'cm' }]],
    ["I'm  180 cm", [{ value: 180, unit: 'cm' }]],
    ['I  am 180 cm', [{ value: 180, unit: 'cm' }]],
    ['I  weigh 180 lbs', [{ value: 180, unit: 'lb' }]],
    ['I weigh  180 lbs', [{ value: 180, unit: 'lb' }]],
    ['weigh  in: 180 lbs', [{ value: 180, unit: 'lb' }]],
    ['my  weight 70 kg', [{ value: 70, unit: 'kg' }]],
    ['height  180 cm', [{ value: 180, unit: 'cm' }]],
    ['height  :  180 cm', [{ value: 180, unit: 'cm' }]],
    ['height is  180 cm', [{ value: 180, unit: 'cm' }]],
    ['about  180 cm', [{ value: 180, unit: 'cm' }]],
    ['weight 70 kg  ', [{ value: 70, unit: 'kg' }]],
    ['6 ft .  ', [{ value: 6, unit: 'ft' }]],
    ['180 cm  tall', [{ value: 180, unit: 'cm' }]],
    ['180 cm tall.  ', [{ value: 180, unit: 'cm' }]],
    ['180 cm tall  .', [{ value: 180, unit: 'cm' }]],
    ['180 cm tall .  ', [{ value: 180, unit: 'cm' }]],
  ] as readonly (readonly [string, QualifiedMatch[]])[])(
    'parses scalar %j on the Irregexp fast path',
    (raw, expected) => {
      expect(parseFastRegex(raw, undefined)).toEqual(expected);
    }
  );

  it.each([
    [
      '5’11”',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5’ 11”',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5′11″',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5’\u00a011”',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5’11’’',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5′11′′',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      "I'm about 5'11\" tall",
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      "I'm about 5'11\" tall.",
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5 ft, 11 in',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5 ft , 11 in',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5’, 11”',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '1 m, 80 cm',
      [
        { value: 1, unit: 'm' },
        { value: 80, unit: 'cm' },
      ],
    ],
    [
      '5-ft 11-in',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5-ft-11-in',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5-foot-11',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5-foot-0-inches',
      [
        { value: 5, unit: 'ft' },
        { value: 0, unit: 'in' },
      ],
    ],
    [
      '0-foot-11',
      [
        { value: 0, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5 ft-11',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5\'-11"',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5\'- 11"',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5 ft.-11',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5 ft and 11 in',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5 ft and 11',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '1 m and 80 cm',
      [
        { value: 1, unit: 'm' },
        { value: 80, unit: 'cm' },
      ],
    ],
    [
      '1 m and 80',
      [
        { value: 1, unit: 'm' },
        { value: 80, unit: 'cm' },
      ],
    ],
    [
      '5ft11,5in',
      [
        { value: 5, unit: 'ft' },
        { value: 11.5, unit: 'in' },
      ],
    ],
    [
      '5ft.5',
      [
        { value: 5, unit: 'ft' },
        { value: 5, unit: 'in' },
      ],
    ],
    [
      '5ft..5',
      [
        { value: 5, unit: 'ft' },
        { value: 0.5, unit: 'in' },
      ],
    ],
    [
      '1m.80',
      [
        { value: 1, unit: 'm' },
        { value: 80, unit: 'cm' },
      ],
    ],
    [
      '5 ft. 11.',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5 ft 11 in.',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5 ft 11 in .',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5 ft 11 in. tall.',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5\'11".',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5\'11" .',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '1 m 99.5 cm',
      [
        { value: 1, unit: 'm' },
        { value: 99.5, unit: 'cm' },
      ],
    ],
    [
      '5 ft 11.99 in',
      [
        { value: 5, unit: 'ft' },
        { value: 11.99, unit: 'in' },
      ],
    ],
    [
      '1,000 ft 5 in',
      [
        { value: 1000, unit: 'ft' },
        { value: 5, unit: 'in' },
      ],
    ],
    [
      '5 ft 0 in',
      [
        { value: 5, unit: 'ft' },
        { value: 0, unit: 'in' },
      ],
    ],
    [
      '5 ft,  11 in',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5 ft  ,  11 in',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5 ft-  11 in',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5 ft  11  in',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5 ft  and  11 in',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
  ] as readonly (readonly [string, QualifiedMatch[]])[])(
    'parses compound %j on the Irregexp fast path',
    (raw, expected) => {
      expect(parseFastRegex(raw, undefined)).toEqual(expected);
    }
  );

  it.each([
    ['weight 180 cm', undefined],
    ['WEIGHT 180 cm', undefined],
    ['height 70 kg', undefined],
    ['HEIGHT 70 kg', undefined],
    ['i weigh 180 cm', undefined],
    ['weigh in: 180 cm', undefined],
    ['weigh-in: 5’11”', undefined],
    ['my height is 70 kg', undefined],
    ['my weight: 5 ft 11 in', undefined],
    ['180 lbs tall', undefined],
    ['weight 70 kg tall.', undefined],
    ['6 ft..', undefined],
    ['6 ft. .', undefined],
    ['180-cm..', undefined],
    ['5 ft 11 in..', undefined],
    ['5 ft 11 in. .', undefined],
    ['5 ft, 11', undefined],
    ['5’, 11', undefined],
    ['1 m, 80', undefined],
    ['5.5 ft 6 in', undefined],
    ['5,5 ft 6 in', undefined],
    ['5 ft 12 in', undefined],
    ['5 ft 12', undefined],
    ['1 m 100 cm', undefined],
    ['1 m 100', undefined],
    ['about 5 ft 0', undefined],
    ["5'-0", undefined],
    ['1 m and 0', undefined],
    ['5’11”', 'weight'],
    ['weight 72,5 kg', 'height'],
    ['180 cm tall', 'weight'],
  ] as readonly (readonly [string, MeasurementType | undefined])[])(
    'returns null deterministically for %j (onlyType=%s)',
    (raw, onlyType) => {
      expect(parseFastRegex(raw, onlyType)).toBeNull();
    }
  );

  it.each([
    ' 180 cm',
    'not a measurement',
    'five feet eleven inches',
    'kg 70',
    '5-11',
    '5 1/2 ft',
    '5½ ft',
    '(180 cm)',
    'Height (in): 72',
    '5 ft (11 in)',
    '5\'11", 180 lbs',
    '5 ft, 180 lbs',
    '5 ft and 180 lbs',
    '70 kg, 180 cm',
    '5 ft 11 cm',
    '1 m 80 in',
    '180 cm 5',
    '180cm.5',
    '12 stone',
    '5 oz',
    '5 foots 10 inc',
    'approx 70 kg',
    'approx.,5 kg',
    'weight,5 kg',
    'weigh in 180 lbs',
    'weigh-in= 180 lbs',
    'weight 185 #',
    'weight 185-#',
    'weight 185##',
    "5-'",
    '5-’',
    '72-"',
    '72-”',
    '5\'-11-"',
    "about 72 ''",
    "about 72-''",
    'about 72""',
    'about 72””',
    'about 72\'"',
    'about 72"\'',
    "about 5' 11 ''",
    '5\' -11"',
    '5 ft - 11 in',
    '5 ft 11 tall',
    '6 ft. tall..',
    '6 ft. tall. .',
    '5\'11"..',
    "5'11..",
    '1.2.3 kg',
    '5 ft 1.2.3 in',
    '1234,567 kg',
    '12,34,567 kg',
    '1,2345 kg',
    ',500 kg',
    '1,234.5,6 kg',
    '1,234.5.6 kg',
    ',5.5 kg',
    '.5,5 kg',
    '5 ft 12,34,567 in',
    '1000000000000000 kg',
    '0000000000000001 kg',
    '5 ft 1000000000000000 in',
    '1,000,000,000,000,000 kg',
    '5´11´´',
    '180 ㎝',
    '70 ㎏',
    'ixm 180 cm',
    'ixweigh 180 lbs',
    'I weighx180 lbs',
    'weighxin: 180 lbs',
    'weigh inx: 180 lbs',
    'weigh in:x180 lbs',
    'myxweight 70 kg',
    'height:x180 cm',
    'height :x180 cm',
    'height isx180 cm',
    'about x180 cm',
    'x180 cm',
    '5 ft andx11 in',
    '5 ft,x11 in',
    '5 ft-x11 in',
    '6 ft .x',
    '180 cm tall.x',
    '180 cm tall .x',
  ])('bails out to the general parser for %j', raw => {
    expect(parseFastRegex(raw, undefined)).toBeUndefined();
  });
});

describe('parseMeasurement Irregexp fast path integration', () => {
  it.each([
    ['5’11”', undefined, 71, 'in', 'height'],
    ['5′11″', undefined, 71, 'in', 'height'],
    ['weight 72,5 kg', undefined, 72.5, 'kg', 'weight'],
    ["I'm about 5'11\" tall", undefined, 71, 'in', 'height'],
    ['5 ft, 11 in', undefined, 71, 'in', 'height'],
    ['5-ft 11-in', undefined, 71, 'in', 'height'],
    ['5-foot-11', undefined, 71, 'in', 'height'],
    ['1,82 m', undefined, 1.82, 'm', 'height'],
    ['180 cm tall', undefined, 180, 'cm', 'height'],
    ['6 ft.', undefined, 6, 'ft', 'height'],
    ['  \t 180 cm.  ', undefined, 180, 'cm', 'height'],
    ['  180  cm', undefined, 180, 'cm', 'height'],
    ['I weigh about 180 lbs.', undefined, 180, 'lb', 'weight'],
    ['5’11”', { normalizedUnit: 'cm' }, 180.34, 'cm', 'height'],
    ['weight 72,5 kg', { type: 'weight', normalizedUnit: 'kg' }, 72.5, 'kg', 'weight'],
    ['weight 72,5 kg', { defaultUnit: 'lb' }, 72.5, 'kg', 'weight'],
    ['5’11”', { fuzzy: true }, 71, 'in', 'height'],
  ] as readonly (readonly [string, ParseOptions | undefined, number, Unit, MeasurementType])[])(
    'parses %j without calling openTokens, tokenize, or readNumberTokens',
    (raw, options, value, unit, type) => {
      const openSpy = vi.spyOn(tokenizer, 'openTokens');
      const tokenizeSpy = vi.spyOn(tokenizer, 'tokenize');
      const numberSpy = vi.spyOn(numbers, 'readNumberTokens');
      try {
        const parsed = parseMeasurement(raw, options);
        expect(parsed).toMatchObject({ unit, type, raw });
        expect(parsed?.value).toBeCloseTo(value, 10);
        expect(openSpy).not.toHaveBeenCalled();
        expect(tokenizeSpy).not.toHaveBeenCalled();
        expect(numberSpy).not.toHaveBeenCalled();
      } finally {
        openSpy.mockRestore();
        tokenizeSpy.mockRestore();
        numberSpy.mockRestore();
      }
    }
  );

  it('skips parseFastRegex for plain ASCII inputs handled by parseAsciiFast', () => {
    const regexSpy = vi.spyOn(fastRegexModule, 'parseFastRegex');
    try {
      expect(parseMeasurement('175 cm')).toMatchObject({ value: 175, unit: 'cm', type: 'height' });
      expect(parseMeasurement('5\'11"')).toMatchObject({ value: 71, unit: 'in', type: 'height' });
      expect(regexSpy).not.toHaveBeenCalled();
    } finally {
      regexSpy.mockRestore();
    }
  });

  it('skips parseFastRegex for inputs without ASCII digits', () => {
    const regexSpy = vi.spyOn(fastRegexModule, 'parseFastRegex');
    try {
      expect(parseMeasurement('five feet eleven inches')).toMatchObject({
        value: 71,
        unit: 'in',
        type: 'height',
      });
      expect(regexSpy).not.toHaveBeenCalled();
    } finally {
      regexSpy.mockRestore();
    }
  });

  it.each([
    ['weigh in: one hundred eighty pounds', 180, 'lb', 'weight'],
    ['weigh-in: one hundred eighty pounds', 180, 'lb', 'weight'],
    ['height is five feet', 5, 'ft', 'height'],
    ['height: five feet', 5, 'ft', 'height'],
    ['my weight = roughly seventy kilos', 70, 'kg', 'weight'],
    ['roughly five feet', 5, 'ft', 'height'],
    ['one hundred eighty five#', 185, 'lb', 'weight'],
    ['1,234.56 ㎏', 1234.56, 'kg', 'weight'],
    ['1meter80㎝', 180, 'cm', 'height'],
    ['1metre80㎝', 180, 'cm', 'height'],
  ] as readonly (readonly [string, number, Unit, MeasurementType])[])(
    'falls back to the general parser for %j',
    (raw, value, unit, type) => {
      const openSpy = vi.spyOn(tokenizer, 'openTokens');
      try {
        const parsed = parseMeasurement(raw);
        expect(parsed).toMatchObject({ unit, type, raw });
        expect(parsed?.value).toBeCloseTo(value, 10);
        expect(openSpy).toHaveBeenCalled();
      } finally {
        openSpy.mockRestore();
      }
    }
  );

  it.each([
    'weigh in one hundred eighty pounds',
    'weigh in: five feet',
    'one hundred fifty pounds tall',
  ])('rejects %j on the general parser path', raw => {
    const openSpy = vi.spyOn(tokenizer, 'openTokens');
    try {
      expect(parseMeasurement(raw)).toBeNull();
      expect(openSpy).toHaveBeenCalled();
    } finally {
      openSpy.mockRestore();
    }
  });

  it('matches the general parser across generated grammar inputs and options', () => {
    expect.hasAssertions();
    const intro = fc.constantFrom(
      '',
      "I'm ",
      'i’m ',
      'I am ',
      'I weigh ',
      'weigh in: ',
      'weigh-in: ',
      'weigh-in:',
      'height ',
      'weight ',
      'my height is ',
      'my weight = ',
      'height:',
      'WEIGHT: '
    );
    const qual = fc.constantFrom('', 'about ', 'around ', 'roughly ', 'approximately ', 'approx. ');
    const num = fc.oneof(
      fc.integer({ min: 0, max: 300 }).map(String),
      fc
        .tuple(fc.integer({ min: 0, max: 99 }), fc.integer({ min: 0, max: 99 }))
        .map(([w, f]) => `${w},${f}`),
      fc
        .tuple(fc.integer({ min: 0, max: 99 }), fc.integer({ min: 0, max: 99 }))
        .map(([w, f]) => `${w}.${f}`),
      fc.constantFrom(
        '0',
        '0.0',
        '0,0',
        ',5',
        '.5',
        '5.0',
        '5,0',
        '1,000',
        '1,234,56',
        '1,234.56',
        '1234,5',
        '1234,567',
        '12,34,567',
        '1,2345',
        '1.2.3',
        ',500'
      )
    );
    const sep = fc.constantFrom('', ' ', '-', '\u00a0');
    const unit = fc.constantFrom(
      'ft',
      'ft.',
      'foot',
      'feet',
      "'",
      '’',
      '′',
      'in',
      'in.',
      'inch',
      'inches',
      '"',
      '”',
      '″',
      "''",
      '’’',
      '′′',
      'cm',
      'cm.',
      'm',
      'm.',
      'meter',
      'lb',
      'lbs',
      'lbs.',
      '#',
      'kg',
      'kg.',
      'oz',
      'foots'
    );
    const joiner = fc.constantFrom('', ' ', '-', '- ', ' - ', ', ', ' , ', ' and ', ',');
    const tail = fc.constantFrom(
      '',
      '.',
      ' .',
      '..',
      '. .',
      ' tall',
      ' tall.',
      ' tall .',
      ' tall..'
    );
    const candidate = fc.oneof(
      fc
        .tuple(intro, qual, num, sep, unit, tail)
        .map(([i, q, n1, s1, u1, t]) => `${i}${q}${n1}${s1}${u1}${t}`),
      fc
        .tuple(intro, qual, num, sep, unit, joiner, num, sep, fc.option(unit, { nil: '' }), tail)
        .map(
          ([i, q, n1, s1, u1, j, n2, s2, u2, t]) => `${i}${q}${n1}${s1}${u1}${j}${n2}${s2}${u2}${t}`
        )
    );
    const options = fc.constantFrom<ParseOptions | undefined>(
      undefined,
      {},
      { type: 'height' },
      { type: 'weight' },
      { defaultUnit: 'in' },
      { defaultUnit: 'kg' },
      { normalizedUnit: 'cm' },
      { normalizedUnit: 'kg' },
      { fuzzy: true }
    );

    const original = fastRegexModule.parseFastRegex;
    let hits = 0;
    const spy = vi.spyOn(fastRegexModule, 'parseFastRegex');
    try {
      fc.assert(
        fc.property(candidate, options, (raw, opts) => {
          spy.mockClear();
          spy.mockImplementation(original);
          const fastResult = parseMeasurement(raw, opts);
          hits += Number(
            spy.mock.results.some(entry => entry.type === 'return' && entry.value !== undefined)
          );
          spy.mockImplementation(() => undefined);
          const generalResult = parseMeasurement(raw, opts);
          expect(fastResult).toEqual(generalResult);
        }),
        PARITY_RUNS
      );
      expect(hits).toBeGreaterThan(PARITY_RUNS.numRuns / 10);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('parseFastRegex linear-time worst-case bounds', () => {
  it.skipIf(underStryker).each([
    ['long spaces after height introducer', `height${' '.repeat(100_000)}x`],
    ['long spaces after height introducer with digit', `height${' '.repeat(100_000)}1x`],
    ['long spaces after i introducer', `i${' '.repeat(100_000)}x`],
    ['long spaces after i introducer with digit', `i${' '.repeat(100_000)}1x`],
    ['long spaces after about qualifier', `about${' '.repeat(100_000)}x`],
    ['long spaces after about qualifier with digit', `about${' '.repeat(100_000)}1x`],
    ['long digit run before unit', `weight 1${'0'.repeat(100_000)} lbs`],
    ['long comma-digit run before unit', `weight ${'1,'.repeat(50_000)}1 kg`],
    ['long spaces before invalid tail after unit', `180 cm${' '.repeat(100_000)}x`],
    ['long spaces before invalid tail after tall', `180 cm tall${' '.repeat(100_000)}x`],
    ['long spaces between compound parts', `5 ft${' '.repeat(100_000)}11 in!`],
    ['repeated curly-quote measurements', '5’11” '.repeat(20_000)],
  ] as const)('rejects %s in linear time', (_name, raw) => {
    expect(parseWithin(raw, 500, { maxLength: Infinity })).toBeNull();
  });
});
