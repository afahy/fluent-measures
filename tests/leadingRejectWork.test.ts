import { describe, expect, it, vi } from 'vitest';
import { parseMeasurement, type ParsedValue, type ParseOptions } from '../src';
import * as expression from '../src/expression';
import { START } from '../src/tokenize';
import { countWork, type ParserWork } from './parserWork';
import { readTokens, textsAfter } from './tokenView';

function parseLong(raw: string, options: ParseOptions): [ParsedValue | null, ParserWork] {
  const [result, work] = countWork(() =>
    parseMeasurement(raw, { maxLength: Infinity, ...options })
  );
  expect(work.scans).toBe(1);
  expect(work.tokens).toBeLessThanOrEqual(6);
  expect(work.reads).toBeLessThan(60);
  return [result, work];
}

describe('early rejection', () => {
  it.each(['12 stone', '５００ ml', '½ gallon'])(
    'stops at the unknown token after the number in %j',
    raw => {
      const [result, work] = countWork(() => parseMeasurement(raw, { defaultUnit: 'kg' }));
      expect(result).toBeNull();
      expect(work.tokens).toBe(2);
      expect(work.reads).toBe(2);
    }
  );

  it.each([
    '',
    'N/A',
    '8 oz',
    '5g',
    '12 ST',
    '250 G',
    '500 ml',
    '999AZ',
    'null',
    'none',
    'not a measurement',
    'Unknown',
    'unknown value',
    'undefined',
    '?',
    'x',
    'g',
    'n',
    'r',
    'I',
    'm',
    '.',
    '-5 ft',
    '+5 ft',
    '‐5 ft',
    '‑5 ft',
    '‒5 ft',
    '–5 ft',
    '—',
    '―5 ft',
    '"5\'11"',
    '"5′11″"',
    "'5′11″'",
    '"unknown"',
    '“180 cm”',
    '“5′11″”',
    '‘5’ 11″',
    '’5 ft',
    '”5 ft',
    '„5 ft 11”',
    '‚5 ft 11’',
    '‟5 kg',
  ])('rejects %j before tokenizing and after a leading space', raw => {
    expect.assertions(12);
    for (const options of [{ fuzzy: false }, { fuzzy: true }, { maxLength: Infinity }]) {
      const [result, work] = countWork(() => parseMeasurement(raw, options));
      expect(result).toBeNull();
      expect(work).toEqual({ scans: 0, tokens: 0, reads: 0, values: 0, lookups: 0 });
      const [padded, paddedWork] = countWork(() => parseMeasurement(` ${raw}`, options));
      expect(padded).toBeNull();
      expect(paddedWork.scans).toBe(raw === '' && !options.fuzzy ? 0 : 1);
    }
  });

  it.each(['5', '75 ', '150'])('requires a suffix before excluding the integer in %j', raw => {
    expect(START.test(raw)).toBe(true);
    expect(parseMeasurement(raw, { defaultUnit: 'kg' })).toMatchObject({
      value: Number(raw),
      unit: 'kg',
    });
  });

  it.each(['5g', '8 oz', '500 ml'])(
    'rejects %j even with a default unit and fuzzy matching',
    raw => {
      const [result, work] = countWork(() =>
        parseMeasurement(raw, { defaultUnit: 'kg', fuzzy: true })
      );
      expect(result).toBeNull();
      expect(work).toEqual({ scans: 0, tokens: 0, reads: 0, values: 0, lookups: 0 });
    }
  );

  it.each([
    'kg',
    'pending',
    'kilocalories',
    '1000 ml',
    '5 xyz',
    '1.5 g',
    '1.00KM',
    '12 stone',
    '123456.123456 kilocalories',
    '..',
    '   \t\n\r\v\f\u00A0\u3000',
    ' '.repeat(26),
  ])('rejects %j without starting the tokenizer', raw => {
    const [result, work] = countWork(() => parseMeasurement(raw));
    expect(result).toBeNull();
    expect(work).toEqual({ scans: 0, tokens: 0, reads: 0, values: 0, lookups: 0 });
  });

  it.each(['kg', '1000 ml', '5 xyz', '1.5 g'])('checks %j for fuzzy or default units', raw => {
    expect.assertions(4);
    for (const options of [{ fuzzy: true }, { defaultUnit: 'kg' }] as const) {
      const [result, work] = countWork(() => parseMeasurement(raw, options));
      expect(result).toBeNull();
      expect(work.scans).toBe(1);
    }
  });

  it.each([
    '8  oz',
    '8 oz.',
    'x5g',
    '5g!',
    '5é',
    '1234567mm',
    '12.1234567mm',
    'abcdefghijklm',
    ' '.repeat(27),
    '...',
    ' 12 stone',
    '1,5 g',
    '12 stone extra',
  ])('keeps %j outside the short field check', raw => {
    const [result, work] = countWork(() => parseMeasurement(raw));
    expect(result).toBeNull();
    expect(work.scans).toBe(1);
  });

  it.each([
    ['kg.one', 1, 'kg'],
    ['ft.ten', 10, 'ft'],
    ['70 kｇs', 70, 'kg'],
  ] as const)('keeps %j available to the tokenizer without options', (raw, value, unit) => {
    const [result, work] = countWork(() => parseMeasurement(raw));
    expect(result).toMatchObject({ value, unit, raw });
    expect(work.scans).toBe(1);
  });

  it.each([
    ['5m', 5, 'm'],
    ['5 ft', 5, 'ft'],
    ['6IN', 6, 'in'],
    ['175 cm', 175, 'cm'],
    ['70KG', 70, 'kg'],
    ['150 lb', 150, 'lb'],
  ] as const)('reads the exact unit before checking the suffix in %j', (raw, value, unit) => {
    const [result, work] = countWork(() => parseMeasurement(raw, { fuzzy: true }));
    expect(result).toMatchObject({ value, unit, raw });
    expect(work.scans).toBe(0);
  });

  it.each([
    ['5 inc', 5, 'in'],
    ['70 kｇs', 70, 'kg'],
    ['70 ㎏s', 70, 'kg'],
    ['70 Kgs', 70, 'kg'],
    ['APPROX. 70 kg', 70, 'kg'],
    ['seventy kilograms', 70, 'kg'],
  ] as const)('keeps %j available for normalization and fuzzy matching', (raw, value, unit) => {
    expect(parseMeasurement(raw, { fuzzy: true })).toMatchObject({ value, unit, raw });
  });

  it.each([
    ['nine feet', 9, 'ft'],
    ['Nｉne feet', 9, 'ft'],
    ['nＩnety pounds', 90, 'lb'],
    ['ninty kg', 90, 'kg'],
    ['": 5', 5, 'in'],
    ["'=6", 6, 'ft'],
  ] as const)('keeps %j available to the grammar', (raw, value, unit) => {
    expect(parseMeasurement(raw, { fuzzy: true })).toMatchObject({ value, unit });
  });

  it.each([
    ['5', 5],
    ['５', 5],
    ['½', 0.5],
    ['one', 1],
    ['5 hundred', 500],
  ] as const)('keeps a bare number in %j with a default unit', (raw, value) => {
    expect(parseMeasurement(raw, { defaultUnit: 'kg' })).toMatchObject({ value, unit: 'kg' });
  });

  it('rejects a long quoted field without retaining it as the last match', () => {
    const raw = '“' + '5'.repeat(100_000);
    const [[result, retained], work] = countWork(() => {
      /prior/.test('prior');
      const parsed = parseMeasurement(raw, { maxLength: Infinity });
      return [parsed, Reflect.get(RegExp, 'input')] as const;
    });
    expect(result).toBeNull();
    expect(work.scans).toBe(0);
    expect(retained).toBe('');
  });

  it.each([
    ['pending', { fuzzy: false }, 0],
    ['pending', { fuzzy: true }, 1],
    ['pending', { defaultUnit: 'kg' }, 1],
    ['zebra 70 kg', { fuzzy: false }, 1],
    ['zebra 70 kg', { fuzzy: true }, 1],
  ] as const)('reads only the necessary tokens in %j with %j', (raw, options, tokens) => {
    const [result, work] = countWork(() => parseMeasurement(raw, options));
    expect(result).toBeNull();
    expect(work.tokens).toBe(tokens);
    expect(work.reads).toBe(tokens);
  });

  it.each([
    ['   \t\n\r\v\f\u00A0\u3000', { defaultUnit: 'kg' }],
    [';5 ft', {}],
    [';'.repeat(200_000) + 'x kg-70.5', { maxLength: Infinity }, '200k semicolons'],
    ['/5 ft', {}],
    ['#150', {}],
    ['_kg 70', {}],
    ['＿kg 70', {}],
    ['..5 kg', {}],
    ['.a', {}],
    [',a', {}],
    ['. ', {}],
    [', ', {}],
    ['．a', {}],
    ['，a', {}],
    ["＂5'11＂", {}],
    ["＇5'11＇", {}],
    ['′5', {}],
    ['″72', {}],
    ['´5', {}],
    ['ʹ5', {}],
    ['ʺ72', {}],
    ['−5 ft', {}],
    ['﹣5 ft', {}],
    ['－5 ft', {}],
    ['；5 ft', {}],
    ['hello world nothing here', {}],
    ['and 5 ft', {}],
    ['half kg', {}],
    ['age=28, kg=72', {}],
    ['fet 5', {}],
    ['fourty kg', {}],
    ['ninty kg', {}],
    ['kilgrm 70', {}],
    ['heavy 70 kg', { fuzzy: true }],
    ['zebra 70 kg', { fuzzy: true }],
    ['x5 70 kg', { fuzzy: true }],
    ['x'.repeat(200_000), { maxLength: Infinity }, '200k letters'],
    [`${'x'.repeat(200_000)}é`, { maxLength: Infinity }, '200k letters + non-ASCII'],
    [`f${'a'.repeat(200_000)}`, { fuzzy: true, maxLength: Infinity }, '200k fuzzy word'],
    [`${'a'.repeat(14)}é`, {}],
    ['from 5 ft', { fuzzy: true }],
    ['item 5 ft', { fuzzy: true }],
    ['cat 5 ft', { fuzzy: true }],
    ['man 5 ft', { fuzzy: true }],
    ['pet 5 ft', { fuzzy: true }],
    ['key 5 ft', { fuzzy: true }],
    ['重 70 kg', {}],
    ['😀 70 kg', {}],
    ['\u0008 5 ft', {}],
    ['\u000E 5 ft', {}],
    ['\u007F 5 ft', {}],
    ['x\u007F 5 ft', {}],
    ['\u00A1 5 ft', {}],
    ['\uFF00 5 ft', {}],
    ['\uFF5F 5 ft', {}],
  ] as [string, ParseOptions, string?][])(
    'rejects case %# after reading at most two tokens',
    (raw, options) => {
      const [result, work] = parseLong(raw, options);
      expect(result).toBeNull();
      expect(work.tokens).toBeLessThanOrEqual(2);
      expect(work.reads).toBeLessThan(20);
      expect(work.lookups).toBeLessThanOrEqual(options.fuzzy ? 4 : 2);
    }
  );
});

describe('invalid inputs with a valid prefix', () => {
  it.each([
    ['kg-1;'.repeat(120_000), {}],
    ['kg-1;'.repeat(120_000), { fuzzy: true }],
    ['1’'.repeat(100_000), {}],
    [`I'm sorry ${'word '.repeat(20_000)}`, {}],
    [`a quick brown fox ${'word '.repeat(20_000)}`, {}],
    [`in the middle ${'word '.repeat(20_000)}`, {}],
    [`(hello ${'word '.repeat(20_000)})`, {}],
    [`12 stone ${'word '.repeat(20_000)}`, {}],
  ] as [string, ParseOptions][])(
    'reads only a small prefix of tokens for case %#',
    (raw, options) => {
      const [result, work] = parseLong(raw, options);
      expect(result).toBeNull();
      expect(work.tokens).toBeLessThanOrEqual(4);
      expect(work.lookups).toBeLessThanOrEqual(4);
    }
  );
});

describe('unusual prefixes', () => {
  it.each([
    ['↉-5', { type: 'height' }],
    ['ft.5', {}],
    ['inch5 5', { fuzzy: true }],
    ['kilo5.5', { fuzzy: true }],
    ['kil5.5', { fuzzy: true }],
    ['poun..5', { fuzzy: true }],
  ] as [string, ParseOptions][])('reads a measurement from %j', (raw, options) => {
    expect(parseLong(raw, options)[0]).not.toBeNull();
  });
});

describe('long invalid inputs with a valid prefix', () => {
  it.each([
    ['kg-1;'.repeat(120_000), {}, 4],
    [`kg-1;${'a'.repeat(10_000)}`, {}, 4],
    ['1’'.repeat(100_000), {}, 4],
    [`5 ft${';'.repeat(200_000)}`, {}, 4],
    [`5 ft${';'.repeat(200_000)}`, { type: 'height' }, 4],
    [`5 ft;${'70 kg;'.repeat(50_000)}`, { type: 'weight' }, 6],
    [`ｋg-1;${'a'.repeat(10_000)}`, {}, 4],
    ['kg-1;'.repeat(120_000), { fuzzy: true }, 4],
    [`kg-1;${'a'.repeat(10_000)}`, { fuzzy: true }, 4],
    [`70 kg ;${'1'.repeat(10_000)}`, { fuzzy: true }, 3],
  ] as [string, ParseOptions, number][])(
    'stops reading case %# once no result is possible',
    (raw, options, tokens) => {
      const [result, work] = parseLong(raw, options);
      expect(result).toBeNull();
      expect(work.tokens).toBeLessThanOrEqual(tokens);
      expect(work.lookups).toBeLessThanOrEqual(tokens);
    }
  );

  it.each([
    [`5 ft (${'é'.repeat(2000)}`, { type: 'weight', maxLength: Infinity }],
    [`70 kg (${'é'.repeat(2000)}`, { type: 'height', maxLength: Infinity }],
  ] as [string, ParseOptions][])(
    'stops at the unknown word in the unclosed bracket of case %#',
    (raw, options) => {
      const [result, work] = parseLong(raw, options);
      expect(result).toBeNull();
      expect(work.tokens).toBe(4);
      expect(work.lookups).toBe(4);
    }
  );
});

describe('an error in a built-in function', () => {
  it('leaves no tokens after an error during normalization', () => {
    const normalize = vi.spyOn(String.prototype, 'normalize').mockImplementationOnce(() => {
      throw new Error('boom');
    });
    try {
      expect(() => parseMeasurement('５ kg')).toThrow('boom');
      expect(expression.at).toBeUndefined();
      expect(parseMeasurement('5 ft.')).toMatchObject({ value: 5, unit: 'ft' });
    } finally {
      normalize.mockRestore();
    }
    expect(readTokens('５ kg')[1]).toEqual(['5', 'kg']);
  });

  it('leaves no tokens after an error in the grammar', () => {
    expect.assertions(4);
    expect(() =>
      expression.scan('5 ft', false, () => {
        expression.token(1);
        expect(textsAfter(expression.at)).toEqual(['5', 'ft']);
        throw new Error('boom');
      })
    ).toThrow('boom');
    expect(expression.at).toBeUndefined();
    expect(parseMeasurement('5 ft.')).toMatchObject({ value: 5, unit: 'ft' });
  });
});
