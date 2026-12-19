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
    [`kg −5${' '.repeat(70)}`, false],
    [`kg ﹣a${' '.repeat(70)}five`, false],
    [`kg −a${' '.repeat(70)}x`, false],
    [`5 kg −a${' '.repeat(70)}five`, false],
    [`${'é'.repeat(70)} 5`, false],
    [`${'a'.repeat(65)} fourty`, true],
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
    expect(tokenize('5 ft 12,34,567')).toEqual([]);
  });

  it('keeps chunk-boundary signed-prefix checks accurate after non-ASCII punctuation', () => {
    const input = `€−a${' '.repeat(70)}five`;
    expect(drainLazy(input)).toEqual(tokenize(input));
    expect(drainLazy(input)[1]?.text).toBe('-');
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
