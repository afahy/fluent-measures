import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { COMMAS, COMPACT, EARLY, FRACTIONS, GATE, LETTERS, PIECE, RATIO } from '../src/patterns';
import { tokenize } from '../src/tokenize';
import { parseWithin, underStryker } from './timing';
import { hyphenJoins, readTokens, tokenTags } from './tokenView';

describe('tokenize: character forms', () => {
  it('records short-input rule starts when registering RULES, not as magic indices', () => {
    const source = readFileSync(new URL('../src/tokenize.ts', import.meta.url), 'utf8');
    expect(source).toMatch(/const TYPOS = rule\(/);
    expect(source).toMatch(/const COMPACT = rule\(/);
    expect(source).toMatch(/const FRACTIONS = rule\(/);
    expect(source).not.toMatch(/const (?:TYPOS|COMPACT|FRACTIONS) = \d+/);
  });

  it('replaces a long run of letters in chunks of at most 256 code points', () => {
    const letters = vi.spyOn(LETTERS, 'exec');
    try {
      expect(readTokens('é'.repeat(257))[1]).toEqual(['q'.repeat(257)]);
      const matches = letters.mock.results.filter(result => result.type === 'return');
      expect(matches.map(result => result.value?.[0].length)).toEqual([256, 1, undefined]);
    } finally {
      letters.mockRestore();
    }
  });

  it.each(['\u0301', '²'])('rewrites repeated %j without collecting all matches', char => {
    const replace = vi.spyOn(LETTERS, Symbol.replace);
    try {
      expect(readTokens('5 ft ' + char.repeat(995))[1]).toEqual(['5', 'ft', '_'.repeat(995)]);
      expect(replace).not.toHaveBeenCalled();
    } finally {
      replace.mockRestore();
    }
  });

  it('skips Unicode letter replacement when only quote marks need rewriting', () => {
    const letters = vi.spyOn(LETTERS, 'exec');
    try {
      expect(readTokens('height: about 5’11” tall')[1]).toEqual([
        'height',
        ':',
        'about',
        '5',
        "'",
        '11',
        '″',
        'tall',
      ]);
      expect(letters).not.toHaveBeenCalled();
      expect(readTokens('é 5’11”')[1]).toEqual(['q', '5', "'", '11', '″']);
      expect(letters).toHaveBeenCalled();
    } finally {
      letters.mockRestore();
    }
  });

  it.each([
    ['5½ ft', ['5.5', 'ft']],
    ['5 11/16 in', ['5.6875', 'in']],
    ['1⁄2 m', ['0.5', 'm']],
    ['5′ 11⅒″', ['5', '′', '11.1', '″']],
  ] as const)('skips the compact unit pattern for %j', (input, expected) => {
    const compact = vi.spyOn(COMPACT, 'exec');
    try {
      expect(readTokens(input)[1]).toEqual(expected);
      expect(compact).not.toHaveBeenCalled();
    } finally {
      compact.mockRestore();
    }
  });

  it.each([
    ['1m80½ cm', ['1', 'm', '80.5', 'cm']],
    ['5ft11 1/2in', ['5', 'ft', '11.5', 'in']],
    ['5feet.11½', ['5', 'feet.', '11.5']],
    ['5ft¼in', ['5', 'ft', '0.25', 'in']],
    ['1m¾cm', ['1', 'm', '0.75', 'cm']],
    ['1meter⅐cm', ['1', 'meter', String(1 / 7), 'cm']],
    ['1metre.⅞cm', ['1', 'metre.', '0.875', 'cm']],
    ['1,234 1/2 lb', ['1234.5', 'lb']],
    ['5 1 ↉/2 ft', ['5', '0.5', 'ft']],
  ] as const)('applies the necessary rewrites before the fraction in %j', (input, expected) => {
    expect(readTokens(input)[1]).toEqual(expected);
  });

  it.each([
    ['½ kg', ['0.5', 'kg']],
    ['5 3/4 ft', ['5.75', 'ft']],
    ['5½ ft 1 3/4 in', ['5.5', 'ft', '1.75', 'in']],
  ] as const)('uses each single fraction match directly in %j', (input, expected) => {
    const replace = vi.spyOn(String.prototype, 'replace');
    let texts: string[];
    let repeated: boolean;
    try {
      [, texts] = readTokens(input);
      repeated = replace.mock.calls.some(([pattern]) => pattern === FRACTIONS || pattern === RATIO);
    } finally {
      replace.mockRestore();
    }
    expect(texts).toEqual(expected);
    expect(repeated).toBe(false);
  });

  it.each([
    ['½ ft 1¼ in', ['0.5', 'ft', '1.25', 'in']],
    ['1/2 ft 1 1/4 in', ['0.5', 'ft', '1.25', 'in']],
  ] as const)('keeps every match of the same fraction rule in %j', (input, expected) => {
    expect(readTokens(input)[1]).toEqual(expected);
  });

  it.each([
    ['5 1/2 ft, 70 1/2 kg', RATIO, [0, 10], ['5.5', 'ft', ',', '70.5', 'kg']],
    ['5½ ft, 70½ kg', FRACTIONS, [0, 7], ['5.5', 'ft', ',', '70.5', 'kg']],
    ['5½ ft, 70½  kg', FRACTIONS, [0, 7], ['5.5', 'ft', ',', '70.5', 'kg']],
    ['5 1/2 ft, 70 1/2  kg', RATIO, [0, 10], ['5.5', 'ft', ',', '70.5', 'kg']],
    ['5 ft 11,5 in', COMMAS, [0, 5], ['5', 'ft', '11.5', 'in']],
    ['1 m 80,5 cm', COMMAS, [0, 4], ['1', 'm', '80.5', 'cm']],
    ['½ kg, ¼ kg, ⅒ kg', FRACTIONS, [0, 6, 12], ['0.5', 'kg', ',', '0.25', 'kg', ',', '0.1', 'kg']],
  ] as const)('matches each number once when rewriting %j', (input, pattern, offsets, expected) => {
    const exec = vi.spyOn(pattern, 'exec');
    try {
      expect(readTokens(input)[1]).toEqual(expected);
      expect(
        exec.mock.results.flatMap(result =>
          result.type === 'return' && result.value ? [result.value.index] : []
        )
      ).toEqual(offsets);
    } finally {
      exec.mockRestore();
    }
  });

  it.each([
    ['5½ ft, 70½ kg', ['5.5', 'ft', ',', '70.5', 'kg']],
    ['5 1/2 ft, 70 1/2 kg', ['5.5', 'ft', ',', '70.5', 'kg']],
  ] as const)('skips compact units and numeric commas in %j', (input, expected) => {
    const compact = vi.spyOn(COMPACT, 'exec');
    const commas = vi.spyOn(COMMAS, 'exec');
    try {
      expect(readTokens(input)[1]).toEqual(expected);
      expect(compact).not.toHaveBeenCalled();
      expect(commas).not.toHaveBeenCalled();
    } finally {
      commas.mockRestore();
      compact.mockRestore();
    }
  });

  it.each([
    ['5½ ft, 70,5 kg', ['5.5', 'ft', ',', '70.5', 'kg']],
    ['5ft6½, 70 kg', ['5', 'ft', '6.5', ',', '70', 'kg']],
  ] as const)(
    'still rewrites a compact unit or decimal alongside a separator in %j',
    (input, expected) => {
      expect(readTokens(input)[1]).toEqual(expected);
    }
  );

  it('resumes at the next fraction after a nested normalization throws', () => {
    const failure = new Error('nested fraction');
    const normalize = vi.spyOn(String.prototype, 'normalize');
    let caught: unknown;
    normalize.mockImplementationOnce(() => {
      normalize.mockImplementationOnce(() => {
        throw failure;
      });
      try {
        readTokens('123⅒ kg');
      } catch (error) {
        caught = error;
      }
      return '1⁄2';
    });
    try {
      expect(readTokens('5½ ft, 70¼ kg')[1]).toEqual(['5.5', 'ft', ',', '70.25', 'kg']);
      expect(caught).toBe(failure);
    } finally {
      normalize.mockRestore();
    }
  });

  it.each([21, 22])(
    'uses native comma replacement starting at 22 characters (length %i)',
    length => {
      const feet = '5'.padStart(length - ' ft 11,5 in'.length, '0');
      const replace = vi.spyOn(String.prototype, 'replace');
      try {
        expect(readTokens(`${feet} ft 11,5 in`)[1]).toEqual([feet, 'ft', '11.5', 'in']);
        expect(replace.mock.calls.some(([pattern]) => pattern === COMMAS)).toBe(length === 22);
      } finally {
        replace.mockRestore();
      }
    }
  );

  it('only calls replace for the extra space in a mixed number', () => {
    const replace = vi.spyOn(String.prototype, 'replace');
    let texts: string[];
    let replacements: number;
    try {
      [, texts] = readTokens('5  1/2 ft');
      replacements = replace.mock.calls.length;
    } finally {
      replace.mockRestore();
    }
    expect(texts).toEqual(['5.5', 'ft']);
    expect(replacements).toBe(1);
  });

  it.each([
    ['about ' + '0'.repeat(985) + '5  kg', ['about', '0'.repeat(985) + '5', 'kg'], 0],
    ['0'.repeat(990) + '5 ㎏', ['0'.repeat(990) + '5', 'kg'], 0],
    ['0'.repeat(990) + '5’', ['0'.repeat(990) + '5', "'"], 0],
    ['5½ ft'.padStart(22, '0'), ['5.5', 'ft'], 0],
    ['5½ ft'.padStart(21, '0'), ['5.5', 'ft'], 1],
    ['5 ft—11½ in', ['5', 'ft', '—', '11.5', 'in'], 1],
    ['5½  ㎏', ['5.5', 'kg'], 1],
  ] as const)(
    'avoids a second rewrite check on long inputs in case %#',
    (input, expected, count) => {
      const pull = tokenize(input);
      const test = vi.spyOn(RegExp.prototype, 'test');
      let texts: string[];
      let checks: number;
      try {
        texts = Array.from({ length: expected.length + 1 }, () => pull().text);
        checks = test.mock.contexts.filter(
          (pattern, i) => pattern === EARLY && test.mock.contexts[i - 1] === GATE
        ).length;
      } finally {
        test.mockRestore();
      }
      expect(texts).toEqual([...expected, '']);
      expect(checks).toBe(count);
    }
  );

  it.each([
    ['x1', ['x1'], 3],
    ['0x10', ['0', 'x10'], 3],
    ['１８０ｃｍ', ['180', 'cm'], 3],
    ['70\u00a0kg', ['70', 'kg'], 4],
    ['5½ ft', ['5.5', 'ft'], 5],
    ['5′ 11⅒″', ['5', '′', '11.1', '″'], 5],
    ['5 11/16 in', ['5.6875', 'in'], 6],
    ['1⁄2 kg', ['0.5', 'kg'], 6],
    ['1,234 lbs', ['1234', 'lbs'], 8],
    ['5ft11', ['5', 'ft', '11'], 5],
  ] as const)('bounds all pattern tests while tokenizing %j', (raw, expected, limit) => {
    const test = vi.spyOn(RegExp.prototype, 'test');
    const search = vi.spyOn(String.prototype, 'search');
    let texts: string[];
    let checks: number;
    try {
      [, texts] = readTokens(raw);
      checks = test.mock.calls.length;
      expect(search).not.toHaveBeenCalled();
    } finally {
      search.mockRestore();
      test.mockRestore();
    }
    expect(texts).toEqual(expected);
    expect(checks).toBeLessThanOrEqual(limit);
  });

  it.each([
    ['decimal comma', '1,5 kg' + ' 72'.repeat(330), '1.5'],
    ['curly marks', '1’'.repeat(500), '1'],
    ['minus signs', '−1 '.repeat(333), '-'],
  ] as const)('skips both fraction patterns for long inputs with %s', (_, raw, first) => {
    const pull = tokenize(raw);
    const matches = vi.spyOn(RegExp.prototype, 'exec');
    let piece: string;
    let ranFraction: boolean;
    try {
      piece = pull().text;
      ranFraction = matches.mock.contexts.some(
        pattern => pattern === FRACTIONS || pattern === RATIO
      );
    } finally {
      matches.mockRestore();
    }
    expect(piece).toBe(first);
    expect(ranFraction).toBe(false);
  });

  it.each([
    ['', []],
    ['  ', []],
    ['five feet', ['five', 'feet']],
    [' 5½ ft ', ['5.5', 'ft']],
    ['5 1/2 ft\n', ['5.5', 'ft']],
  ] as const)('returns the end token repeatedly without scanning past %j', (input, expected) => {
    const pull = tokenize(input);
    const matches = vi.spyOn(RegExp.prototype, 'exec');
    let pieces: string[];
    let scans: number;
    try {
      pieces = Array.from({ length: expected.length + 2 }, () => pull().text);
      scans = matches.mock.contexts.filter(pattern => pattern === PIECE).length;
    } finally {
      matches.mockRestore();
    }
    expect(pieces).toEqual([...expected, '', '']);
    expect(scans).toBe(expected.length);
  });

  it.each(["i'm", 'ft', 'foot', 'feet', 'm', 'meter', 'metre', 'meters', 'metres'])(
    'splits %s before adjacent digits with or without a period',
    word => {
      expect(readTokens(`${word}5`)[1]).toEqual([word, '5']);
      expect(readTokens(`${word}.5`)[1]).toEqual(
        word === "i'm" ? [word, '.', '5'] : [`${word}.`, '5']
      );
    }
  );

  it.each([21, 22])('bounds normalization rechecks at %i characters', length => {
    const digits = '1'.padStart(length - 3, '0');
    const test = vi.spyOn(GATE, 'test');
    let texts: string[];
    let rechecked: boolean;
    try {
      [, texts] = readTokens(`${digits} ㎝`);
      rechecked = test.mock.calls.some(([text]) => text === `${digits} cm`);
    } finally {
      test.mockRestore();
    }
    expect(texts).toEqual([digits, 'cm']);
    expect(rechecked).toBe(length === 21);
  });

  it('continues from full-width forms through spaces, commas and fractions', () => {
    expect(readTokens('７２，５\u00a0㎏')[1]).toEqual(['72.5', 'kg']);
    expect(readTokens('５\u202f１／２ ft')[1]).toEqual(['5.5', 'ft']);
  });

  it.each([
    ['5’11”', ['int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['5′11″', ['int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['5ʹ11ʺ', ['int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['‘5’ 11′′', ['other', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['‘5’ 11´´', ['other', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['‘5’ 11ʹʹ', ['other', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ["‘5’ 11′'", ['other', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ["‘5’ 11'′", ['other', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['5´11´´', ['int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['１８０ｃｍ', ['int:180:3', 'unit:cm']],
    ['180 ㎝', ['int:180:3', 'unit:cm']],
    ['70 ㎏', ['int:70:2', 'unit:kg']],
    ['‘tall’ 5’11”', ['other', 'tall', 'other', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['5’11’’', ['int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['72” or 70”', ['int:72:2', 'mark:in', 'other', 'int:70:2', 'mark:in']],
    ['“72” or 70”', ['other', 'int:72:2', 'mark:in', 'other', 'int:70:2', 'mark:in']],
    ['”72” or 70”', ['other', 'int:72:2', 'mark:in', 'other', 'int:70:2', 'mark:in']],
    ['72 ” or 70 ”', ['int:72:2', 'mark:in', 'other', 'int:70:2', 'mark:in']],
    ['seventy” or eighty”', ['word:70', 'mark:in', 'other', 'word:80', 'mark:in']],
    [
      'six and a half ” or seven ”',
      ['word:6', 'and', 'a', 'half', 'mark:in', 'other', 'word:7', 'mark:in'],
    ],
    ['5½” or 6¼”', ['dec:5.5', 'mark:in', 'other', 'dec:6.25', 'mark:in']],
    ['“5 ft 11”', ['other', 'int:5:1', 'unit:ft', 'int:11:2', 'mark:in']],
    ['„5 ft 11”', ['other', 'int:5:1', 'unit:ft', 'int:11:2', 'mark:in']],
    ['”5 ft 11”', ['other', 'int:5:1', 'unit:ft', 'int:11:2', 'mark:in']],
    ['‚5 ft 11’', ['other', 'int:5:1', 'unit:ft', 'int:11:2', 'mark:ft']],
    ['„1 m 80”', ['other', 'int:1:1', 'unit:m!', 'int:80:2', 'mark:in']],
    ['”1 m 80”', ['other', 'int:1:1', 'unit:m!', 'int:80:2', 'mark:in']],
    ['‚1 m 80’', ['other', 'int:1:1', 'unit:m!', 'int:80:2', 'mark:ft']],
    ['„72” kg', ['other', 'int:72:2', 'mark:in', 'unit:kg']],
    ['‚72’ kg', ['other', 'int:72:2', 'mark:ft', 'unit:kg']],
    ['‘5 ft 11’', ['other', 'int:5:1', 'unit:ft', 'int:11:2', 'mark:ft']],
    ['“1 m 80”', ['other', 'int:1:1', 'unit:m!', 'int:80:2', 'mark:in']],
    ['‘1 m 80’', ['other', 'int:1:1', 'unit:m!', 'int:80:2', 'mark:ft']],
    ['“kg 72.5”', ['other', 'unit:kg', 'dec:72.5', 'mark:in']],
    ['72’ kg', ['int:72:2', 'mark:ft', 'unit:kg']],
    ['5½’ ft', ['dec:5.5', 'mark:ft', 'unit:ft']],
    ['−5 ft', ['-', 'int:5:1', 'unit:ft']],
    ['﹣5 ft', ['-', 'int:5:1', 'unit:ft']],
    ['－5 ft', ['-', 'int:5:1', 'unit:ft']],
    ['−½ lb', ['-', 'dec:0.5', 'unit:lb']],
    ['−.5 kg', ['-', 'dec:0.5', 'unit:kg']],
    ['−,5 kg', ['-', 'dec:0.5', 'unit:kg']],
    ['kg −−5', ['unit:kg', '−', '-', 'int:5:1']],
    ['kg−70.5 or −2', ['unit:kg', '-', 'dec:70.5', 'other', '−', 'int:2:1']],
    ['often −5 ft', ['other', '-', 'int:5:1', 'unit:ft']],
    ['Someone −5 ft', ['other', '-', 'int:5:1', 'unit:ft']],
  ])('reads %s as the tokens of the converted text', (input, expected) => {
    expect(tokenTags(input)).toEqual(hyphenJoins(expected));
  });

  it.each([
    ['5½ ft', ['dec:5.5', 'unit:ft']],
    ['150 lbs', ['int:150:3', 'unit:lb']],
    ['5\'11"', ['int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['‘180 lbs’', ['other', 'int:180:3', 'unit:lb', 'other']],
    ['“180 lbs”', ['other', 'int:180:3', 'unit:lb', 'other']],
    ['she’s', ['other', 'other', 'other']],
    ['the 70s’ fashion', ['other', 'int:70:2', 'other', 'other', 'other']],
    ['5−11', ['int:5:1', '−', 'int:11:2']],
    ['1.5−2 m', ['dec:1.5', '−', 'int:2:1', 'unit:m!']],
    ['Height − 180 cm', ['height', '−', 'int:180:3', 'unit:cm']],
    ['180− lbs', ['int:180:3', '−', 'unit:lb']],
    ['150 lbs−180 lbs', ['int:150:3', 'unit:lb', '−', 'int:180:3', 'unit:lb']],
    ['1 m −80 cm', ['int:1:1', 'unit:m!', '−', 'int:80:2', 'unit:cm']],
    ['5 ft ﹣11 in', ['int:5:1', 'unit:ft', '−', 'int:11:2', 'unit:in!']],
    ['one m−80 cm', ['word:1', 'unit:m!', '−', 'int:80:2', 'unit:cm']],
    ['Five ft﹣11 in', ['word:5', 'unit:ft', '−', 'int:11:2', 'unit:in!']],
    ['½ lb−180 lbs', ['dec:0.5', 'unit:lb', '−', 'int:180:3', 'unit:lb']],
    ['one hundred−5', ['word:1', 'mult:100', '−', 'int:5:1']],
  ])('reads %s with its characters unchanged', (input, expected) => {
    expect(tokenTags(input)).toEqual(hyphenJoins(expected));
  });

  it('reads a long run of curly marks', () => {
    expect(readTokens('1’'.repeat(100_000))[1]).toHaveLength(200_000);
  });

  it('reads a long letter run before a signed number', () => {
    expect(tokenTags(`${'a'.repeat(100_000)}−5`)).toEqual(hyphenJoins(['other', '-', 'int:5:1']));
  });

  it('reads many signed numbers', () => {
    expect(readTokens('−1 '.repeat(50_000))[1]).toHaveLength(100_000);
  });

  it('reads many unsigned minus signs before letters', () => {
    expect(readTokens('−a'.repeat(100_000))[1]).toHaveLength(200_000);
  });

  it.skipIf(underStryker)('handles a long run of marks quickly', () => {
    expect(parseWithin('1’'.repeat(100_000), 350, { maxLength: Infinity })).toBeNull();
  });

  it.skipIf(underStryker).each([
    [`${'a'.repeat(100_000)}−5`, 50],
    ['−1 '.repeat(50_000), 150],
    ['−a'.repeat(100_000), 500],
  ] as const)('handles many minus signs quickly in input %#', (raw, limit) => {
    expect(parseWithin(raw, limit, { maxLength: Infinity })).toBeNull();
  });
});
