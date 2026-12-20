import { matchAnyUnit } from './matchUnit';
import {
  asciiLetter,
  closeTokens,
  digit,
  digitOrPeriod,
  normAscii,
  openTokens,
  skipSpaces,
  tokenAt,
  type Token,
} from './tokenize';
import { MULTIPLIERS, NUMBER_WORDS, parseDecimal, readNumberTokens } from './wordsToNumber';
import {
  FUZZY_TYPOS,
  LABEL_ALIASES,
  NEXT_PART,
  UNIT_ALIASES,
  UNIT_TYPES,
  unitConversions,
} from './units';
import {
  CreateMeasurementParserOptions,
  Match,
  MeasurementParser,
  MeasurementType,
  ParseOptions,
  ParsedValue,
  Unit,
} from './types';

const DEFAULT_MAX_LENGTH = 1000;
const DEFAULT_MAX_CACHED_INPUT_LENGTH = 64;

interface ValidatedOptions {
  maxLength: number;
  requestedType: MeasurementType | undefined;
  normalizedUnit: Unit | undefined;
  defaultUnit: Unit | undefined;
  fuzzy: boolean | undefined;
  unitType: MeasurementType | undefined;
  onlyType: MeasurementType | undefined;
}

const DEFAULT_OPTIONS: ValidatedOptions = {
  maxLength: DEFAULT_MAX_LENGTH,
  requestedType: undefined,
  normalizedUnit: undefined,
  defaultUnit: undefined,
  fuzzy: undefined,
  unitType: undefined,
  onlyType: undefined,
};

type Tokens = Token[];
type QualifiedMatch = Match & { unit: NonNullable<Match['unit']> };
type Part = QualifiedMatch & { end: number; suffix?: boolean };
type Expression = { parsed: ParsedValue; end: number };
const closeOf = (word: string | undefined): string | undefined =>
  word === '(' ? ')' : word === '[' ? ']' : undefined;
const NUMERIC_WORDS = new Set([
  ...NUMBER_WORDS.keys(),
  ...MULTIPLIERS.keys(),
  'and',
  'a',
  'an',
  'half',
  'point',
]);
const QUALIFIERS = new Set(['about', 'around', 'roughly', 'approximately', 'approx.']);
const PAIR_SEPARATORS = new Set([',', ';', '/', 'and', '(', '[']);
const OPENING_WORDS = new Set([
  'i',
  'weigh',
  'my',
  'height',
  'weight',
  'a',
  'an',
  'point',
  'approx',
  ...QUALIFIERS,
  ...NUMBER_WORDS.keys(),
  ...MULTIPLIERS.keys(),
  ...UNIT_ALIASES.height.flat(),
  ...UNIT_ALIASES.weight.flat(),
]);
const NON_ASCII_START = /[¼-¾⅐-⅞↉㎝㎏Kİ]/;
const LONG_ASCII_UNITS = new Map<string, Unit>();
for (const group of [UNIT_ALIASES.height, UNIT_ALIASES.weight]) {
  for (const aliases of group) {
    for (const alias of aliases) {
      // Stryker disable next-line ConditionalExpression: matchAsciiUnit handles lengths 1..3 inline, so shorter aliases in this map are never looked up.
      if (alias.length >= 4) LONG_ASCII_UNITS.set(alias, aliases[0]);
    }
  }
}

const isAsciiSpace = (code: number): boolean => code === 32 || (code >= 9 && code <= 13);
const isAsciiDigit = (code: number): boolean => code >= 48 && code <= 57;
const isAsciiLetter = (code: number): boolean => {
  const lower = code | 32;
  if (lower < 97) return false;
  // Stryker disable next-line EqualityOperator: '>= 122' drops only 'z'/'Z'; no unit alias contains 'z', and stopping before 'z' still leaves a non-space, non-digit character so parseAsciiFast falls back.
  if (lower > 122) return false;
  return true;
};

let scanPos = 0;

function skipAsciiSpaces(input: string, i: number, len: number): number {
  // Stryker disable next-line ConditionalExpression,EqualityOperator: prevents out-of-bounds charCodeAt(len) deopts; isAsciiSpace(NaN) breaks immediately.
  while (i < len) {
    if (!isAsciiSpace(input.charCodeAt(i))) break;
    i++;
  }
  return i;
}

function scanAsciiNumber(input: string, start: number, len: number): number {
  let i = start;
  let mantissa = 0;
  let digits = 0;
  let scale = 0;
  while (i < len) {
    const code = input.charCodeAt(i);
    if (isAsciiDigit(code)) {
      if (++digits > 15) return NaN;
      mantissa = mantissa * 10 + (code - 48);
      scale *= 10;
      i++;
    } else if (code === 46 && scale === 0) {
      scale = 1;
      i++;
    } else break;
  }
  if (digits === 0 || scale === 1) return NaN;
  scanPos = i;
  return scale ? mantissa / scale : mantissa;
}

function matchAsciiUnit(input: string, start: number, len: number): Unit | undefined {
  if (len === 1) return (input.charCodeAt(start) | 32) === 109 ? 'm' : undefined;
  if (len === 2 || len === 3) {
    const pair = ((input.charCodeAt(start) | 32) << 8) | (input.charCodeAt(start + 1) | 32);
    if (len === 3 && (input.charCodeAt(start + 2) | 32) !== 115) return undefined;
    if (pair === 0x6c62) return 'lb';
    if (pair === 0x636d) return 'cm';
    if (pair === 0x6b67) return 'kg';
    if (len === 2) {
      if (pair === 0x6674) return 'ft';
      if (pair === 0x696e) return 'in';
    }
    return undefined;
  }
  return LONG_ASCII_UNITS.get(input.slice(start, start + len).toLowerCase());
}

function scanAsciiUnit(
  input: string,
  start: number,
  len: number,
  hadSpace: boolean
): Unit | undefined {
  const code = input.charCodeAt(start);
  if (code === 39) {
    const next = start + 1;
    // Stryker disable next-line ConditionalExpression,EqualityOperator: prevents out-of-bounds charCodeAt(len) deopts; NaN === 39 is already false.
    if (next < len) {
      if (input.charCodeAt(next) === 39) {
        if (hadSpace) return undefined;
        scanPos = start + 2;
        return 'in';
      }
    }
    scanPos = next;
    return 'ft';
  }
  if (code === 34) {
    scanPos = start + 1;
    return 'in';
  }
  if (code === 35) {
    if (hadSpace) return undefined;
    scanPos = start + 1;
    return 'lb';
  }
  let end = start;
  // Stryker disable next-line ConditionalExpression,EqualityOperator: prevents out-of-bounds charCodeAt(len) deopts; isAsciiLetter(NaN) breaks immediately.
  while (end < len) {
    if (!isAsciiLetter(input.charCodeAt(end))) break;
    end++;
    // Stryker disable next-line ConditionalExpression: longest unit alias is 11 chars, so longer words fail lookup either way; early exit avoids slicing long non-unit words.
    if (end - start > 11) return undefined;
  }
  scanPos = end;
  return matchAsciiUnit(input, start, end - start);
}

export function parseAsciiFast(
  input: string,
  onlyType: MeasurementType | undefined,
  defaultUnit: Unit | undefined,
  normalizedUnit: Unit | undefined
): ParsedValue | null | undefined {
  const len = input.length;
  let i = skipAsciiSpaces(input, 0, len);
  if (i === len) return null;

  const v1 = scanAsciiNumber(input, i, len);
  if (Number.isNaN(v1)) return undefined;
  i = scanPos;

  const space1Start = i;
  i = skipAsciiSpaces(input, i, len);
  if (i === len) {
    return defaultUnit ? result([{ value: v1, unit: defaultUnit }], input, normalizedUnit) : null;
  }

  const u1Start = i;
  const u1 = scanAsciiUnit(input, i, len, i > space1Start);
  if (!u1) return undefined;
  i = scanPos;
  const u1WasWord = isAsciiLetter(input.charCodeAt(u1Start));

  const space2Start = i;
  i = skipAsciiSpaces(input, i, len);
  if (i === len) {
    if (onlyType && UNIT_TYPES[u1] !== onlyType) return null;
    return result([{ value: v1, unit: u1 }], input, normalizedUnit);
  }

  const nextUnit = NEXT_PART[u1];
  if (!nextUnit) return undefined;
  if (i === space2Start && u1WasWord && input.charCodeAt(i) === 46) return undefined;

  const v2 = scanAsciiNumber(input, i, len);
  if (Number.isNaN(v2)) return undefined;
  i = scanPos;

  const space3Start = i;
  i = skipAsciiSpaces(input, i, len);
  let explicitUnit2 = false;
  if (i < len) {
    const u2 = scanAsciiUnit(input, i, len, i > space3Start);
    if (u2 !== nextUnit) return undefined;
    i = skipAsciiSpaces(input, scanPos, len);
    if (i !== len) return undefined;
    explicitUnit2 = true;
  }

  if (
    onlyType === 'weight' ||
    !Number.isInteger(v1) ||
    v2 >= (u1 === 'ft' ? 12 : 100) ||
    (!explicitUnit2 && v2 === 0)
  ) {
    return null;
  }
  return result(
    [
      { value: v1, unit: u1 },
      { value: v2, unit: nextUnit },
    ],
    input,
    normalizedUnit
  );
}

function hasAssignmentAfter(input: string, from: number): boolean {
  const code = normAscii(input.charCodeAt(skipSpaces(input, from)));
  return code === 58 || code === 61;
}

function canStart(input: string, start: number, fuzzy?: boolean): boolean {
  const code = input.charCodeAt(start);
  const first = normAscii(code);
  if (first < 128) {
    if (digit(first) || first === 40 || first === 91) return true;
    if (first === 46 || first === 44) return digit(normAscii(input.charCodeAt(start + 1)));
    if (first === 39 || first === 34) return hasAssignmentAfter(input, start + 1);
    if (first !== 95 && asciiLetter(first)) {
      if (code !== first) return true;
      let end = start + 1;
      while (asciiLetter(input.charCodeAt(end))) {
        if (++end - start > 13) return false;
      }
      const after = input.charCodeAt(end);
      if (after > 127) return true;
      const word = input.slice(start, end).toLowerCase();
      if (OPENING_WORDS.has(word)) return true;
      if (!fuzzy) return false;
      if (FUZZY_TYPOS.has(word)) return true;
      if (!'ficmpk'.includes(word[0])) return false;
      return digit(after) || Boolean(matchAnyUnit(word, true));
    }
    return false;
  }
  const ch = input[start];
  if ('′″´ʹʺ'.includes(ch)) return hasAssignmentAfter(input, start + 1);
  return NON_ASCII_START.test(ch);
}

const DASH = /[\p{Dash}−]/u;
const isDash = (word: string): boolean => {
  if (word === '-') return true;
  // Stryker disable next-line ConditionalExpression,EqualityOperator: tokenize emits DASH chars alone and '-' is the only one <= 128, so if (false) and <= 128 only skip the regex.
  if (word.charCodeAt(0) < 128) return false;
  return DASH.test(word);
};

let tokens: Tokens;
let rawInput: string;
let isFuzzy: boolean | undefined;
let targetNormalizedUnit: Unit | undefined;
let targetUnitType: MeasurementType | undefined;
let bareNumber: number;
let readingInvalidAt: number;
let numberEnd: number;
let numberInvalidAt: number;

function failReading(invalidAt: number): null {
  readingInvalidAt = invalidAt;
  return null;
}

function setNumber(value: number | null, end: number, invalidAt: number): number | null {
  numberEnd = end;
  numberInvalidAt = invalidAt;
  return value;
}

function isDigitToken(word: string): boolean {
  for (let i = 0; i < word.length; i++) {
    if (!digitOrPeriod(word.charCodeAt(i))) return false;
  }
  return true;
}

function isNumericToken(word: string): boolean {
  return isDigitToken(word) || NUMERIC_WORDS.has(word);
}

function numberValue(words: string[]): number | null {
  let offset = 0;
  if (words[0] === 'a' || words[0] === 'an') {
    if (!NUMBER_WORDS.has(words[1]) && !MULTIPLIERS.has(words[1])) return failReading(0);
    words = words.slice(1);
    offset = 1;
  }
  const half = words.indexOf('half');
  const whole = readNumberTokens(half < 0 ? words : words.slice(0, Math.max(0, half - 2)));
  if (words[0] === 'and') return failReading(offset);
  if (whole.value === null) return failReading(whole.invalidAt + offset);
  if (words[words.length - 1] === 'and') return failReading(words.length - 1 + offset);
  for (let i = words.indexOf('and'); i !== -1; i = words.indexOf('and', i + 1)) {
    // Stryker disable next-line ArithmeticOperator: either adjacent-and member maps back to the same conjunction-run boundary in readNumber.
    if (words[i + 1] === 'and') {
      return failReading(i + offset);
    }
  }
  if (half === -1) return whole.value;
  if (words[half - 1] !== 'a' || words[half - 2] !== 'and' || !Number.isInteger(whole.value))
    return failReading(offset);
  let value = whole.value + 0.5;
  let previous = whole.value;
  for (let at = half + 1; at < words.length; at++) {
    const multiplier = MULTIPLIERS.get(words[at]);
    if (!multiplier || multiplier <= previous) return failReading(at + offset);
    value *= multiplier;
    previous = multiplier;
  }
  return value;
}

function total(parts: QualifiedMatch[], targetUnit: Unit): number {
  let sum = 0;
  for (const { value, unit } of parts) {
    if (!value) continue;
    if (unit === targetUnit) {
      sum += value;
      continue;
    }
    const converter = unitConversions[unit][targetUnit]!;
    sum += converter(value);
  }
  return sum;
}

function result(parts: QualifiedMatch[], input: string, normalizedUnit?: Unit): ParsedValue | null {
  const unit = normalizedUnit || parts[parts.length - 1].unit;
  const value = total(parts, unit);
  return value > 0 && Number.isFinite(value)
    ? { value, unit, type: UNIT_TYPES[parts[0].unit], raw: input, matches: parts }
    : null;
}

function shorthand(): [feet: number, inches: number] | undefined {
  const feet = get(0)!;
  const words = NUMBER_WORDS.get(feet.text) ?? 0;
  const isWords = words > 2 && words < 9;
  if (!isWords && !/^\d+$/.test(feet.text)) return undefined;
  const dash = get(1);
  if (!dash || dash.text !== '-' || feet.end !== dash.start) return undefined;
  const inches = get(2);
  if (!inches || dash.end !== inches.start || get(3)) return undefined;
  if (isWords) {
    const value = NUMBER_WORDS.get(inches.text);
    return value === undefined ? undefined : [words, value];
  }
  return /^(?:\d*\.)?\d+$/.test(inches.text) ? [+feet.text, +inches.text] : undefined;
}

function unitOption(value: unknown, name: 'defaultUnit' | 'normalizedUnit'): Unit | undefined {
  if (value === undefined || (name === 'normalizedUnit' && (value === null || value === '')))
    return undefined;
  if (typeof value !== 'string' || !(UNIT_TYPES as Partial<typeof UNIT_TYPES>)[value as Unit]) {
    throw new TypeError(`${name} must be ft, in, cm, m, lb or kg`);
  }
  return value as Unit;
}

function get(at: number): Token | undefined {
  return tokens[at] ?? tokenAt(at);
}

function text(at: number): string {
  return get(at)?.text as string;
}

function adjacent(left: number, right: number): boolean {
  return get(left)!.end === get(right)?.start;
}

function unitAt(at: number): Unit | null {
  const raw = text(at);
  if (!raw) return null;
  // Stryker disable next-line ConditionalExpression: the false branch is an equivalent shortcut (no unit starts with '.' or a digit); Stryker disables ConditionalExpression per line.
  if (digitOrPeriod(raw.charCodeAt(0))) return null;
  const word = raw.charCodeAt(raw.length - 1) === 46 ? raw.slice(0, -1) : raw;
  return matchAnyUnit(word, isFuzzy);
}

function validateParseOptions(options: ParseOptions | null): ValidatedOptions {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('options must be an object');
  }
  let maxLength = DEFAULT_MAX_LENGTH;
  const rawMaxLength = options.maxLength;
  if (rawMaxLength !== undefined) {
    if (typeof rawMaxLength !== 'number' || !(rawMaxLength >= 1)) {
      throw new Error('maxLength must be a number of at least 1');
    }
    maxLength = rawMaxLength;
  }
  const rawType: unknown = options.type ?? undefined;
  if (rawType !== undefined && rawType !== '' && rawType !== 'height' && rawType !== 'weight') {
    throw new TypeError('type must be height or weight');
  }
  const requestedType = rawType === '' ? undefined : rawType;
  const normalizedUnit = unitOption(options.normalizedUnit, 'normalizedUnit');
  const defaultUnit = unitOption(options.defaultUnit, 'defaultUnit');
  const fuzzy = options.fuzzy;
  if (fuzzy !== undefined && typeof fuzzy !== 'boolean') {
    throw new TypeError('fuzzy must be true or false');
  }
  const retired = options as Record<string, unknown>;
  if (retired.allowUnqualified !== undefined) {
    throw new Error('allowUnqualified was removed; use defaultUnit');
  }
  if (retired.inferUnit !== undefined) {
    throw new Error('inferUnit was removed; use defaultUnit');
  }
  if (retired.fuzziness !== undefined) {
    throw new Error('fuzziness was removed; use fuzzy: true or remove it');
  }
  const unitType = normalizedUnit && UNIT_TYPES[normalizedUnit];
  if (requestedType && unitType && requestedType !== unitType) {
    throw new Error(`normalizedUnit ${normalizedUnit} is not a ${requestedType} unit`);
  }
  const onlyType = requestedType || unitType;
  if (defaultUnit && onlyType && UNIT_TYPES[defaultUnit] !== onlyType) {
    throw new Error('defaultUnit must match the requested measurement type');
  }
  return { maxLength, requestedType, normalizedUnit, defaultUnit, fuzzy, unitType, onlyType };
}

function parseSlow(input: string, opts: ValidatedOptions): ParsedValue | null {
  const start = skipSpaces(input, 0);
  if (!canStart(input, start, opts.fuzzy)) return null;

  const prevTokens = tokens;
  const prevRawInput = rawInput;
  const prevFuzzy = isFuzzy;
  const prevNormalizedUnit = targetNormalizedUnit;
  const prevUnitType = targetUnitType;
  const prevBareNumber = bareNumber;
  const prevReadingInvalidAt = readingInvalidAt;
  const prevNumberEnd = numberEnd;
  const prevNumberInvalidAt = numberInvalidAt;
  rawInput = input;
  isFuzzy = opts.fuzzy;
  targetNormalizedUnit = opts.normalizedUnit;
  targetUnitType = opts.unitType;
  bareNumber = 0;
  try {
    tokens = openTokens(input, opts.fuzzy, start);
    return parseTokens(opts.requestedType, opts.onlyType, opts.defaultUnit);
  } finally {
    closeTokens();
    tokens = prevTokens;
    rawInput = prevRawInput;
    isFuzzy = prevFuzzy;
    targetNormalizedUnit = prevNormalizedUnit;
    targetUnitType = prevUnitType;
    bareNumber = prevBareNumber;
    readingInvalidAt = prevReadingInvalidAt;
    numberEnd = prevNumberEnd;
    numberInvalidAt = prevNumberInvalidAt;
  }
}

function parseValidated(input: string, opts: ValidatedOptions): ParsedValue | null {
  if (input.length > opts.maxLength) return null;

  const fast = parseAsciiFast(input, opts.onlyType, opts.defaultUnit, opts.normalizedUnit);
  if (fast !== undefined) return fast;

  return parseSlow(input, opts);
}

function cloneResult(parsed: ParsedValue): ParsedValue {
  const m = parsed.matches;
  const first = m[0];
  const matches: Match[] =
    m.length === 1
      ? [{ value: first.value, unit: first.unit }]
      : [
          { value: first.value, unit: first.unit },
          { value: m[1].value, unit: m[1].unit },
        ];
  return {
    value: parsed.value,
    unit: parsed.unit,
    type: parsed.type,
    raw: parsed.raw,
    matches,
  };
}

/**
 * Reads one height or weight from a string.
 *
 * @returns The measurement, or `null` when the text has no valid measurement.
 * @throws When an option is invalid.
 * @example
 * parseMeasurement(`5' 11"`); // { value: 71, unit: 'in', type: 'height', ... }
 * parseMeasurement('180 lbs', { normalizedUnit: 'kg' }); // { value: 81.6466266, unit: 'kg', ... }
 */
export function parseMeasurement(input: string, options?: ParseOptions): ParsedValue | null;
export function parseMeasurement(
  input: string,
  options: ParseOptions | null | undefined = undefined
): ParsedValue | null {
  if (typeof input !== 'string') return null;
  return parseValidated(
    input,
    options === undefined ? DEFAULT_OPTIONS : validateParseOptions(options)
  );
}

/**
 * Creates a reusable measurement parser with pre-validated options and optional bounded caching.
 *
 * @returns A parser function that reads one height or weight from a string.
 * @throws When an option is invalid.
 * @example
 * const parseWeight = createMeasurementParser({ type: 'weight', normalizedUnit: 'kg', cacheSize: 256 });
 * parseWeight('180 lbs'); // { value: 81.6466266, unit: 'kg', type: 'weight', ... }
 */
export function createMeasurementParser(
  options?: CreateMeasurementParserOptions
): MeasurementParser {
  let opts = DEFAULT_OPTIONS;
  let cacheSize = 0;
  let maxCachedInputLength = DEFAULT_MAX_CACHED_INPUT_LENGTH;
  if (options !== undefined) {
    opts = validateParseOptions(options);
    const rawCacheSize = options.cacheSize;
    if (rawCacheSize !== undefined) {
      if (!Number.isSafeInteger(rawCacheSize) || rawCacheSize < 0) {
        throw new Error('cacheSize must be a non-negative safe integer');
      }
      cacheSize = rawCacheSize;
    }
    const rawMaxCached = options.maxCachedInputLength;
    if (rawMaxCached !== undefined) {
      if (!Number.isSafeInteger(rawMaxCached) || rawMaxCached < 1) {
        throw new Error('maxCachedInputLength must be a positive safe integer');
      }
      maxCachedInputLength = rawMaxCached;
    }
  }
  if (cacheSize === 0) {
    return (input: string): ParsedValue | null => {
      if (typeof input !== 'string') return null;
      return parseValidated(input, opts);
    };
  }
  const cacheMaxLength = Math.min(maxCachedInputLength, opts.maxLength);
  const cache = new Map<string, ParsedValue | null>();
  return (input: string): ParsedValue | null => {
    if (typeof input !== 'string') return null;
    if (input.length > cacheMaxLength) {
      return parseValidated(input, opts);
    }
    const cached = cache.get(input);
    if (cached !== undefined) {
      return cached === null ? null : cloneResult(cached);
    }
    const key = (' ' + input).slice(1);
    const parsed = parseValidated(key, opts);
    if (!cache.has(key) && cache.size >= cacheSize) {
      cache.delete(cache.keys().next().value as string);
    }
    cache.set(key, parsed);
    return parsed === null ? null : cloneResult(parsed);
  };
}

function parseTokens(
  requestedType: MeasurementType | undefined,
  onlyType: MeasurementType | undefined,
  defaultUnit: Unit | undefined
): ParsedValue | null {
  const bare = shorthand();
  if (bare) {
    if (requestedType !== 'height' || bare[1] >= 12) return null;
    return result(
      [
        { value: bare[0], unit: 'ft' },
        { value: bare[1], unit: 'in' },
      ],
      rawInput,
      targetNormalizedUnit
    );
  }

  const first = expression(0, Infinity);
  if (first) {
    let chosen = first;
    if (get(first.end)) {
      if (!onlyType) return null;
      const separator = text(first.end);
      const bracket = closeOf(separator);
      if (!PAIR_SEPARATORS.has(separator)) return null;
      const second = expression(first.end + (bracket ? 0 : 1), Infinity, bracket);
      if (!second || get(second.end) || second.parsed.type === first.parsed.type) return null;
      if (second.parsed.type === onlyType) chosen = second;
    }
    if (onlyType && chosen.parsed.type !== onlyType) return null;
    return chosen.parsed;
  }

  if (defaultUnit) {
    return result([{ value: bareNumber, unit: defaultUnit }], rawInput, targetNormalizedUnit);
  }
  return null;
}

function readNumber(start: number, limit: number): number | null {
  if (start >= limit) return setNumber(null, start, start);
  const first = text(start);
  if (!first) return setNumber(null, start, start);
  const firstDecimal = parseDecimal(first);
  if (firstDecimal !== undefined) {
    const nextIndex = start + 1;
    if (nextIndex >= limit) return setNumber(firstDecimal, nextIndex, limit);
    const next = text(nextIndex);
    if (
      !next ||
      next === '.' ||
      (!isNumericToken(next) &&
        !(
          next === '-' &&
          adjacent(start, nextIndex) &&
          adjacent(nextIndex, nextIndex + 1) &&
          NUMERIC_WORDS.has(text(nextIndex + 1))
        ))
    ) {
      return setNumber(firstDecimal, nextIndex, limit);
    }
  } else if (first === '.' || !isNumericToken(first)) {
    return setNumber(null, start, start);
  }

  const words: string[] = [first];
  let end = start + 1;
  while (end < limit) {
    const word = text(end);
    if (!word || word === '.') break;
    if (isNumericToken(word)) {
      words.push(word);
      end++;
    } else if (
      word === '-' &&
      adjacent(end - 1, end) &&
      adjacent(end, end + 1) &&
      isNumericToken(text(end + 1)) &&
      (!isDigitToken(words[words.length - 1]) || !isDigitToken(text(end + 1)))
    ) {
      end++;
    } else break;
  }
  const value = numberValue(words);
  if (value !== null) return setNumber(value, end, limit);
  let boundary = readingInvalidAt;
  while (boundary > 0 && words[boundary - 1] === 'and') boundary--;
  let invalidAt = end;
  if (boundary < words.length) {
    invalidAt = start;
    for (let seen = 0; seen <= boundary; invalidAt++) {
      if (tokens[invalidAt].text !== '-') seen++;
    }
    invalidAt--;
  }
  return setNumber(null, end, invalidAt);
}

function readUnit(start: number, prefix: boolean): { unit: Unit; end: number } | null {
  let at = start;
  const close = closeOf(text(at));
  if (close) at++;
  const unit = !prefix && text(at) === '#' && adjacent(at - 1, at) ? 'lb' : unitAt(at);
  if (!unit) return null;
  const alias = text(at++);
  if (close && text(at++) !== close) return null;
  const assignment = text(at) === ':' || text(at) === '=';
  if (prefix && assignment) at++;
  if (
    prefix &&
    (LABEL_ALIASES.has(alias) ||
      alias === "'" ||
      alias === '"' ||
      alias === '′' ||
      alias === '″') &&
    !close &&
    !assignment
  )
    return null;
  return { unit, end: at };
}

function prefixPart(start: number, split: number, unit: Unit): Part | null {
  const left = readNumber(start, split);
  return left === null ? null : { value: left, unit, end: numberEnd };
}

function readPart(start: number, limit: number, bareUnit?: Unit): Part | null {
  const first = text(start);
  // Stryker disable next-line ConditionalExpression: the true branch is an equivalent shortcut (no unit or bracket starts with '.' or a digit); Stryker disables ConditionalExpression per line.
  const prefix = first && !digitOrPeriod(first.charCodeAt(0)) ? readUnit(start, true) : null;
  if (prefix) {
    const value = readNumber(prefix.end, limit);
    if (value !== null) {
      const end = numberEnd;
      const following = readUnit(end, false);
      if (
        following &&
        // Stryker disable next-line ConditionalExpression: limit is Infinity, a matched closing bracket, or readNumber's invalidAt (where any prefix unit yields split === start and value === null), so any matched following unit ends at or before limit.
        following.end <= limit
      ) {
        for (let split = prefix.end; split !== end; split++) {
          if (text(split) === 'and') return prefixPart(prefix.end, split, prefix.unit);
        }
      }
      return { value, unit: prefix.unit, end };
    }
    const left = prefixPart(prefix.end, numberInvalidAt, prefix.unit);
    numberInvalidAt = limit;
    return left;
  }
  const value = readNumber(start, limit);
  if (value === null) return null;
  const end = numberEnd;
  if (start === 0 && !get(end)) {
    bareNumber = value;
  }
  let at = end;
  if (
    text(at) === '-' &&
    adjacent(at - 1, at) &&
    adjacent(at, at + 1) &&
    /[a-z]/.test(text(at + 1)) &&
    unitAt(at + 1)
  )
    at++;
  // Stryker disable next-line ConditionalExpression,EqualityOperator: at >= limit only lands on EOF, a closing bracket, or a numeric split token, where readUnit returns null.
  const suffix = at < limit ? readUnit(at, false) : null;
  if (suffix) return { value, unit: suffix.unit, end: suffix.end, suffix: true };
  return bareUnit && value > 0 ? { value, unit: bareUnit, end } : null;
}

function joinAfter(part: Part): { start: number; close?: string; bare: boolean } | null {
  const at = part.end;
  const word = text(at);
  if (word === ',' && (text(at + 1) === '−' || text(at + 1) === '﹣'))
    return { start: at + 2, bare: false };
  if (word === ',' || word === 'and') return { start: at + 1, bare: word !== ',' };
  const close = closeOf(word);
  if (close) return { start: at + 1, close, bare: false };
  if (isDash(word)) {
    return part.suffix && (word !== '-' || adjacent(at - 1, at))
      ? { start: at + 1, bare: true }
      : null;
  }
  return { start: at, bare: true };
}

function expression(start: number, limit: number, close?: string): Expression | null {
  if (close) {
    let depth = 1;
    for (let at = start + 1; ; at++) {
      const current = text(at);
      if (!current) break;
      if (current === close) {
        if (--depth === 0) {
          const inner = expression(start + 1, at);
          if (inner && inner.end === at) {
            let end = at + 1;
            const innerLast = text(at - 1);
            const tall = text(end) === 'tall' || text(end) === 'tall.';
            if (tall) {
              if (
                inner.parsed.type !== 'height' ||
                innerLast === '.' ||
                innerLast === 'tall' ||
                innerLast === 'tall.'
              )
                return null;
              end++;
            }
            if (
              text(end) === '.' &&
              (tall || !innerLast.endsWith('.')) &&
              !text(end - 1).endsWith('.')
            )
              end++;
            return { ...inner, end };
          }
          break;
        }
      }
      if (current === text(start)) depth++;
    }
  }
  let at = start;
  let namedType: MeasurementType | undefined;
  if (text(at) === "i'm" || text(at) === 'i’m') at++;
  else if (text(at) === 'i' && text(at + 1) === 'am') at += 2;
  else if (text(at) === 'i' && text(at + 1) === 'weigh') {
    namedType = 'weight';
    at += 2;
  } else if (text(at) === 'weigh' && (text(at + 1) === 'in' || text(at + 2) === 'in')) {
    at += text(at + 1) === '-' ? 3 : 2;
    if (text(at++) !== ':') return null;
    namedType = 'weight';
  } else {
    if (text(at) === 'my') at++;
    if (text(at) === 'height' || text(at) === 'weight') {
      namedType = text(at++) as MeasurementType;
      if (text(at) === 'is' || text(at) === ':' || text(at) === '=') at++;
    } else if (at !== start) return null;
  }
  if (QUALIFIERS.has(text(at))) at++;
  const first = readPart(at, limit);
  if (
    !first ||
    // Stryker disable next-line ConditionalExpression: readPart never crosses EOF or a matched closing bracket, so first.end <= limit.
    first.end > limit
  )
    return null;
  const parts: QualifiedMatch[] = [{ value: first.value, unit: first.unit }];
  let end = first.end;
  const nextUnit = NEXT_PART[first.unit];
  if (nextUnit && end < limit && get(end)) {
    const join = joinAfter(first);
    if (join) {
      const bare = join.bare ? nextUnit : undefined;
      let next = readPart(join.start, limit, bare);
      if (!next && join.close) {
        next = readPart(first.end, limit);
        join.close = undefined;
      }
      if (!next && bare && numberInvalidAt < limit) {
        next = readPart(join.start, numberInvalidAt, bare);
      }
      if (
        next &&
        // Stryker disable next-line ConditionalExpression: readPart never crosses EOF or a matched closing bracket, so next.end <= limit.
        next.end <= limit &&
        next.unit === nextUnit &&
        Number.isInteger(first.value) &&
        next.value < unitConversions[first.unit][nextUnit]!(1) &&
        (!join.close || text(next.end) === join.close)
      ) {
        parts.push({ value: next.value, unit: next.unit });
        end = next.end + (join.close ? 1 : 0);
      }
    }
  }
  const type = UNIT_TYPES[first.unit];
  if (namedType && namedType !== type) return null;
  if (text(end) === 'tall' || text(end) === 'tall.') {
    if (type !== 'height') return null;
    end++;
  }
  if (text(end) === '.' && !text(end - 1).endsWith('.')) end++;
  const parsed = result(
    parts,
    rawInput,
    targetUnitType && targetUnitType !== type ? undefined : targetNormalizedUnit
  );
  return parsed ? { parsed, end } : null;
}
