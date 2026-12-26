import * as patterns from './patterns';
import { fuzzyWord, K, type Known, WORDS } from './words';

const fraction = (text: string, whole = '', n: string, d: string): string => {
  const value = String(+whole + +n / +d);
  return +n < +d && !text.includes('.') && !value.includes('e') ? value : 'x';
};
const GATE = /,\d|\d\/|[emrst]\.?\d|[^ -~‐-‘“′″]| {2}|['′]{2}|fourty|ninty/;
export const START = /^(?![a-z.]$|['"]\w|n[^iｉ])[^-+?u‐-‟]/i;

const TYPOS = /\b(?:fourty|ninty)\b/g;
type Replacement = string | ((...matches: string[]) => string);
type Rule = readonly [pattern: RegExp, replacement: Replacement, guard?: RegExp];
type ReplaceRule = (pattern: RegExp, replacement: Replacement) => string;
const RULES: readonly Rule[] = [
  [/[！-～㎝㎏]+/g, (form: string): string => form.normalize('NFKC')],
  [/\s+/g, ' ', / {2}|[^\S ]/],
  [/ʺ/g, '″'],
  [/[´ʹ]/g, '′'],
  [TYPOS, (word: string): string => (word[0] === 'f' ? 'forty' : 'ninety')],
  [patterns.MINUS, '-'],
  [patterns.QUOTES, (mark: string): string => (mark === '’' ? "'" : '″')],
  [
    patterns.LETTERS,
    (char: string, letter?: string): string => (letter ? 'q' : '_').repeat(char.length),
  ],
  [patterns.COMPACT, '$& '],
  [
    patterns.COMMAS,
    (number: string): string =>
      !/,\d{1,3}(?!\d)/.test(number)
        ? number
        : /^(\d{1,3}(?:,\d{3})+|\d*)(,\d\d?|\.\d*)?$/.test(number)
          ? number.replace(/,(?=\d{3})/g, '').replace(',', '.')
          : 'x',
    /,\d/,
  ],
  [/ (?=\d+ ↉)/g, '  '],
  [
    patterns.FRACTIONS,
    (match: string, whole: string | undefined, char: string, after?: string): string => {
      if (after || match.includes('.')) return 'x.';
      const decomposed = char.normalize('NFKD');
      return fraction(match, whole, decomposed[0], decomposed.slice(2));
    },
    patterns.VULGAR,
  ],
  [patterns.RATIO, fraction, /[/⁄]/],
];

const PIECE = patterns.PIECE;
const DASH = patterns.DASH;

const enum Scan {
  Context = 1000,
  Growth = 9,
}

export interface Token {
  known: Known;
  text: string;
  next: Token | undefined;
}

function read(text: string, fuzzy?: boolean): Known {
  const known = WORDS.get(text);
  if (known) return known;
  const value = +text;
  return value >= 0
    ? { kind: K.Number, value }
    : (fuzzy && fuzzyWord(text)) || { kind: DASH.test(text) ? K.Dash : K.Other, value };
}

export function tokenize(input: string, fuzzy?: boolean): () => Token {
  const trimmed = input.trim();
  let size: number = Scan.Context;
  let settled = -1;
  let from: number;
  let end = 0;
  let text: string;
  const seek = (): RegExpExecArray | null => {
    const index = PIECE.lastIndex;
    try {
      PIECE.lastIndex = from;
      return PIECE.exec(text);
    } finally {
      end = PIECE.lastIndex;
      PIECE.lastIndex = index;
    }
  };
  return () => {
    while (end > settled) {
      size *= Scan.Growth;
      text = trimmed.slice(0, size).toLowerCase();
      if (GATE.test(text))
        for (const [pattern, replacement, guard = pattern] of RULES) {
          const index = pattern.lastIndex;
          try {
            if ((fuzzy || pattern !== TYPOS) && text.search(guard) >= 0) {
              text = (text.replace as ReplaceRule)(pattern, replacement);
              if (text.length < 22 && !GATE.test(text)) break;
            }
          } finally {
            pattern.lastIndex = index;
          }
        }
      settled =
        size >= trimmed.length
          ? Infinity
          : /[\d.,]{99}/.test(text.slice(-Scan.Context))
            ? -1
            : text.length - Scan.Context;
      if (end) seek();
    }
    from = end;
    const piece = seek()![0];
    let known = read(piece, fuzzy);
    if (known.kind & K.Other && /[^.]\.$/.test(piece)) {
      const word = piece.slice(0, -1);
      const dotless = read(word, fuzzy);
      if (dotless.kind & (K.Unit | K.Tall)) known = dotless;
      if (dotless.kind & (K.Number | K.Word | K.Times | K.Half))
        return {
          known: dotless,
          text: word,
          next: { known: read('.'), text: '.', next: undefined },
        };
    }
    return { known, text: piece, next: undefined };
  };
}
