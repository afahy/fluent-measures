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

interface FreshBundle {
  parseMeasurement: typeof import('../src').parseMeasurement;
  parseMeasurements: typeof import('../src').parseMeasurements;
  parseMeasurementsColumnar: typeof import('../src').parseMeasurementsColumnar;
  tokenize: typeof import('../src/tokenize').tokenize;
  vocab: typeof import('../src/vocab');
  counts: () => Counts;
  resetCounts: () => void;
}

function stubAllocators(): { counts: () => Counts; resetCounts: () => void } {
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
  return {
    counts: (): Counts => ({ regex, map, set }),
    resetCounts: (): void => {
      regex = 0;
      map = 0;
      set = 0;
    },
  };
}

async function loadFreshBundle(): Promise<FreshBundle> {
  const tracker = stubAllocators();
  const [{ parseMeasurement, parseMeasurements, parseMeasurementsColumnar }, { tokenize }, vocab] =
    await Promise.all([import('../src'), import('../src/tokenize'), import('../src/vocab')]);
  return {
    parseMeasurement,
    parseMeasurements,
    parseMeasurementsColumnar,
    tokenize,
    vocab,
    ...tracker,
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

  it('invokes zero RegExp/Set constructors and leaves trie unbuilt on import and short ASCII calls', async () => {
    const {
      parseMeasurement,
      parseMeasurements,
      parseMeasurementsColumnar,
      vocab,
      counts,
      resetCounts,
    } = await loadFreshBundle();
    expect(counts()).toEqual({ regex: 0, map: 1, set: 0 });
    expect(vocab.trieNodes).toBe(1);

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
    expect(parseMeasurements(['175 cm', '180 lbs'])).toHaveLength(2);
    expect(Array.from(parseMeasurementsColumnar(['175 cm', '180 lbs']).values)).toEqual([175, 180]);
    expect(counts()).toEqual({ regex: 0, map: 0, set: 0 });
    expect(vocab.trieNodes).toBe(1);
  });

  it('builds the flat trie lazily once without compiling Unicode or slash-fraction RegExps', async () => {
    const { parseMeasurement, vocab, counts, resetCounts } = await loadFreshBundle();
    resetCounts();

    expect(parseMeasurement('175 centimeters')).toMatchObject({ value: 175, unit: 'cm' });
    expect(vocab.trieNodes).toBeGreaterThan(1);
    expect(counts()).toEqual({ regex: 0, map: 0, set: 0 });

    expect(parseMeasurement('5’11”')).toMatchObject({ value: 71, unit: 'in', type: 'height' });
    expect(parseMeasurement('1/2 ft')).toMatchObject({ value: 0.5, unit: 'ft' });
    expect(parseMeasurement('180 ponds', { fuzzy: true })).toMatchObject({
      value: 180,
      unit: 'lb',
    });
    expect(parseMeasurement('5 ft −11 in')).toMatchObject({ value: 71, unit: 'in' });
    expect(parseMeasurement('five foot ten')).toMatchObject({ value: 70, unit: 'in' });
    expect(parseMeasurement('in: 70')).toMatchObject({ value: 70, unit: 'in' });
    expect(parseMeasurement('m: 2')).toMatchObject({ value: 2, unit: 'm' });
    expect(parseMeasurement('in 70')).toBeNull();
    expect(parseMeasurement('m 2')).toBeNull();
    expect(counts()).toEqual({ regex: 0, map: 0, set: 0 });
  });

  it('compiles slashFractionPattern lazily once on first complex number run', async () => {
    const { parseMeasurement, vocab, counts, resetCounts } = await loadFreshBundle();
    expect(parseMeasurement('1/2 ft')).toMatchObject({ value: 0.5, unit: 'ft' });
    resetCounts();

    expect(parseMeasurement('1.5/2 ft')).toBeNull();
    expect(counts()).toEqual({ regex: 1, map: 0, set: 0 });

    resetCounts();
    expect(vocab.readComplexNumber('1/2', false, false)).toBe('0.5');
    expect(vocab.readComplexNumber('1 1/2', false, false)).toBe('1.5');
    expect(vocab.readComplexNumber('1/2', false, true)).toBe('1/2');
    expect(vocab.readComplexNumber('1.5/2', false, false)).toBe('x');
    expect(counts()).toEqual({ regex: 0, map: 0, set: 0 });
  });

  it.each([
    ['scanPiece non-ASCII word', '5 kg é', null, '6 kg ö', null],
    [
      'scanPiece non-ASCII dash',
      '5 ft —11 in',
      { value: 71, unit: 'in' },
      '6 ft –2 in',
      { value: 74, unit: 'in' },
    ],
    ['scanPiece Unicode number', '5 kg ²', null, '6 kg ³', null],
    ['scanUniWord after ASCII', '5 kg aé', null, '6 kg bö', null],
    ['checkUnitPreceding after hot mark', '5’5ft6', null, '6”6ft7', null],
  ] as const)(
    'compiles Unicode property RegExps lazily once via %s and caches them on reuse',
    async (_label, first, firstExpected, second, secondExpected) => {
      const { parseMeasurement, counts, resetCounts } = await loadFreshBundle();
      expect(parseMeasurement('5’11”')).toMatchObject({ value: 71, unit: 'in' });
      resetCounts();

      const firstResult = parseMeasurement(first);
      expect(firstResult ? { value: firstResult.value, unit: firstResult.unit } : null).toEqual(
        firstExpected
      );
      expect(counts()).toEqual({ regex: 4, map: 0, set: 0 });

      resetCounts();
      const secondResult = parseMeasurement(second);
      expect(secondResult ? { value: secondResult.value, unit: secondResult.unit } : null).toEqual(
        secondExpected
      );
      expect(counts()).toEqual({ regex: 0, map: 0, set: 0 });
    }
  );

  it('distinguishes Unicode letters, numbers, and dashes with lazy Unicode patterns', async () => {
    const { tokenize, vocab, counts, resetCounts } = await loadFreshBundle();
    resetCounts();

    expect(tokenize('²')).toEqual([{ kind: vocab.T_OTHER, value: 0, meta: 0 }]);
    expect(counts().regex).toBe(4);

    resetCounts();
    expect(tokenize('é5ft6')).toHaveLength(1);
    expect(tokenize('€5ft6').map(t => t.kind)).toEqual([
      vocab.T_OTHER,
      vocab.T_INT,
      vocab.T_UNIT,
      vocab.T_INT,
    ]);
    expect(tokenize('a² 1/2').map(t => t.kind)).toEqual([vocab.T_OTHER, vocab.T_DEC]);
    expect(tokenize('—')).toEqual([{ kind: vocab.T_UDASH, value: 0, meta: 0 }]);
    expect(counts().regex).toBe(0);

    expect(tokenize('aé 1/2').map(t => t.kind)).toEqual([
      vocab.T_OTHER,
      vocab.T_INT,
      47,
      vocab.T_INT,
    ]);
    expect(counts().regex).toBe(1);
  });

  it('initializes matchUnit exact and fuzzy tables lazily once', async () => {
    const { counts, resetCounts } = stubAllocators();
    const { matchAnyUnit } = await import('../src/matchUnit');
    expect(counts()).toEqual({ regex: 0, map: 1, set: 0 });

    resetCounts();
    expect(matchAnyUnit('feet', false)).toBe('ft');
    expect(counts()).toEqual({ regex: 0, map: 1, set: 0 });

    resetCounts();
    expect(matchAnyUnit('pounds', false)).toBe('lb');
    expect(matchAnyUnit('′', false)).toBe('ft');
    expect(matchAnyUnit('″', false)).toBe('in');
    expect(counts()).toEqual({ regex: 0, map: 0, set: 0 });

    resetCounts();
    expect(matchAnyUnit('ponds', true)).toBe('lb');
    expect(counts()).toEqual({ regex: 0, map: 2, set: 1 });

    resetCounts();
    expect(matchAnyUnit('foots', true)).toBe('ft');
    expect(matchAnyUnit('fourty', true)).toBeNull();
    expect(matchAnyUnit('kilogrammx', true)).toBeNull();
    expect(matchAnyUnit('kilogrammxs', true)).toBeNull();
    expect(counts()).toEqual({ regex: 0, map: 0, set: 0 });
  });

  it('initializes wordsToNumber lookup map lazily once', async () => {
    const { counts, resetCounts } = stubAllocators();
    const { wordsToNumber } = await import('../src/wordsToNumber');
    expect(counts()).toEqual({ regex: 0, map: 1, set: 0 });

    resetCounts();
    expect(wordsToNumber('nineteen')).toBe(19);
    expect(counts()).toEqual({ regex: 0, map: 1, set: 0 });

    resetCounts();
    expect(wordsToNumber('thirty one')).toBe(31);
    expect(counts()).toEqual({ regex: 0, map: 0, set: 0 });
  });

  it('preserves scanPos on a re-entrant parse during cold trie initialization', async () => {
    vi.resetModules();
    const { parseMeasurement } = await import('../src');
    const input = '5 feet 11 inches';
    const nestedResults: ReturnType<typeof parseMeasurement>[] = [];
    const origFrom = Array.from.bind(Array);
    const fromSpy = vi.spyOn(Array, 'from').mockImplementation(((
      items: ArrayLike<unknown>,
      mapfn?: (v: unknown, k: number) => unknown
    ) => {
      fromSpy.mockRestore();
      nestedResults.push(parseMeasurement('175 cm'.padStart(input.length)));
      return mapfn ? origFrom(items, mapfn) : origFrom(items);
    }) as typeof Array.from);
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
      fromSpy.mockRestore();
    }
  });
});
