import { describe, expect, it } from 'vitest';
import { parseMeasurement, type ParsedValue, type ParseOptions } from '../src';
import { countWork } from './parserWork';

function parseOnce(raw: string, options?: ParseOptions): ParsedValue | null {
  const [result, work] = countWork(() => parseMeasurement(raw, options));
  expect(work.scans).toBe(1);
  expect(work.reads).toBeLessThan(60 + 4 * work.tokens);
  return result;
}

function parsePlain(raw: string): ParsedValue | null {
  const [result, work] = countWork(() => parseMeasurement(raw));
  expect(work.scans).toBe(0);
  return result;
}

describe('complete-entry number work', () => {
  it('reads the metadata for each additional number word once', () => {
    const [short, shortWork] = countWork(() => parseMeasurement('one hundred fifty pounds'));
    const [long, longWork] = countWork(() =>
      parseMeasurement('nine hundred ninety nine thousand nine hundred ninety nine pounds')
    );
    expect(short).toMatchObject({ value: 150, unit: 'lb' });
    expect(long).toMatchObject({ value: 999_999, unit: 'lb' });
    expect(longWork.reads - shortWork.reads).toBeLessThanOrEqual(6);
  });

  it.each([
    ['70 kilograms', 70],
    ['eighty kilograms', 80],
    ['½ kg', 0.5],
  ] as const)('takes the number and unit together in %s', (raw, value) => {
    const [result, work] = countWork(() => parseMeasurement(raw));
    expect(result).toEqual({
      raw,
      value,
      unit: 'kg',
      type: 'weight',
      matches: [{ value, unit: 'kg' }],
    });
    expect(work.reads).toBeLessThanOrEqual(14);
  });

  it.each([
    ['six feet', 6, 'ft'],
    ['5 1/2 ft', 5.5, 'ft'],
    ['1¼ m', 1.25, 'm'],
  ] as const)('stops looking for a suffix at the end of %s', (raw, value, unit) => {
    const [result, work] = countWork(() => parseMeasurement(raw));
    expect(result).toMatchObject({ value, unit });
    expect(work.reads).toBeLessThanOrEqual(11);
  });

  it('avoids fuzzy lookups for zero in a compound height', () => {
    const [result, work] = countWork(() => parseMeasurement('0 m 5 cm', { fuzzy: true }));
    expect(result).toMatchObject({ value: 5, unit: 'cm' });
    expect(work.lookups).toBeLessThanOrEqual(work.tokens);
  });

  it.each([8, 16, 32])('bounds prefix-compound work for %i repeated values', count => {
    const raw = `ft ${'1 '.repeat(count)}1`;
    expect(parseOnce(raw)).toBeNull();
  });
  it.each([8, 16, 32])('bounds bare-pair work for %i repeated conjunctions', count => {
    const raw = `5 ft ${'1 and '.repeat(count)}1 pounds`;
    expect(parseOnce(raw, { type: 'height' })).toBeNull();
  });
  it.each([8, 16, 32])('bounds decimal split work for %i repeated values', count => {
    expect.hasAssertions();
    for (const raw of [
      `ft ${'1 '.repeat(count)}eleven point five`,
      `5 ft ${'1 and '.repeat(count)}one point five pounds`,
    ]) {
      expect(parseOnce(raw, { type: 'height' })).toBeNull();
    }
  });
});

describe('complete prefix-pair reader work', () => {
  it.each([8, 16, 32])('bounds prefix-pair work for %i conjunctions', count => {
    expect.hasAssertions();
    for (const prefix of ['kg 1 and ', 'cm: 1 and ']) {
      const raw = prefix + '1 and '.repeat(count) + '1 pounds';
      expect(parseOnce(raw, { type: 'weight' })).toBeNull();
    }
  });
});

describe('complete prefix scalar reader work', () => {
  it.each([
    ['kg seventy two', 72, 'kg', 'weight'],
    ['kg seventy two.', 72, 'kg', 'weight'],
    ['m: one point eight', 1.8, 'm', 'height'],
    ['ft a hundred and five', 105, 'ft', 'height'],
    ['ft five and a half', 5.5, 'ft', 'height'],
    ['m: one and eighty', 180, 'm', 'height'],
    ['m: one hundred and eighty', 180, 'm', 'height'],
    ['ft twenty and one', 21, 'ft', 'height'],
    ['pounds six and a half', 6.5, 'lb', 'weight'],
    ['pounds two and a half thousand', 2500, 'lb', 'weight'],
  ] as const)('does not reread the successful complete phrase in %s', (raw, value, unit, type) => {
    expect(parseOnce(raw)).toEqual({
      value,
      unit,
      type,
      raw,
      matches: [{ value, unit }],
    });
  });

  it.each([
    ['kg 72.5.', 72.5, 'kg', 'weight'],
    ['kg: ½.', 0.5, 'kg', 'weight'],
    ['ft five', 5, 'ft', 'height'],
  ] as const)('reads the prefix scalar %s in one scan', (raw, value, unit, type) => {
    expect(parseOnce(raw)).toEqual({
      value,
      unit,
      type,
      raw,
      matches: [{ value, unit }],
    });
  });
});

describe('marked compound reader work', () => {
  it.each(['about 5′11″', "5'11''", 'about 5\'11"', "about 5'11''"])(
    'reads each complete numeric part in one scan in %s',
    raw => {
      expect(parseOnce(raw)).toEqual({
        value: 71,
        unit: 'in',
        type: 'height',
        raw,
        matches: [
          { value: 5, unit: 'ft' },
          { value: 11, unit: 'in' },
        ],
      });
    }
  );

  it.each(['5\'11"', '5’11”', '5′11″'])(
    'reads the plain marked compound %s without tokens',
    raw => {
      expect(parsePlain(raw)).toEqual({
        value: 71,
        unit: 'in',
        type: 'height',
        raw,
        matches: [
          { value: 5, unit: 'ft' },
          { value: 11, unit: 'in' },
        ],
      });
    }
  );
});

describe('earlier prefix numeric failure reader work', () => {
  it.each([
    ['ft five eleven and weight 70 kg', 71, 'in', 5, 11],
    ['ft five eleven and a half and weight 70 kg', 71.5, 'in', 5, 11.5],
    ['ft a hundred and five eleven and weight 70 kg', 1271, 'in', 105, 11],
    ['ft zero eleven and weight 70 kg', 11, 'in', 0, 11],
    ['m: one 80 and weight 70 kg', 180, 'cm', 1, 80],
  ] as const)('splits the prefix compound in one scan for %s', (raw, value, unit, large, small) => {
    expect(parseOnce(raw, { type: 'height' })).toEqual({
      value,
      unit,
      type: 'height',
      raw,
      matches: [
        { value: large, unit: unit === 'in' ? 'ft' : 'm' },
        { value: small, unit },
      ],
    });
  });

  it.each([8, 16, 32])('bounds invalid prefix pairs with %i repeated tokens', count => {
    expect.hasAssertions();
    for (const raw of [
      `ft ${'1 '.repeat(count)}1 and weight 70 kg`,
      `ft five eleven ${'and '.repeat(count)}weight 70 kg`,
    ]) {
      expect(parseOnce(raw, { type: 'weight' })).toBeNull();
    }
  });
});

describe('explicit prefix-compound reader work', () => {
  it.each([
    ['m: one and eighty and five cm', 185, 1, 85],
    ['m: one hundred and one and eighty cm', 10180, 101, 80],
    ['m: one hundred and eighty cm', 10080, 100, 80],
  ] as const)('reads only one split with complete parts in %s', (raw, value, meters, cm) => {
    expect(parseOnce(raw)).toEqual({
      value,
      unit: 'cm',
      type: 'height',
      raw,
      matches: [
        { value: meters, unit: 'm' },
        { value: cm, unit: 'cm' },
      ],
    });
  });

  it.each([8, 16, 32])('bounds malformed anchored compounds with %i conjunctions', count => {
    const raw = `m: one and ${'eighty and '.repeat(count)}five cm`;
    expect(parseOnce(raw)).toBeNull();
  });
});

describe('pair reader work', () => {
  it.each([
    '5\'11", 70 kg',
    '5\'11"; 70 kg',
    '5\'11" / 70 kg',
    '5\'11" and 70 kg',
    '5\'11" (70 kg)',
    '5\'11" [70 kg]',
  ])('reads the three numeric parts with one scan in %s', raw => {
    expect(parseOnce(raw, { type: 'height' })).toEqual({
      value: 71,
      unit: 'in',
      type: 'height',
      raw,
      matches: [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    });
  });
});

describe('hyphen and non-numeric reader work', () => {
  it('rejects an unknown word without a scan', () => {
    expect(parsePlain('foo kg')).toBeNull();
    expect(parseOnce('foo kg', { fuzzy: true })).toBeNull();
  });

  it.each(['kg .', '. kg'])('rejects the non-numeric start in %s with one scan', raw => {
    expect(parseOnce(raw)).toBeNull();
  });

  it.each([
    ['5-lb', 5, 'lb', 'weight'],
    ['180-lbs', 180, 'lb', 'weight'],
    ['5.-lb', 5, 'lb', 'weight'],
  ] as const)('reads the hyphenated digit-unit %s with one scan', (raw, value, unit, type) => {
    expect(parseOnce(raw)).toEqual({
      value,
      unit,
      type,
      raw,
      matches: [{ value, unit }],
    });
  });

  it.each(['5-', '5 -hundred', '5(one)'])(
    'rejects a token that cannot continue the number in %s',
    raw => {
      expect(parseOnce(raw)).toBeNull();
    }
  );

  it.each([
    ['1-hundred lbs', 100, 'lb', 'weight'],
    ['5-and-a-half feet', 5.5, 'ft', 'height'],
  ] as const)('reads the hyphenated phrase %s', (raw, value, unit, type) => {
    expect(parseOnce(raw)).toEqual({
      value,
      unit,
      type,
      raw,
      matches: [{ value, unit }],
    });
  });

  it('splits compounds after numbers with one or more hyphens', () => {
    expect(parseOnce('ft twenty-one five')).toEqual({
      value: 257,
      unit: 'in',
      type: 'height',
      raw: 'ft twenty-one five',
      matches: [
        { value: 21, unit: 'ft' },
        { value: 5, unit: 'in' },
      ],
    });
    expect(parseOnce('ft one hundred-and-twenty-one five')).toEqual({
      value: 1457,
      unit: 'in',
      type: 'height',
      raw: 'ft one hundred-and-twenty-one five',
      matches: [
        { value: 121, unit: 'ft' },
        { value: 5, unit: 'in' },
      ],
    });
    expect(parseOnce('ft twenty-one point')).toBeNull();
  });

  it('preserves article-offset and repeated-and failure boundaries', () => {
    expect(parseOnce('ft a hundred and and five')).toBeNull();
    expect(parseOnce('one hundred and twenty and and five lbs')).toBeNull();
    expect(parseOnce('ft a hundred and weight 70 kg', { type: 'height' })).toEqual({
      value: 100,
      unit: 'ft',
      type: 'height',
      raw: 'ft a hundred and weight 70 kg',
      matches: [{ value: 100, unit: 'ft' }],
    });
    expect(parseOnce('ft a hundred and a half and 70 kg', { type: 'height' })).toEqual({
      value: 100.5,
      unit: 'ft',
      type: 'height',
      raw: 'ft a hundred and a half and 70 kg',
      matches: [{ value: 100.5, unit: 'ft' }],
    });
  });

  it('bounds reads in compound fallbacks', () => {
    expect(parseOnce('5 ft 11 and 70 kg', { type: 'height' })).toEqual({
      value: 71,
      unit: 'in',
      type: 'height',
      raw: '5 ft 11 and 70 kg',
      matches: [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    });

    expect(parseOnce('5 ft in: one and a half one and')).toBeNull();

    expect(parseOnce('5 ft, one two')).toBeNull();

    expect(parseOnce('5 ft zero')).toBeNull();

    expect(parseOnce('ft and five')).toBeNull();
  });

  it('reads a second measurement after a unit that starts no compound', () => {
    const raw = '70 kg, 5\'11"';
    expect(parseOnce(raw, { type: 'weight' })).toEqual({
      value: 70,
      unit: 'kg',
      type: 'weight',
      raw,
      matches: [{ value: 70, unit: 'kg' }],
    });

    expect(parseOnce('5. kg')?.value).toBe(5);
    expect(parseOnce('5\'and 11"')?.value).toBe(71);
  });
});

describe('wrapped entry reader work', () => {
  it.each([
    ['"5′11″"', {}],
    ['"5\'11""', {}],
    ["'5′11″'", {}],
    ['"5\'11"', {}],
    ['"5\'11", 70 kg"', { type: 'height' }],
    ['"5\'11"; 70 kg"', { type: 'height' }],
    ['"5\'11" / 70 kg"', { type: 'height' }],
    ['"5\'11" and 70 kg"', { type: 'height' }],
    ['"5\'11" (70 kg)"', { type: 'height' }],
    ['"5\'11" [70 kg]"', { type: 'height' }],
  ] as const)('rejects %s with %j before tokenizing', (raw, options: ParseOptions) => {
    const [result, work] = countWork(() => parseMeasurement(raw, options));
    expect(result).toBeNull();
    expect(work).toEqual({ scans: 0, tokens: 0, reads: 0, values: 0, lookups: 0 });
    expect(parseOnce(` ${raw}`, options)).toBeNull();
  });

  it.each([
    ['about "5′11″"', {}],
    ['ft five eleven and (70 kg)', { type: 'height' }],
    ['m: "one and eighty" cm', {}],
    ["m: 'one and eighty' cm", {}],
    ['ft "twenty and one" in', {}],
    ["ft 'twenty and one' in", {}],
  ] as const)('rejects %s with %j in bounded work', (raw, options: ParseOptions) => {
    expect(parseOnce(raw, options)).toBeNull();
  });
});

describe('end-of-input scalar compound guard', () => {
  it.each([
    ['m: one point eight', 1.8, 'm', 'height'],
    ['one hundred eighty cm tall', 180, 'cm', 'height'],
  ] as const)('reads the multi-word scalar %s in one scan', (raw, value, unit, type) => {
    expect(parseOnce(raw)).toEqual({
      value,
      unit,
      type,
      raw,
      matches: [{ value, unit }],
    });
  });

  it.each([
    ['ft five', 5, 'ft', 'height'],
    ['six ft', 6, 'ft', 'height'],
    ['six ft.', 6, 'ft', 'height'],
  ] as const)('reads the single-word scalar %s in one scan', (raw, value, unit, type) => {
    expect(parseOnce(raw)).toEqual({
      value,
      unit,
      type,
      raw,
      matches: [{ value, unit }],
    });
  });

  it.each([
    ['6 ft', 6, 'ft', 'height'],
    ["5'", 5, 'ft', 'height'],
    ['1.80 m', 1.8, 'm', 'height'],
  ] as const)('reads the plain scalar %s without tokens', (raw, value, unit, type) => {
    expect(parsePlain(raw)).toEqual({
      value,
      unit,
      type,
      raw,
      matches: [{ value, unit }],
    });
  });

  it.each([
    ['about 6 ft', 6, 'ft', 'height'],
    ["about 5'", 5, 'ft', 'height'],
    ['about 1.80 m', 1.8, 'm', 'height'],
    ['6 ft.', 6, 'ft', 'height'],
    ['180 cm tall', 180, 'cm', 'height'],
  ] as const)('reads the standalone digit scalar %s in one scan', (raw, value, unit, type) => {
    expect(parseOnce(raw)).toEqual({
      value,
      unit,
      type,
      raw,
      matches: [{ value, unit }],
    });
  });

  it.each([
    ['180 lbs (5 ft)', { type: 'height' }, 5, 'ft', 'height'],
    ['70 kg [1.80 m]', { type: 'height' }, 1.8, 'm', 'height'],
    ['70 kg, 6 ft', { type: 'height' }, 6, 'ft', 'height'],
  ] as const)('reads the pair with digits %s in one scan', (raw, options, value, unit, type) => {
    expect(parseOnce(raw, options)).toEqual({
      value,
      unit,
      type,
      raw,
      matches: [{ value, unit }],
    });
  });

  it.each(['5 ft -11', 'ft: 5-11'])('rejects the dash after a unit in %s', raw => {
    expect(parseOnce(raw)).toBeNull();
  });

  it.each([
    ['eighty kg (five ft)', { type: 'height' }, 5, 'ft', 'height'],
    ['seventy kg, six ft', { type: 'height' }, 6, 'ft', 'height'],
  ] as const)(
    'reads the pair with single words %s in one scan',
    (raw, options, value, unit, type) => {
      expect(parseOnce(raw, options)).toEqual({
        value,
        unit,
        type,
        raw,
        matches: [{ value, unit }],
      });
    }
  );
});

describe('a number after a measurement that has no smaller unit', () => {
  it.each(['70 kg', '180 lb', '180 cm', '70 in', '5.5 ft', '1.5 m'])(
    'reads no words of a second number after %s',
    first => {
      expect.assertions(6);
      for (const unit of ['kg', 'in']) {
        const raw = `${first} point ${'one '.repeat(2000)}${unit}`;
        const [result, work] = countWork(() => parseMeasurement(raw, { maxLength: Infinity }));
        expect(result).toBeNull();
        expect(work.tokens).toBeLessThanOrEqual(4);
        expect(work.lookups).toBeLessThanOrEqual(4);
      }
    }
  );

  it.each([
    ['70 kg, 5 ft 11 in', [71, 'in'], [70, 'kg']],
    ['180 cm, 70 kg', [180, 'cm'], [70, 'kg']],
    ['180 cm and 70 kg', [180, 'cm'], [70, 'kg']],
    ['70 in, 180 lb', [70, 'in'], [180, 'lb']],
    ['5.5 ft, 70 kg', [5.5, 'ft'], [70, 'kg']],
    ['5.5 ft (70 kg)', [5.5, 'ft'], [70, 'kg']],
    ['70 kg (5 ft 11 in)', [71, 'in'], [70, 'kg']],
    ['70 kg and one point five ft', [1.5, 'ft'], [70, 'kg']],
  ] as [string, [number, string], [number, string]][])(
    'selects the requested measurement of %j',
    (raw, [height, heightUnit], [weight, weightUnit]) => {
      expect(parseOnce(raw, { type: 'height' })).toMatchObject({ value: height, unit: heightUnit });
      expect(parseOnce(raw, { type: 'weight' })).toMatchObject({ value: weight, unit: weightUnit });
      expect(parseOnce(raw)).toBeNull();
    }
  );

  it.each([
    '5.5 ft 3 in',
    '5.5 ft, 3 in',
    '70 kg 5 in',
    '180 cm 5 in',
    '180 cm and 5 in',
    '1.8 m 5 cm',
    '70 kg point one in',
  ])('rejects %j', raw => {
    expect.assertions(9);
    for (const type of ['height', 'weight', undefined] as const)
      expect(parseOnce(raw, { type })).toBeNull();
  });
});
