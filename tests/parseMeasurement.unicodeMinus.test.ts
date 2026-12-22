import { describe, expect, it } from 'vitest';
import { parseMeasurement } from '../src';

describe('Unicode minus signs', () => {
  it.each([
    ['−5 ft', {}],
    ['﹣5 ft', {}],
    ['－5 ft', {}],
    ['−½ lb', {}],
    ['−.5 kg', {}],
    ['−,5 kg', {}],
    ['kg−70.5', {}],
    ['Weight: −70 kg', {}],
    ['−5 ft 11 in', {}],
    ['−180', { type: 'height', defaultUnit: 'in' }],
  ] as const)('returns null for %s with %o', (raw, options) => {
    expect(parseMeasurement(raw, options)).toBeNull();
  });

  it.each([
    ['150 lbs−180 lbs', {}],
    ['150 lbs −180 lbs', {}],
    ['70 kg﹣80 kg', {}],
    ['150 − 180 lbs', {}],
    ['150−180 lbs', {}],
    ['5−11', { type: 'height' }],
    ['Height: 180 cm (−2 cm)', {}],
    ['½ lb−180 lbs', {}],
  ] as const)('keeps returning null for %s with %o', (raw, options) => {
    expect(parseMeasurement(raw, options)).toBeNull();
  });

  it.each([
    ['Height − 180 cm', {}],
    ['180 cm−70 kg', { type: 'weight' }],
  ] as const)('rejects the complete entry %s (AFA-250)', (raw, options) => {
    expect(parseMeasurement(raw, options)).toBeNull();
  });
  it.each([
    ['5 ft −11 in', {}, 71, 'in'],
    ['5 ft−11', {}, 71, 'in'],
  ] as const)('keeps reading %s with %o as %s %s', (raw, options, value, unit) => {
    expect(parseMeasurement(raw, options)).toMatchObject({ value, unit });
  });

  it.each(['1 m−80 cm', 'one m−80 cm'])('keeps the parts of %s', raw => {
    expect(parseMeasurement(raw)?.matches).toEqual([
      { value: 1, unit: 'm' },
      { value: 80, unit: 'cm' },
    ]);
  });
});

describe('dashes next to surrogates', () => {
  it('reads a dash above U+FFFF between two parts', () => {
    expect(parseMeasurement('5 ft \u{10ead}11 in')).toMatchObject({ value: 71, unit: 'in' });
    expect(parseMeasurement('5 ft\u{10ead}11 in')).toMatchObject({ value: 71, unit: 'in' });
    expect(parseMeasurement('1 m \u{10ead}56 cm')).toMatchObject({ value: 156, unit: 'cm' });
    expect(parseMeasurement('5 ft \u{10eac}11 in')).toBeNull();
  });

  it.each(['-', '\u2011', '–', '—', '−', '﹣', '－', '\u{10ead}'])(
    'rejects an unpaired surrogate next to the dash %j',
    dash => {
      expect.assertions(13);
      expect(parseMeasurement(`5 ft${dash}11 in`)?.value).toBe(71);
      for (const surrogate of ['\ud800', '\udbff', '\udc00', '\udfff'])
        for (const separator of [
          `${surrogate}${dash}`,
          ` ${surrogate}${dash}`,
          ` ${dash}${surrogate}`,
        ])
          expect(parseMeasurement(`5 ft${separator}11 in`)).toBeNull();
    }
  );
});
