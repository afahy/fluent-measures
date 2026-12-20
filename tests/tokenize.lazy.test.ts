import { describe, expect, it, vi } from 'vitest';
import { parseMeasurement } from '../src';
import {
  closeTokens,
  getBigDigits,
  type IntToken,
  normAscii,
  openTokens,
  skipSpaces,
  tokBase,
  tokenAt,
  tokenize,
  tokKind,
  tokMeta,
  tokVal,
} from '../src/tokenize';
import { formatToken } from './tokenView';

function drainLazy(input: string, fuzzy?: boolean, start = 0): IntToken[] {
  openTokens(input, fuzzy, start);
  try {
    const out: IntToken[] = [];
    for (let index = 0; ; index++) {
      const kind = tokenAt(index);
      if (!kind) break;
      const slot = tokBase + index;
      out.push({ kind: tokKind[slot], value: tokVal[slot], meta: tokMeta[slot] });
    }
    return out;
  } finally {
    closeTokens();
  }
}

const drainTags = (input: string, fuzzy?: boolean, start = 0): string[] =>
  drainLazy(input, fuzzy, start).map(token => formatToken(token, true));

describe('lazy tokenizer parity across chunk boundaries', () => {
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
    ['5 ft 11 in', false],
    ['', false],
  ] as [string, boolean][])('matches tokenize() for input %# (fuzzy=%s)', (input, fuzzy) => {
    expect(drainLazy(input, fuzzy)).toEqual(tokenize(input, fuzzy));
  });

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
  });

  it('preserves pending word state across re-entrant tokenize() calls', () => {
    openTokens('5.FOO');
    try {
      expect(tokenAt(0)).toBeGreaterThan(0);
      expect(
        formatToken(
          { kind: tokKind[tokBase], value: tokVal[tokBase], meta: tokMeta[tokBase] },
          true
        )
      ).toBe('tdot:5');
      expect(tokenize('bar').map(token => formatToken(token, true))).toEqual(['other']);
      expect(tokenAt(1)).toBeGreaterThan(0);
      expect(
        formatToken(
          { kind: tokKind[tokBase + 1], value: tokVal[tokBase + 1], meta: tokMeta[tokBase + 1] },
          true
        )
      ).toBe('^other');
      expect(tokenAt(2)).toBe(0);
    } finally {
      closeTokens();
    }
  });

  it('checks skipSpaces and normAscii boundaries', () => {
    expect(skipSpaces(' \t\n\v\f\r\u00A0\u3000a', 0)).toBe(8);
    expect(skipSpaces('\u0008a', 0)).toBe(0);
    expect(skipSpaces('\u000Ea', 0)).toBe(0);
    expect(skipSpaces('\u007Fa', 0)).toBe(0);
    expect(skipSpaces('\u00A1a', 0)).toBe(0);
    expect(skipSpaces('   ', 0)).toBe(3);

    expect(normAscii(0xff00)).toBe(0xff00);
    expect(normAscii(0xff01)).toBe(0x21);
    expect(normAscii(0xff5e)).toBe(0x7e);
    expect(normAscii(0xff5f)).toBe(0xff5f);
  });

  it('preserves outer big-digit entries across nested openTokens/closeTokens', () => {
    let outerSlot!: number;
    let innerSlot!: number;
    openTokens('1234567890123456 cm', false, 0);
    try {
      expect(tokenAt(0)).toBeGreaterThan(0);
      outerSlot = tokBase;
      expect(getBigDigits(outerSlot)).toBe('1234567890123456');
      openTokens('9876543210987654 kg', false, 0);
      try {
        expect(tokenAt(0)).toBeGreaterThan(0);
        innerSlot = tokBase;
        expect(getBigDigits(innerSlot)).toBe('9876543210987654');
      } finally {
        closeTokens();
      }
      expect(getBigDigits(innerSlot)).toBeUndefined();
      expect(getBigDigits(outerSlot)).toBe('1234567890123456');
    } finally {
      closeTokens();
    }
    expect(getBigDigits(outerSlot)).toBeUndefined();
  });

  it('isolates afterNumber lookbehind across nested frames and shrinks oversized lanes', () => {
    openTokens('5 and a', false, 0);
    try {
      expect(tokenAt(2)).toBeGreaterThan(0);
      expect(drainTags('half’')).toEqual(['half', '^other']);
      expect(drainTags('a half’')).toEqual(['a', 'half', '^other']);
    } finally {
      closeTokens();
    }
    openTokens('5', false, 0);
    try {
      expect(tokenAt(0)).toBeGreaterThan(0);
      expect(drainTags('’')).toEqual(['other']);
      expect(drainTags('and a half’')).toEqual(['and', 'a', 'half', '^other']);
      expect(drainTags('-and a half’')).toEqual(['-', '^and', 'a', 'half', '^other']);
    } finally {
      closeTokens();
    }
    openTokens(`xx${'5 '.repeat(35)}kg`, false, 2);
    try {
      expect(tokenAt(0)).toBeGreaterThan(0);
      expect(drainTags(`yy${'1 '.repeat(35)}lb`, false, 2).at(-1)).toBe('unit:lb');
      expect(tokenAt(35)).toBeGreaterThan(0);
      const slot = tokBase + 35;
      expect(
        formatToken({ kind: tokKind[slot], value: tokVal[slot], meta: tokMeta[slot] }, true)
      ).toBe('unit:kg');
    } finally {
      closeTokens();
    }
    expect(drainTags(`${'é'.repeat(63)}\ud801\udc00`)).toEqual(['other']);
    expect(drainTags(`5 ${'1'.repeat(63)}/2`)).toEqual(['other']);
    expect(drainTags('1 0/2 2/1a')).toEqual(['int:1:1', 'other']);
    const grown = tokenize(`${'5ft '.repeat(128)}7in`);
    expect(grown).toHaveLength(258);
    expect(formatToken(grown[0], true)).toBe('int:5:1');
    expect(formatToken(grown[1], true)).toBe('^unit:ft');
    expect(formatToken(grown[256], true)).toBe('int:7:1');
    expect(tokKind.length).toBe(512);
    expect(tokenize('1 '.repeat(4096))).toHaveLength(4096);
    expect(tokKind.length).toBe(4096);
    const longTokens = tokenize('1 '.repeat(4100));
    expect(longTokens).toHaveLength(4100);
    expect(tokKind.length).toBe(256);

    openTokens('5 ft', false, 0);
    try {
      expect(tokenAt(0)).toBeGreaterThan(0);
      expect(tokenize('1 '.repeat(4100))).toHaveLength(4100);
      expect(tokKind.length).toBeGreaterThan(4096);
    } finally {
      closeTokens();
    }
    expect(tokKind.length).toBe(256);
  });

  it('keeps formChanged isolated on re-entry and flat-slices unchanged chunks', () => {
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
      expect(plainSlice).toHaveBeenCalledWith(0, plain.length);
    } finally {
      plainSlice.mockRestore();
    }

    openTokens('5 ft', false, 0);
    try {
      expect(tokenAt(0)).toBeGreaterThan(0);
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
      expect(tokenAt(1)).toBeGreaterThan(0);
    } finally {
      closeTokens();
    }
  });
});
