import { consumeFirstAndMark, readNumberSpan, spanFirstAndVal } from './numberSpan';
import {
  advance,
  asciiLetter,
  asciiSpace,
  closeTokens,
  curKind,
  digit,
  dropMark,
  ensureTrie,
  FUZZY_BUCKETS,
  isAlpha,
  isUnicodeFraction,
  k0,
  m0,
  m1,
  matchFuzzySpan,
  normAscii,
  openTokens,
  peekKind,
  prevKind,
  prevMeta,
  restoreMark,
  saveMark,
  skipSpaces,
  T_AM,
  T_AND,
  T_DEC,
  T_HEIGHT,
  T_I,
  T_IM,
  T_INT,
  T_IS,
  T_MULT,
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
  trieFlags,
  trieKind,
  trieVal,
  tv,
  U_IN,
  U_LB,
  walkTrie,
  WF_FUZZY_ONLY,
  WF_FUZZY_OPEN,
  WF_OPENING,
} from './tokenize';
import { CODE_TO_UNIT, TYPE_CODES, UNIT_CODES, UNIT_TYPES, type ValidUnitCode } from './units';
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

let scanPos = 0;
const fastVals = new Float64Array(4);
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

function convertSafe(v: number, from: ValidUnitCode, to: ValidUnitCode): number {
  const res = convertFast(v, from, to);
  const other = from === 4 ? to : to === 4 ? from : 3;
  if (Number.isFinite(res) || other > 2) return res;
  const factor = other === 1 ? 0.3048 : 0.0254;
  return from === 4 ? v / factor : v * factor;
}

function computeFastValue(kind: number, outCode: ValidUnitCode): void {
  const v1 = fastVals[0];
  fastVals[2] =
    kind === 1
      ? convertFast(v1, fastU1, outCode)
      : convertFast(v1, fastU1, outCode) + convertFast(fastVals[1], fastU2, outCode);
}

function buildParsed(kind: number, raw: string, outCode: ValidUnitCode): ParsedValue {
  const u1 = CODE_TO_UNIT[fastU1];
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

function fastParsed(kind: number, raw: string, normCode: UnitCode): ParsedValue {
  const outCode: ValidUnitCode = normCode || (kind === 1 ? fastU1 : fastU2);
  computeFastValue(kind, outCode);
  return buildParsed(kind, raw, outCode);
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
    // Stryker disable next-line ConditionalExpression,EqualityOperator: prevents out-of-bounds charCodeAt(len) deopts; normAscii(NaN) !== 58 && !== 61.
    const next = nextPos < len ? normAscii(input.charCodeAt(nextPos)) : 0;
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
  if (first === 46 || first === 44)
    // Stryker disable next-line ConditionalExpression,EqualityOperator,ArithmeticOperator: prevents out-of-bounds charCodeAt(len) deopts; digit(normAscii(NaN)) is false.
    return start + 1 < len && digit(normAscii(input.charCodeAt(start + 1)));
  if (first === 95 || !asciiLetter(first)) return false;
  let end = start;
  // Stryker disable next-line MethodExpression: caps scan at 14 chars for long words; end - start > 13 returns false either way.
  const maxEnd = Math.min(len, start + 14);
  while (end < maxEnd && asciiLetter(input.charCodeAt(end))) end++;
  if (end - start > 13) return false;
  const after = end < len ? input.charCodeAt(end) : 0;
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

let bareVal = 0;
let partSuffix!: boolean;
let expOut: ValidUnitCode = 1;

const isNumericKind = (k: number): boolean => k > 0 && k <= T_POINT;
const closeOf = (k: number): number => (k === 40 ? 41 : k === 91 ? 93 : 0);

const isBareIn = (): boolean =>
  tv[0] === U_IN && (m0 & (TF_NEEDS_LABEL | TF_MARK)) === TF_NEEDS_LABEL;

function writeExp(
  v1: number,
  u1: ValidUnitCode,
  v2: number,
  u2: UnitCode,
  normCode: UnitCode
): 0 | 1 | 2 {
  const type: MeasurementTypeCode = u1 <= 4 ? 1 : 2;
  const outCode: ValidUnitCode = normCode && (normCode <= 4 ? 1 : 2) === type ? normCode : u2 || u1;
  const val = convertSafe(v1, u1, outCode) + (u2 ? convertSafe(v2, u2, outCode) : 0);
  if (!(val > 0 && Number.isFinite(val))) return 0;
  fastVals[0] = v1;
  fastU1 = u1;
  fastVals[1] = v2;
  if (u2) fastU2 = u2;
  fastVals[2] = val;
  expOut = outCode;
  return u2 ? 2 : 1;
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
let optFuzzy: boolean | undefined;
let optTypeFlags = 0;
let optDefaultUnitCode: UnitCode = 0;
let optNormCode: UnitCode = 0;

function readOptions(options: ParseOptions | null | undefined): void {
  if (options === undefined) {
    optMaxLength = 1000;
    optFuzzy = undefined;
    optTypeFlags = 0;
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
  optFuzzy = fuzzy;
  optTypeFlags = (onlyType ? TYPE_CODES[onlyType] : 0) | (requestedType === 'height' ? 4 : 0);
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

function parseSlowCore(
  input: string,
  fuzzy: boolean | undefined,
  typeFlags: number,
  defaultUnitCode: UnitCode,
  normCode: UnitCode
): 0 | 1 | 2 {
  const start = skipSpaces(input, 0);
  if (!canStart(input, start, fuzzy)) return 0;

  openTokens(input, fuzzy, start);
  const prevBare = bareVal;
  bareVal = 0;
  try {
    return parseTokens(typeFlags, defaultUnitCode, normCode);
  } finally {
    closeTokens();
    consumeFirstAndMark();
    bareVal = prevBare;
  }
}

function parseSlow(
  input: string,
  fuzzy: boolean | undefined,
  typeFlags: number,
  defaultUnitCode: UnitCode,
  normCode: UnitCode
): ParsedValue | null {
  const slow = parseSlowCore(input, fuzzy, typeFlags, defaultUnitCode, normCode);
  return slow ? buildParsed(slow, input, expOut) : null;
}

function parseOne(
  input: string,
  maxLength: number,
  fuzzy: boolean | undefined,
  typeFlags: number,
  defaultUnitCode: UnitCode,
  normCode: UnitCode
): ParsedValue | null {
  if (input.length > maxLength) return null;
  const kind = scanAsciiFast(input, (typeFlags & 3) as MeasurementTypeCode, defaultUnitCode);
  if (kind > 0) return fastParsed(kind, input, normCode);
  return kind === 0 ? null : parseSlow(input, fuzzy, typeFlags, defaultUnitCode, normCode);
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
  if (options === undefined) return parseOne(input, 1000, undefined, 0, 0, 0);
  readOptions(options);
  return parseOne(input, optMaxLength, optFuzzy, optTypeFlags, optDefaultUnitCode, optNormCode);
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
  const fuzzy = optFuzzy;
  const typeFlags = optTypeFlags;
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
    parseOne(input, maxLength, fuzzy, typeFlags, defaultUnitCode, normCode);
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
  const fuzzy = optFuzzy;
  const typeFlags = optTypeFlags;
  const defaultUnitCode = optDefaultUnitCode;
  const normCode = optNormCode;
  const len = inputs.length;
  // Stryker disable next-line ArrayDeclaration: pre-allocates the output array to inputs.length to avoid resizing; new Array() grows to the same elements.
  const out = new Array<ParsedValue | null>(len);
  for (let i = 0; i < len; i++) {
    const raw = inputs[i];
    out[i] =
      typeof raw === 'string'
        ? parseOne(raw, maxLength, fuzzy, typeFlags, defaultUnitCode, normCode)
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
  const fuzzy = optFuzzy;
  const typeFlags = optTypeFlags;
  const onlyTypeCode = (typeFlags & 3) as MeasurementTypeCode;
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
      if (kind < 0 && parseSlowCore(raw, fuzzy, typeFlags, defaultUnitCode, normCode)) {
        values[i] = fastVals[2];
        units[i] = expOut;
        types[i] = expOut <= 4 ? 1 : 2;
        continue;
      }
    }
    values[i] = NaN;
  }
  return { values, units, types };
}

function parseTokens(typeFlags: number, defaultUnitCode: UnitCode, normCode: UnitCode): 0 | 1 | 2 {
  const onlyTypeCode = (typeFlags & 3) as MeasurementTypeCode;
  const k = curKind();
  const v = tv[0];
  const isWords = k === T_NUM_WORD && v > 2 && v < 9;
  if ((isWords || k === T_INT) && peekKind() === 45 && (m1 & TF_ADJ) !== 0) {
    const mark = saveMark();
    advance();
    const k2 = advance();
    if (
      (m0 & TF_ADJ) !== 0 &&
      (isWords ? k2 === T_NUM_WORD : k2 === T_INT || k2 === T_DEC) &&
      !peekKind()
    ) {
      const v2 = tv[0];
      dropMark(mark);
      return !(typeFlags & 4) || v2 >= 12 ? 0 : writeExp(v, 1, v2, 2, normCode);
    }
    restoreMark(mark);
  }

  const fKind = expression(0, normCode);
  if (fKind) {
    const fU1 = fastU1;
    const fType: MeasurementTypeCode = fU1 <= 4 ? 1 : 2;
    if (k0) {
      if (!onlyTypeCode) return 0;
      const bracket = closeOf(k0);
      if (!bracket && k0 !== 44 && k0 !== 59 && k0 !== 47 && k0 !== T_AND) {
        return 0;
      }
      const fV1 = fastVals[0];
      const fV2 = fastVals[1];
      const fU2 = fastU2;
      const fVal = fastVals[2];
      const fOut = expOut;
      if (!bracket) advance();
      const sKind = expression(bracket, normCode);
      if (!sKind || k0) return 0;
      const sType: MeasurementTypeCode = fastU1 <= 4 ? 1 : 2;
      if (sType === fType) return 0;
      if (sType === onlyTypeCode) return sKind;
      fastVals[0] = fV1;
      fastU1 = fU1;
      fastVals[1] = fV2;
      fastU2 = fU2;
      fastVals[2] = fVal;
      expOut = fOut;
      return fKind;
    }
    return onlyTypeCode && fType !== onlyTypeCode ? 0 : fKind;
  }

  return defaultUnitCode ? writeExp(bareVal, defaultUnitCode, 0, 0, normCode) : 0;
}

function readNumber(trackFirstAnd: boolean): number | null {
  const k = k0;
  if (k > 0 && k <= T_MULT) {
    const val = tv[0];
    const nk = peekKind();
    if (!isNumericKind(nk)) {
      if (nk !== 45 || !(m1 & TF_ADJ)) {
        advance();
        return val;
      }
      if (k <= T_TDOT_NUM) {
        const mark = saveMark();
        advance();
        const k2 = peekKind();
        if (!(m1 & TF_ADJ) || k2 < T_NUM_WORD || k2 > T_POINT) {
          dropMark(mark);
          return val;
        }
        restoreMark(mark);
      }
    }
  } else if (!isNumericKind(k)) {
    return null;
  }
  return readNumberSpan(trackFirstAnd);
}

function readUnit(prefix: boolean): UnitCode {
  const close = closeOf(k0);
  if (close) {
    const nk = peekKind();
    if (nk !== T_UNIT && (prefix || nk !== 35 || !(m1 & TF_ADJ))) return 0;
    const mark = saveMark();
    advance();
    const unitId: ValidUnitCode = k0 === 35 ? U_LB : (tv[0] as ValidUnitCode);
    advance();
    if (k0 !== close) {
      restoreMark(mark);
      return 0;
    }
    advance();
    if (prefix && (k0 === 58 || k0 === 61)) advance();
    dropMark(mark);
    return unitId;
  }
  if (!prefix && k0 === 35 && (m0 & TF_ADJ) !== 0) {
    advance();
    return U_LB;
  }
  if (k0 !== T_UNIT) return 0;
  const unitId = tv[0] as ValidUnitCode;
  if (prefix) {
    const ak = peekKind();
    if (ak === 58 || ak === 61) advance();
    else if (m0 & TF_NEEDS_LABEL) return 0;
  }
  advance();
  return unitId;
}

function readPart(bareUnit: UnitCode, allowBare = false): UnitCode {
  // Stryker disable next-line BlockStatement: fast-path shortcut equivalent to falling through to readNumber + readUnit.
  if (k0 > 0 && k0 <= T_MULT && peekKind() === T_UNIT) {
    const val = tv[0];
    const unitId = tv[1] as ValidUnitCode;
    advance();
    advance();
    fastVals[3] = val;
    partSuffix = true;
    return unitId;
  }
  // Stryker disable next-line ConditionalExpression: readUnit(true) returns 0 when k0 is neither T_UNIT nor an opening bracket.
  const prefixId = k0 === T_UNIT || closeOf(k0) ? readUnit(true) : 0;
  if (prefixId) {
    let value = readNumber(true);
    if (value === null) return 0;
    const splitMark = consumeFirstAndMark();
    if (splitMark >= 0) {
      const splitVal = spanFirstAndVal;
      if (readUnit(false)) {
        restoreMark(splitMark);
        value = splitVal;
      } else {
        dropMark(splitMark);
      }
    }
    fastVals[3] = value;
    partSuffix = false;
    return prefixId;
  }
  const value = readNumber(false);
  if (value === null) return 0;
  if (allowBare && !k0) bareVal = value;
  if (
    k0 === 45 &&
    (m0 & TF_ADJ) !== 0 &&
    peekKind() === T_UNIT &&
    (m1 & (TF_ADJ | TF_MARK)) === TF_ADJ
  ) {
    advance();
  }
  const suffixId = readUnit(false);
  if (suffixId) {
    fastVals[3] = value;
    partSuffix = true;
    return suffixId;
  }
  if (bareUnit && value > 0) {
    fastVals[3] = value;
    return bareUnit;
  }
  return 0;
}

function expression(close: number, normCode: UnitCode): 0 | 1 | 2 {
  if (close) {
    peekKind();
    const mark = saveMark();
    advance();
    const inner = expression(0, normCode);
    if (inner && k0 === close) {
      const iV0 = fastVals[0];
      const iV1 = fastVals[1];
      const iV2 = fastVals[2];
      const iU1 = fastU1;
      const iU2 = fastU2;
      const iOut = expOut;
      const innerLastKind = prevKind;
      const innerLastDot = (prevMeta & TF_DOT) !== 0;
      advance();
      const tall = k0 === T_TALL;
      if (tall) {
        if (iU1 > 4 || innerLastKind === 46 || innerLastKind === T_TALL) {
          dropMark(mark);
          return 0;
        }
        advance();
      }
      if (k0 === 46 && (tall || !innerLastDot) && !(prevMeta & TF_DOT)) advance();
      dropMark(mark);
      fastVals[0] = iV0;
      fastVals[1] = iV1;
      fastVals[2] = iV2;
      fastU1 = iU1;
      fastU2 = iU2;
      expOut = iOut;
      return inner;
    }
    restoreMark(mark);
  }

  let namedType: MeasurementTypeCode = 0;
  let allowBare = true;
  if (k0 >= T_I) {
    allowBare = false;
    if (k0 === T_IM) {
      advance();
    } else if (k0 === T_I) {
      const nk = peekKind();
      if (nk !== T_AM && nk !== T_WEIGH) return 0;
      if (nk === T_WEIGH) namedType = 2;
      advance();
      advance();
    } else if (k0 === T_WEIGH) {
      if (advance() === 45) advance();
      if (!isBareIn() || advance() !== 58) return 0;
      advance();
      namedType = 2;
    } else {
      const hadMy = k0 === T_MY;
      const hk = hadMy ? advance() : k0;
      if (hk === T_HEIGHT || hk === T_WEIGHT) {
        namedType = hk === T_HEIGHT ? 1 : 2;
        const sep = advance();
        if (sep === T_IS || sep === 58 || sep === 61) advance();
      } else if (hadMy) return 0;
    }
    if (k0 === T_QUAL) advance();
  }

  const firstUnit = readPart(0, allowBare);
  if (!firstUnit) return 0;
  const firstVal = fastVals[3];
  const firstSuffix = partSuffix;
  let secondVal = 0;
  let secondUnit: UnitCode = 0;

  const nextUnit: ValidUnitCode | 0 = firstUnit === 1 ? 2 : firstUnit === 4 ? 3 : 0;
  let jClose = closeOf(k0);
  if (
    nextUnit &&
    k0 &&
    (jClose || k0 <= T_POINT || (k0 >= T_UNIT && k0 <= T_UDASH) || k0 === 44 || k0 === 45)
  ) {
    const jk = k0;
    if (jClose) peekKind();
    let joinMark = jClose || jk === 44 || jk === T_AND ? saveMark() : -1;
    let jBare = true;
    if (jk === 44) {
      if (advance() === T_UMINUS) advance();
      jBare = false;
    } else if (jk === T_AND || jClose) {
      advance();
      if (jClose) jBare = false;
    } else if (jk === 45 || jk === T_UMINUS || jk === T_UDASH) {
      if (!firstSuffix || (jk === 45 && !(m0 & TF_ADJ))) return 0;
      advance();
    }
    let nextU = readPart(jBare ? nextUnit : 0);
    if (!nextU && jClose) {
      restoreMark(joinMark);
      joinMark = saveMark();
      nextU = readPart(0);
      jClose = 0;
    }
    const nextVal = fastVals[3];
    if (
      nextU === nextUnit &&
      Number.isInteger(firstVal) &&
      nextVal < (firstUnit === 1 ? 12 : 100) &&
      (!jClose || k0 === jClose)
    ) {
      if (jClose) advance();
      secondVal = nextVal;
      secondUnit = nextUnit;
      if (joinMark >= 0) dropMark(joinMark);
    } else if (joinMark >= 0) {
      restoreMark(joinMark);
    } else {
      return 0;
    }
  }

  const type: MeasurementTypeCode = firstUnit <= 4 ? 1 : 2;
  if (namedType && namedType !== type) return 0;
  if (k0 === T_TALL) {
    if (type !== 1) return 0;
    advance();
  }
  if (k0 === 46 && !(prevMeta & TF_DOT)) advance();
  return writeExp(firstVal, firstUnit, secondVal, secondUnit, normCode);
}
