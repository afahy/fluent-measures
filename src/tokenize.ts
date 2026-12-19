import { FUZZY_TYPOS } from './units';
import { MULTIPLIERS, NUMBER_WORDS } from './wordsToNumber';

interface Token {
  text: string;
  start: number;
  end: number;
}

const FRACTIONS = '¼-¾⅐-⅞↉';
const NUMBER_WORD = [...NUMBER_WORDS.keys(), ...MULTIPLIERS.keys()].join('|');
// Stryker disable next-line StringLiteral: FRACTION only guards UNICODE_FRACTION, so an empty regex runs the replace unconditionally with the same result, only slower.
const FRACTION = new RegExp(`[${FRACTIONS}]`);
const NUMERALS = new RegExp(`^[\\d.${FRACTIONS}]*$`);
const SPACE = /\s/;
// Stryker disable next-line StringLiteral: without a mark here, the pattern in piece() reads it, only slower.
const MARKS = '’”−﹣′″‘“';
const NUMBER_RUN = new RegExp(`[\\d.,/⁄${FRACTIONS}\\s]+`, 'y');
const PIECE = new RegExp(
  `(\\s*)(?:([\\p{L}\\p{M}_](?:[\\p{L}\\p{M}\\p{Nl}_]|(?![\\d${FRACTIONS}])\\p{N})*)|[^\\s\\p{L}\\p{M}_\\d.,/⁄${FRACTIONS}]+)?`,
  'uy'
);
const WORD_PART = /[\p{L}\p{M}\p{N}_]/u;

const FORM = /[！-～㎝㎏´ʹʺ]/g;
const FORMS: Record<string, string> = { '´': '′', ʹ: '′', ʺ: '″' };

const NUMBER_TYPOS = new RegExp(
  String.raw`\b(?:${[...FUZZY_TYPOS]
    .filter(([, word]) => NUMBER_WORDS.has(word))
    .map(([typo]) => typo)
    .join('|')})\b`,
  'gi'
);
const NUMBER = new RegExp(String.raw`\d|[${FRACTIONS}]|\b(?:${NUMBER_WORD})\b`, 'i');
const SIGNED = new RegExp(
  String.raw`[.,]?\d|[${FRACTIONS}]|(?:an?[\s-]+)?(?:${NUMBER_WORD})\b`,
  'iy'
);
const WORD_END = new RegExp(String.raw`(?:^|\W)(?:${NUMBER_WORD})$`, 'i');
const UNIT = /^(?:foot|feet|meters?|metres?)$/iu;

const FRACTION_NUMBER = String.raw`(\d+(?:\.\d+)?|\.\d+)`;
const SLASH_FRACTION = new RegExp(
  String.raw`(?<![\d/⁄.])(?:${FRACTION_NUMBER}\s+|(?=[\d.])(?<![\p{L}'"′″]\s*))${FRACTION_NUMBER}[/⁄]${FRACTION_NUMBER}(?![\d/⁄])`,
  'gu'
);
const UNICODE_FRACTION = new RegExp(
  String.raw`(?<![\d/.])(?:${FRACTION_NUMBER}\s*)?([${FRACTIONS}])(\d+)?`,
  'gu'
);
const LABEL_NUMERALS = new RegExp(`^[\\d.${FRACTIONS}]*,`);
const COMMA_NUMBER = /[.,]?\d(?:[\d.,]*\d)?/g;

const digit = (code: number): boolean => code > 47 && code < 58;
const digitOrPeriod = (code: number): boolean => code === 46 || digit(code);
const asciiAlpha = (code: number): boolean => (code | 32) > 96 && (code | 32) < 123;
const asciiLetter = (code: number): boolean =>
  code === 95 || ((code | 32) > 96 && (code | 32) < 123);
const asciiSpace = (code: number): boolean => code === 32 || (code > 8 && code < 14);
const mark = (code: number): boolean => code === 39 || code === 8217 || code === 8242;
const unicodeFraction = (code: number): boolean =>
  (code > 187 && code < 191) || (code > 8527 && code < 8543) || code === 8585;
const digitOrFraction = (code: number): boolean => digit(code) || unicodeFraction(code);
const isSlashContinuation = (code: number): boolean =>
  // Stryker disable next-line ConditionalExpression: returning true only falls back to readNumberRun, which gives the same result, only slower.
  digitOrPeriod(code) || code === 44 || unicodeFraction(code);

function writeFraction(text: string, whole = '', numerator: string, denominator: string): string {
  const value = String(+whole + +numerator / +denominator);
  return +numerator < +denominator && !text.includes('.') && !value.includes('e') ? value : 'x';
}

function readNumber(run: string): string | undefined {
  let commas = run;
  // Stryker disable next-line ConditionalExpression,StringLiteral: without a comma, the comma pass returns run unchanged, only slower.
  if (run.includes(',')) {
    const skip = (label && LABEL_NUMERALS.exec(run)?.[0].length) || 0;
    let valid = true;
    commas =
      run.slice(0, skip) +
      (skip ? run.slice(skip) : run).replace(COMMA_NUMBER, number => {
        if (!/,\d{1,3}(?!\d)/.test(number)) return number;
        if (!/^(?:\d{1,3}(?:,\d{3})+|\d*)(?:,\d{1,2}|\.\d*)?$/.test(number)) {
          valid = false;
          // Stryker disable next-line StringLiteral: valid is false, so readNumber returns undefined and never uses this value (AFA-165).
          return '';
        }
        return number.replace(/,(?=\d{1,2}$)/, '.').replace(/,/g, '');
      });
    if (!valid) return undefined;
  }
  // Stryker disable next-line ConditionalExpression: without a Unicode fraction, UNICODE_FRACTION matches nothing and returns commas unchanged, only slower.
  const fractions = FRACTION.test(commas)
    ? commas.replace(
        UNICODE_FRACTION,
        (
          text: string,
          whole: string | undefined,
          fraction: string,
          trailing: string | undefined
        ) => {
          const [numerator, denominator] = fraction.normalize('NFKD').split('⁄');
          return trailing || whole?.includes('.')
            ? 'x.'
            : writeFraction(text, whole, numerator, denominator);
        }
      )
    : commas;
  // Stryker disable next-line ConditionalExpression,StringLiteral: without a slash, SLASH_FRACTION matches nothing and returns fractions unchanged, only slower.
  if (!fractions.includes('/') && !fractions.includes('⁄')) return fractions;
  const quoted = /[\p{L}'"′″]$/u.test(solid);
  return (quoted ? 'a' : '')
    .concat(fractions)
    .replace(SLASH_FRACTION, writeFraction)
    .slice(+quoted);
}

const NO_TOKEN = 0;
const WORD_TOKEN = 1;
const NUMBER_TOKEN = 2;

let text: string;
let tokens: Token[];
let place: number;
let token: string;
let kind: typeof NO_TOKEN | typeof WORD_TOKEN | typeof NUMBER_TOKEN;
let upper: boolean;
let solid: string;
let label: boolean;
let first: number | undefined;
let unitEnd: number;

function push(word: string): void {
  tokens.push({ text: word, start: place, end: (place += word.length) });
}

function close(): void {
  if (!kind) return;
  // Stryker disable next-line ConditionalExpression,LogicalOperator: calling toLowerCase() on lowercase ASCII produces the same string, only slower.
  const word = kind === WORD_TOKEN && upper ? token.toLowerCase() : token;
  const before = word.charCodeAt(word.length - 1) === 46 ? word.slice(0, -1) : '';
  if (
    before &&
    (NUMBER_WORDS.has(before) ||
      MULTIPLIERS.has(before) ||
      before === 'half' ||
      /^\d*\.\d+$/.test(before))
  ) {
    push(before);
    push('.');
  } else push(word);
  token = '';
  kind = NO_TOKEN;
  upper = false;
}

function number(digits: string): void {
  solid = digits;
  if (kind === WORD_TOKEN) {
    const dot = digits.indexOf('.') + 1;
    if (!dot) {
      token += digits;
      return;
    }
    token += digits.slice(0, dot);
    close();
    digits = digits.slice(dot);
  }
  if (digits && kind !== NUMBER_TOKEN) {
    close();
    kind = NUMBER_TOKEN;
  }
  token += digits;
}

function put(character: string): void {
  if (kind === WORD_TOKEN && WORD_PART.test(character)) {
    token += character;
    upper = true;
    return;
  }
  close();
  if (character === 'x') {
    kind = WORD_TOKEN;
    token = character;
    return;
  }
  // Stryker disable next-line ConditionalExpression,StringLiteral: toLowerCase leaves each character before "Ⅰ" that isn't a letter as it is, so the test only saves the call, which is slow.
  push(character < 'Ⅰ' ? character : character.toLowerCase());
}

function space(count: number): void {
  close();
  place += count;
  label = false;
}

function unit(start: number, end: number): boolean {
  const c0 = text.charCodeAt(start) | 32;
  if (c0 !== 102 && c0 !== 109) return false;
  const length = end - start;
  const short =
    c0 === 109 ? length === 1 : length === 2 && (text.charCodeAt(start + 1) | 32) === 116;
  // Stryker disable next-line ConditionalExpression,EqualityOperator,LogicalOperator: UNIT only matches 4-6 character words, so checking length first only skips slice and regex.
  if (!short && (length < 4 || length > 6 || !UNIT.test(text.slice(start, end)))) return false;
  const fraction = start - +unicodeFraction(text.charCodeAt(start - 1));
  let number = fraction;
  let dots = 0;
  let c: number;
  while (digitOrPeriod((c = text.charCodeAt(number - 1)))) {
    number--;
    if (c === 46) dots++;
  }
  return (
    dots < 2 &&
    text.charCodeAt(fraction - 1) !== 46 &&
    // Stryker disable next-line ConditionalExpression,EqualityOperator: the pattern matches ASCII word characters too, only slower.
    !(c > 127
      ? /[\p{L}\p{M}\p{N}_.]$/u.test(text.slice(Math.max(0, number - 2), number))
      : asciiLetter(c))
  );
}

function wordEnd(end: number): boolean {
  return WORD_END.test(text.slice(Math.max(0, end - 10), end));
}

function afterNumber(at: number): boolean {
  let end = at;
  while (SPACE.test(text[end - 1])) end--;
  const last = text.charCodeAt(end - 1);
  if (digitOrFraction(last) || (mark(last) && digitOrFraction(text.charCodeAt(end - 2))))
    return true;
  if (!asciiAlpha(last) || asciiAlpha(text.charCodeAt(at + 1))) return false;
  if (wordEnd(end)) return true;
  for (const word of ['half', 'a', 'and']) {
    if (text.slice(end - word.length, end).toLowerCase() !== word) return false;
    const start = (end -= word.length);
    while (/[\s-]/.test(text[end - 1])) end--;
    if (end === start) return false;
  }
  return digit(text.charCodeAt(end - 1)) || wordEnd(end);
}

function splitUnit(at: number): number {
  if (at === unitEnd) {
    const dot = text.charCodeAt(at) === 46;
    if (digitOrFraction(text.charCodeAt(at + +dot))) {
      if (dot) {
        number('.');
        at++;
      }
      space(1);
    }
  }
  return at;
}

function doubleMark(end: number, lastCode: number): number {
  if (
    mark(text.charCodeAt(end)) &&
    mark(text.charCodeAt(end + 1)) &&
    !mark(text.charCodeAt(end + 2)) &&
    digit(lastCode)
  ) {
    close();
    push('″');
    solid = '″';
    label = false;
    return end + 2;
  }
  return end;
}

const nonAsciiNumber = (at: number, code: number): boolean =>
  // Stryker disable next-line ConditionalExpression: returning true only falls back to readNumberRun, which gives the same result, only slower.
  code > 127 && (code === 8260 || unicodeFraction(code) || SPACE.test(text[at]));

function hasNumberTail(end: number): boolean {
  const next = text.charCodeAt(end);
  // Stryker disable next-line ArithmeticOperator: reading end - 1 returns true and only falls back to readNumberRun, which gives the same result, only slower.
  if (next === 44 || next === 47) return isSlashContinuation(text.charCodeAt(end + 1));
  if (asciiSpace(next)) {
    // Stryker disable next-line BooleanLiteral: returning true only falls back to readNumberRun, which gives the same result, only slower.
    if (text.charCodeAt(end - 1) === 46) return false;
    let ahead = end + 1;
    // Stryker disable next-line UpdateOperator: stepping backward hits a digit/dot and only falls back to readNumberRun, which gives the same result, only slower.
    while (asciiSpace(text.charCodeAt(ahead))) ahead++;
    const after = text.charCodeAt(ahead);
    return (
      digitOrPeriod(after) ||
      (after === 44 && digit(text.charCodeAt(ahead + 1))) ||
      nonAsciiNumber(ahead, after)
    );
  }
  return nonAsciiNumber(end, next);
}

function readNumberRun(at: number): number {
  at = splitUnit(at);
  NUMBER_RUN.lastIndex = at;
  NUMBER_RUN.test(text);
  // Stryker disable next-line MethodExpression: spaces at the end of a run change nothing in it, and readRun reads them as spaces.
  const run = text.slice(at, NUMBER_RUN.lastIndex).trimEnd();
  const read = readNumber(run);
  if (read === undefined) {
    tokens = [];
    return Infinity;
  }
  label &&= NUMERALS.test(run);
  for (let start = 0, end = 0; start < read.length; start = end) {
    while (digitOrPeriod(read.charCodeAt(end))) end++;
    if (end > start) number(read.slice(start, end));
    else {
      while (SPACE.test(read[end])) end++;
      if (end > start) space(end - start);
      else put(read[end++]);
    }
  }
  return doubleMark(at + run.length, read.charCodeAt(read.length - 1));
}

function other(at: number): number {
  let character = String.fromCodePoint(text.codePointAt(at)!);
  const end = at + character.length;
  if (character === '−' || character === '﹣') {
    first ??= text.search(NUMBER);
    SIGNED.lastIndex = end;
    if (first >= end && SIGNED.test(text)) character = '-';
  } else if ((character === '’' || character === '”') && afterNumber(at)) {
    character = character === '’' ? "'" : '"';
  }
  put(character);
  solid = character;
  label &&= /\p{N}/u.test(character);
  return end;
}

function word(at: number, letters: string, isUnit: boolean, hasUpper: boolean): number {
  const end = at + letters.length;
  if (
    kind !== WORD_TOKEN &&
    (letters === 'i' || letters === 'I') &&
    (text[end] === "'" || text[end] === '’') &&
    (text[end + 1] === 'm' || text[end + 1] === 'M') &&
    !/[a-z_]/.test(text[end + 2].toLowerCase())
  ) {
    close();
    push(text.slice(at, end + 2).toLowerCase());
    solid = 'm';
    label = true;
    return (unitEnd = end + 2);
  }
  if (kind !== WORD_TOKEN) close();
  kind = WORD_TOKEN;
  token += letters;
  upper ||= hasUpper;
  if (isUnit) unitEnd = end;
  solid = letters;
  label = true;
  return end;
}

function piece(at: number): number {
  const code = text.charCodeAt(at);
  if (code < 128) {
    // Stryker disable next-line ConditionalExpression: the pattern below reads the same letters, only slower.
    if (asciiLetter(code)) {
      let end = at + 1;
      let hasUpper = code <= 90;
      let next: number;
      while (asciiLetter((next = text.charCodeAt(end)))) {
        // Stryker disable next-line ConditionalExpression: setting hasUpper on lowercase only runs toLowerCase() with the same result.
        if (next <= 90) hasUpper = true;
        end++;
      }
      // Stryker disable next-line ConditionalExpression,EqualityOperator: the pattern below reads the same letters, and a letter that isn't ASCII after them.
      if (next < 128)
        return word(at, text.slice(at, end), digitOrPeriod(next) && unit(at, end), hasUpper);
    } else if (digitOrPeriod(code)) {
      let end = at + 1;
      while (digitOrPeriod(text.charCodeAt(end))) end++;
      // Stryker disable next-line ConditionalExpression: readNumberRun handles plain digit/dot runs too, only slower.
      if (!hasNumberTail(end)) {
        at = splitUnit(at);
        number(text.slice(at, end));
        return doubleMark(end, text.charCodeAt(end - 1));
      }
      return readNumberRun(at);
    } else if (asciiSpace(code)) {
      let end = at + 1;
      while (asciiSpace(text.charCodeAt(end))) end++;
      space(end - at);
      return end;
    } else if (
      (code === 44 && !label && digit(text.charCodeAt(at + 1))) ||
      (code === 47 && isSlashContinuation(text.charCodeAt(at + 1)))
    ) {
      return readNumberRun(at);
    } else {
      close();
      push(text[at]);
      solid = text[at];
      label = false;
      return at + 1;
    }
  } else {
    // Stryker disable next-line ConditionalExpression: the pattern below reads each mark too, only slower.
    if (MARKS.includes(text[at])) return other(at);
    if (code === 8260 || unicodeFraction(code)) return readNumberRun(at);
  }
  PIECE.lastIndex = at;
  const [, spaces, letters] = PIECE.exec(text)!;
  if (spaces) space(spaces.length);
  at += spaces.length;
  if (letters) {
    const end = at + letters.length;
    const next = text.charCodeAt(end);
    // Stryker disable next-line ConditionalExpression: calling unit() unconditionally only sets unitEnd where splitUnit never reads it, only slower.
    return word(at, letters, (next === 46 || digitOrFraction(next)) && unit(at, end), true);
  }
  while (at < PIECE.lastIndex) at = other(at);
  return at;
}

export function tokenize(input: string, fuzzy?: boolean): Token[] {
  let normalized = input;
  for (let i = input.length; i--; ) {
    // Stryker disable next-line ConditionalExpression,EqualityOperator: FORM only matches non-ASCII characters, so replacing unconditionally gives the same string, only slower.
    if (input.charCodeAt(i) > 127) {
      normalized = input.replace(FORM, form => FORMS[form] ?? form.normalize('NFKC'));
      break;
    }
  }
  text = `${normalized}\n`;
  if (fuzzy) text = text.replace(NUMBER_TYPOS, typo => FUZZY_TYPOS.get(typo.toLowerCase())!);
  tokens = [];
  place = 0;
  kind = NO_TOKEN;
  token = solid = '';
  upper = false;
  label = false;
  first = undefined;
  unitEnd = -1;
  for (let at = 0; at < text.length; ) at = piece(at);
  text = '';
  return tokens;
}
