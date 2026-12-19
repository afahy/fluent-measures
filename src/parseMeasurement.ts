import { matchUnit } from './matchUnit';
import { tokenize } from './tokenize';
import { MULTIPLIERS, NUMBER_WORDS, readNumberTokens, type NumberReading } from './wordsToNumber';
import { LABEL_ALIASES, NEXT_PART, UNIT_ALIASES, UNIT_TYPES, unitConversions } from './units';
import { ParseOptions, ParsedValue, Match, MeasurementType, Unit } from './types';

type QualifiedMatch = Match & { unit: NonNullable<Match['unit']> };
type NumberRead = { value: number | null; end: number; invalidAt: number };
type Part = QualifiedMatch & { end: number; suffix?: boolean };
const closeOf = (word: string | undefined): string | undefined =>
  word === '(' ? ')' : word === '[' ? ']' : undefined;
const NUMBER_CONNECTORS = new Set(['and', 'a', 'an', 'half', 'point']);
const QUALIFIERS = new Set(['about', 'around', 'roughly', 'approximately', 'approx.']);
const PAIR_SEPARATORS = new Set([',', ';', '/', 'and', '(', '[']);
const RETIRED_OPTIONS = [
  ['allowUnqualified', 'defaultUnit'],
  ['inferUnit', 'defaultUnit'],
  ['fuzziness', 'fuzzy: true or remove it'],
] as const;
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

function numberValue(words: string[]): NumberReading {
  const length = words.length;
  let offset = 0;
  if (words[0] === 'a' || words[0] === 'an') {
    if (!NUMBER_WORDS.has(words[1]) && !MULTIPLIERS.has(words[1]))
      // Stryker disable next-line ObjectLiteral: {} yields undefined, which cannot pass compound bounds or produce a positive total (329deb9 mutant 99).
      return { value: null, invalidAt: 0 };
    words = words.slice(1);
    offset = 1;
  }
  const fail = (invalidAt: number): NumberReading => ({
    value: null,
    invalidAt: invalidAt + offset,
  });
  const half = words.indexOf('half');
  const whole = readNumberTokens(half < 0 ? words : words.slice(0, Math.max(0, half - 2)));
  if (!words.length || words[0] === 'and') return fail(0);
  if (whole.value === null) return fail(whole.invalidAt);
  if (words[words.length - 1] === 'and') return fail(words.length - 1);
  // Stryker disable next-line ArithmeticOperator: either adjacent-and member maps back to the same conjunction-run boundary in readNumber (329deb9 mutant 134).
  const repeatedAnd = words.findIndex((word, i) => word === 'and' && words[i - 1] === 'and');
  if (repeatedAnd >= 0) return fail(repeatedAnd);
  if (half < 0) return { value: whole.value, invalidAt: length };
  if (words[half - 1] !== 'a' || words[half - 2] !== 'and' || !Number.isInteger(whole.value))
    return fail(0);
  let value = whole.value + 0.5;
  let previous = whole.value;
  for (let at = half + 1; at < words.length; at++) {
    const multiplier = MULTIPLIERS.get(words[at]);
    if (!multiplier || multiplier <= previous) return fail(at);
    value *= multiplier;
    previous = multiplier;
  }
  return { value, invalidAt: length };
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

function shorthand(
  tokens: ReturnType<typeof tokenize>
): [feet: number, inches: number] | undefined {
  const [feet, dash, inches] = tokens;
  if (
    tokens.length !== 3 ||
    dash.text !== '-' ||
    feet.end !== dash.start ||
    dash.end !== inches.start
  )
    return undefined;
  const words = NUMBER_WORDS.get(feet.text) ?? 0;
  if (words > 2 && words < 9) {
    const value = NUMBER_WORDS.get(inches.text);
    return value === undefined ? undefined : [words, value];
  }
  return /^\d+$/.test(feet.text) && /^(?:\d*\.)?\d+$/.test(inches.text)
    ? [+feet.text, +inches.text]
    : undefined;
}

function unitOption(value: unknown, name: 'defaultUnit' | 'normalizedUnit'): Unit | undefined {
  if (value === undefined || (name === 'normalizedUnit' && (value === null || value === '')))
    return undefined;
  if (typeof value !== 'string' || !UNIT_TYPES[value as Unit]) {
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
  options: ParseOptions | undefined = undefined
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
    const { maxLength: rawMaxLength = 1000 } = options;
    maxLength = rawMaxLength;
    if (typeof maxLength !== 'number' || !(maxLength >= 1)) {
      throw new Error('maxLength must be a number of at least 1');
    }
    const rawType: unknown = options.type ?? undefined;
    if (rawType !== undefined && rawType !== '' && rawType !== 'height' && rawType !== 'weight') {
      throw new TypeError('type must be height or weight');
    }
    requestedType = rawType || undefined;
    normalizedUnit = unitOption(options.normalizedUnit, 'normalizedUnit');
    defaultUnit = unitOption(options.defaultUnit, 'defaultUnit');
    fuzzy = options.fuzzy;
    if (fuzzy !== undefined && typeof fuzzy !== 'boolean') {
      throw new TypeError('fuzzy must be true or false');
    }
    for (const [name, use] of RETIRED_OPTIONS) {
      if ((options as Record<string, unknown>)[name] !== undefined) {
        throw new Error(`${name} was removed; use ${use}`);
      }
    }
    unitType = normalizedUnit && UNIT_TYPES[normalizedUnit];
    if (requestedType && unitType && requestedType !== unitType) {
      throw new Error(`normalizedUnit ${normalizedUnit} is not a ${requestedType} unit`);
    }
    onlyType = requestedType || unitType;
    if (defaultUnit && onlyType && UNIT_TYPES[defaultUnit] !== onlyType) {
      throw new Error('defaultUnit must match the requested measurement type');
    }
  }
  if (input.length > maxLength) return null;

  const fast = parseAsciiFast(input, onlyType, defaultUnit, normalizedUnit);
  if (fast !== undefined) return fast;

  const tokens = tokenize(input.trim(), fuzzy);
  if (!tokens.length) return null;
  const text = (at: number): string => tokens[at]?.text;
  const adjacent = (left: number, right: number): boolean =>
    tokens[left]?.end === tokens[right]?.start;
  const digitToken = (word: string): boolean => /^[\d.]+$/.test(word);
  const numeric = (word: string): boolean =>
    NUMBER_WORDS.has(word) ||
    MULTIPLIERS.has(word) ||
    NUMBER_CONNECTORS.has(word) ||
    digitToken(word);
  const unitAt = (at: number): Unit | null => {
    const word = text(at)?.replace(/\.$/, '');
    if (word === '′') return 'ft';
    if (word === '″') return 'in';
    return word ? matchUnit(word, 'height', fuzzy) || matchUnit(word, 'weight', fuzzy) : null;
  };

  const bare = shorthand(tokens);
  if (bare) {
    if (requestedType !== 'height' || bare[1] >= 12) return null;
    return result(
      [
        { value: bare[0], unit: 'ft' },
        { value: bare[1], unit: 'in' },
      ],
      input,
      normalizedUnit
    );
  }

  function readNumber(start: number, limit: number): NumberRead {
    const words: string[] = [];
    const positions: number[] = [];
    let end = start;
    while (end < limit) {
      const word = text(end);
      if (word === '.') break;
      if (numeric(word)) {
        positions.push(end);
        words.push(word);
        end++;
      } else if (
        word === '-' &&
        adjacent(end - 1, end) &&
        adjacent(end, end + 1) &&
        numeric(text(end + 1)) &&
        words.length &&
        (!digitToken(words[words.length - 1]) || !digitToken(text(end + 1)))
      ) {
        end++;
      } else break;
    }
    const reading = numberValue(words);
    let boundary = reading.invalidAt;
    while (boundary > 0 && words[boundary - 1] === 'and') boundary--;
    return { value: reading.value, end, invalidAt: positions[boundary] ?? end };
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

  let bareNumber = 0;

  function readPart(start: number, limit: number, bareUnit?: Unit): Part | null {
    const prefix = readUnit(start, true);
    if (prefix) {
      const leftPart = (split: number): Part | null => {
        const left = readNumber(prefix.end, split);
        return left.value === null ? null : { value: left.value, unit: prefix.unit, end: left.end };
      };
      const number = readNumber(prefix.end, limit);
      if (number.value !== null) {
        const following = readUnit(number.end, false);
        if (following && following.end <= limit) {
          for (let split = prefix.end; split !== number.end; split++) {
            if (text(split) === 'and') return leftPart(split);
          }
        }
        return { value: number.value, unit: prefix.unit, end: number.end };
      }
      return leftPart(number.invalidAt);
    }
    const number = readNumber(start, limit);
    if (number.value === null) return null;
    if (start === 0 && number.end === tokens.length) {
      bareNumber = number.value;
    }
    let at = number.end;
    if (
      text(at) === '-' &&
      adjacent(at - 1, at) &&
      adjacent(at, at + 1) &&
      /[a-z]/.test(text(at + 1)) &&
      unitAt(at + 1)
    )
      at++;
    const suffix = at < limit ? readUnit(at, false) : null;
    if (suffix) return { value: number.value, unit: suffix.unit, end: suffix.end, suffix: true };
    return bareUnit && number.value > 0
      ? { value: number.value, unit: bareUnit, end: number.end }
      : null;
  }

  function joinAfter(part: Part): { start: number; close?: string; bare: boolean } | null {
    const at = part.end;
    const word = text(at);
    if (word === ',' && (text(at + 1) === '−' || text(at + 1) === '﹣'))
      return { start: at + 2, bare: false };
    if (word === ',' || word === 'and') return { start: at + 1, bare: word !== ',' };
    const close = closeOf(word);
    if (close) return { start: at + 1, close, bare: false };
    if (/[\p{Dash}−]/u.test(word)) {
      return part.suffix && (word !== '-' || adjacent(at - 1, at))
        ? { start: at + 1, bare: true }
        : null;
    }
    return { start: at, bare: true };
  }

  type Expression = { parsed: ParsedValue; end: number };
  function expression(start: number, limit: number, close?: string): Expression | null {
    if (close) {
      let depth = 1;
      for (let at = start + 1; at !== limit; at++) {
        if (text(at) === close) {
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
        if (text(at) === text(start)) depth++;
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
    if (!first || first.end > limit) return null;
    const parts: QualifiedMatch[] = [{ value: first.value, unit: first.unit }];
    let end = first.end;
    const nextUnit = NEXT_PART[first.unit];
    if (nextUnit) {
      const join = joinAfter(first);
      if (join) {
        const bare = join.bare ? nextUnit : undefined;
        let next = readPart(join.start, limit, bare);
        if (!next && join.close) {
          next = readPart(first.end, limit);
          join.close = undefined;
        }
        if (!next) {
          const split = readNumber(join.start, limit).invalidAt;
          next = readPart(join.start, split, bare);
        }
        if (
          next &&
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
    const parsed = result(parts, input, unitType && unitType !== type ? undefined : normalizedUnit);
    return parsed ? { parsed, end } : null;
  }

  const limit = tokens.length;
  const first = expression(0, limit);
  if (first) {
    let chosen = first;
    if (first.end !== limit) {
      if (!onlyType) return null;
      const separator = text(first.end);
      const bracket = closeOf(separator);
      if (!PAIR_SEPARATORS.has(separator)) return null;
      const second = expression(first.end + (bracket ? 0 : 1), limit, bracket);
      if (!second || second.end !== limit || second.parsed.type === first.parsed.type) return null;
      if (second.parsed.type === onlyType) chosen = second;
    }
    if (onlyType && chosen.parsed.type !== onlyType) return null;
    return chosen.parsed;
  }

  if (defaultUnit) {
    return result([{ value: bareNumber, unit: defaultUnit }], input, normalizedUnit);
  }
  return null;
}
