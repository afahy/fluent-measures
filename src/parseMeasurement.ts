import { matchUnit } from './matchUnit';
import {
  asciiLetter,
  closeTokens,
  digit,
  normAscii,
  openTokens,
  skipSpaces,
  tokenAt,
  type Token,
} from './tokenize';
import { MULTIPLIERS, NUMBER_WORDS, readNumberTokens, type NumberReading } from './wordsToNumber';
import {
  FUZZY_TYPOS,
  LABEL_ALIASES,
  NEXT_PART,
  UNIT_ALIASES,
  UNIT_TYPES,
  unitConversions,
} from './units';
import { ParseOptions, ParsedValue, Match, MeasurementType, Unit } from './types';

type QualifiedMatch = Match & { unit: NonNullable<Match['unit']> };
type NumberRead = { value: number | null; end: number; invalidAt: number };
type Part = QualifiedMatch & { end: number; suffix?: boolean };
const closeOf = (word: string | undefined): string | undefined =>
  word === '(' ? ')' : word === '[' ? ']' : undefined;
const NUMBER_CONNECTORS = new Set(['and', 'a', 'an', 'half', 'point']);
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
      if (code > 127) return true;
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
      return (
        digit(after) || Boolean(matchUnit(word, 'height', true) || matchUnit(word, 'weight', true))
      );
    }
    return false;
  }
  const ch = input[start];
  if ('′″´ʹʺ'.includes(ch)) return hasAssignmentAfter(input, start + 1);
  return NON_ASCII_START.test(ch);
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
  feet: Token,
  get: (at: number) => Token | undefined
): [feet: number, inches: number] | undefined {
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
export function parseMeasurement(input: string, options: ParseOptions = {}): ParsedValue | null {
  if (typeof input !== 'string') return null;
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('options must be an object');
  }
  const { maxLength = 1000 } = options;
  if (typeof maxLength !== 'number' || !(maxLength >= 1)) {
    throw new Error('maxLength must be a number of at least 1');
  }
  const rawType: unknown = options.type ?? undefined;
  if (rawType !== undefined && rawType !== '' && rawType !== 'height' && rawType !== 'weight') {
    throw new TypeError('type must be height or weight');
  }
  const requestedType = rawType === '' ? undefined : rawType;
  const normalizedUnit = unitOption(options.normalizedUnit, 'normalizedUnit');
  const defaultUnit = unitOption(options.defaultUnit, 'defaultUnit');
  const { fuzzy } = options;
  if (fuzzy !== undefined && typeof fuzzy !== 'boolean') {
    throw new TypeError('fuzzy must be true or false');
  }
  for (const [name, use] of [
    ['allowUnqualified', 'defaultUnit'],
    ['inferUnit', 'defaultUnit'],
    ['fuzziness', 'fuzzy: true or remove it'],
  ] as const) {
    if ((options as Record<string, unknown>)[name] !== undefined) {
      throw new Error(`${name} was removed; use ${use}`);
    }
  }
  const unitType = normalizedUnit && UNIT_TYPES[normalizedUnit];
  if (requestedType && unitType && requestedType !== unitType) {
    throw new Error(`normalizedUnit ${normalizedUnit} is not a ${requestedType} unit`);
  }
  const onlyType = requestedType || unitType;
  if (defaultUnit && onlyType && UNIT_TYPES[defaultUnit] !== onlyType) {
    throw new Error('defaultUnit must match the requested measurement type');
  }
  if (input.length > maxLength) return null;
  const start = skipSpaces(input, 0);
  if (start === input.length || !canStart(input, start, fuzzy)) return null;

  try {
    return parseOpened(
      openTokens(input, fuzzy, start),
      input,
      requestedType,
      normalizedUnit,
      defaultUnit,
      unitType,
      onlyType,
      fuzzy
    );
  } finally {
    closeTokens();
  }
}

function parseOpened(
  tokens: Token[],
  input: string,
  requestedType: MeasurementType | undefined,
  normalizedUnit: Unit | undefined,
  defaultUnit: Unit | undefined,
  unitType: MeasurementType | undefined,
  onlyType: MeasurementType | undefined,
  fuzzy: boolean | undefined
): ParsedValue | null {
  const get = (at: number): Token | undefined => tokens[at] ?? tokenAt(at);
  const firstToken = get(0)!;
  const text = (at: number): string => get(at)?.text as string;
  const adjacent = (left: number, right: number): boolean => get(left)!.end === get(right)?.start;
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

  const bare = shorthand(firstToken, get);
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
      if (!word || word === '.') break;
      if (numeric(word)) {
        positions.push(end);
        words.push(word);
        end++;
      } else if (
        word === '-' &&
        words.length &&
        adjacent(end - 1, end) &&
        adjacent(end, end + 1) &&
        numeric(text(end + 1)) &&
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
    if (start === 0 && !get(number.end)) {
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
    return result([{ value: bareNumber, unit: defaultUnit }], input, normalizedUnit);
  }
  return null;
}
