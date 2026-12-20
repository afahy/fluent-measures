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
  CODE_TO_UNIT,
  FUZZY_TYPOS,
  LABEL_ALIASES,
  NEXT_PART,
  TYPE_CODES,
  UNIT_ALIASES,
  UNIT_CODES,
  UNIT_TYPES,
  unitConversions,
  type ValidUnitCode,
} from './units';
import {
  CreateMeasurementParserOptions,
  Match,
  MeasurementColumns,
  MeasurementParser,
  MeasurementType,
  MeasurementTypeCode,
  ParseOptions,
  ParsedValue,
  Unit,
  UnitCode,
} from './types';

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
const LONG_ASCII_UNITS = new Map<string, ValidUnitCode>();
for (const group of [UNIT_ALIASES.height, UNIT_ALIASES.weight]) {
  for (const aliases of group) {
    const code = UNIT_CODES[aliases[0]];
    for (const alias of aliases) {
      // Stryker disable next-line ConditionalExpression: matchAsciiUnit handles lengths 1..3 inline, so shorter aliases in this map are never looked up.
      if (alias.length >= 4) LONG_ASCII_UNITS.set(alias, code);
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
const fastVals = new Float64Array(3);
let fastU1: ValidUnitCode = 1;
let fastU2: ValidUnitCode = 2;

function skipAsciiSpaces(input: string, i: number, len: number): number {
  // Stryker disable next-line ConditionalExpression,EqualityOperator: prevents out-of-bounds charCodeAt(len) deopts; isAsciiSpace(NaN) breaks immediately.
  while (i < len) {
    if (!isAsciiSpace(input.charCodeAt(i))) break;
    i++;
  }
  return i;
}

function scanAsciiNumber(input: string, start: number, len: number, slot: 0 | 1): boolean {
  let i = start;
  let mantissa = 0;
  let digits = 0;
  let scale = 0;
  while (i < len) {
    const code = input.charCodeAt(i);
    if (isAsciiDigit(code)) {
      if (++digits > 15) return false;
      mantissa = mantissa * 10 + (code - 48);
      scale *= 10;
      i++;
    } else if (code === 46 && scale === 0) {
      scale = 1;
      i++;
    } else break;
  }
  if (digits === 0 || scale === 1) return false;
  scanPos = i;
  fastVals[slot] = scale ? mantissa / scale : mantissa;
  return true;
}

function matchAsciiUnit(input: string, start: number, len: number): ValidUnitCode | undefined {
  if (len === 1) return (input.charCodeAt(start) | 32) === 109 ? 4 : undefined;
  if (len === 2 || len === 3) {
    const pair = ((input.charCodeAt(start) | 32) << 8) | (input.charCodeAt(start + 1) | 32);
    if (len === 3 && (input.charCodeAt(start + 2) | 32) !== 115) return undefined;
    if (pair === 0x6c62) return 5;
    if (pair === 0x636d) return 3;
    if (pair === 0x6b67) return 6;
    if (len === 2) {
      if (pair === 0x6674) return 1;
      if (pair === 0x696e) return 2;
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
): ValidUnitCode | undefined {
  const code = input.charCodeAt(start);
  if (code === 39) {
    const next = start + 1;
    // Stryker disable next-line ConditionalExpression,EqualityOperator: prevents out-of-bounds charCodeAt(len) deopts; NaN === 39 is already false.
    if (next < len) {
      if (input.charCodeAt(next) === 39) {
        if (hadSpace) return undefined;
        scanPos = start + 2;
        return 2;
      }
    }
    scanPos = next;
    return 1;
  }
  if (code === 34) {
    scanPos = start + 1;
    return 2;
  }
  if (code === 35) {
    if (hadSpace) return undefined;
    scanPos = start + 1;
    return 5;
  }
  let end = start;
  // Stryker disable next-line ConditionalExpression,EqualityOperator: prevents out-of-bounds charCodeAt(len) deopts; isAsciiLetter(NaN) breaks immediately.
  while (end < len) {
    if (!isAsciiLetter(input.charCodeAt(end))) break;
    end++;
    // Stryker disable next-line ConditionalExpression: longest unit alias is 11 chars, so longer words fail lookup either way; early exit avoids slicing long non-unit words.
    if (end - start > 11) return undefined;
  }
  const unit = matchAsciiUnit(input, start, end - start);
  scanPos = end;
  return unit;
}

function convertFast(v: number, from: ValidUnitCode, to: ValidUnitCode): number {
  if (from === to) return v;
  if (from === 5) return v * 0.45359237;
  if (from === 6) return v / 0.45359237;
  if (from === 1 && to === 2) return v * 12;
  if (from === 2 && to === 1) return v / 12;
  const cm = from === 1 ? v * 12 * 2.54 : from === 2 ? v * 2.54 : from === 4 ? v * 100 : v;
  return to === 1 ? cm / (12 * 2.54) : to === 2 ? cm / 2.54 : to === 4 ? cm / 100 : cm;
}

function computeFastValue(kind: number, outCode: ValidUnitCode): void {
  const v1 = fastVals[0];
  fastVals[2] =
    kind === 1
      ? convertFast(v1, fastU1, outCode)
      : convertFast(v1, fastU1, outCode) + convertFast(fastVals[1], fastU2, outCode);
}

function fastParsed(kind: number, raw: string, normCode: UnitCode): ParsedValue {
  const u1Code = fastU1;
  const outCode: ValidUnitCode = normCode || (kind === 1 ? u1Code : fastU2);
  const u1 = CODE_TO_UNIT[u1Code];
  computeFastValue(kind, outCode);
  return {
    value: fastVals[2],
    unit: CODE_TO_UNIT[outCode],
    type: outCode <= 4 ? 'height' : 'weight',
    raw,
    matches:
      kind === 1
        ? [{ value: fastVals[0], unit: u1 }]
        : [
            { value: fastVals[0], unit: u1 },
            { value: fastVals[1], unit: CODE_TO_UNIT[fastU2] },
          ],
  };
}

function scanAsciiFast(
  input: string,
  onlyTypeCode: MeasurementTypeCode,
  defaultUnitCode: UnitCode
): -1 | 0 | 1 | 2 {
  const len = input.length;
  let i = skipAsciiSpaces(input, 0, len);
  if (i === len) return 0;

  if (!scanAsciiNumber(input, i, len, 0)) return -1;
  const v1 = fastVals[0];
  i = scanPos;

  const space1Start = i;
  i = skipAsciiSpaces(input, i, len);
  if (i === len) {
    if (!defaultUnitCode || v1 === 0) return 0;
    fastVals[0] = v1;
    fastU1 = defaultUnitCode;
    return 1;
  }

  const u1Start = i;
  const u1 = scanAsciiUnit(input, i, len, i > space1Start);
  if (!u1) return -1;
  i = scanPos;
  const u1WasWord = isAsciiLetter(input.charCodeAt(u1Start));

  const space2Start = i;
  i = skipAsciiSpaces(input, i, len);
  if (i === len) {
    if (v1 === 0 || (onlyTypeCode !== 0 && (u1 <= 4 ? 1 : 2) !== onlyTypeCode)) return 0;
    fastVals[0] = v1;
    fastU1 = u1;
    return 1;
  }

  const nextUnit: ValidUnitCode | 0 = u1 === 1 ? 2 : u1 === 4 ? 3 : 0;
  if (!nextUnit) return -1;
  if (i === space2Start && u1WasWord && input.charCodeAt(i) === 46) return -1;

  if (!scanAsciiNumber(input, i, len, 1)) return -1;
  const v2 = fastVals[1];
  i = scanPos;

  const space3Start = i;
  i = skipAsciiSpaces(input, i, len);
  let explicitUnit2 = false;
  if (i < len) {
    const u2 = scanAsciiUnit(input, i, len, i > space3Start);
    if (u2 !== nextUnit) return -1;
    i = skipAsciiSpaces(input, scanPos, len);
    if (i !== len) return -1;
    explicitUnit2 = true;
  }

  if (
    onlyTypeCode === 2 ||
    !Number.isInteger(v1) ||
    v2 >= (u1 === 1 ? 12 : 100) ||
    (v2 === 0 && (!explicitUnit2 || v1 === 0))
  ) {
    return 0;
  }
  fastVals[0] = v1;
  fastU1 = u1;
  fastVals[1] = v2;
  fastU2 = nextUnit;
  return 2;
}

export function parseAsciiFast(
  input: string,
  onlyType: MeasurementType | undefined,
  defaultUnit: Unit | undefined,
  normalizedUnit: Unit | undefined
): ParsedValue | null | undefined {
  const kind = scanAsciiFast(
    input,
    onlyType ? TYPE_CODES[onlyType] : 0,
    defaultUnit ? UNIT_CODES[defaultUnit] : 0
  );
  if (kind <= 0) return kind === 0 ? null : undefined;
  return fastParsed(kind, input, normalizedUnit ? UNIT_CODES[normalizedUnit] : 0);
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

let optMaxLength = 1000;
let optRequestedType: MeasurementType | undefined;
let optFuzzy: boolean | undefined;
let optOnlyTypeCode: MeasurementTypeCode = 0;
let optDefaultUnitCode: UnitCode = 0;
let optNormCode: UnitCode = 0;

function readOptions(options: ParseOptions | null | undefined): void {
  if (options === undefined) {
    optMaxLength = 1000;
    optRequestedType = undefined;
    optFuzzy = undefined;
    optOnlyTypeCode = 0;
    optDefaultUnitCode = 0;
    optNormCode = 0;
    return;
  }
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('options must be an object');
  }
  let maxLength = 1000;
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
  optMaxLength = maxLength;
  optRequestedType = requestedType;
  optFuzzy = fuzzy;
  optOnlyTypeCode = onlyType ? TYPE_CODES[onlyType] : 0;
  optDefaultUnitCode = defaultUnit ? UNIT_CODES[defaultUnit] : 0;
  optNormCode = normalizedUnit ? UNIT_CODES[normalizedUnit] : 0;
}

function readBatchOptions(
  inputs: readonly string[],
  options: ParseOptions | null | undefined
): void {
  if (!Array.isArray(inputs)) {
    throw new TypeError('inputs must be an array');
  }
  readOptions(options);
}

function parseSlow(
  input: string,
  requestedType: MeasurementType | undefined,
  fuzzy: boolean | undefined,
  onlyTypeCode: MeasurementTypeCode,
  defaultUnitCode: UnitCode,
  normCode: UnitCode
): ParsedValue | null {
  const start = skipSpaces(input, 0);
  if (!canStart(input, start, fuzzy)) return null;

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
  isFuzzy = fuzzy;
  targetNormalizedUnit = CODE_TO_UNIT[normCode];
  targetUnitType = normCode ? (normCode <= 4 ? 'height' : 'weight') : undefined;
  bareNumber = 0;
  try {
    tokens = openTokens(input, fuzzy, start);
    return parseTokens(
      requestedType,
      onlyTypeCode ? (onlyTypeCode === 1 ? 'height' : 'weight') : undefined,
      CODE_TO_UNIT[defaultUnitCode]
    );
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

function parseOne(
  input: string,
  maxLength: number,
  requestedType: MeasurementType | undefined,
  fuzzy: boolean | undefined,
  onlyTypeCode: MeasurementTypeCode,
  defaultUnitCode: UnitCode,
  normCode: UnitCode
): ParsedValue | null {
  if (input.length > maxLength) return null;
  const kind = scanAsciiFast(input, onlyTypeCode, defaultUnitCode);
  if (kind > 0) return fastParsed(kind, input, normCode);
  return kind === 0
    ? null
    : parseSlow(input, requestedType, fuzzy, onlyTypeCode, defaultUnitCode, normCode);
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
  if (options === undefined) return parseOne(input, 1000, undefined, undefined, 0, 0, 0);
  readOptions(options);
  return parseOne(
    input,
    optMaxLength,
    optRequestedType,
    optFuzzy,
    optOnlyTypeCode,
    optDefaultUnitCode,
    optNormCode
  );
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
  readOptions(options);
  const maxLength = optMaxLength;
  const requestedType = optRequestedType;
  const fuzzy = optFuzzy;
  const onlyTypeCode = optOnlyTypeCode;
  const defaultUnitCode = optDefaultUnitCode;
  const normCode = optNormCode;
  let cacheSize = 0;
  let maxCachedInputLength = 64;
  if (options !== undefined) {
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
  const run = (input: string): ParsedValue | null =>
    parseOne(input, maxLength, requestedType, fuzzy, onlyTypeCode, defaultUnitCode, normCode);
  if (cacheSize === 0) {
    return (input: string): ParsedValue | null => (typeof input === 'string' ? run(input) : null);
  }
  const cacheMaxLength = Math.min(maxCachedInputLength, maxLength);
  const cache = new Map<string, ParsedValue | null>();
  return (input: string): ParsedValue | null => {
    if (typeof input !== 'string') return null;
    if (input.length > cacheMaxLength) return run(input);
    const cached = cache.get(input);
    if (cached !== undefined) {
      return cached === null ? null : cloneResult(cached);
    }
    const key = (' ' + input).slice(1);
    const parsed = run(key);
    if (!cache.has(key) && cache.size >= cacheSize) {
      cache.delete(cache.keys().next().value as string);
    }
    cache.set(key, parsed);
    return parsed === null ? null : cloneResult(parsed);
  };
}

/**
 * Reads heights or weights from an array of strings, validating `options` once for the batch.
 *
 * @returns An array matching `inputs` where each element is a `ParsedValue` or `null`.
 * @throws When `inputs` is not an array or an option is invalid.
 * @example
 * parseMeasurements(['6 ft', '180 lbs']);
 * parseMeasurements([`5' 11"`, '175 cm'], { type: 'height', normalizedUnit: 'cm' });
 */
export function parseMeasurements(
  inputs: readonly string[],
  options?: ParseOptions
): (ParsedValue | null)[];
export function parseMeasurements(
  inputs: readonly string[],
  options: ParseOptions | null | undefined = undefined
): (ParsedValue | null)[] {
  readBatchOptions(inputs, options);
  const maxLength = optMaxLength;
  const requestedType = optRequestedType;
  const fuzzy = optFuzzy;
  const onlyTypeCode = optOnlyTypeCode;
  const defaultUnitCode = optDefaultUnitCode;
  const normCode = optNormCode;
  const len = inputs.length;
  // Stryker disable next-line ArrayDeclaration: pre-allocates the output array to inputs.length to avoid resizing; new Array() grows to the same elements.
  const out = new Array<ParsedValue | null>(len);
  for (let i = 0; i < len; i++) {
    const raw = inputs[i];
    out[i] =
      typeof raw === 'string'
        ? parseOne(raw, maxLength, requestedType, fuzzy, onlyTypeCode, defaultUnitCode, normCode)
        : null;
  }
  return out;
}

/**
 * Reads heights or weights from an array of strings into compact TypedArrays.
 *
 * Invalid entries write `NaN` to `values` and `0` (`none`) to `units` and `types`.
 *
 * @returns Columnar `Float64Array` values and `Uint8Array` unit and type codes.
 * @throws When `inputs` is not an array or an option is invalid.
 * @example
 * const cols = parseMeasurementsColumnar(['175 cm', '180 lbs', 'bad']);
 * // cols.values -> Float64Array [175, 180, NaN]
 * // cols.units  -> Uint8Array [UNIT_CODES.cm, UNIT_CODES.lb, UNIT_CODES.none]
 * // cols.types  -> Uint8Array [TYPE_CODES.height, TYPE_CODES.weight, TYPE_CODES.none]
 */
export function parseMeasurementsColumnar(
  inputs: readonly string[],
  options?: ParseOptions
): MeasurementColumns;
export function parseMeasurementsColumnar(
  inputs: readonly string[],
  options: ParseOptions | null | undefined = undefined
): MeasurementColumns {
  readBatchOptions(inputs, options);
  const maxLength = optMaxLength;
  const requestedType = optRequestedType;
  const fuzzy = optFuzzy;
  const onlyTypeCode = optOnlyTypeCode;
  const defaultUnitCode = optDefaultUnitCode;
  const normCode = optNormCode;
  const len = inputs.length;
  const values = new Float64Array(len);
  const units = new Uint8Array(len);
  const types = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    const raw = inputs[i];
    if (typeof raw === 'string' && raw.length <= maxLength) {
      const kind = scanAsciiFast(raw, onlyTypeCode, defaultUnitCode);
      if (kind > 0) {
        const code: ValidUnitCode = normCode || (kind === 1 ? fastU1 : fastU2);
        computeFastValue(kind, code);
        values[i] = fastVals[2];
        units[i] = code;
        types[i] = code <= 4 ? 1 : 2;
        continue;
      }
      if (kind < 0) {
        const parsed = parseSlow(
          raw,
          requestedType,
          fuzzy,
          onlyTypeCode,
          defaultUnitCode,
          normCode
        );
        if (parsed) {
          const code = UNIT_CODES[parsed.unit!];
          values[i] = parsed.value;
          units[i] = code;
          types[i] = code <= 4 ? 1 : 2;
          continue;
        }
      }
    }
    values[i] = NaN;
  }
  return { values, units, types };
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
