import { fuzzyWord, K, type Known, NW, WORDS } from './words';

const FR = '¼-¾⅐-⅞↉';
const LETTER = 'a-zſ';
const NUM = '(\\.\\d+|\\d+(?:\\.\\d+)?)';
const SIGNED = new RegExp(`[−﹣](?=[.,]?\\d|[${FR}]|(?:an?[ -]+)?(?:${NW})\\b)`);
const NUMBER = new RegExp(`\\d|[${FR}]|\\b(?:${NW})\\b`);
const MARKS = new RegExp(
  `(?<=[\\d${FR}])['’′]{2}|[’”](?:(?<=[\\d${FR}]['’′]? ?.)|(?![a-z](?!\\u0307))(?<=(?:(?:\\d|\\b(?:${NW}))[ -]+and[ -]+a[ -]+half|\\b(?:${NW})) ?.))`,
  'g'
);
const WIDE_WORD = new RegExp(`[^\\P{L}${LETTER}]|[^\\P{N}\\d${FR}]|\\p{M}`, 'gu');
const SPLIT = new RegExp(
  `(?:i['’]m|(?=[fm])(?<![${LETTER}_][\\d.${FR}]*|[${FR}][\\d.]*[\\d.${FR}]|\\.\\d*\\.\\d*[${FR}]?|\\.[${FR}]?)(?:f(?:oo|ee)?t|m(?:et(?:er|re)[sſ]?)?))\\.?(?=[\\d${FR}])`,
  'g'
);
const COMMAS = new RegExp(`[${LETTER}_][\\d.${FR}]*,|[.,]?\\d(?:[\\d.,]*\\d)?`, 'g');
const UNICODE_FRACTION = new RegExp(`(?<![\\d/.])(?:${NUM} ?)?([${FR}])(\\d+)?`, 'g');
const SLASH_FRACTION = new RegExp(
  `(?<![\\d/⁄.])(?:${NUM} |(?<![${LETTER}'"′″] ?(?:/? {2})?))${NUM}[/⁄]${NUM}(?![\\d/⁄])`,
  'g'
);
const PIECE = new RegExp(
  ` ?- ?| #|i['’]m\\b|[${LETTER}_][${LETTER}\\d_]*\\.?|[\\d.]+|[\\ud800-\\udbff][\\udc00-\\udfff]|[^ ]|$`
);
const DASH = /\p{Dash}/u;

const enum Scan {
  Context = 1000,
  Growth = 9,
}

const fraction = (text: string, whole = '', n: string, d: string): string => {
  const value = String(+whole + +n / +d);
  return +n < +d && !text.includes('.') && !value.includes('e') ? value : 'x';
};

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
      text = rewrite(trimmed.slice(0, size), fuzzy);
      settled = text.length - Scan.Context;
      if (size >= trimmed.length) settled = Infinity;
      else if (/[\d.,]{99}/.test(text.slice(-Scan.Context))) settled = -1;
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

function rewrite(input: string, fuzzy?: boolean): string {
  const text = input.toLowerCase();
  if (!/[^ -~]| {2}|,\d|[\d.]\/|''|[a-z]\.?\d|fourty|ninty/.test(text)) return text;
  return text
    .replace(/[！-～㎝㎏]+/g, form => form.normalize('NFKC'))
    .replace(/[´ʹ]/g, '′')
    .replace(/ʺ/g, '″')
    .replace(/\s{2,}|[^\S ]/g, ' ')
    .replace(/\b(?:fourty|ninty)\b/g, word =>
      fuzzy ? word.replace('u', '').replace('in', 'ine') : word
    )
    .replace(SIGNED, (sign, at: number, whole: string) =>
      // Stryker disable next-line EqualityOperator: no number starts at the index of a sign
      at < whole.search(NUMBER) ? '-' : sign
    )
    .replace(MARKS, mark => (mark === '’' ? "'" : '″'))
    .replace(WIDE_WORD, char => (/\p{L}/u.test(char) ? 'q' : '_').repeat(char.length))
    .replace(SPLIT, '$& ')
    .replace(COMMAS, number =>
      !/,\d{1,3}(?!\d)/.test(number)
        ? number
        : /^(\d{1,3}(?:,\d{3})+|\d*)(,\d\d?|\.\d*)?$/.test(number)
          ? number.replace(/,(?=\d{3})/g, '').replace(',', '.')
          : 'x'
    )
    .replace(/ (?=\d+ ↉)/g, '  ')
    .replace(UNICODE_FRACTION, (match: string, whole: string = '', char: string, after?: string) =>
      after || whole.includes('.')
        ? 'x.'
        : fraction(match, whole, ...(char.normalize('NFKD').split('⁄') as [string, string]))
    )
    .replace(SLASH_FRACTION, fraction);
}
