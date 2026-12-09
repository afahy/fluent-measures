import { describe, expect, it } from 'vitest';
import { parseMeasurement, type ParseOptions } from '../src';

describe('fraction boundaries', () => {
  it.each(['5/2-180 lbs', '5.5 ½ ft', '5½2 lb'])(
    'rejects the malformed fraction or range in %s',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
    }
  );

  it.each(['5 ft (10/180 lbs)', '5 ft, 10/180 lbs'])(
    'preserves the approved proper-fraction weight in %s',
    raw => {
      expect(parseMeasurement(raw, { type: 'weight' })).toMatchObject({
        value: 0.05555555555555555,
        unit: 'lb',
        type: 'weight',
        matches: [{ value: 0.05555555555555555, unit: 'lb' }],
      });
    }
  );

  it('rejects a numeric run with two slash separators', () => {
    expect(parseMeasurement('1⁄2/180 lbs')).toBeNull();
  });

  it.each([
    '180-5/2 lbs',
    '5/2 – 180 lbs',
    '180 – 5/2 lbs',
    '5⁄2-180 lbs',
    '5.5½ ft',
    '.5 ½ ft',
    ',5 ½ ft',
    'feet 5.5 ½',
    '5.5 ¼ ft',
    '5½20 lb',
    '5½2.5 lb',
    '½2 lb',
    '５½２ lb',
  ])('rejects the same invalid boundary in %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each(['1/2/180 lbs', '1/2⁄180 lbs', '1⁄2⁄180 lbs'])(
    'rejects the complete entry %s (AFA-250)',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
    }
  );

  it.each(['5 (ft) 10/180 lbs', '5 [ft] 10/180 lbs'])(
    'rejects the complete entry %s (AFA-250)',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
    }
  );
  it.each([
    '5 feet (10/180 lbs)',
    '5 foot [10/180 lbs]',
    '5ft (10/180lbs)',
    '5 FT, 10/180 LBS',
    "5' (10/180 lbs)",
    '60" (10/180 lbs)',
  ])('preserves a proper fraction after punctuation in %s', raw => {
    expect(parseMeasurement(raw, { type: 'weight' })).toMatchObject({
      value: 0.05555555555555555,
      unit: 'lb',
    });
  });

  it.each(['5 ft, 1/2 lbs', '5 ft (1/2 lbs)'])(
    'preserves a half-pound weight after punctuation in %s',
    raw => {
      expect(parseMeasurement(raw, { type: 'weight' })).toMatchObject({ value: 0.5, unit: 'lb' });
    }
  );

  it.each(['left (1/2 lbs)', 'heft (1/2 lbs)', 'weight, 1/2 lbs'])(
    'rejects the complete entry %s (AFA-250)',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
    }
  );
  it.each([
    ["5' (1/2 in)", 60.5],
    ['6 ft, 1/2 in', 72.5],
    ['6 feet, 1/2 inch', 72.5],
    ['6 foot (1/2 inches)', 72.5],
    ['6 ft, 1/2"', 72.5],
    ['6 ft, 1⁄2″', 72.5],
    ["6 ft, 1/2''", 72.5],
  ] as const)('keeps the explicit fraction of an inch in %s', (raw, value) => {
    expect(parseMeasurement(raw, { type: 'height' })).toMatchObject({ value, unit: 'in' });
  });

  it.each(['"weight" (1/2 lbs)', 'weight "today", 1/2 lbs'])(
    'rejects the complete entry %s (AFA-250)',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
    }
  );

  it.each([
    "5'10/180-190 lbs",
    '5 ft 10/180-190 lbs',
    '5 feet 10/180–190 lbs',
    "five'10/180-190 lbs",
    '5 FOOT 10/180-190 lbs',
  ])('rejects the complete entry %s (AFA-250)', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each(['180-5/2 lbs; 70 kg'])('rejects the complete entry %s (AFA-250)', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });
  it.each(['5/2-180 lbs; 70 kg'])(
    'rejects a malformed range before a later measurement in %s',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
    }
  );

  it('normalizes the approved fractional weight', () => {
    expect(parseMeasurement('5 ft (10/180 lbs)', { normalizedUnit: 'kg' })).toMatchObject({
      value: 0.02519957611111111,
      unit: 'kg',
      matches: [{ value: 0.05555555555555555, unit: 'lb' }],
    });
  });

  it('keeps the independent height before a fractional weight', () => {
    expect(parseMeasurement('5 ft (10/180 lbs)', { type: 'height' })).toMatchObject({
      value: 5,
      unit: 'ft',
      matches: [{ value: 5, unit: 'ft' }],
    });
  });

  it('rejects malformed Unicode fractions during unqualified inference', () => {
    expect(parseMeasurement('5½2', { type: 'weight', defaultUnit: 'lb' })).toBeNull();
    expect(parseMeasurement('5.5 ½', { type: 'height', defaultUnit: 'in' })).toBeNull();
    expect(parseMeasurement('5½', { type: 'weight', defaultUnit: 'lb' })).toMatchObject({
      value: 5.5,
      unit: 'lb',
    });
  });

  it('preserves valid fractional shorthand and rejects an invalid endpoint', () => {
    expect(parseMeasurement('5-1/2', { type: 'height' })).toMatchObject({
      value: 60.5,
      unit: 'in',
    });
    expect(parseMeasurement('5-5/2', { type: 'height' })).toBeNull();
  });

  it.each([
    '1/2-3/4 lb',
    '1⁄2-3⁄4 lb',
    '1/2 - 3/4 lb',
    '1/2–3/4 lb',
    '1/2-1 1/2 lb',
    '1 1/2-2 1/2 lb',
    '5.5 ½-6 ft',
    '5½2-6 ft',
    '1/2-5/2 lb',
    'kg 5/2-180',
    '5/2-1/2 lb',
  ])('omits every endpoint of the fraction range in %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each(['1/2-3/4 lb; actual 70 kg', '1/2-3/4 lb; actual 2 lb', '6 ft 1/2-3/4 11 in'])(
    'rejects the complete entry %s (AFA-250)',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
    }
  );

  it.each([
    "5'10/180-190½ lbs",
    "5'10/180-190 1/2 lbs",
    "5'10/180-3/4 lbs",
    "5'10/180-190½",
    '5 ft 10/180-190½ lbs',
    '5′10/180-190 1⁄2 lbs',
  ])('rejects the complete entry %s (AFA-250)', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it('rejects an integer range surrounded by inch fragments', () => {
    expect(parseMeasurement("5'10/180-190 11 in", { type: 'height' })).toBeNull();
  });

  it.each([
    '6 ft 1/2-3/4 lbs',
    '6 ft 1/2-3/4 in',
    '6 ft 1/2-3/4',
    '6 ft 1/2-3/4 elevenin',
    '6 ft 1/2-3/4 eleven"foo',
  ])('rejects the complete entry %s (AFA-250)', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each([
    '6 ft 1/2-1 1/2 11 in',
    '6 ft 1/2-3/4 eleven in',
    '6 ft 1/2-3/4 ELEVEN INCHES',
    '6 ft 1/2-3/4 11"',
    "6 ft 1/2-3/4 11''",
  ])('rejects the complete entry %s (AFA-250)', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each(['5.5 ½-180. lbs', '5½2-180. lbs', '5/2-180. lbs', '5½2–180. lbs'])(
    'omits malformed fractional ranges with trailing punctuation in %s',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
    }
  );

  it.each(['5.5½ 1/2 lb', '5.5 ½ 1⁄2 lb', '3 5.5½ 1/2 lb'])(
    'rejects the complete entry %s (AFA-250)',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
    }
  );
});

it.each([
  ['5 (ft) 10/180 lbs', { type: 'weight' }],
  ['5 [ft] 10/180 lbs', { type: 'weight' }],
  ["5'10/180-190 lbs", { type: 'height' }],
  ['5 ft 10/180-190 lbs', { type: 'height' }],
  ['5 feet 10/180–190 lbs', { type: 'height' }],
  ["five'10/180-190 lbs", { type: 'height' }],
  ['5 FOOT 10/180-190 lbs', { type: 'height' }],
  ["5'10/180-190½ lbs", { type: 'height' }],
  ["5'10/180-190 1/2 lbs", { type: 'height' }],
  ["5'10/180-3/4 lbs", { type: 'height' }],
  ["5'10/180-190½", { type: 'height' }],
  ['5 ft 10/180-190½ lbs', { type: 'height' }],
  ['5′10/180-190 1⁄2 lbs', { type: 'height' }],
  ['6 ft 1/2-3/4 lbs', { type: 'height' }],
  ['6 ft 1/2-3/4 in', { type: 'height' }],
  ['6 ft 1/2-3/4', { type: 'height' }],
  ['6 ft 1/2-3/4 elevenin', { type: 'height' }],
  ['6 ft 1/2-3/4 eleven"foo', { type: 'height' }],
  ['6 ft 1/2-1 1/2 11 in', { type: 'height' }],
  ['6 ft 1/2-3/4 eleven in', { type: 'height' }],
  ['6 ft 1/2-3/4 ELEVEN INCHES', { type: 'height' }],
  ['6 ft 1/2-3/4 11"', { type: 'height' }],
  ["6 ft 1/2-3/4 11''", { type: 'height' }],
] as const)('rejects incomplete entry %s with original options %j', (raw, options) => {
  expect(parseMeasurement(raw, options)).toBeNull();
});

it.each([
  ['5 ft, (10⁄180 lbs)', { type: 'weight' }],
  ['weight (1/2 lbs)', {}],
  ['6 ft (1/2) in', { type: 'height' }],
] as const)('rejects the wrapped %s', (raw, options: ParseOptions) => {
  expect(parseMeasurement(raw, options)).toBeNull();
});
