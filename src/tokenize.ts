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
  ` ?- ?| #|i['’]m\\b|[${LETTER}_][${LETTER}\\d_]*\\.?|[\\d.]+|[\\ud800-\\udbff][\\udc00-\\udfff]|[^ ]|$`,
  'g'
);

const DASH = /\p{Dash}/u;

const fraction = (text: string, whole = '', n: string, d: string): string => {
  const value = String(+whole + +n / +d);
  return +n < +d && !text.includes('.') && !value.includes('e') ? value : 'x';
};

export type Tokens = [tokens: Known[], texts: string[], pull: () => void];

function read(text: string, fuzzy?: boolean): Known {
  const known = WORDS.get(text);
  if (known) return known;
  const value = +text;
  if (!isNaN(value)) return { kind: K.Number, value };
  return (
    (fuzzy ? fuzzyWord(text) : undefined) ?? {
      kind: DASH.test(text) ? K.Dash : K.Other,
      value,
    }
  );
}

export function tokenize(input: string, fuzzy?: boolean): Tokens {
  let text = input.trim().toLowerCase();
  const rare = /[^ -~]| {2}|,\d|[\d.]\/|''|[a-z]\.?\d/.test(text);
  if (rare)
    text = text
      .replace(/[！-～㎝㎏]+/g, form => form.normalize('NFKC'))
      .replace(/[´ʹ]/g, '′')
      .replace(/ʺ/g, '″')
      .replace(/\s+/g, ' ');
  if (fuzzy) text = text.replace(/\bfourty\b/g, 'forty').replace(/\bninty\b/g, 'ninety');
  if (rare) {
    const first = text.search(NUMBER);
    text = text
      .replace(
        SIGNED,
        // Stryker disable next-line EqualityOperator: no number starts at the index of a sign
        (sign, at) => (at < first ? '-' : sign)
      )
      .replace(MARKS, mark => (mark[1] ? '″' : mark < '”' ? "'" : '"'))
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
      .replace(
        UNICODE_FRACTION,
        (match: string, whole: string = '', char: string, after?: string) =>
          after || whole.includes('.')
            ? 'x.'
            : fraction(match, whole, ...(char.normalize('NFKD').split('⁄') as [string, string]))
      )
      .replace(SLASH_FRACTION, fraction);
  }

  const tokens: Known[] = [];
  const texts: string[] = [];
  let end = 0;
  const pull = (): void => {
    PIECE.lastIndex = end;
    let [piece] = PIECE.exec(text)!;
    end = PIECE.lastIndex;
    let known = read(piece, fuzzy);
    if (known.kind & K.Other && /[^.]\.$/.test(piece)) {
      const word = piece.slice(0, -1);
      const dotless = read(word, fuzzy);
      if (dotless.kind & (K.Unit | K.Tall)) known = dotless;
      if (dotless.kind & (K.Number | K.Word | K.Times | K.Half)) {
        tokens.push(dotless);
        texts.push(word);
        known = read((piece = '.'));
      }
    }
    tokens.push(known);
    texts.push(piece);
  };
  return [tokens, texts, pull];
}
