import { fuzzyWord, K, type Known, NW, WORDS } from './words';

const FR = '¼-¾⅐-⅞↉';
const NUM = '(\\.\\d+|\\d+(?:\\.\\d+)?)';
const SIGNED = new RegExp(`[−﹣](?=[.,]?\\d|[${FR}]|(?:an?[ -]+)?(?:${NW})\\b)`);
const NUMBER = new RegExp(`\\d|[${FR}]|\\b(?:${NW})\\b`);
const SPLIT = new RegExp(
  `(?:i['’]m|(?=[fm])(?<![\\p{L}\\p{M}_][\\p{N}.]*|[^\\P{N}\\d][\\d.]*(?:[${FR}]|(?<![${FR}]))|\\.\\d*\\.\\d*[${FR}]?|\\.[${FR}]?)(?:f(?:oo|ee)?t|m(?:et(?:er|re)[sſ]?)?))\\.?(?=[\\d${FR}])`,
  'gu'
);
const MARKS = new RegExp(
  `(?<=[\\d${FR}])['’′]{2}|[’”](?:(?<=[\\d${FR}]['’′]? ?.)|(?![a-z](?!\\u0307))(?<=(?:(?:\\d|\\b(?:${NW}))[ -]+and[ -]+a[ -]+half|\\b(?:${NW})) ?.))`,
  'gu'
);
const UNICODE_FRACTION = new RegExp(
  `\\d \\d+ ↉[/⁄]|(?<![\\d/.])(?:${NUM} ?)?([${FR}])(\\d+)?`,
  'gu'
);
const SLASH_FRACTION = new RegExp(
  `(?<![\\d/⁄.])(?:${NUM} |(?=[\\d.])(?<![\\p{L}'"′″] ?))${NUM}[/⁄]${NUM}(?![\\d/⁄])`,
  'gu'
);
const fraction = (text: string, whole = '', n: string, d: string): string => {
  const value = String(+whole + +n / +d);
  return +n < +d && !text.includes('.') && !value.includes('e') ? value : 'x';
};

const DASH = /\p{Dash}/u;
const END: Known = { kind: 0, value: 0 };
const SPLITS = K.Number | K.Word | K.Times | K.Half;

function read(text: string, fuzzy?: boolean): Known | undefined {
  const exact = WORDS.get(text);
  if (exact) return exact;
  const value = +text;
  if (!isNaN(value)) return { kind: K.Number, value };
  if (/[^.]\.$/.test(text)) {
    const known = read(text.slice(0, -1), fuzzy);
    return known && known.kind & (SPLITS | K.Unit | K.Tall) ? known : undefined;
  }
  return (
    (fuzzy ? fuzzyWord(text) : undefined) ??
    (DASH.test(text) ? { kind: K.Dash, value: 0 } : undefined)
  );
}

export function tokenize(input: string, fuzzy?: boolean): [Known[], string[]] | undefined {
  let text = input.trim().toLowerCase();
  const rare = /[^ -~]| {2}|,\d|[\d.]\/|''|[a-z]\.?\d/.test(text);
  if (rare)
    text = text
      .replace(
        /[！-～㎝㎏´ʹʺ]/g,
        form => '′′″'['´ʹʺ'.indexOf(form)] ?? form.normalize('NFKC').toLowerCase()
      )
      .replace(/\s+/g, ' ');
  if (fuzzy) text = text.replace(/\bfourty\b/g, 'forty').replace(/\bninty\b/g, 'ninety');
  if (rare) {
    text = text.replace(SPLIT, '$& ');
    const first = text.search(NUMBER);
    text = text
      .replace(SIGNED, (sign, at) => (at < first ? '-' : sign))
      .replace(MARKS, mark => (mark[1] ? '″' : mark < '”' ? "'" : '"'))
      .replace(/[\p{L}\p{M}_][\p{N}.]*,|[.,]?\d(?:[\d.,]*\d)?/gu, number =>
        !/,\d{1,3}(?!\d)/.test(number)
          ? number
          : /^(\d{1,3}(,\d{3})+|\d*)(,\d\d?|\.\d*)?$/.test(number)
            ? number.replace(/,(?=\d{3})/g, '').replace(',', '.')
            : 'x'
      )
      .replace(
        UNICODE_FRACTION,
        (match: string, whole: string = '', char: string, after?: string) =>
          !char || after || whole.includes('.')
            ? 'x.'
            : fraction(match, whole, ...(char.normalize('NFKD').split('⁄') as [string, string]))
      )
      .replace(SLASH_FRACTION, fraction);
  }

  const texts: string[] = [];
  const tokens: Known[] = [];
  for (const piece of text.match(
    / ?- ?| #|i['’]m\b|[\p{L}\p{M}_][\p{L}\p{M}\p{N}_]*\.?|[\d.]+|[^ ]/gu
  ) ?? []) {
    const known = read(piece, fuzzy);
    if (!known) return;
    tokens.push(known);
    if (known.kind & SPLITS && piece.endsWith('.') && isNaN(+piece)) {
      tokens.push(WORDS.get('.')!);
      texts.push(piece.slice(0, -1), '.');
    } else texts.push(piece);
  }
  tokens.push(END, END, END);
  return [tokens, texts];
}
