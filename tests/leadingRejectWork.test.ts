import { describe, expect, it, vi } from 'vitest';
import { parseMeasurement, type ParsedValue, type ParseOptions } from '../src';
import * as expression from '../src/expression';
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
  it.each([
    ['70 kｇs', 70],
    ['70 ㎏s', 70],
    ['70 Kgs', 70],
    ['APPROX. 70 kg', 70],
    ['seventy kilograms', 70],
  ] as const)('keeps normalized words in %j available to the grammar', (input, value) => {
    expect(parseMeasurement(input)).toMatchObject({ value, unit: 'kg', raw: input });
  });

  it.each([
    'approxX 5 kg',
    `${'a'.repeat(14)}é`,
    'x\u007F 5 ft',
    'kilgrm 70',
    'ninty kg',
    'fourty kg',
    'fet 5',
    'age=28, kg=72',
    'hello world nothing here',
    '5 ~lbss',
    '5 kg?',
    '75%',
    'five footnote',
  ])('rejects %j without reading a token', input => {
    expect.assertions(4);
    for (const options of [undefined, { maxLength: Infinity }]) {
      const [result, work] = countWork(() => parseMeasurement(input, options));
      expect(result).toBeNull();
      expect(work).toEqual({ scans: 0, tokens: 0, reads: 0, values: 0, lookups: 0 });
    }
  });

  it.each([
    [1000, 0],
    [1001, 1],
  ])('limits the word check when maxLength allows %i code units', (length, tokens) => {
    const raw = 'pending'.padEnd(length);
    const [result, work] = countWork(() => parseMeasurement(raw, { maxLength: Infinity }));
    expect(result).toBeNull();
    expect(work.scans).toBe(tokens);
    expect(work.tokens).toBe(tokens);
    expect(work.lookups).toBe(tokens);
  });

  it.each([
    ['12 stone', 0],
    ['５００ ml', 2],
    ['½ gallon', 0],
  ] as const)('avoids reading past the unknown unit in %j', (raw, reads) => {
    const [result, work] = countWork(() => parseMeasurement(raw, { defaultUnit: 'kg' }));
    expect(result).toBeNull();
    expect(work.scans).toBe(reads ? 1 : 0);
    expect(work.tokens).toBe(reads);
    expect(work.reads).toBe(reads);
    expect(work.lookups).toBe(reads);
    const [fuzzyResult, fuzzyWork] = countWork(() =>
      parseMeasurement(raw, { defaultUnit: 'kg', fuzzy: true })
    );
    expect(fuzzyResult).toBeNull();
    expect(fuzzyWork.tokens).toBe(2);
    expect(fuzzyWork.reads).toBe(2);
  });

  const invalidFields = [
    'N/A',
    'null',
    'none',
    'Unknown',
    'undefined',
    '?',
    'x',
    'g',
    'n',
    'r',
    '"unknown"',
  ];

  it.each([
    ...invalidFields,
    '',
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
      expect(paddedWork.scans).toBe(!options.fuzzy && invalidFields.includes(raw) ? 0 : 1);
    }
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

  it.each(['pending', 'zebra 70 kg'])(
    'stops after identifying the unknown first token in %j',
    raw => {
      expect.assertions(6);
      for (const fuzzy of [false, true]) {
        const [result, work] = countWork(() => parseMeasurement(raw, { fuzzy }));
        expect(result).toBeNull();
        expect(work.tokens).toBe(fuzzy ? 1 : 0);
        expect(work.reads).toBe(fuzzy ? 1 : 0);
      }
    }
  );

  it.each([
    ['   \t\n\r\v\f\u00A0\u3000', {}],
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
    ['and 5 ft', {}],
    ['half kg', {}],
    ['heavy 70 kg', { fuzzy: true }],
    ['zebra 70 kg', { fuzzy: true }],
    ['x5 70 kg', { fuzzy: true }],
    ['x'.repeat(200_000), { maxLength: Infinity }, '200k letters'],
    [`${'x'.repeat(200_000)}é`, { maxLength: Infinity }, '200k letters + non-ASCII'],
    [`f${'a'.repeat(200_000)}`, { fuzzy: true, maxLength: Infinity }, '200k fuzzy word'],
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
