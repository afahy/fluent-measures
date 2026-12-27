import * as patterns from './patterns';
import { fuzzyWord, K, type Known, WORDS } from './words';

const fraction = (text: string, whole = '', n: string, d: string): string => {
  const value = String(+whole + +n / +d);
  return +n < +d && !value.includes('e') && !text.includes('.') ? value : 'x';
};
const GATE = patterns.GATE;
export const START = /^(?![a-z.]$|['"]\w|n[^iｉ])[^-+?u‐-‟]/i;

const TYPOS = /\b(?:fourty|ninty)\b/g;
type Replacement = string | ((...matches: string[]) => string);
type Rule = readonly [pattern: RegExp, replacement: Replacement, guard?: RegExp];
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
    (match: string, whole: string | undefined, after: string): string => {
      if (after || match.includes('.')) return 'x.';
      const decomposed = match.slice(-1).normalize('NFKC');
      return fraction(match, whole, decomposed[0], decomposed.slice(2));
    },
    patterns.VULGAR,
  ],
  [patterns.RATIO, fraction, /[/⁄]/],
];

const LATE = RULES.slice(8);
const ONLY_FRACTIONS = RULES.slice(11);
const BEFORE_FRACTIONS = /,|↉|[emrst]\.?[\d¼-¾⅐-⅞]/;
const DOT = /[^.]\.$/;
const EARLY = patterns.EARLY;
const DASH = patterns.DASH;
const PIECE = patterns.PIECE;

const enum Scan {
  Context = 1000,
  Growth = 9,
}

export interface Token {
  known: Known;
  text: string;
  next: Token | undefined;
}

const read = (text: string, fuzzy?: boolean): Known => {
  const known = WORDS.get(text);
  if (known) return known;
  const value = +text;
  return value >= 0
    ? { kind: K.Number, value }
    : (fuzzy && fuzzyWord(text)) || { kind: DASH.test(text) ? K.Dash : K.Other, value };
};

export function tokenize(input: string, fuzzy?: boolean): () => Token {
  const trimmed = input.trim();
  let size: number = Scan.Context;
  let settled = -1;
  let end = 0;
  let from = 0;
  let text: string;
  const seek = (): string => {
    const index = PIECE.lastIndex;
    try {
      PIECE.lastIndex = from;
      return PIECE.exec(text)![0];
    } finally {
      end = PIECE.lastIndex;
      PIECE.lastIndex = index;
    }
  };
  return () => {
    while (settled < end) {
      size *= Scan.Growth;
      text = trimmed.slice(0, size).toLowerCase();
      if (GATE.test(text))
        for (const [re, to, guard] of text.length < 22 && !EARLY.test(text)
          ? BEFORE_FRACTIONS.test(text)
            ? LATE
            : ONLY_FRACTIONS
          : RULES) {
          if ((!fuzzy && re === TYPOS) || (guard && text.search(guard) < 0)) continue;
          const index = re.lastIndex;
          try {
            re.lastIndex = 0;
            if (typeof to === 'function') {
              const match = re.exec(text);
              if (!match) continue;
              const matchEnd = re.lastIndex;
              text = !re.test(text)
                ? text.slice(0, match.index) + to(...match) + text.slice(matchEnd)
                : text.replace(re, to);
            } else {
              if (!guard && !re.exec(text)) continue;
              text = text.replace(re, to);
            }
            if (text.length < 22 && !GATE.test(text)) break;
          } finally {
            re.lastIndex = index;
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
    const piece = from < text.length ? seek() : '';
    let known = read(piece, fuzzy);
    if (known.kind & K.Other && DOT.test(piece)) {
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
