import { matchAnyUnit } from './matchUnit';
import { digitOrPeriod, tokenize } from './tokenize';
import { MULTIPLIERS, NUMBER_WORDS, parseDecimal, readNumberTokens } from './wordsToNumber';
import { LABEL_ALIASES, NEXT_PART, UNIT_TYPES, unitConversions } from './units';
import { ParseOptions, ParsedValue, Match, MeasurementType, Unit } from './types';

type Tokens = ReturnType<typeof tokenize>;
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

function shorthand(parsedTokens: Tokens): [feet: number, inches: number] | undefined {
  const [feet, dash, inches] = parsedTokens;
  if (
    parsedTokens.length !== 3 ||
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
  if (typeof value !== 'string' || !(UNIT_TYPES as Partial<typeof UNIT_TYPES>)[value as Unit]) {
    throw new TypeError(`${name} must be ft, in, cm, m, lb or kg`);
  }
  return value as Unit;
}

function text(at: number): string {
  return tokens[at]?.text;
}

function adjacent(left: number, right: number): boolean {
  return tokens[left]?.end === tokens[right]?.start;
}

function unitAt(at: number): Unit | null {
  const raw = text(at);
  if (!raw) return null;
  // Stryker disable next-line ConditionalExpression: the false branch is an equivalent shortcut (no unit starts with '.' or a digit); Stryker disables ConditionalExpression per line.
  if (digitOrPeriod(raw.charCodeAt(0))) return null;
  const word = raw.charCodeAt(raw.length - 1) === 46 ? raw.slice(0, -1) : raw;
  return matchAnyUnit(word, isFuzzy);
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
    if (rawType !== undefined && rawType !== '' && rawType !== 'height' && rawType !== 'weight') {
      throw new TypeError('type must be height or weight');
    }
    requestedType = rawType === '' ? undefined : rawType;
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

  const parsedTokens = tokenize(input.trim(), fuzzy);
  if (!parsedTokens.length) return null;

  const bare = shorthand(parsedTokens);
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

  const prevTokens = tokens;
  const prevRawInput = rawInput;
  const prevFuzzy = isFuzzy;
  const prevNormalizedUnit = targetNormalizedUnit;
  const prevUnitType = targetUnitType;
  const prevBareNumber = bareNumber;
  const prevReadingInvalidAt = readingInvalidAt;
  const prevNumberEnd = numberEnd;
  const prevNumberInvalidAt = numberInvalidAt;
  tokens = parsedTokens;
  rawInput = input;
  isFuzzy = fuzzy;
  targetNormalizedUnit = normalizedUnit;
  targetUnitType = unitType;
  bareNumber = 0;
  try {
    return parseTokens(onlyType, defaultUnit);
  } finally {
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

function parseTokens(
  onlyType: MeasurementType | undefined,
  defaultUnit: Unit | undefined
): ParsedValue | null {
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
    return result([{ value: bareNumber, unit: defaultUnit }], rawInput, targetNormalizedUnit);
  }
  return null;
}

function readNumber(start: number, limit: number): number | null {
  if (start >= limit) return setNumber(null, start, start);
  const first = tokens[start].text;
  const firstDecimal = parseDecimal(first);
  if (firstDecimal !== undefined) {
    const nextIndex = start + 1;
    if (nextIndex >= limit) return setNumber(firstDecimal, nextIndex, nextIndex);
    const next = tokens[nextIndex].text;
    if (
      next === '.' ||
      (!isNumericToken(next) &&
        !(
          next === '-' &&
          adjacent(start, nextIndex) &&
          adjacent(nextIndex, nextIndex + 1) &&
          NUMERIC_WORDS.has(tokens[nextIndex + 1].text)
        ))
    ) {
      return setNumber(firstDecimal, nextIndex, nextIndex);
    }
  } else if (first === '.' || !isNumericToken(first)) {
    return setNumber(null, start, start);
  }

  const words: string[] = [first];
  let end = start + 1;
  while (end < limit) {
    const word = tokens[end].text;
    if (word === '.') break;
    if (isNumericToken(word)) {
      words.push(word);
      end++;
    } else if (
      word === '-' &&
      adjacent(end - 1, end) &&
      adjacent(end, end + 1) &&
      isNumericToken(tokens[end + 1].text) &&
      (!isDigitToken(words[words.length - 1]) || !isDigitToken(tokens[end + 1].text))
    ) {
      end++;
    } else break;
  }
  const value = numberValue(words);
  if (value !== null) return setNumber(value, end, end);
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
        // Stryker disable next-line ConditionalExpression: limit is tokens.length, a matched closing bracket, or readNumber's invalidAt (where any prefix unit yields split === start and value === null), so any matched following unit ends at or before limit.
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
  if (start === 0 && end === tokens.length) {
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
  // Stryker disable next-line ConditionalExpression,EqualityOperator: at >= limit only lands on tokens.length, a closing bracket, or a numeric split token, where readUnit returns null.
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
  if (
    !first ||
    // Stryker disable next-line ConditionalExpression: readPart never crosses tokens.length or a matched closing bracket, so first.end <= limit.
    first.end > limit
  )
    return null;
  const parts: QualifiedMatch[] = [{ value: first.value, unit: first.unit }];
  let end = first.end;
  const nextUnit = NEXT_PART[first.unit];
  if (nextUnit && end < limit) {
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
        // Stryker disable next-line ConditionalExpression: readPart never crosses tokens.length or a matched closing bracket, so next.end <= limit.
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
