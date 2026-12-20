import { describe, expect, it } from 'vitest';
import {
  closeTokens,
  normAscii,
  openTokens,
  skipSpaces,
  tokenAt,
  tokenize,
  type Token,
} from '../src/tokenize';

function drainLazy(input: string, fuzzy?: boolean, start = 0): Token[] {
  openTokens(input, fuzzy, start);
  try {
    const out: Token[] = [];
    for (let index = 0; ; index++) {
      const next = tokenAt(index);
      if (!next) break;
      out.push(next);
    }
    return out;
  } finally {
    closeTokens();
  }
}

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
    ['5 ft 11 in', false],
    ['', false],
  ] as [string, boolean][])('matches tokenize() for input %# (fuzzy=%s)', (input, fuzzy) => {
    expect(drainLazy(input, fuzzy)).toEqual(tokenize(input, fuzzy));
  });

  it('matches tokenize() when starting after leading spaces', () => {
    const input = '   5 ft 11 in';
    expect(drainLazy(input, false, 3)).toEqual(tokenize(input.trim()));
  });

  it('emits sentinel token and stops on invalid comma number mid-stream', () => {
    expect(drainLazy('5 ft 12,34,567')).toEqual([
      { text: '5', start: 0, end: 1 },
      { text: 'ft', start: 2, end: 4 },
      { text: '\0', start: 5, end: 6 },
    ]);
    expect(drainLazy('a1,12,34,567')).toEqual([{ text: '\0', start: 0, end: 1 }]);
    expect(tokenize('5 ft 12,34,567')).toEqual([]);
  });

  it('keeps chunk-boundary signed-prefix checks accurate after non-ASCII punctuation', () => {
    const input = `€−a${' '.repeat(70)}five`;
    expect(drainLazy(input)).toEqual([
      { text: '€', start: 0, end: 1 },
      { text: '-', start: 1, end: 2 },
      { text: 'a', start: 2, end: 3 },
      { text: 'five', start: 73, end: 77 },
    ]);
  });

  it('produces exact independent tokens across chunk boundaries', () => {
    const imTokens = drainLazy(`${';'.repeat(61)}I'm 5`);
    expect(imTokens).toHaveLength(63);
    expect(imTokens.slice(61)).toEqual([
      { text: "i'm", start: 61, end: 64 },
      { text: '5', start: 65, end: 66 },
    ]);

    expect(drainLazy('−5 −2')).toEqual([
      { text: '-', start: 0, end: 1 },
      { text: '5', start: 1, end: 2 },
      { text: '−', start: 3, end: 4 },
      { text: '2', start: 4, end: 5 },
    ]);
    expect(drainLazy('5−2')).toEqual([
      { text: '5', start: 0, end: 1 },
      { text: '−', start: 1, end: 2 },
      { text: '2', start: 2, end: 3 },
    ]);
    expect(drainLazy(`${' '.repeat(60)}fourty kg`, true)).toEqual([
      { text: 'forty', start: 60, end: 65 },
      { text: 'kg', start: 66, end: 68 },
    ]);
    expect(drainLazy(`${'a'.repeat(70)}fourty`, true)).toEqual([
      { text: `${'a'.repeat(70)}fourty`, start: 0, end: 76 },
    ]);
    expect(drainLazy(`${' '.repeat(64)}fourty${'a'.repeat(10)}`, true)).toEqual([
      { text: `fourty${'a'.repeat(10)}`, start: 64, end: 80 },
    ]);
    expect(drainLazy(`5 ft${' '.repeat(70)}11 in`)).toEqual([
      { text: '5', start: 0, end: 1 },
      { text: 'ft', start: 2, end: 4 },
      { text: '11', start: 74, end: 76 },
      { text: 'in', start: 77, end: 79 },
    ]);
    expect(drainLazy(`70 kg${' '.repeat(200)}`)).toEqual([
      { text: '70', start: 0, end: 2 },
      { text: 'kg', start: 3, end: 5 },
    ]);
    expect(drainLazy(`${'\u00A0'.repeat(61)}I'mK`)).toEqual([
      { text: 'i', start: 61, end: 62 },
      { text: "'", start: 62, end: 63 },
      { text: 'mk', start: 63, end: 65 },
    ]);
    expect(drainLazy(`five${'\u00A0'.repeat(59)}’a`)).toEqual([
      { text: 'five', start: 0, end: 4 },
      { text: '’', start: 63, end: 64 },
      { text: 'a', start: 64, end: 65 },
    ]);
    const emojiTokens = drainLazy(`${'€'.repeat(63)}😀`);
    expect(emojiTokens).toHaveLength(64);
    expect(emojiTokens[63]).toEqual({ text: '😀', start: 63, end: 65 });
    expect(drainLazy(`kg${' '.repeat(57)}−seventeen`)).toEqual([
      { text: 'kg', start: 0, end: 2 },
      { text: '-', start: 59, end: 60 },
      { text: 'seventeen', start: 60, end: 69 },
    ]);
    expect(drainLazy(`${' '.repeat(59)}5feet5`)).toEqual([
      { text: '5', start: 59, end: 60 },
      { text: 'feet', start: 60, end: 64 },
      { text: '5', start: 65, end: 66 },
    ]);
    expect(drainLazy(`${' '.repeat(59)}5feet.5`)).toEqual([
      { text: '5', start: 59, end: 60 },
      { text: 'feet.', start: 60, end: 65 },
      { text: '5', start: 66, end: 67 },
    ]);
    expect(drainLazy(`${' '.repeat(62)},5`)).toEqual([{ text: '.5', start: 62, end: 64 }]);
    expect(drainLazy(`${' '.repeat(62)}/1/2`)).toEqual([
      { text: '/', start: 62, end: 63 },
      { text: '1', start: 63, end: 64 },
      { text: '/', start: 64, end: 65 },
      { text: '2', start: 65, end: 66 },
    ]);
    expect(drainLazy('5 ft, 1,,5')).toEqual([
      { text: '5', start: 0, end: 1 },
      { text: 'ft', start: 2, end: 4 },
      { text: ',', start: 4, end: 5 },
      { text: '\0', start: 6, end: 7 },
    ]);
    expect(drainLazy('5 ft / 1,,5')).toEqual([
      { text: '5', start: 0, end: 1 },
      { text: 'ft', start: 2, end: 4 },
      { text: '/', start: 5, end: 6 },
      { text: '\0', start: 7, end: 8 },
    ]);
  });

  it('preserves pending uppercase state across re-entrant tokenize() calls', () => {
    openTokens('5.FOO');
    try {
      expect(tokenAt(0)).toEqual({ text: '5.', start: 0, end: 2 });
      expect(tokenize('bar')).toEqual([{ text: 'bar', start: 0, end: 3 }]);
      expect(tokenAt(1)).toEqual({ text: 'foo', start: 2, end: 5 });
      expect(tokenAt(2)).toBeUndefined();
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
});
