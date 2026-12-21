import { describe, expect, it, vi } from 'vitest';
import { parseMeasurement, type ParseOptions } from '../src';
import * as tokenizeModule from '../src/tokenize';
import {
  advance,
  closeTokens,
  curKind,
  dropMark,
  getBigDigits,
  type IntToken,
  k0,
  m0,
  normAscii,
  openTokens,
  peekKind,
  restoreMark,
  saveMark,
  skipSpaces,
  T_INT,
  tokenize,
  tv,
} from '../src/tokenize';
import { formatToken } from './tokenView';
import { normalizeFormChunk } from '../src/vocab';

function drainLazy(input: string, fuzzy?: boolean, start = 0): IntToken[] {
  openTokens(input, fuzzy, start);
  try {
    const out: IntToken[] = [];
    while (curKind()) {
      out.push({ kind: k0, value: tv[0], meta: m0 });
      advance();
    }
    return out;
  } finally {
    closeTokens();
  }
}

const drainTags = (input: string, fuzzy?: boolean, start = 0): string[] =>
  drainLazy(input, fuzzy, start).map(token => formatToken(token, true));

function markTopAtClose(input: string, options?: ParseOptions): number {
  let observed = -1;
  const origClose = tokenizeModule.closeTokens;
  const spy = vi.spyOn(tokenizeModule, 'closeTokens').mockImplementation(() => {
    observed = tokenizeModule.markTop;
    origClose();
  });
  try {
    parseMeasurement(input, options);
    return observed;
  } finally {
    spy.mockRestore();
  }
}

describe('lazy tokenizer parity across chunk boundaries', () => {
  it('reads big digits cleanly on the very first parse without pushing a saved frame', () => {
    expect(getBigDigits()).toBeUndefined();
    expect(parseMeasurement('five point 5000000000000000 lb')?.value).toBe(5.5);
    const pushSpy = vi.spyOn(Array.prototype, 'push');
    try {
      expect(parseMeasurement('5’11”')?.value).toBe(71);
      expect(pushSpy).not.toHaveBeenCalled();
    } finally {
      pushSpy.mockRestore();
    }
  });

  it.each([
    [`${'a'.repeat(63)}😀b`, false],
    [`${'a'.repeat(70)} 5`, false],
    [`${'a'.repeat(62)}I'm 5`, false],
    [`${';'.repeat(61)}I'm 5`, false],
    [`${';'.repeat(62)}I'm 5`, false],
    [`${';'.repeat(64)}5`, false],
    [`${'a'.repeat(60)}12b34 5`, false],
    [`${'a'.repeat(62)}5b`, false],
    [`${'a'.repeat(63)}5b`, false],
    [`${' '.repeat(63)}5’a`, false],
    ['−5 −2', false],
    ['5−2', false],
    [`5${' '.repeat(70)}1/2 lbs`, false],
    [`${'5'.repeat(63)}''`, false],
    [`5${' '.repeat(70)}ft`, false],
    [`kg −a${' '.repeat(70)}five`, false],
    [`kg${' '.repeat(57)}−seventeen`, false],
    [`kg −5${' '.repeat(70)}`, false],
    [`kg ﹣a${' '.repeat(70)}five`, false],
    [`kg −a${' '.repeat(70)}x`, false],
    [`5 kg −a${' '.repeat(70)}five`, false],
    [`${'é'.repeat(70)} 5`, false],
    [`${'é'.repeat(63)}\ud801\udc00`, false],
    [`５ ${'é'.repeat(62)}\ud801\udc00`, false],
    [`５ ${'é'.repeat(62)}meterſ5`, false],
    [`５ ${'a'.repeat(70)}5`, false],
    [`５ ${'1'.repeat(63)}5`, false],
    [`５ ${'5'.repeat(60)}''`, false],
    [`５ ${' '.repeat(65)}1/2 lbs`, false],
    [`５ kg −a${' '.repeat(60)}five`, false],
    [`ｋg −a${' '.repeat(60)}five`, false],
    [`ｋg ${' '.repeat(56)}−thirteen`, false],
    [`５ ${' '.repeat(58)}I'm 5`, false],
    [`５ ${'é'.repeat(61)}\ud801\udc00`, false],
    [`５ ${' '.repeat(59)}1111/2222`, false],
    ['kg −a-five', false],
    ['5 １/2 lb', false],
    ['5 1／2 lb', false],
    ['5 1/２ lb', false],
    ['5 0/2 lb', false],
    ['0/2 lb', false],
    ['5 ↉ lb', false],
    ['1/1000000 lb', false],
    ['1/1000001 lb', false],
    ['123456789012345½ lb', false],
    ['123456789012345↉ lb', false],
    [`${'a'.repeat(65)} fourty`, true],
    [`${'a'.repeat(70)}fourty`, true],
    [`${' '.repeat(64)}fourty${'a'.repeat(10)}`, true],
    [`${' '.repeat(63)}fourty kg`, true],
    [`${' '.repeat(64)}fourty kg`, true],
    [`${' '.repeat(64)}ｆｏｕｒｔｙ${'ａ'.repeat(10)}`, true],
    [`${' '.repeat(64)}fourty㎝`, true],
    [`${'a'.repeat(69)}㎝fourty`, true],
    [`5 ft${' '.repeat(70)}11 in`, false],
    [`70 kg${' '.repeat(200)}`, false],
    [`5 ft ${'a5'.repeat(100)}`, false],
    [`${' '.repeat(60)}fourty kg`, true],
    [`${' '.repeat(58)}fourty5 kg`, true],
    [`${' '.repeat(58)}fourty㎝`, true],
    [`${' '.repeat(58)}fourty㎏`, true],
    [`${' '.repeat(60)}ｆｏｕｒｔｙ kg`, true],
    [`${' '.repeat(61)}ninty lbs`, true],
    [`${'a'.repeat(63)}b`, true],
    [`${'a'.repeat(63)}5`, true],
    [`${'a'.repeat(63)}㎝`, true],
    [`${'a'.repeat(63)}㎏`, true],
    [`${'a'.repeat(63)}ａ`, true],
    [`${'a'.repeat(63)}５`, true],
    [`${';'.repeat(61)}I'mＫ`, false],
    [`${' '.repeat(59)}five’ｓ`, false],
    [`${' '.repeat(62)}5´´`, false],
    [`${' '.repeat(56)}1234,567８`, false],
    [`${' '.repeat(63)}−１`, false],
    [`${'a'.repeat(64)}ａ`, false],
    [`${' '.repeat(59)}5feet5`, false],
    [`${' '.repeat(59)}5feet.5`, false],
    [`${' '.repeat(62)},5`, false],
    [`${' '.repeat(62)}/1/2`, false],
    [`${'ａ'.repeat(64)} 5 kg`, false],
    [`${' '.repeat(2)}${'5 '.repeat(35)}kg`, false],
    ['−a －five', false],
    ['kg −a －five', false],
    ['−a-－five', false],
    ['−an －hundred', false],
    ['−a\u00a0－five', false],
    ['5 ft 11 in', false],
    ['', false],
  ] as [string, boolean][])(
    'matches eager full-input normalization for input %# (fuzzy=%s)',
    (input, fuzzy) => {
      const eager = tokenize(normalizeFormChunk(input, 0, input.length), fuzzy);
      expect(drainLazy(input, fuzzy)).toEqual(eager);
    }
  );

  it('matches tokenize() when starting after leading spaces', () => {
    const input = '   5 ft 11 in';
    expect(drainLazy(input, false, 3)).toEqual(tokenize(input.trim()));
  });

  it('emits T_OTHER sentinel and stops on invalid comma number mid-stream', () => {
    expect(drainTags('5 ft 12,34,567')).toEqual(['int:5:1', 'unit:ft', 'other']);
    expect(drainTags('a1,12,34,567')).toEqual(['other']);
    expect(tokenize('5 ft 12,34,567')).toEqual([]);
  });

  it('keeps chunk-boundary signed-prefix checks accurate after non-ASCII punctuation', () => {
    const input = `€−a${' '.repeat(70)}five`;
    expect(drainTags(input)).toEqual(['other', '^-', '^a', 'word:5']);
    expect(drainTags('−a －five')).toEqual(['-', '^a', '-', '^word:5']);
    expect(drainTags('kg −a －five')).toEqual(['unit:kg', '-', '^a', '-', '^word:5']);
    expect(drainTags('−a-－five')).toEqual(['-', '^a', '^-', '^-', '^word:5']);
    expect(drainTags('−an －hundred')).toEqual(['-', '^an', '-', '^mult:100']);
    expect(drainTags('−a\u00a0－five')).toEqual(['-', '^a', '-', '^word:5']);
  });

  it('produces exact independent tokens across chunk boundaries', () => {
    const imTokens = drainTags(`${';'.repeat(61)}I'm 5`);
    expect(imTokens).toHaveLength(63);
    expect(imTokens.slice(61)).toEqual(["^i'm", 'int:5:1']);

    expect(drainTags('−5 −2')).toEqual(['-', '^int:5:1', '−', '^int:2:1']);
    expect(drainTags('5−2')).toEqual(['int:5:1', '^−', '^int:2:1']);
    expect(drainTags(`${' '.repeat(60)}fourty kg`, true)).toEqual(['word:40', 'unit:kg']);
    expect(drainTags(`${'a'.repeat(70)}fourty`, true)).toEqual(['other']);
    expect(drainTags(`${' '.repeat(64)}fourty${'a'.repeat(10)}`, true)).toEqual(['other']);
    expect(drainTags(`5 ft${' '.repeat(70)}11 in`)).toEqual([
      'int:5:1',
      'unit:ft',
      'int:11:2',
      'unit:in!',
    ]);
    expect(drainTags(`70 kg${' '.repeat(200)}`)).toEqual(['int:70:2', 'unit:kg']);
    expect(drainTags(`${'\u00A0'.repeat(61)}I'mK`)).toEqual(['i', '^mark:ft', '^other']);
    expect(drainTags(`five${'\u00A0'.repeat(59)}’a`)).toEqual(['word:5', 'other', '^a']);
    const emojiTokens = drainTags(`${'€'.repeat(63)}😀`);
    expect(emojiTokens).toHaveLength(64);
    expect(emojiTokens[63]).toBe('^other');
    expect(drainTags(`kg${' '.repeat(57)}−seventeen`)).toEqual(['unit:kg', '-', '^word:17']);
    expect(drainTags(`${' '.repeat(59)}5feet5`)).toEqual(['int:5:1', '^unit:ft', 'int:5:1']);
    expect(drainTags(`${' '.repeat(59)}5feet.5`)).toEqual(['int:5:1', '^unit.ft', 'int:5:1']);
    expect(drainTags(`${' '.repeat(62)},5`)).toEqual(['dec:0.5']);
    expect(drainTags(`${' '.repeat(62)}/1/2`)).toEqual(['/', '^int:1:1', '^/', '^int:2:1']);
    expect(drainTags('5 ft, 1,,5')).toEqual(['int:5:1', 'unit:ft', '^,', 'other']);
    expect(drainTags('5 ft / 1,,5')).toEqual(['int:5:1', 'unit:ft', '/', 'other']);
    expect(drainTags('5 １/2 lb')).toEqual(['dec:5.5', 'unit:lb']);
    expect(drainTags('5 1／2 lb')).toEqual(['dec:5.5', 'unit:lb']);
    expect(drainTags('5 1/２ lb')).toEqual(['dec:5.5', 'unit:lb']);
    expect(drainTags('kg −a-five')).toEqual(['unit:kg', '-', '^a', '^-', '^word:5']);
    expect(drainTags(`５ ${'a'.repeat(70)}`)).toEqual(['int:5:1', 'other']);
    expect(drainTags(`５ ${'5'.repeat(60)}''`)).toEqual([
      'int:5:1',
      `int:${+'5'.repeat(60)}:0`,
      '^mark:in',
    ]);
    expect(drainTags(`５ ${' '.repeat(65)}1/2 lbs`)).toEqual(['dec:5.5', 'unit:lb']);
    expect(drainTags(`５ kg −a${' '.repeat(60)}five`)).toEqual([
      'int:5:1',
      'unit:kg',
      '−',
      '^a',
      'word:5',
    ]);
    expect(drainTags(`ｋg −a${' '.repeat(60)}five`)).toEqual(['unit:kg', '-', '^a', 'word:5']);
    expect(drainTags(`ｋg ${' '.repeat(56)}−thirteen`)).toEqual(['unit:kg', '-', '^word:13']);
    expect(drainTags(`５ ${' '.repeat(58)}I'm 5`)).toEqual(['int:5:1', "i'm", 'int:5:1']);
    expect(drainTags(`５ ${'é'.repeat(61)}\ud801\udc00`)).toEqual(['int:5:1', 'other']);
    expect(drainTags(`５ ${' '.repeat(59)}1111/2222`)).toEqual(['dec:5.5']);
    expect(tokenize('72,5')[0].meta).toBe(0);
    expect(tokenize('0/2')).toEqual([{ kind: T_INT, value: 0, meta: 1 << 4 }]);
    expect(tokenize('5 0/2')).toEqual([{ kind: T_INT, value: 5, meta: 1 << 4 }]);
  });

  it('preserves pending word state across re-entrant tokenize() calls', () => {
    openTokens('5.FOO');
    try {
      expect(curKind()).toBeGreaterThan(0);
      expect(formatToken({ kind: k0, value: tv[0], meta: m0 }, true)).toBe('tdot:5');
      expect(tokenize('bar').map(token => formatToken(token, true))).toEqual(['other']);
      expect(advance()).toBeGreaterThan(0);
      expect(formatToken({ kind: k0, value: tv[0], meta: m0 }, true)).toBe('^other');
      expect(advance()).toBe(0);
    } finally {
      closeTokens();
    }
  });

  it('checks skipSpaces and normAscii boundaries', () => {
    expect(
      skipSpaces(
        ' \t\n\v\f\r\u00A0\u1680\u2000\u2005\u200A\u2028\u2029\u202F\u205F\u3000\uFEFFa',
        0
      )
    ).toBe(17);
    expect(skipSpaces('\u0008a', 0)).toBe(0);
    expect(skipSpaces('\u000Ea', 0)).toBe(0);
    expect(skipSpaces('\u007Fa', 0)).toBe(0);
    expect(skipSpaces('\u009Fa', 0)).toBe(0);
    expect(skipSpaces('\u00A1a', 0)).toBe(0);
    expect(skipSpaces('\u1FFFa', 0)).toBe(0);
    expect(skipSpaces('\u200Ba', 0)).toBe(0);
    expect(skipSpaces('   ', 0)).toBe(3);

    expect(normAscii(0xff00)).toBe(0xff00);
    expect(normAscii(0xff01)).toBe(0x21);
    expect(normAscii(0xff5e)).toBe(0x7e);
    expect(normAscii(0xff5f)).toBe(0xff5f);
  });

  it('preserves outer big-digit entries across nested openTokens/closeTokens', () => {
    openTokens('1234567890123456 9876543210987654 cm', false, 0);
    try {
      expect(curKind()).toBeGreaterThan(0);
      expect(getBigDigits()).toBe('1234567890123456');
      openTokens('1111111111111111 kg', false, 0);
      try {
        expect(curKind()).toBeGreaterThan(0);
        expect(getBigDigits()).toBe('1111111111111111');
      } finally {
        closeTokens();
      }
      expect(getBigDigits()).toBe('1234567890123456');
      expect(advance()).toBe(T_INT);
      expect(getBigDigits()).toBe('9876543210987654');
    } finally {
      closeTokens();
    }
    expect(getBigDigits()).toBeUndefined();
  });

  it('isolates afterNumber lookbehind and overflow queue marks across nested frames', () => {
    openTokens('5 and a', false, 0);
    try {
      expect(curKind()).toBeGreaterThan(0);
      expect(advance()).toBeGreaterThan(0);
      expect(advance()).toBeGreaterThan(0);
      expect(drainTags('half’')).toEqual(['half', '^other']);
      expect(drainTags('a half’')).toEqual(['a', 'half', '^other']);
    } finally {
      closeTokens();
    }
    openTokens('5', false, 0);
    try {
      expect(curKind()).toBeGreaterThan(0);
      expect(drainTags('’')).toEqual(['other']);
      expect(drainTags('and a half’')).toEqual(['and', 'a', 'half', '^other']);
      expect(drainTags('-and a half’')).toEqual(['-', '^and', 'a', 'half', '^other']);
    } finally {
      closeTokens();
    }
    openTokens(`xx${'5 '.repeat(35)}kg`, false, 2);
    try {
      expect(curKind()).toBeGreaterThan(0);
      expect(formatToken({ kind: k0, value: tv[0], meta: m0 }, true)).toBe('int:5:1');
      expect(drainTags(`yy${'1 '.repeat(35)}lb`, false, 2).at(-1)).toBe('unit:lb');
      for (let i = 0; i < 35; i++) advance();
      expect(formatToken({ kind: k0, value: tv[0], meta: m0 }, true)).toBe('unit:kg');
    } finally {
      closeTokens();
    }
    expect(drainTags(`${'é'.repeat(63)}\ud801\udc00`)).toEqual(['other']);
    expect(drainTags(`5 ${'1'.repeat(63)}/2`)).toEqual(['other']);
    expect(drainTags('1 0/2 2/1a')).toEqual(['int:1:1', 'other']);

    openTokens('1/2/3/4 kg', false, 0);
    try {
      expect(curKind()).toBeGreaterThan(0);
      expect(advance()).toBe(47);
      expect(advance()).toBe(T_INT);
      const mark = saveMark();
      expect(formatToken({ kind: k0, value: tv[0], meta: m0 }, true)).toBe('^int:2:1');
      expect(peekKind()).toBe(47);
      expect(advance()).toBe(47);
      expect(advance()).toBe(T_INT);
      expect(formatToken({ kind: k0, value: tv[0], meta: m0 }, true)).toBe('^int:3:1');
      restoreMark(mark);
      expect(formatToken({ kind: k0, value: tv[0], meta: m0 }, true)).toBe('^int:2:1');
      const m2 = saveMark();
      dropMark(m2);
      const rest: string[] = [];
      while (curKind()) {
        rest.push(formatToken({ kind: k0, value: tv[0], meta: m0 }, true));
        advance();
      }
      expect(rest).toEqual(['^int:2:1', '^/', '^int:3:1', '^/', '^int:4:1', 'unit:kg']);
    } finally {
      closeTokens();
    }

    const longComplex = `5 ft,${'1/'.repeat(500)}2 in`;
    openTokens(longComplex, false, 0);
    const arrSlice = vi.spyOn(Array.prototype, 'slice');
    try {
      expect(curKind()).toBe(T_INT);
      expect(advance()).toBeGreaterThan(0);
      expect(advance()).toBe(44);
      expect(peekKind()).toBe(T_INT);
      const mark = saveMark();
      expect(arrSlice).not.toHaveBeenCalled();
      expect(advance()).toBe(T_INT);
      expect(advance()).toBe(47);
      restoreMark(mark);
      expect(k0).toBe(44);
      expect(peekKind()).toBe(T_INT);
      expect(tokenizeModule.markTop).toBe(0);
    } finally {
      arrSlice.mockRestore();
      closeTokens();
    }

    openTokens('5 ft 1/2/3/4', false, 0);
    try {
      expect(curKind()).toBe(T_INT);
      expect(peekKind()).toBeGreaterThan(0);
      const mark = saveMark();
      expect(advance()).toBeGreaterThan(0);
      expect(peekKind()).toBe(T_INT);
      restoreMark(mark);
      expect(formatToken({ kind: k0, value: tv[0], meta: m0 }, true)).toBe('int:5:1');
      expect(advance()).toBeGreaterThan(0);
      expect(formatToken({ kind: k0, value: tv[0], meta: m0 }, true)).toBe('unit:ft');
      expect(advance()).toBe(T_INT);
      expect(formatToken({ kind: k0, value: tv[0], meta: m0 }, true)).toBe('int:1:1');
    } finally {
      closeTokens();
    }

    openTokens('1/2/3/4 kg 5/6/7/8', false, 0);
    try {
      expect(curKind()).toBe(T_INT);
      expect(advance()).toBe(47);
      expect(advance()).toBe(T_INT);
      const midQ = saveMark();
      const afterMid: string[] = [];
      while (curKind()) {
        afterMid.push(formatToken({ kind: k0, value: tv[0], meta: m0 }, true));
        advance();
      }
      expect(afterMid).toEqual([
        '^int:2:1',
        '^/',
        '^int:3:1',
        '^/',
        '^int:4:1',
        'unit:kg',
        'int:5:1',
        '^/',
        '^int:6:1',
        '^/',
        '^int:7:1',
        '^/',
        '^int:8:1',
      ]);
      restoreMark(midQ);
      const replayed: string[] = [];
      while (curKind()) {
        replayed.push(formatToken({ kind: k0, value: tv[0], meta: m0 }, true));
        advance();
      }
      expect(replayed).toEqual(afterMid);
    } finally {
      closeTokens();
    }

    const chunkedInvalid = `５ 1,,5 x${' '.repeat(100)}10 kg`;
    let chunkedMaxEnd = 0;
    const chunkedSpy = vi.spyOn(String.prototype, 'slice').mockImplementation(function (
      this: string,
      start?: number,
      end?: number
    ) {
      if (this === chunkedInvalid) chunkedMaxEnd = Math.max(chunkedMaxEnd, end ?? this.length);
      return this.substring(start ?? 0, end);
    });
    try {
      expect(tokenize(chunkedInvalid)).toEqual([]);
      expect(chunkedMaxEnd).toBe(64);
    } finally {
      chunkedSpy.mockRestore();
    }

    openTokens(chunkedInvalid, false, 0);
    try {
      expect(curKind()).toBe(T_INT);
      const beforeInvalid = saveMark();
      expect(advance()).toBeGreaterThan(0);
      expect(advance()).toBe(0);
      restoreMark(beforeInvalid);
      expect(k0).toBe(T_INT);
      expect(advance()).toBeGreaterThan(0);
      expect(advance()).toBe(0);
    } finally {
      closeTokens();
    }

    const longTokens = tokenize(`${'5ft '.repeat(128)}7in`);
    expect(longTokens).toHaveLength(258);
    expect(formatToken(longTokens[0], true)).toBe('int:5:1');
    expect(formatToken(longTokens[1], true)).toBe('^unit:ft');
    expect(formatToken(longTokens[256], true)).toBe('int:7:1');
    expect(tokenize('1 '.repeat(4100))).toHaveLength(4100);
  });

  it('keeps chunk promotion isolated on re-entry and avoids slicing plain inputs', () => {
    const raw = `５${' '.repeat(70)}kg`;
    let nested: unknown;
    const sliceSpy = vi.spyOn(String.prototype, 'slice').mockImplementation(function (
      this: string,
      start?: number,
      end?: number
    ) {
      if (this === raw && start === 1 && end === 64 && nested === undefined) {
        nested = parseMeasurement('5’11”');
      }
      return this.substring(start ?? 0, end);
    });
    try {
      expect(parseMeasurement(raw)).toMatchObject({ value: 5, unit: 'kg' });
      expect(nested).toMatchObject({ value: 71, unit: 'in' });
    } finally {
      sliceSpy.mockRestore();
    }

    const plain = `${'5 '.repeat(35)}kg`;
    const plainSlice = vi.spyOn(String.prototype, 'slice');
    try {
      expect(drainTags(plain).at(-1)).toBe('unit:kg');
      expect(plainSlice).not.toHaveBeenCalled();
    } finally {
      plainSlice.mockRestore();
    }

    const promotedPlainTail = `５ ${'5 '.repeat(40)}kg`;
    const tailSlice = vi.spyOn(String.prototype, 'slice');
    try {
      expect(drainTags(promotedPlainTail).at(-1)).toBe('unit:kg');
      expect(tailSlice).toHaveBeenCalledWith(64, promotedPlainTail.length);
    } finally {
      tailSlice.mockRestore();
    }

    const doublingInput = `５${' '.repeat(250)}kg`;
    const ends: number[] = [];
    const doubleSpy = vi.spyOn(String.prototype, 'slice').mockImplementation(function (
      this: string,
      start?: number,
      end?: number
    ) {
      if (this === doublingInput && end !== undefined && end > 0) ends.push(end);
      return this.substring(start ?? 0, end);
    });
    try {
      expect(drainTags(doublingInput)).toEqual(['int:5:1', 'unit:kg']);
      expect(ends).toEqual([64, 192, doublingInput.length]);
    } finally {
      doubleSpy.mockRestore();
    }

    const lateForm = `${'a'.repeat(200)}５${' '.repeat(10_000)}kg`;
    const lateEnds: number[] = [];
    const lateSpy = vi.spyOn(String.prototype, 'slice').mockImplementation(function (
      this: string,
      start?: number,
      end?: number
    ) {
      if (this === lateForm && end !== undefined && end > 200) lateEnds.push(end);
      return this.substring(start ?? 0, end);
    });
    try {
      openTokens(lateForm, false, 0);
      try {
        expect(curKind()).toBeGreaterThan(0);
      } finally {
        closeTokens();
      }
      expect(lateEnds).toEqual([400, 800, 1600, 3200, 6400, lateForm.length]);
    } finally {
      lateSpy.mockRestore();
    }

    openTokens('5 ft', false, 0);
    try {
      expect(curKind()).toBeGreaterThan(0);
      const desc = Object.getOwnPropertyDescriptor(Array.prototype, 'push')!;
      Object.defineProperty(Array.prototype, 'push', {
        configurable: true,
        writable: true,
        value() {
          Object.defineProperty(Array.prototype, 'push', desc);
          throw new Error('frame-push-fail');
        },
      });
      try {
        expect(() => parseMeasurement('about 70 kg')).toThrow('frame-push-fail');
      } finally {
        Object.defineProperty(Array.prototype, 'push', desc);
      }
      expect(advance()).toBeGreaterThan(0);
    } finally {
      closeTokens();
    }
  });

  it.each([
    ['5-11', { type: 'height' }],
    ['5-lb', undefined],
    ['5 (lb)', undefined],
    ['70 kg (5 ft)', { type: 'height' }],
    ['5 ft (70 kg) tall', { type: 'weight' }],
    ['70 kg (5 ft tall) tall', { type: 'height' }],
    ['5′11″', undefined],
    ['5 ft, 11 in', undefined],
    ['5 ft (11 in)', undefined],
    ['m: one and eighty', undefined],
    ['five and a half lbs', undefined],
    ['one hundred and five lbs', undefined],
    ['ft five and a half', undefined],
    ['ft five point 0 and a half', undefined],
    ['five point 0 and a half lbs', undefined],
    ['ft one hundred and five point 0 and a half', undefined],
    ['ft five eleven', undefined],
    ['ft one hundred and five point', undefined],
    ['ft one hundred and five point 5 and a half', undefined],
    ['ft five half', undefined],
    ['ft one hundred and five', undefined],
    ['ft a hundred and weight 70 kg', { type: 'height' }],
  ] as [string, ParseOptions | undefined][])(
    'leaves markTop at 0 before closeTokens for %j',
    (input, options) => {
      expect(markTopAtClose(input, options)).toBe(0);
    }
  );
});
