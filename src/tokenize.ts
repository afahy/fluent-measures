import * as patterns from './patterns';
import { fuzzyWord, K, type Known, WORDS } from './words';

const fraction = (text: string, whole = '', n: string, d: string): string => {
  const value = String(+whole + +n / +d);
  return +n < +d && !value.includes('e') && !text.includes('.') ? value : 'x';
};
export const START = /^(?!n[^iｉ]|[-+?u‐-‟]|['"]\w|[a-z.]$|\d{1,3} ?[a-z]{1,2}$)[^]/i;
export const STRICT_START =
  /^(?!n[^iｉ]|[-+?u‐-‟]|['"]\w|\s+$|\.{1,2}$|(?:\d{1,6}(?:\.\d{1,6})? ?)?[a-z]{1,12}$)[^]/i;
const EARLY = patterns.EARLY;
const GATE = patterns.GATE;

type Replacement = string | ((...matches: string[]) => string);
type Rule = readonly [pattern: RegExp, replacement: Replacement, guard?: RegExp];
type ReplaceRule = (pattern: RegExp, replacement: Replacement) => string;
const RULES: Rule[] = [];
const rule = (...entry: Rule): number => RULES.push(entry) - 1;
rule(/[！-～㎝㎏]+/g, (form: string): string => form.normalize('NFKC'));
rule(/\s+/g, ' ', / {2}|[^\S ]/);
rule(/ʺ/g, '″');
rule(/[´ʹ]/g, '′');
const TYPOS = rule(/\b(?:fourty|ninty)\b/g, (word: string): string =>
  word[0] === 'f' ? 'forty' : 'ninety'
);
rule(patterns.MINUS, '-');
rule(patterns.QUOTES, (mark: string): string => (mark === '’' ? "'" : '″'), /['’′”]/);
rule(
  patterns.LETTERS,
  (char: string, letter?: string): string => (letter ? 'q' : '_').repeat(char.length),
  EARLY
);
const COMPACT = rule(patterns.COMPACT, '$& ');
rule(
  patterns.COMMAS,
  (number: string): string =>
    !/,\d{1,3}(?!\d)/.test(number)
      ? number
      : /^(\d{1,3}(?:,\d{3})+|\d*)(,\d\d?|\.\d*)?$/.test(number)
        ? number.replace(/,(?=\d{3})/g, '').replace(',', '.')
        : 'x',
  /,\d/
);
rule(/ (?=\d+ ↉)/g, '  ');
const FRACTIONS = rule(
  patterns.FRACTIONS,
  (match: string, whole: string | undefined, after: string): string => {
    if (after || match.includes('.')) return 'x.';
    const decomposed = match.slice(-1).normalize('NFKC');
    return fraction(match, whole, decomposed[0], decomposed.slice(2));
  },
  patterns.VULGAR
);
rule(patterns.RATIO, fraction, /[/⁄]/);
const BEFORE_FRACTIONS = /[emrst]\.?[\d¼-¾⅐-⅞]|↉|,\d/;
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
      if (GATE.test(text)) {
        const LONG = 22;
        for (
          let i =
            text.length < LONG && !EARLY.test(text)
              ? BEFORE_FRACTIONS.test(text)
                ? COMPACT
                : FRACTIONS
              : 0;
          i < RULES.length;
          i++
        ) {
          const [re, to, guard = typeof to === 'string' && re] = RULES[i];
          const index = re.lastIndex;
          try {
            re.lastIndex = 0;
            if ((i === TYPOS && !fuzzy) || (guard && !guard.test(text))) continue;
            if (typeof to !== 'string' && (!guard || guard === EARLY || text.length < LONG)) {
              let last = 0;
              let output = '';
              let match;
              while ((match = re.exec(text))) {
                output += text.slice(last, match.index) + to(...match);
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
