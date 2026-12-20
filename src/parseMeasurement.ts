import { readNumberSpan, spanInvalidAt } from './numberSpan';
import {
  asciiLetter,
  asciiSpace,
  closeTokens,
  digit,
  ensureTrie,
  FUZZY_BUCKETS,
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
  trieNext,
  trieVal,
  U_IN,
  U_LB,
  UNITS,
  walkTrie,
  WF_FUZZY_ONLY,
  WF_FUZZY_OPEN,
  WF_OPENING,
} from './tokenize';
import { NEXT_PART, UNIT_TYPES, unitConversions } from './units';
import { ParseOptions, ParsedValue, Match, MeasurementType, Unit } from './types';

type QualifiedMatch = Match & { unit: NonNullable<Match['unit']> };
type Part = QualifiedMatch & { end: number; suffix?: boolean };
type Expression = { parsed: ParsedValue; end: number };

let scanPos = 0;

function skipAsciiSpaces(input: string, i: number, len: number): number {
  // Stryker disable next-line ConditionalExpression,EqualityOperator: prevents out-of-bounds charCodeAt(len) deopts; asciiSpace(NaN) breaks immediately.
  while (i < len) {
    if (!asciiSpace(input.charCodeAt(i))) break;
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
    if (digit(code)) {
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
    if (next < len && input.charCodeAt(next) === 39) {
      if (hadSpace) return undefined;
      scanPos = start + 2;
      return 'in';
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
  ensureTrie();
  let end = start;
  let node = 0;
  // Stryker disable next-line ConditionalExpression,EqualityOperator: prevents out-of-bounds charCodeAt(len) deopts; NaN fails the letter check.
  while (end < len) {
    const lo = (input.charCodeAt(end) | 32) - 97;
    // Stryker disable next-line EqualityOperator: '> 24' drops only 'z'/'Z'; no unit alias contains 'z', and stopping before 'z' still leaves a non-space, non-digit character so parseAsciiFast falls back.
    if (lo < 0 || lo > 25) break;
    if (!(node = trieNext[node * 26 + lo])) return undefined;
    end++;
  }
  scanPos = end;
  return trieKind[node] === T_UNIT && !(trieFlags[node] & WF_FUZZY_ONLY)
    ? UNITS[trieVal[node]]
    : undefined;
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
  const u1WasWord = input.charCodeAt(u1Start) > 39;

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
    (digit(after) || matchFuzzySpan(input, start, end) >= 0)
  );
}

let rawInput: string;
let targetNormalizedUnit: Unit | undefined;
let targetUnitType: MeasurementType | undefined;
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

function total(parts: QualifiedMatch[], targetUnit: Unit): number {
  let sum = 0;
  for (const { value, unit } of parts) {
    sum += unit === targetUnit ? value : unitConversions[unit][targetUnit]!(value);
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

function unitOption(value: unknown, name: 'defaultUnit' | 'normalizedUnit'): Unit | undefined {
  if (value === undefined || (name === 'normalizedUnit' && (value === null || value === '')))
    return undefined;
  if (typeof value !== 'string' || !(UNIT_TYPES as Partial<typeof UNIT_TYPES>)[value as Unit]) {
    throw new TypeError(`${name} must be ft, in, cm, m, lb or kg`);
  }
  return value as Unit;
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
  let maxLength = 1000;
  let requestedType: MeasurementType | undefined;
  let normalizedUnit: Unit | undefined;
  let defaultUnit: Unit | undefined;
  let fuzzy: boolean | undefined;
  let unitType: MeasurementType | undefined;
  let onlyType: MeasurementType | undefined;
  if (options !== undefined) {
    if (!options || typeof options !== 'object' || Array.isArray(options)) {
      throw new TypeError('options must be an object');
    }
    const rawMaxLength = options.maxLength;
    if (rawMaxLength !== undefined) {
      if (typeof rawMaxLength !== 'number' || !(rawMaxLength >= 1)) {
        throw new Error('maxLength must be a number of at least 1');
      }
      maxLength = rawMaxLength;
    }
    const rawType: unknown = options.type ?? undefined;
    if (rawType === 'height' || rawType === 'weight') {
      requestedType = rawType;
    } else if (rawType !== undefined && rawType !== '') {
      throw new TypeError('type must be height or weight');
    }
    normalizedUnit = unitOption(options.normalizedUnit, 'normalizedUnit');
    defaultUnit = unitOption(options.defaultUnit, 'defaultUnit');
    fuzzy = options.fuzzy;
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
    unitType = normalizedUnit && UNIT_TYPES[normalizedUnit];
    if (requestedType && unitType && requestedType !== unitType) {
      throw new Error(`normalizedUnit ${normalizedUnit!} is not a ${requestedType} unit`);
    }
    onlyType = requestedType || unitType;
    if (defaultUnit && onlyType && UNIT_TYPES[defaultUnit] !== onlyType) {
      throw new Error('defaultUnit must match the requested measurement type');
    }
  }
  if (input.length > maxLength) return null;

  const fast = parseAsciiFast(input, onlyType, defaultUnit, normalizedUnit);
  if (fast !== undefined) return fast;

  const start = skipSpaces(input, 0);
  if (!canStart(input, start, fuzzy)) return null;

  openTokens(input, fuzzy, start);
  const prevRawInput = rawInput;
  const prevNormalizedUnit = targetNormalizedUnit;
  const prevUnitType = targetUnitType;
  const prevBareNumber = bareNumber;
  const prevNumberInvalidAt = numberInvalidAt;
  rawInput = input;
  targetNormalizedUnit = normalizedUnit;
  targetUnitType = unitType;
  bareNumber = 0;
  try {
    return parseTokens(requestedType, onlyType, defaultUnit);
  } finally {
    closeTokens();
    rawInput = prevRawInput;
    targetNormalizedUnit = prevNormalizedUnit;
    targetUnitType = prevUnitType;
    bareNumber = prevBareNumber;
    numberInvalidAt = prevNumberInvalidAt;
  }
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

function readUnit(start: number, prefix: boolean): number {
  let at = start;
  const close = closeOf(kindAt(at));
  if (close) at++;
  const unitSlot = tokBase + at;
  const k = kindAt(at);
  let unitId: number;
  if (!prefix && k === 35 && adj(at)) {
    unitId = U_LB;
  } else if (k === T_UNIT) {
    unitId = tokVal[unitSlot];
  } else return -1;
  at++;
  if (close && kindAt(at++) !== close) return -1;
  const nextK = kindAt(at);
  const assignment = nextK === 58 || nextK === 61;
  if (prefix && assignment) at++;
  if (prefix && !close && !assignment && tokMeta[unitSlot] & TF_NEEDS_LABEL) return -1;
  unitEndPos = at;
  return unitId;
}

function prefixPart(start: number, split: number, unit: Unit): Part | null {
  const left = readNumber(start, split);
  return left === null ? null : { value: left, unit, end: numberEnd };
}

function readPart(start: number, limit: number, bareUnit?: Unit): Part | null {
  const k0 = kindAt(start);
  // Stryker disable next-line ConditionalExpression: readUnit(start, true) returns -1 when k0 is neither T_UNIT nor an opening bracket.
  const prefixId = k0 === T_UNIT || closeOf(k0) ? readUnit(start, true) : -1;
  if (prefixId >= 0) {
    const prefixEnd = unitEndPos;
    const prefixUnit = UNITS[prefixId];
    const value = readNumber(prefixEnd, limit);
    if (value !== null) {
      const end = numberEnd;
      const followingId = readUnit(end, false);
      if (
        followingId >= 0 &&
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
  // Stryker disable next-line ConditionalExpression,EqualityOperator: at >= limit only lands on EOF, a closing bracket, or a numeric split token, where readUnit returns -1.
  const suffixId = at < limit ? readUnit(at, false) : -1;
  if (suffixId >= 0) return { value, unit: UNITS[suffixId], end: unitEndPos, suffix: true };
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
    targetUnitType && targetUnitType !== type ? undefined : targetNormalizedUnit
  );
  return parsed ? { parsed, end } : null;
}
