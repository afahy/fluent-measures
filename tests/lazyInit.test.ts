import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

const SRC_DIR = fileURLToPath(new URL('../src/', import.meta.url)).replace(/\\/g, '/');
const fromSrc = (): boolean => {
  const frame = (new Error().stack ?? '').split('\n')[3] ?? '';
  return frame.replace(/\\/g, '/').includes(SRC_DIR);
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
        return Reflect.apply(target, undefined, args);
      },
      construct: (target, args): RegExp => {
        if (fromSrc()) regex++;
        return Reflect.construct(target, args);
      },
    })
  );
  vi.stubGlobal(
    'Map',
    new Proxy(Map, {
      construct: (target, args, newTarget): Map<unknown, unknown> => {
        if (fromSrc()) map++;
        return Reflect.construct(target, args, newTarget);
      },
    })
  );
  vi.stubGlobal(
    'Set',
    new Proxy(Set, {
      construct: (target, args, newTarget): Set<unknown> => {
        if (fromSrc()) set++;
        return Reflect.construct(target, args, newTarget);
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
  it('constructs zero RegExps, zero Sets, and only FUZZY_TYPOS Map on module import and short ASCII calls', async () => {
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
    expect(parseMeasurement('thousand kg')).toMatchObject({ value: 1000, unit: 'kg' });
    expect(parseMeasurement('nineteen kg')).toMatchObject({ value: 19, unit: 'kg' });
  });

  it('skips numberWords, fuzzy tables, longAsciiUnits, and rare Unicode RegExps on curly and prime fallbacks', async () => {
    const { parseMeasurement, counts, resetCounts } = await loadFresh();
    resetCounts();

    expect(parseMeasurement('5’11”')).toMatchObject({ value: 71, unit: 'in', type: 'height' });
    expect(counts()).toEqual({ regex: 4, map: 1, set: 1 });

    resetCounts();
    expect(parseMeasurement('5′11″')).toMatchObject({ value: 71, unit: 'in', type: 'height' });
    expect(counts()).toEqual({ regex: 0, map: 0, set: 0 });

    resetCounts();
    expect(parseMeasurement('6’2”')).toMatchObject({ value: 74, unit: 'in', type: 'height' });
    expect(counts()).toEqual({ regex: 0, map: 0, set: 0 });
  });

  it('initializes numericWords and numberWords lazily once on word-number fallback', async () => {
    const { parseMeasurement, counts, resetCounts } = await loadFresh();
    expect(parseMeasurement('5’11”')).toMatchObject({ value: 71, unit: 'in' });
    resetCounts();

    expect(parseMeasurement('5 ft eleven in')).toMatchObject({ value: 71, unit: 'in' });
    expect(counts()).toEqual({ regex: 0, map: 1, set: 1 });

    resetCounts();
    expect(parseMeasurement('6 ft two in')).toMatchObject({ value: 74, unit: 'in' });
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

  it('initializes PIECE lazily once on first non-ASCII non-mark input', async () => {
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
    expect(counts().regex).toBe(0);
  });

  it.each([
    ['unicode classes via put', '5 kg‘', '6 kg‘', 3],
    ['unicode classes via unit before', '5 kg é5ft', '6 kg ö6ft', 3],
    ['unicode classes via other label', "I'm—5 ft", "I'm—6 ft", 3],
    ['unicode minus signed patterns', '5 kg −11', '6 kg −2', 2],
    ['curly quote after number word', 'five ’', 'six ’', 1],
    ['unicode dash', '5 ft —11 in', '6 ft –2 in', 1],
  ] as const)(
    'initializes %s lazily on first use and caches it on reuse',
    async (_label, first, second, expectedRegexes) => {
      const { parseMeasurement, counts, resetCounts } = await loadFresh();
      expect(parseMeasurement('5’11”')).toMatchObject({ value: 71, unit: 'in' });
      expect(parseMeasurement('5 ft eleven in')).toMatchObject({ value: 71, unit: 'in' });
      expect(parseMeasurement('not a measurement')).toBeNull();
      expect(parseMeasurement('5 kg é')).toBeNull();
      resetCounts();

      parseMeasurement(first);
      expect(counts().regex).toBe(expectedRegexes);

      resetCounts();
      parseMeasurement(second);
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
});
