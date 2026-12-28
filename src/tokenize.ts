import * as patterns from './patterns';
import { fuzzyWord, K, type Known, WORDS } from './words';

const fraction = (
  text: string,
  whole = '',
  numerator: string,
  denominator?: string
): number | 'x' => {
  if (!denominator) {
    const form = numerator.normalize('NFKC');
    denominator = form.slice(2);
    numerator = form[0];
  }
  const value = +whole + +numerator / +denominator;
  return +denominator > +numerator && !String(value).includes('e') && !text.includes('.')
    ? value
    : 'x';
};
const EARLY = patterns.EARLY;
const GATE = patterns.GATE;
export const START = /^(?![a-z.]$|['"]\w|n[^iｉ])[^-+?u‐-‟]/i;

export const VOCABULARY = new RegExp(
  `^(?:[^a-z%?!]|(?:${[...WORDS.keys()].filter(w => w && !/\W/.test(w)).join('|')}|approx)(?![a-z]))*(?:$|[a-z]*[K！-～㎝㎏])`,
  'i'
);

type Replacement = string | ((...matches: string[]) => string | number);
type Rule = readonly [pattern: RegExp, replacement: Replacement, guard?: RegExp];
type ReplaceRule = (pattern: RegExp, replacement: Replacement) => string;
const RULES: readonly Rule[] = [
  [/[！-～㎝㎏]+/g, (form: string): string => form.normalize('NFKC')],
  [/\s+/g, ' ', / {2}|[^\S ]/],
  [/ʺ/g, '″'],
  [/[´ʹ]/g, '′'],
  [/\b(?:fourty|ninty)\b/g, (word: string): string => (word[0] === 'f' ? 'forty' : 'ninety')],
  [patterns.MINUS, '-'],
  [patterns.QUOTES, (mark: string): string => (mark === '’' ? "'" : '″'), /['’′”]/],
  [
    patterns.LETTERS,
    (char: string, letter?: string): string => (letter ? 'q' : '_').repeat(char.length),
    EARLY,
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
    (match: string, whole: string | undefined, after: string): string | number => {
      if (after || match.includes('.')) return 'x.';
      return fraction(match, whole, match.slice(-1));
    },
    patterns.VULGAR,
  ],
  [patterns.RATIO, fraction, /[/⁄]/],
];

const GLYPHS = patterns.GLYPHS;
const RATIOS = patterns.RATIOS;
const AMBIGUOUS = /[.↉]|[a-z_,¼-¾⅐-⅞][\d¼-¾⅐-⅞]|\d[a-z_]/;
const DOT = /[^.]\.$/;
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
  let pattern = PIECE;
  let size: number = Scan.Context;
  let settled = -1;
  let end = 0;
  let from = 0;
  let text: string;

  const seek = (): string | number => {
    const index = pattern.lastIndex;
    try {
      pattern.lastIndex = from;
      const match: string[] = pattern.exec(text)!;
      return pattern !== PIECE && match[2]
        ? fraction(...(match as Parameters<typeof fraction>))
        : match[0];
    } finally {
      end = pattern.lastIndex;
      pattern.lastIndex = index;
    }
  };
  return () => {
    while (settled < end) {
      size *= Scan.Growth;
      text = trimmed.slice(0, size).toLowerCase();
      if (GATE.test(text)) {
        const TYPOS = 4;
        const COMPACT = 8;
        const LONG = 22;
        const start = text.length < LONG && !EARLY.test(text) ? COMPACT : 0;
        if (start && !AMBIGUOUS.test(text)) {
          pattern = !/[/⁄]/.test(text) ? GLYPHS : patterns.VULGAR.test(text) ? PIECE : RATIOS;
        }
        if (pattern === PIECE) {
          for (let i = start; i < RULES.length; i++) {
            const [re, to, guard = typeof to === 'string' && re] = RULES[i];
            const index = re.lastIndex;
            try {
              re.lastIndex = 0;
              if ((!fuzzy && i === TYPOS) || (guard && text.search(guard) < 0)) continue;
              if (typeof to !== 'string' && (!guard || guard === EARLY || text.length < LONG)) {
                let last = 0;
                let output = '';
                let match;
                while ((match = re.exec(text))) {
                  output += text.slice(last, match.index) + String(to(...match));
                  last = re.lastIndex;
                }
                if (!last) continue;
                text = output + text.slice(last);
              } else {
                text = (text.replace as ReplaceRule)(re, to);
              }
              if (text.length < LONG && !GATE.test(text)) break;
            } finally {
              re.lastIndex = index;
            }
          }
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
    const piece = text.length > from ? seek() : '';
    if (typeof piece !== 'string')
      return { known: { kind: K.Number, value: piece }, text: String(piece), next: undefined };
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
