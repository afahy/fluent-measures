import { readNumberSpan, spanInvalidAt } from './numberSpan';
import {
  asciiLetter,
  asciiSpace,
  closeTokens,
  digit,
  ensureTrie,
  FUZZY_BUCKETS,
  isAlpha,
  isUnicodeFraction,
  matchFuzzySpan,
  normAscii,
  openTokens,
  skipSpaces,
  T_AM,
  T_AND,
  T_DEC,
  T_HEIGHT,
  T_I,
  T_IM,
  T_INT,
  T_IS,
  T_MY,
  T_NUM_WORD,
  T_POINT,
  T_QUAL,
  T_TALL,
  T_TDOT_NUM,
  T_UDASH,
  T_UMINUS,
  T_UNIT,
  T_WEIGH,
  T_WEIGHT,
  TF_ADJ,
  TF_DOT,
  TF_MARK,
  TF_NEEDS_LABEL,
  tokBase,
  tokCount,
  tokKind,
  tokMeta,
  tokVal,
  tokenAt,
  trieFlags,
  trieKind,
  trieVal,
  U_IN,
  U_LB,
  walkTrie,
  WF_FUZZY_ONLY,
  WF_FUZZY_OPEN,
  WF_OPENING,
} from './tokenize';
import {
  CODE_TO_UNIT,
  NEXT_PART,
  TYPE_CODES,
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

type QualifiedMatch = Match & { unit: NonNullable<Match['unit']> };
type Part = QualifiedMatch & { end: number; suffix?: boolean };
type Expression = { parsed: ParsedValue; end: number };

let scanPos = 0;
const fastVals = new Float64Array(3);
let fastU1: ValidUnitCode = 1;
let fastU2: ValidUnitCode = 2;

function skipAsciiSpaces(input: string, i: number, len: number): number {
  // Stryker disable next-line ConditionalExpression,EqualityOperator: prevents out-of-bounds charCodeAt(len) deopts; asciiSpace(NaN) breaks immediately.
  while (i < len) {
    if (!asciiSpace(input.charCodeAt(i))) break;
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
    if (digit(code)) {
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
  ensureTrie();
  const node = walkTrie(input, start, start + len);
  return trieKind[node] === T_UNIT && !(trieFlags[node] & WF_FUZZY_ONLY)
    ? (trieVal[node] as ValidUnitCode)
    : undefined;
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
    if (next < len && input.charCodeAt(next) === 39) {
      if (hadSpace) return undefined;
      scanPos = start + 2;
      return 2;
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
  // Stryker disable next-line ConditionalExpression,EqualityOperator: prevents out-of-bounds charCodeAt(len) deopts; isAlpha(NaN) breaks immediately.
  while (end < len) {
    if (!isAlpha(input.charCodeAt(end))) break;
    end++;
    // Stryker disable next-line ConditionalExpression: longest unit alias is 11 chars, so longer words fail lookup either way; early exit avoids walking long non-unit words.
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
  const u1WasWord = input.charCodeAt(u1Start) > 39;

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

function canStart(input: string, start: number, fuzzy?: boolean): boolean {
  const len = input.length;
  if (start >= len) return false;
  const code = input.charCodeAt(start);
  const first = normAscii(code);
  if (
    first === 39 ||
    first === 34 ||
    code === 0x2032 ||
    code === 0x2033 ||
    code === 0x00b4 ||
    code === 0x02b9 ||
    code === 0x02ba
  ) {
    const nextPos = skipSpaces(input, start + 1);
    const next = normAscii(input.charCodeAt(nextPos));
    return next === 58 || next === 61;
  }
  if (first >= 128) {
    return (
      isUnicodeFraction(code) ||
      code === 0x339d ||
      code === 0x338f ||
      code === 0x212a ||
      code === 0x0130
    );
  }
  if (digit(first) || first === 40 || first === 91) return true;
  if (first === 46 || first === 44) return digit(normAscii(input.charCodeAt(start + 1)));
  if (first === 95 || !asciiLetter(first)) return false;
  let end = start;
  // Stryker disable next-line MethodExpression: caps scan at 14 chars for long words; end - start > 13 returns false either way.
  const maxEnd = Math.min(len, start + 14);
  // Stryker disable next-line ConditionalExpression,EqualityOperator: asciiLetter(NaN) is false at len and end - start > 13 rejects runs longer than 13.
  while (end < maxEnd && asciiLetter(input.charCodeAt(end))) end++;
  if (end - start > 13) return false;
  const after = input.charCodeAt(end);
  if (after > 127) return true;
  ensureTrie();
  if (trieFlags[walkTrie(input, start, end)] & (fuzzy ? WF_OPENING | WF_FUZZY_OPEN : WF_OPENING))
    return true;
  return (
    !!fuzzy &&
    FUZZY_BUCKETS[(first | 32) - 97].length > 0 &&
    (digit(after) || matchFuzzySpan(input, start, end) > 0)
  );
}

let rawInput: string;
let targetNormalizedUnit: Unit | undefined;
let bareNumber: number;
let numberEnd: number;
let numberInvalidAt: number;
let unitEndPos: number;

function setNumber(value: number | null, end: number, invalidAt: number): number | null {
  numberEnd = end;
  numberInvalidAt = invalidAt;
  return value;
}

const isNumericKind = (k: number): boolean => k > 0 && k <= T_POINT;
const isDigitKind = (k: number): boolean => k > 0 && k <= T_TDOT_NUM;
const closeOf = (k: number): number => (k === 40 ? 41 : k === 91 ? 93 : 0);

function kindAt(at: number): number {
  return at < tokCount ? tokKind[tokBase + at] : tokenAt(at);
}

function adj(at: number): boolean {
  return kindAt(at) > 0 && (tokMeta[tokBase + at] & TF_ADJ) !== 0;
}

function isBareIn(at: number): boolean {
  return (
    kindAt(at) === T_UNIT &&
    tokVal[tokBase + at] === U_IN &&
    (tokMeta[tokBase + at] & (TF_NEEDS_LABEL | TF_MARK)) === TF_NEEDS_LABEL
  );
}

function result(parts: QualifiedMatch[], input: string, normalizedUnit?: Unit): ParsedValue | null {
  const unit = normalizedUnit || parts[parts.length - 1].unit;
  let value = 0;
  for (const { value: v, unit: u } of parts) {
    value += u === unit ? v : unitConversions[u][unit]!(v);
  }
  return value > 0 && Number.isFinite(value)
    ? { value, unit, type: UNIT_TYPES[parts[0].unit], raw: input, matches: parts }
    : null;
}

function unitOption(value: unknown, name: 'defaultUnit' | 'normalizedUnit'): Unit | undefined {
  if (value === undefined || (name === 'normalizedUnit' && (value === null || value === '')))
    return undefined;
  if (typeof value !== 'string' || !(UNIT_TYPES as Partial<typeof UNIT_TYPES>)[value as Unit]) {
    throw new TypeError(`${name} must be ft, in, cm, m, lb or kg`);
  }
  return value as Unit;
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

  openTokens(input, fuzzy, start);
  const prevRawInput = rawInput;
  const prevNormalizedUnit = targetNormalizedUnit;
  const prevBareNumber = bareNumber;
  const prevNumberInvalidAt = numberInvalidAt;
  rawInput = input;
  targetNormalizedUnit = CODE_TO_UNIT[normCode];
  bareNumber = 0;
  try {
    return parseTokens(
      requestedType,
      onlyTypeCode ? (onlyTypeCode === 1 ? 'height' : 'weight') : undefined,
      CODE_TO_UNIT[defaultUnitCode]
    );
  } finally {
    closeTokens();
    rawInput = prevRawInput;
    targetNormalizedUnit = prevNormalizedUnit;
    bareNumber = prevBareNumber;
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
  const k0 = kindAt(0);
  const v0 = tokVal[tokBase];
  const isWords = k0 === T_NUM_WORD && v0 > 2 && v0 < 9;
  if ((isWords || k0 === T_INT) && kindAt(1) === 45 && adj(1)) {
    const k2 = kindAt(2);
    if (
      k2 &&
      adj(2) &&
      !kindAt(3) &&
      (isWords ? k2 === T_NUM_WORD : k2 === T_INT || k2 === T_DEC)
    ) {
      const v2 = tokVal[tokBase + 2];
      return requestedType !== 'height' || v2 >= 12
        ? null
        : result(
            [
              { value: v0, unit: 'ft' },
              { value: v2, unit: 'in' },
            ],
            rawInput,
            targetNormalizedUnit
          );
    }
  }

  const first = expression(0, Infinity, 0);
  if (first) {
    let chosen = first;
    const sepKind = kindAt(first.end);
    if (sepKind) {
      if (!onlyType) return null;
      const bracket = closeOf(sepKind);
      if (!bracket && sepKind !== 44 && sepKind !== 59 && sepKind !== 47 && sepKind !== T_AND) {
        return null;
      }
      const second = expression(first.end + (bracket ? 0 : 1), Infinity, bracket);
      if (!second || kindAt(second.end) || second.parsed.type === first.parsed.type) return null;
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
  const k0 = kindAt(start);
  if (isDigitKind(k0)) {
    const v0 = tokVal[tokBase + start];
    const nextIndex = start + 1;
    if (nextIndex >= limit) return setNumber(v0, nextIndex, limit);
    const k1 = kindAt(nextIndex);
    let k2: number;
    if (
      !isNumericKind(k1) &&
      !(
        k1 === 45 &&
        adj(nextIndex) &&
        adj(nextIndex + 1) &&
        (k2 = tokKind[tokBase + nextIndex + 1]) >= T_NUM_WORD &&
        k2 <= T_POINT
      )
    ) {
      return setNumber(v0, nextIndex, limit);
    }
  } else if (!isNumericKind(k0)) {
    return setNumber(null, start, start);
  }

  let end = start + 1;
  let lastNonDashKind = k0;
  let nk: number;
  while (end < limit) {
    const k = kindAt(end);
    if (isNumericKind(k)) {
      lastNonDashKind = k;
      end++;
    } else if (
      k === 45 &&
      adj(end) &&
      adj(end + 1) &&
      ((isNumericKind((nk = tokKind[tokBase + end + 1])) &&
        (!isDigitKind(lastNonDashKind) || !isDigitKind(nk))) ||
        (nk === 46 && !isDigitKind(lastNonDashKind)))
    ) {
      end++;
    } else break;
  }

  const value = readNumberSpan(start, end);
  if (value !== null) return setNumber(value, end, limit);
  let invalidAt = spanInvalidAt;
  // Stryker disable next-line ConditionalExpression,EqualityOperator: callers treat any limit <= start as an empty slice, so stepping below start on a preceding T_AND cannot change the result.
  while (invalidAt > start && tokKind[tokBase + invalidAt - 1] === T_AND) invalidAt--;
  return setNumber(null, end, invalidAt);
}

function readUnit(start: number, prefix: boolean): UnitCode {
  let at = start;
  const close = closeOf(kindAt(at));
  if (close) at++;
  const unitSlot = tokBase + at;
  const k = kindAt(at);
  let unitId: ValidUnitCode;
  if (!prefix && k === 35 && adj(at)) {
    unitId = U_LB;
  } else if (k === T_UNIT) {
    unitId = tokVal[unitSlot] as ValidUnitCode;
  } else return 0;
  at++;
  if (close && kindAt(at++) !== close) return 0;
  const nextK = kindAt(at);
  const assignment = nextK === 58 || nextK === 61;
  if (prefix && assignment) at++;
  if (prefix && !close && !assignment && tokMeta[unitSlot] & TF_NEEDS_LABEL) return 0;
  unitEndPos = at;
  return unitId;
}

function prefixPart(start: number, split: number, unit: Unit): Part | null {
  const left = readNumber(start, split);
  return left === null ? null : { value: left, unit, end: numberEnd };
}

function readPart(start: number, limit: number, bareUnit?: Unit): Part | null {
  const k0 = kindAt(start);
  // Stryker disable next-line ConditionalExpression: readUnit(start, true) returns 0 when k0 is neither T_UNIT nor an opening bracket.
  const prefixId = k0 === T_UNIT || closeOf(k0) ? readUnit(start, true) : 0;
  if (prefixId) {
    const prefixEnd = unitEndPos;
    const prefixUnit = CODE_TO_UNIT[prefixId];
    const value = readNumber(prefixEnd, limit);
    if (value !== null) {
      const end = numberEnd;
      const followingId = readUnit(end, false);
      if (
        followingId &&
        // Stryker disable next-line ConditionalExpression: limit is Infinity, a matched closing bracket, or readNumber's invalidAt (where any prefix unit yields split === start and value === null), so any matched following unit ends at or before limit.
        unitEndPos <= limit
      ) {
        for (let split = prefixEnd; split !== end; split++) {
          if (kindAt(split) === T_AND) return prefixPart(prefixEnd, split, prefixUnit);
        }
      }
      return { value, unit: prefixUnit, end };
    }
    const left = prefixPart(prefixEnd, numberInvalidAt, prefixUnit);
    numberInvalidAt = limit;
    return left;
  }
  const value = readNumber(start, limit);
  if (value === null) return null;
  const end = numberEnd;
  if (start === 0 && !kindAt(end)) {
    bareNumber = value;
  }
  let at = end;
  if (
    kindAt(at) === 45 &&
    adj(at) &&
    adj(at + 1) &&
    kindAt(at + 1) === T_UNIT &&
    !(tokMeta[tokBase + at + 1] & TF_MARK)
  ) {
    at++;
  }
  // Stryker disable next-line ConditionalExpression,EqualityOperator: at >= limit only lands on EOF, a closing bracket, or a numeric split token, where readUnit returns 0.
  const suffixId = at < limit ? readUnit(at, false) : 0;
  if (suffixId) return { value, unit: CODE_TO_UNIT[suffixId], end: unitEndPos, suffix: true };
  return bareUnit && value > 0 ? { value, unit: bareUnit, end } : null;
}

function expression(start: number, limit: number, close: number): Expression | null {
  if (close) {
    const openKind = kindAt(start);
    let depth = 1;
    for (let at = start + 1; ; at++) {
      const current = kindAt(at);
      if (!current) break;
      if (current === close) {
        if (--depth === 0) {
          const inner = expression(start + 1, at, 0);
          if (inner && inner.end === at) {
            let end = at + 1;
            const innerLastKind = tokKind[tokBase + at - 1];
            const innerLastDot = (tokMeta[tokBase + at - 1] & TF_DOT) !== 0;
            const tall = kindAt(end) === T_TALL;
            if (tall) {
              if (
                inner.parsed.type !== 'height' ||
                innerLastKind === 46 ||
                innerLastKind === T_TALL
              )
                return null;
              end++;
            }
            if (
              kindAt(end) === 46 &&
              (tall || !innerLastDot) &&
              !(tokMeta[tokBase + end - 1] & TF_DOT)
            )
              end++;
            return { ...inner, end };
          }
          break;
        }
      }
      if (current === openKind) depth++;
    }
  }
  let at = start;
  let namedType: MeasurementType | undefined;
  const k0 = kindAt(at);
  if (k0 === T_IM) at++;
  else if (k0 === T_I) {
    const k1 = kindAt(at + 1);
    if (k1 === T_AM || k1 === T_WEIGH) {
      if (k1 === T_WEIGH) namedType = 'weight';
      at += 2;
    }
  } else if (k0 === T_WEIGH) {
    if (isBareIn(at + 1)) at += 2;
    else if (kindAt(at + 1) === 45 && isBareIn(at + 2)) at += 3;
    else return null;
    if (kindAt(at++) !== 58) return null;
    namedType = 'weight';
  } else {
    if (k0 === T_MY) at++;
    const nk = kindAt(at);
    if (nk === T_HEIGHT || nk === T_WEIGHT) {
      namedType = nk === T_HEIGHT ? 'height' : 'weight';
      at++;
      const sep = kindAt(at);
      if (sep === T_IS || sep === 58 || sep === 61) at++;
    } else if (at !== start) return null;
  }
  if (kindAt(at) === T_QUAL) at++;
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
  if (
    nextUnit &&
    // Stryker disable next-line ConditionalExpression,EqualityOperator: readPart(limit, limit) returns null immediately on closing brackets; avoids entering the compound branch.
    end < limit &&
    kindAt(end)
  ) {
    let jStart = end;
    let jClose = 0;
    let jBare = true;
    const jk = kindAt(end);
    if (jk === 44) {
      jStart = end + (kindAt(end + 1) === T_UMINUS ? 2 : 1);
      jBare = false;
    } else if (jk === T_AND) {
      jStart = end + 1;
    } else if ((jClose = closeOf(jk))) {
      jStart = end + 1;
      jBare = false;
    } else if (jk === 45 || jk === T_UMINUS || jk === T_UDASH) {
      if (!first.suffix || (jk === 45 && !adj(end))) return null;
      jStart = end + 1;
    }
    const bare = jBare ? nextUnit : undefined;
    let next = readPart(jStart, limit, bare);
    if (!next && jClose) {
      next = readPart(first.end, limit);
      jClose = 0;
    }
    if (!next && bare && numberInvalidAt < limit) {
      next = readPart(jStart, numberInvalidAt, bare);
    }
    if (
      next &&
      // Stryker disable next-line ConditionalExpression: readPart never crosses EOF or a matched closing bracket, so next.end <= limit.
      next.end <= limit &&
      next.unit === nextUnit &&
      Number.isInteger(first.value) &&
      next.value < (first.unit === 'ft' ? 12 : 100) &&
      (!jClose || kindAt(next.end) === jClose)
    ) {
      parts.push({ value: next.value, unit: next.unit });
      end = next.end + +!!jClose;
    }
  }
  const type = UNIT_TYPES[first.unit];
  if (namedType && namedType !== type) return null;
  if (kindAt(end) === T_TALL) {
    if (type !== 'height') return null;
    end++;
  }
  if (kindAt(end) === 46 && !(tokMeta[tokBase + end - 1] & TF_DOT)) end++;
  const parsed = result(
    parts,
    rawInput,
    targetNormalizedUnit && UNIT_TYPES[targetNormalizedUnit] !== type
      ? undefined
      : targetNormalizedUnit
  );
  return parsed ? { parsed, end } : null;
}
