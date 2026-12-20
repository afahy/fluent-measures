import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';

const slashes = (path: string): string => path.replace(/\\/g, '/');
const SRC_URL = new URL('../src/', import.meta.url);
const SRC_DIR = slashes(fileURLToPath(SRC_URL));
const SRC_HREF = SRC_URL.href;
const THIS_FILE = slashes(fileURLToPath(import.meta.url));
const THIS_HREF = import.meta.url;

const fromSrc = (): boolean => {
  const frames = (new Error().stack ?? '').split('\n').slice(1);
  for (const rawFrame of frames) {
    const frame = slashes(rawFrame);
    if (frame.includes(THIS_FILE) || frame.includes(THIS_HREF)) continue;
    return frame.includes(SRC_DIR) || frame.includes(SRC_HREF);
  }
  return false;
};

interface Counts {
  regex: number;
  map: number;
  set: number;
}

interface FreshModules {
  parseMeasurement: typeof import('../src').parseMeasurement;
  tokenize: typeof import('../src/tokenize').tokenize;
  matchAnyUnit: typeof import('../src/matchUnit').matchAnyUnit;
  counts: () => Counts;
  resetCounts: () => void;
}

async function loadFresh(): Promise<FreshModules> {
  let regex = 0;
  let map = 0;
  let set = 0;
  vi.resetModules();
  vi.stubGlobal(
    'RegExp',
    new Proxy(RegExp, {
      apply: (target, _self, args): RegExp => {
        if (fromSrc()) regex++;
        return Reflect.apply(target, undefined, args) as RegExp;
      },
      construct: (target, args): RegExp => {
        if (fromSrc()) regex++;
        return Reflect.construct(target, args) as RegExp;
      },
    })
  );
  vi.stubGlobal(
    'Map',
    new Proxy(Map, {
      construct: (target, args, newTarget): Map<unknown, unknown> => {
        if (fromSrc()) map++;
        return Reflect.construct(target, args, newTarget) as Map<unknown, unknown>;
      },
    })
  );
  vi.stubGlobal(
    'Set',
    new Proxy(Set, {
      construct: (target, args, newTarget): Set<unknown> => {
        if (fromSrc()) set++;
        return Reflect.construct(target, args, newTarget) as Set<unknown>;
      },
    })
  );
  const [{ parseMeasurement }, { tokenize }, { matchAnyUnit }] = await Promise.all([
    import('../src'),
    import('../src/tokenize'),
    import('../src/matchUnit'),
  ]);
  return {
    parseMeasurement,
    tokenize,
    matchAnyUnit,
    counts: (): Counts => ({ regex, map, set }),
    resetCounts: (): void => {
      regex = 0;
      map = 0;
      set = 0;
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('lazy module initialization', () => {
  it('contains no eager Unicode property regex literals in src/', () => {
    const unicodePropertyLiterals: string[] = [];
    for (const path of readdirSync(SRC_DIR, { encoding: 'utf8', recursive: true })) {
      if (!/\.[cm]?tsx?$/.test(path)) continue;
      const file = slashes(path);
      const code = readFileSync(`${SRC_DIR}${file}`, 'utf8');
      const tree = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
      const visit = (node: ts.Node): void => {
        if (ts.isRegularExpressionLiteral(node) && node.text.includes('\\p{')) {
          const { line, character } = tree.getLineAndCharacterOfPosition(node.getStart());
          unicodePropertyLiterals.push(`${file}:${line + 1}:${character + 1}: ${node.text}`);
        }
        ts.forEachChild(node, visit);
      };
      visit(tree);
    }
    expect(unicodePropertyLiterals).toEqual([]);
  });

  it('invokes zero RegExp/Set constructors and only FUZZY_TYPOS Map on import and short ASCII calls', async () => {
    const { parseMeasurement, counts, resetCounts } = await loadFresh();
    expect(counts()).toEqual({ regex: 0, map: 1, set: 0 });

    resetCounts();
    expect(parseMeasurement('175 cm')).toMatchObject({ value: 175, unit: 'cm', type: 'height' });
    expect(parseMeasurement('180 lbs')).toMatchObject({ value: 180, unit: 'lb', type: 'weight' });
    expect(parseMeasurement('5\' 11"')).toMatchObject({ value: 71, unit: 'in', type: 'height' });
    expect(parseMeasurement('72', { defaultUnit: 'in' })).toMatchObject({
      value: 72,
      unit: 'in',
      type: 'height',
    });
    expect(parseMeasurement(';5 ft')).toBeNull();
    expect(counts()).toEqual({ regex: 0, map: 0, set: 0 });
  });

  it('initializes longAsciiUnits lazily once on first 4+ char ASCII unit including 4-char aliases', async () => {
    const { parseMeasurement, counts, resetCounts } = await loadFresh();
    resetCounts();

    expect(parseMeasurement('175 centimeters')).toMatchObject({ value: 175, unit: 'cm' });
    expect(counts()).toEqual({ regex: 0, map: 1, set: 0 });

    resetCounts();
    expect(parseMeasurement('6 feet')).toMatchObject({ value: 6, unit: 'ft' });
    expect(parseMeasurement('180 pounds')).toMatchObject({ value: 180, unit: 'lb' });
    expect(counts()).toEqual({ regex: 0, map: 0, set: 0 });
  });

  it('initializes openingWords and numberWords lazily once and admits documented opening words', async () => {
    const { parseMeasurement, counts, resetCounts } = await loadFresh();
    resetCounts();

    expect(parseMeasurement('not a measurement')).toBeNull();
    expect(counts()).toEqual({ regex: 0, map: 1, set: 1 });

    resetCounts();
    expect(parseMeasurement('hello world')).toBeNull();
    expect(counts()).toEqual({ regex: 0, map: 0, set: 0 });

    expect(parseMeasurement('an hundred pounds')).toMatchObject({ value: 100, unit: 'lb' });
    expect(parseMeasurement('approx. 70 kg')).toMatchObject({ value: 70, unit: 'kg' });
    expect(parseMeasurement('about 70 kg')).toMatchObject({ value: 70, unit: 'kg' });
    expect(parseMeasurement('around 70 kg')).toMatchObject({ value: 70, unit: 'kg' });
    expect(parseMeasurement('roughly 70 kg')).toMatchObject({ value: 70, unit: 'kg' });
    expect(parseMeasurement('approximately 70 kg')).toMatchObject({ value: 70, unit: 'kg' });
    expect(parseMeasurement('thousand kg')).toMatchObject({ value: 1000, unit: 'kg' });
    expect(parseMeasurement('nineteen kg')).toMatchObject({ value: 19, unit: 'kg' });
  });

  it('skips numberWords, fuzzy tables, longAsciiUnits, and rare Unicode RegExps on curly and prime fallbacks', async () => {
    const { parseMeasurement, counts, resetCounts } = await loadFresh();
    resetCounts();

    expect(parseMeasurement('5’11”')).toMatchObject({ value: 71, unit: 'in', type: 'height' });
    expect(counts()).toEqual({ regex: 5, map: 1, set: 0 });

    resetCounts();
    expect(parseMeasurement('5′11″')).toMatchObject({ value: 71, unit: 'in', type: 'height' });
    expect(counts()).toEqual({ regex: 0, map: 0, set: 0 });

    resetCounts();
    expect(parseMeasurement('6’2”')).toMatchObject({ value: 74, unit: 'in', type: 'height' });
    expect(counts()).toEqual({ regex: 0, map: 0, set: 0 });
  });

  it('initializes numericWords and numberWords lazily once and skips Unicode classes for ASCII unit at index 0', async () => {
    const { parseMeasurement, counts, resetCounts } = await loadFresh();
    expect(parseMeasurement('5’11”')).toMatchObject({ value: 71, unit: 'in' });
    resetCounts();

    expect(parseMeasurement('5ft eleven in')).toMatchObject({ value: 71, unit: 'in' });
    expect(counts()).toEqual({ regex: 0, map: 1, set: 1 });

    resetCounts();
    expect(parseMeasurement('6 ft two in')).toMatchObject({ value: 74, unit: 'in' });
    expect(counts()).toEqual({ regex: 0, map: 0, set: 0 });

    expect(parseMeasurement('5 ft an hundred in')).toBeNull();
    expect(parseMeasurement('an hundred pounds')).toMatchObject({ value: 100, unit: 'lb' });
    expect(parseMeasurement('nineteen kg')).toMatchObject({ value: 19, unit: 'kg' });
    expect(counts().regex).toBe(0);
  });

  it('initializes fuzzy unit lookup and number typos lazily once when fuzzy is true', async () => {
    const { parseMeasurement, tokenize, matchAnyUnit, counts, resetCounts } = await loadFresh();
    expect(parseMeasurement('5’11”')).toMatchObject({ value: 71, unit: 'in' });
    expect(parseMeasurement('5 ft eleven in')).toMatchObject({ value: 71, unit: 'in' });
    expect(parseMeasurement('175 centimeters')).toMatchObject({ value: 175, unit: 'cm' });
    resetCounts();

    expect(parseMeasurement('180 ponds', { fuzzy: true })).toMatchObject({
      value: 180,
      unit: 'lb',
    });
    expect(counts()).toEqual({ regex: 1, map: 2, set: 1 });

    resetCounts();
    expect(parseMeasurement('5 foots 10 inc', { fuzzy: true })).toMatchObject({
      value: 70,
      unit: 'in',
    });
    expect(matchAnyUnit('fourty', true)).toBeNull();
    expect(tokenize('fourty kilgrm FOURTY', true).map(({ text }) => text)).toEqual([
      'forty',
      'kilgrm',
      'forty',
    ]);
    expect(counts()).toEqual({ regex: 0, map: 0, set: 0 });
  });

  it('initializes piecePattern lazily once on first non-ASCII non-mark input', async () => {
    const { parseMeasurement, counts, resetCounts } = await loadFresh();
    expect(parseMeasurement('5’11”')).toMatchObject({ value: 71, unit: 'in' });
    expect(parseMeasurement('5 ft eleven in')).toMatchObject({ value: 71, unit: 'in' });
    resetCounts();

    expect(parseMeasurement('5 kg é')).toBeNull();
    expect(counts().regex).toBe(1);

    resetCounts();
    expect(parseMeasurement('6 kg ö')).toBeNull();
    expect(counts().regex).toBe(0);
  });

  it('initializes complex number patterns lazily once and preserves fraction and label boundaries', async () => {
    const { parseMeasurement, tokenize, counts, resetCounts } = await loadFresh();
    expect(parseMeasurement('5’11”')).toMatchObject({ value: 71, unit: 'in' });
    expect(parseMeasurement('5 ft eleven in')).toMatchObject({ value: 71, unit: 'in' });
    expect(parseMeasurement('5 kg é')).toBeNull();
    resetCounts();

    expect(parseMeasurement('1/2 ft')).toMatchObject({ value: 0.5, unit: 'ft' });
    expect(counts().regex).toBe(5);

    resetCounts();
    expect(parseMeasurement('3/4 ft')).toMatchObject({ value: 0.75, unit: 'ft' });
    expect(tokenize('½ ½').map(({ text }) => text)).toEqual(['0.5', '0.5']);
    expect(tokenize('é 1/2').map(({ text }) => text)).toEqual(['é', '1', '/', '2']);
    expect(tokenize('a² 1/2').map(({ text }) => text)).toEqual(['a²', '0.5']);
    expect(tokenize('a1/2²,5').map(({ text }) => text)).toEqual(['a1', '/', '2', '²', '.5']);
    expect(counts().regex).toBe(3);
  });

  it('initializes unicode class patterns lazily once and preserves word, unit-before and numeral rules', async () => {
    const { parseMeasurement, tokenize, counts, resetCounts } = await loadFresh();
    expect(parseMeasurement('5’11”')).toMatchObject({ value: 71, unit: 'in' });
    expect(parseMeasurement('1/2 ft')).toMatchObject({ value: 0.5, unit: 'ft' });
    expect(parseMeasurement('5 kg é')).toBeNull();
    resetCounts();

    expect(tokenize('a²1,5').map(({ text }) => text)).toEqual(['a²1', ',', '5']);
    expect(counts().regex).toBe(3);

    resetCounts();
    expect(tokenize('a5²,5').map(({ text }) => text)).toEqual(['a5²', ',', '5']);
    expect(tokenize('a5€,5').map(({ text }) => text)).toEqual(['a5', '€', '.5']);
    expect(tokenize('é5ft6').map(({ text }) => text)).toEqual(['é5ft6']);
    expect(tokenize('€5ft6').map(({ text }) => text)).toEqual(['€', '5', 'ft', '6']);
    expect(counts().regex).toBe(0);
  });

  it.each([
    ['unicode classes via put', '5 kg‘', null, '6 kg‘', null, 3],
    ['unicode classes via unit before', '5 kg é5ft', null, '6 kg ö6ft', null, 3],
    ['unicode classes via other label', "I'm—5 ft", null, "I'm—6 ft", null, 3],
    ['unicode minus signed patterns', '5 kg −11', null, '6 kg −2', null, 2],
    [
      'curly quote after number word',
      'five ’',
      { value: 5, unit: 'ft' },
      'six ’',
      { value: 6, unit: 'ft' },
      1,
    ],
    [
      'unicode dash',
      '5 ft —11 in',
      { value: 71, unit: 'in' },
      '6 ft –2 in',
      { value: 74, unit: 'in' },
      1,
    ],
  ] as const)(
    'initializes %s lazily on first use and caches it on reuse',
    async (_label, first, firstExpected, second, secondExpected, expectedRegexes) => {
      const { parseMeasurement, counts, resetCounts } = await loadFresh();
      expect(parseMeasurement('5’11”')).toMatchObject({ value: 71, unit: 'in' });
      expect(parseMeasurement('5 ft eleven in')).toMatchObject({ value: 71, unit: 'in' });
      expect(parseMeasurement('not a measurement')).toBeNull();
      expect(parseMeasurement('5 kg é')).toBeNull();
      resetCounts();

      const firstResult = parseMeasurement(first);
      expect(firstResult ? { value: firstResult.value, unit: firstResult.unit } : null).toEqual(
        firstExpected
      );
      expect(counts().regex).toBe(expectedRegexes);

      resetCounts();
      const secondResult = parseMeasurement(second);
      expect(secondResult ? { value: secondResult.value, unit: secondResult.unit } : null).toEqual(
        secondExpected
      );
      expect(counts().regex).toBe(0);
    }
  );

  it('preserves case-insensitive matching for lazy unicode minus and curly-quote word-end patterns', async () => {
    const { tokenize, counts, resetCounts } = await loadFresh();
    expect(tokenize('5’11”').map(({ text }) => text)).toEqual(['5', "'", '11', '"']);
    resetCounts();

    expect(tokenize('FIVE −2').map(({ text }) => text)).toEqual(['five', '−', '2']);
    expect(counts().regex).toBe(2);

    resetCounts();
    expect(tokenize('FIVE ’').map(({ text }) => text)).toEqual(['five', "'"]);
    expect(counts().regex).toBe(1);
  });

  it('preserves scanPos on a re-entrant parse during cold long-ASCII-unit initialization', async () => {
    vi.resetModules();
    const { parseMeasurement } = await import('../src');
    const input = '5 feet 11 inches';
    const nestedResults: ReturnType<typeof parseMeasurement>[] = [];
    const setSpy = vi.spyOn(Map.prototype, 'set').mockImplementation(function (
      this: Map<unknown, unknown>,
      key: unknown,
      value: unknown
    ) {
      setSpy.mockRestore();
      nestedResults.push(parseMeasurement('175 cm'.padStart(input.length)));
      return this.set(key, value);
    });
    try {
      expect(parseMeasurement(input)).toEqual({
        value: 71,
        unit: 'in',
        type: 'height',
        raw: input,
        matches: [
          { value: 5, unit: 'ft' },
          { value: 11, unit: 'in' },
        ],
      });
      expect(nestedResults).toHaveLength(1);
      expect(nestedResults[0]).toMatchObject({ value: 175, unit: 'cm', type: 'height' });
    } finally {
      setSpy.mockRestore();
    }
  });
});
