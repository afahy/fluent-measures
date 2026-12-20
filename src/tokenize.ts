import { FUZZY_TYPO_ENTRIES, FUZZY_TYPOS } from './units';
import { getNumberWords, multiplierValue, NUMBER_WORD_LIST } from './wordsToNumber';

export interface Token {
  text: string;
  start: number;
  end: number;
}

const FRACTIONS = '¼-¾⅐-⅞↉';
const SPACE = /\s/;
const MARK = /['’′]/;
// Stryker disable next-line StringLiteral: without a mark here, the pattern in piece() reads it, only slower.
const MARKS = '’”−﹣′″‘“';
const FORM = /[！-～㎝㎏´ʹʺ]/g;
const FORMS: Record<string, string> = { '´': '′', ʹ: '′', ʺ: '″' };
const normalizeForm = (form: string): string => FORMS[form] ?? form.normalize('NFKC');
const SIGNED_PREFIX = /(?:an?[\s-]+)?[a-z]*/iy;
const INITIAL_CHUNK = 64;
const UNIT = /^(?:ft|foot|feet|m|meters?|metres?)$/iu;
const FRACTION_NUMBER = String.raw`(\d+(?:\.\d+)?|\.\d+)`;
const COMMA_NUMBER = /[.,]?\d(?:[\d.,]*\d)?/g;

const numberWordPattern = (): string => `${NUMBER_WORD_LIST.replace(/ /g, '|')}|hundred|thousand`;

let hasFormPattern: RegExp | undefined;
let fractionPattern: RegExp | undefined;
let digitOrFractionPattern: RegExp | undefined;
let numberStartPattern: RegExp | undefined;
let numberRunPattern: RegExp | undefined;
let quotedBeforePattern: RegExp | undefined;
let numeralsPattern: RegExp | undefined;
let labelNumeralsPattern: RegExp | undefined;
let unicodeFractionPattern: RegExp | undefined;
let slashFractionPattern: RegExp | undefined;
let piecePattern: RegExp | undefined;
let wordPartPattern: RegExp | undefined;
let unitBeforePattern: RegExp | undefined;
let unicodeNumeralPattern: RegExp | undefined;
let numberTyposPattern: RegExp | undefined;
let numberPattern: RegExp | undefined;
let signedPattern: RegExp | undefined;
let wordEndPattern: RegExp | undefined;

function initTokenizer(): void {
  hasFormPattern = new RegExp(FORM.source);
  fractionPattern = new RegExp(`[${FRACTIONS}]`);
  digitOrFractionPattern = new RegExp(`[\\d${FRACTIONS}]`);
  numberStartPattern = new RegExp(`[\\d.,/⁄${FRACTIONS}]`);
  numberRunPattern = new RegExp(`[\\d.,/⁄${FRACTIONS}\\s]+`, 'y');
}

function initComplexNumbers(): void {
  quotedBeforePattern = new RegExp('[\\p{L}\'"′″]$', 'u');
  numeralsPattern = new RegExp(`^[\\d.${FRACTIONS}]*$`);
  labelNumeralsPattern = new RegExp(`^[\\d.${FRACTIONS}]*,`);
  unicodeFractionPattern = new RegExp(
    String.raw`(?<![\d/.])(?:${FRACTION_NUMBER}\s*)?([${FRACTIONS}])(\d+)?`,
    'gu'
  );
  slashFractionPattern = new RegExp(
    String.raw`(?<![\d/⁄.])(?:${FRACTION_NUMBER}\s+|(?=[\d.])(?<![\p{L}'"′″]\s*))${FRACTION_NUMBER}[/⁄]${FRACTION_NUMBER}(?![\d/⁄])`,
    'gu'
  );
}

const getPiece = (): RegExp =>
  piecePattern ||
  (piecePattern = new RegExp(
    `(\\s*)(?:([\\p{L}\\p{M}_](?:[\\p{L}\\p{M}\\p{Nl}_]|(?![\\d${FRACTIONS}])\\p{N})*)|[^\\s\\p{L}\\p{M}_\\d.,/⁄${FRACTIONS}]+)?`,
    'uy'
  ));

function initUnicodeClasses(): void {
  const wordChars = '\\p{L}\\p{M}\\p{N}_';
  wordPartPattern = new RegExp(`[${wordChars}]`, 'u');
  unitBeforePattern = new RegExp(`[${wordChars}.]$`, 'u');
  unicodeNumeralPattern = new RegExp('\\p{N}', 'u');
}

function getNumberTypos(): RegExp {
  if (!numberTyposPattern) {
    const words = NUMBER_WORD_LIST.split(' ');
    const typos = FUZZY_TYPO_ENTRIES.filter(([, word]) => words.includes(word))
      .map(([typo]) => typo)
      .join('|');
    numberTyposPattern = new RegExp(String.raw`\b(?:${typos})\b`, 'gi');
  }
  return numberTyposPattern;
}

function initSigned(): void {
  const words = numberWordPattern();
  numberPattern = new RegExp(String.raw`\d|[${FRACTIONS}]|\b(?:${words})\b`, 'i');
  signedPattern = new RegExp(String.raw`[.,]?\d|[${FRACTIONS}]|(?:an?[\s-]+)?(?:${words})\b`, 'iy');
}

const getWordEnd = (): RegExp =>
  wordEndPattern ||
  (wordEndPattern = new RegExp(String.raw`(?:^|\W)(?:${numberWordPattern()})$`, 'i'));

export const digit = (code: number): boolean => code > 47 && code < 58;
export const digitOrPeriod = (code: number): boolean => code === 46 || digit(code);
export const asciiLetter = (code: number): boolean =>
  code === 95 || ((code | 32) > 96 && (code | 32) < 123);
const asciiSpace = (code: number): boolean => code === 32 || (code > 8 && code < 14);
export const normAscii = (code: number): number =>
  code >= 0xff01 && code <= 0xff5e ? code - 0xfee0 : code;
const isWord = (code: number): boolean => {
  const normalized = normAscii(code);
  return asciiLetter(normalized) || digit(normalized) || code === 0x339d || code === 0x338f;
};
export function skipSpaces(input: string, from: number): number {
  while (from < input.length) {
    const code = input.charCodeAt(from);
    if (!asciiSpace(code) && !(code > 127 && SPACE.test(input[from]))) break;
    from++;
  }
  return from;
}
// Stryker disable next-line Regex: a shorter match leaves the rest to the next pieces, which add it to the same word.
const DIGITS_AND_LETTERS = /(?:\d+[A-Za-z_]+)*/y;

function writeFraction(text: string, whole = '', numerator: string, denominator: string): string {
  const value = String(+whole + +numerator / +denominator);
  return +numerator < +denominator && !text.includes('.') && !value.includes('e') ? value : 'x';
}

function readNumber(run: string, label: boolean, quoted: boolean): string | undefined {
  const skip = (label && labelNumeralsPattern!.exec(run)?.[0].length) || 0;
  let valid = true as boolean;
  const commas =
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
  const fractions = commas.replace(
    unicodeFractionPattern!,
    (text: string, whole: string | undefined, fraction: string, trailing: string | undefined) => {
      const [numerator, denominator] = fraction.normalize('NFKD').split('⁄');
      return trailing || whole?.includes('.')
        ? 'x.'
        : writeFraction(text, whole, numerator, denominator);
    }
  );
  return (quoted ? 'a' : '')
    .concat(fractions)
    .replace(slashFractionPattern!, writeFraction)
    .slice(+quoted);
}

const NO_TOKEN = 0;
const WORD_TOKEN = 1;
const NUMBER_TOKEN = 2;

interface TokenizerState {
  raw: string;
  rawAt: number;
  chunkSize: number;
  useFuzzy: boolean;
  text: string;
  normalized: boolean;
  pos: number;
  tokens: Token[];
  place: number;
  token: string;
  kind: typeof NO_TOKEN | typeof WORD_TOKEN | typeof NUMBER_TOKEN;
  solid: string;
  label: boolean;
  first: number | undefined;
  unitEnd: number;
  invalid: boolean;
}

let raw: string;
let rawAt: number;
let chunkSize: number;
let useFuzzy: boolean;
let text: string;
let normalized: boolean;
let pos: number;
let tokens: Token[];
let place: number;
let token: string;
let kind: typeof NO_TOKEN | typeof WORD_TOKEN | typeof NUMBER_TOKEN;
let solid: string;
let label: boolean;
let first: number | undefined;
let unitEnd: number;
let invalid: boolean;
const saved: TokenizerState[] = [];

const needsMore = (end: number): boolean => end >= text.length && rawAt < raw.length;

function grow(): void {
  let end = Math.min(raw.length, rawAt + chunkSize);
  if (useFuzzy) {
    for (let left = 6; left && isWord(raw.charCodeAt(end)); left--) end++;
  }
  let chunk = raw.slice(rawAt, end);
  if (normalized && hasFormPattern!.test(chunk)) {
    chunk = chunk.replace(FORM, normalizeForm);
  }
  if (useFuzzy) {
    const lead = isWord(raw.charCodeAt(rawAt - 1));
    const trail = isWord(raw.charCodeAt(end));
    chunk = (lead ? 'a' : '')
      .concat(chunk, trail ? 'a' : '')
      .replace(getNumberTypos(), typo => FUZZY_TYPOS.get(typo.toLowerCase())!)
      .slice(+lead, trail ? -1 : undefined);
  }
  text += chunk;
  rawAt = end;
  chunkSize *= 2;
}

function reset(): void {
  tokens = [];
  place = 0;
  kind = NO_TOKEN;
  token = solid = '';
  label = false;
  first = undefined;
  unitEnd = -1;
}

function normalizeForms(): boolean {
  if (normalized) return false;
  normalized = true;
  const found = hasFormPattern!.test(text);
  if (found) text = text.replace(FORM, normalizeForm);
  return found;
}

function push(word: string): void {
  tokens.push({ text: word, start: place, end: (place += word.length) });
}

function close(): void {
  if (!kind) return;
  const word = kind === WORD_TOKEN ? token.toLowerCase() : token;
  const before = word[word.length - 1] === '.' ? word.slice(0, -1) : '';
  if (
    before &&
    (getNumberWords().has(before) ||
      multiplierValue(before) > 0 ||
      before === 'half' ||
      /^\d*\.\d+$/.test(before))
  ) {
    push(before);
    push('.');
  } else push(word);
  token = '';
  kind = NO_TOKEN;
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
  if (kind === WORD_TOKEN) {
    if (!unicodeNumeralPattern) initUnicodeClasses();
    if (wordPartPattern!.test(character)) {
      token += character;
      return;
    }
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
  if (!'fFmM'.includes(text[start]) || !UNIT.test(text.slice(start, end))) return false;
  const fraction = start - +fractionPattern!.test(text[start - 1]);
  let number = fraction;
  let dots = 0;
  while (digitOrPeriod(text.charCodeAt(number - 1))) dots += +(text[--number] === '.');
  if (dots >= 2 || text[fraction - 1] === '.') return false;
  if (!number) return true;
  // Stryker disable next-line EqualityOperator: U+0080 is neither [\w.] nor [\p{L}\p{M}\p{N}_.], so <= 128 returns the same boolean.
  if (text.charCodeAt(number - 1) < 128) return !/[\w.]/.test(text[number - 1]);
  if (!unicodeNumeralPattern) initUnicodeClasses();
  return !unitBeforePattern!.test(text.slice(Math.max(0, number - 2), number));
}

function wordEnd(end: number): boolean {
  return getWordEnd().test(text.slice(Math.max(0, end - 10), end));
}

function afterNumber(at: number): boolean {
  let end = at;
  while (SPACE.test(text[end - 1])) end--;
  const last = text[end - 1];
  if (
    digitOrFractionPattern!.test(last) ||
    (MARK.test(last) && digitOrFractionPattern!.test(text[end - 2]))
  )
    return true;
  if (!/[a-z]/i.test(last) || /[a-z]/i.test(text[at + 1] ?? '')) return false;
  if (wordEnd(end)) return true;
  for (const word of ['half', 'a', 'and']) {
    if (text.slice(end - word.length, end).toLowerCase() !== word) return false;
    const start = (end -= word.length);
    while (/[\s-]/.test(text[end - 1])) end--;
    if (end === start) return false;
  }
  return /\d/.test(text[end - 1]) || wordEnd(end);
}

function readRun(at: number, run: string): number {
  let end = at + run.length;
  if (at === unitEnd && digitOrFractionPattern!.test(run[+(run[0] === '.')])) {
    if (run[0] === '.') {
      number('.');
      run = run.slice(1);
    }
    space(1);
  }
  let read: string | undefined = run;
  if (/^[\d.]+$/.test(run)) number(run);
  else {
    if (!slashFractionPattern) initComplexNumbers();
    read = readNumber(run, label, quotedBeforePattern!.test(solid));
    if (read === undefined) {
      if (normalizeForms()) {
        reset();
        return 0;
      }
      invalid = true;
      kind = NO_TOKEN;
      push('\0');
      rawAt = raw.length;
      return Infinity;
    }
    label &&= numeralsPattern!.test(run);
    for (let start = 0, end = 0; start < read.length; start = end) {
      while (digitOrPeriod(read.charCodeAt(end))) end++;
      if (end > start) number(read.slice(start, end));
      else {
        while (SPACE.test(read[end])) end++;
        if (end > start) space(end - start);
        else put(read[end++]);
      }
    }
  }
  if (
    MARK.test(text[end]) &&
    MARK.test(text[end + 1]) &&
    !MARK.test(text[end + 2]) &&
    /\d$/.test(read)
  ) {
    close();
    push('″');
    solid = '″';
    label = false;
    end += 2;
  }
  return end;
}

function other(at: number): number {
  let character = String.fromCodePoint(text.codePointAt(at)!);
  const end = at + character.length;
  if (character === '−' || character === '﹣') {
    SIGNED_PREFIX.lastIndex = end;
    SIGNED_PREFIX.test(text);
    if (needsMore(SIGNED_PREFIX.lastIndex + 1)) {
      grow();
      return at;
    }
    if (!signedPattern) initSigned();
    signedPattern!.lastIndex = end;
    if (signedPattern!.test(text)) {
      first ??= text.slice(0, at).search(numberPattern!);
      if (first < 0) {
        first = 0;
        character = '-';
      }
    }
  } else if ((character === '’' || character === '”') && afterNumber(at)) {
    character = character === '’' ? "'" : '"';
  }
  put(character);
  solid = character;
  if (label) {
    if (!unicodeNumeralPattern) initUnicodeClasses();
    label = unicodeNumeralPattern!.test(character);
  }
  return end;
}

function word(at: number, letters: string, isUnit: boolean): number {
  const end = at + letters.length;
  if (
    kind !== WORD_TOKEN &&
    (letters === 'i' || letters === 'I') &&
    (text[end] === "'" || text[end] === '’') &&
    (text[end + 1] === 'm' || text[end + 1] === 'M') &&
    !/[a-z_]/.test((text[end + 2] ?? '').toLowerCase())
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
  if (isUnit) unitEnd = end;
  solid = letters;
  label = true;
  return end;
}

function piece(at: number): number {
  const code = text.charCodeAt(at);
  // Stryker disable next-line ConditionalExpression: the pattern below reads the same letters, only slower.
  if (asciiLetter(code)) {
    let end = at + 1;
    while (asciiLetter(text.charCodeAt(end))) end++;
    const isUnit = unit(at, end);
    // Stryker disable next-line ConditionalExpression,BlockStatement: without this, the next pieces read the same digits and letters, and add them to the same word.
    if (!isUnit && digit(text.charCodeAt(end))) {
      DIGITS_AND_LETTERS.lastIndex = end;
      // Stryker disable next-line CallExpression: without the match, the next pieces read the same digits and letters, and add them to the same word.
      DIGITS_AND_LETTERS.test(text);
      end = DIGITS_AND_LETTERS.lastIndex;
    }
    // Stryker disable next-line ConditionalExpression,BlockStatement: without growing here, piecePattern re-scans chunk-spanning alphanumeric runs quadratically.
    if (needsMore(end)) {
      grow();
      return at;
    }
    // Stryker disable next-line ConditionalExpression,EqualityOperator: the pattern below reads the same letters, and a letter that isn't ASCII after them.
    if (!(text.charCodeAt(end) > 127)) return word(at, text.slice(at, end), isUnit);
  }
  if (code > 127 ? numberStartPattern!.test(text[at]) : code > 43 && code < 58 && code !== 45) {
    numberRunPattern!.lastIndex = at;
    numberRunPattern!.test(text);
    if (needsMore(numberRunPattern!.lastIndex + 3)) {
      grow();
      return at;
    }
    // Stryker disable next-line MethodExpression: spaces at the end of a run change nothing in it, and readRun reads them as spaces.
    return readRun(at, text.slice(at, numberRunPattern!.lastIndex).trimEnd());
  }
  if (asciiSpace(code)) {
    let end = at + 1;
    // Stryker disable next-line ConditionalExpression: reading one space per iteration gives the same tokens and offsets, only slower.
    while (asciiSpace(text.charCodeAt(end))) end++;
    space(end - at);
    return end;
  }
  if (code < 128 && !asciiLetter(code)) {
    close();
    push(text[at]);
    solid = text[at];
    label = false;
    return at + 1;
  }
  // Stryker disable next-line ConditionalExpression: the pattern below reads each mark too, only slower.
  if (MARKS.includes(text[at])) return other(at);
  if (normalizeForms()) {
    reset();
    return 0;
  }
  const pieceRegex = getPiece();
  pieceRegex.lastIndex = at;
  const [, spaces, letters] = pieceRegex.exec(text)!;
  const pieceEnd = pieceRegex.lastIndex;
  if (needsMore(pieceEnd + 3)) {
    grow();
    return at;
  }
  if (spaces) space(spaces.length);
  at += spaces.length;
  if (letters) return word(at, letters, unit(at, at + letters.length));
  while (at < pieceEnd) at = other(at);
  return at;
}

function startTokens(
  input: string,
  fuzzy: boolean,
  start: number,
  initialChunk: number,
  eagerForm: boolean
): Token[] {
  if (!numberRunPattern) initTokenizer();
  saved.push({
    raw,
    rawAt,
    chunkSize,
    useFuzzy,
    text,
    normalized,
    pos,
    tokens,
    place,
    token,
    kind,
    solid,
    label,
    first,
    unitEnd,
    invalid,
  });
  raw = input;
  rawAt = start;
  chunkSize = initialChunk;
  useFuzzy = fuzzy;
  text = '';
  normalized = eagerForm;
  pos = 0;
  invalid = false;
  reset();
  grow();
  return tokens;
}

export function openTokens(input: string, fuzzy = false, start = 0): Token[] {
  return startTokens(input, fuzzy, start, INITIAL_CHUNK, true);
}

export function tokenAt(index: number): Token | undefined {
  while (tokens.length <= index && (pos < text.length || rawAt < raw.length)) {
    while (needsMore(pos + 3)) grow();
    pos = piece(pos);
  }
  if (tokens.length <= index) close();
  return tokens[index];
}

export function closeTokens(): void {
  const prev = saved.pop()!;
  if (saved.length) {
    ({
      raw,
      rawAt,
      chunkSize,
      useFuzzy,
      text,
      normalized,
      pos,
      tokens,
      place,
      token,
      kind,
      solid,
      label,
      first,
      unitEnd,
      invalid,
    } = prev);
  } else {
    raw = text = token = solid = '';
    rawAt = pos = 0;
    kind = NO_TOKEN;
    tokens = [];
  }
}

export function tokenize(input: string, fuzzy = false): Token[] {
  try {
    startTokens(input, fuzzy, 0, input.length, fuzzy);
    while (pos < text.length) pos = piece(pos);
    close();
    return invalid ? [] : tokens;
  } finally {
    closeTokens();
  }
}
