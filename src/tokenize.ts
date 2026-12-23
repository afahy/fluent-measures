import { fuzzyWord, K, type Known, NW, WORDS } from './words';

const FR = '¼-¾⅐-⅞↉';
const LETTER = 'a-zſ';
const NUM = '((?:\\d*\\.)?\\d+)';
const fraction = (text: string, whole = '', n: string, d: string): string => {
  const value = String(+whole + +n / +d);
  return +n < +d && !text.includes('.') && !value.includes('e') ? value : 'x';
};
const GATE = /[^ -~‐-‘“′″]| {2}|[\d.]\/|,\d|['′]{2}|[a-z]\.?\d|fourty|ninty/;
const TYPOS = /\b(?:fourty|ninty)\b/g;
type Replacement = string | ((...matches: string[]) => string);
type Rule = readonly [pattern: RegExp, replacement: Replacement, guard?: RegExp];
type ReplaceRule = (pattern: RegExp, replacement: Replacement) => string;
const RULES: readonly Rule[] = [
  [/[！-～㎝㎏]+/g, (form: string): string => form.normalize('NFKC'), /[！-～㎝㎏]/],
  [/\s{2,}|[^\S ]/g, ' ', /\s\s|[^\S ]/],
  [/[´ʹ]/g, '′'],
  [/ʺ/g, '″'],
  [TYPOS, (word: string): string => (word[0] === 'f' ? 'forty' : 'ninety')],
  [
    new RegExp(
      `[−﹣](?=[.,]?\\d|[${FR}]|(?:an?[ -]+)?(?:${NW})\\b)(?<!(?:\\d|[${FR}]|\\b(?:${NW})\\b)[^]*?.)`
    ),
    '-',
  ],
  [
    new RegExp(
      `(?<=[\\d${FR}])['’′]{2}|[’”](?:(?<=[\\d${FR}]['’′]? ?.)|(?![a-z](?!\\u0307))(?<=(?:\\d|\\b(?:${NW}))(?:[ -]+and[ -]+a[ -]+half)? ?.))`,
      'g'
    ),
    (mark: string): string => (mark === '’' ? "'" : '″'),
  ],
  [
    new RegExp(`(?=[^ -~ſ${FR}‐-″])(?:([^\\P{L}${LETTER}]{1,256})|[\\p{N}\\p{M}])`, 'gu'),
    (char: string, letter?: string): string => (letter ? 'q' : '_').repeat(char.length),
  ],
  [
    new RegExp(
      `(?:i['’]m|(?=[fm])(?<![${LETTER}_][\\d.${FR}]*|[${FR}][\\d.]*[\\d.${FR}]|\\.(?:\\d*\\.\\d*)?[${FR}]?)(?:f(?:oo|ee)?t|m(?:et(?:er|re)[sſ]?)?))\\.?(?=[\\d${FR}])`,
      'g'
    ),
    '$& ',
  ],
  [
    new RegExp(`[${LETTER}_][\\d.${FR}]*,|[.,]?\\d(?:[\\d.,]*\\d)?`, 'g'),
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
    new RegExp(`(?<![\\d/.])(?:${NUM} ?)?([${FR}])(\\d+)?`, 'g'),
    (match: string, whole: string = '', char: string, after?: string): string =>
      after || whole.includes('.')
        ? 'x.'
        : fraction(match, whole, ...(char.normalize('NFKD').split('⁄') as [string, string])),
    new RegExp(`[${FR}]`),
  ],
  [
    new RegExp(
      `(?<![\\d/⁄.])(?:${NUM} |(?<![${LETTER}'"′″] ?(?:/? {2})?))${NUM}[/⁄]${NUM}(?![\\d/⁄])`,
      'g'
    ),
    fraction,
  ],
];

const PIECE = new RegExp(
  ` ?- ?| #|i['’]m\\b|[${LETTER}_][${LETTER}\\d_]*\\.?|[\\d.]+|[\\ud800-\\udbff][\\udc00-\\udfff]|[^ ]|$`
);
const DASH = /\p{Dash}/u;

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
  let known = WORDS.get(text);
  if (!known) {
    const value = +text;
    known = (fuzzy && isNaN(value) && fuzzyWord(text)) || {
      kind: value >= 0 ? K.Number : DASH.test(text) ? K.Dash : K.Other,
      value,
    };
  }
  return known;
}

export function tokenize(input: string, fuzzy?: boolean): () => Token {
  const trimmed = input.trim();
  let text: string;
  let size: number = Scan.Context;
  let settled = -1;
  let from: number;
  let end = 0;
  const seek = (): string => {
    const match = PIECE.exec(text.slice(from))!;
    end = from + match.index + match[0].length;
    return match[0];
  };
  return () => {
    while (end > settled) {
      size *= Scan.Growth;
      text = trimmed.slice(0, size).toLowerCase();
      if (GATE.test(text))
        for (const [pattern, replacement, guard = pattern] of RULES) {
          const index = pattern.lastIndex;
          try {
            if (text.search(guard) >= 0 && (fuzzy || pattern !== TYPOS))
              text = (text.replace as ReplaceRule)(pattern, replacement);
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
    const piece = seek();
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
