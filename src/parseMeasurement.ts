import { START, STRICT_START } from './tokenize';
import type {
  CreateMeasurementParserOptions,
  MeasurementColumns,
  MeasurementParser,
  MeasurementType,
  ParseOptions,
  ParsedValue,
  Unit,
} from './types';
import { ended, expression, kindAt, type Part, type Parts, scan, skip, token } from './expression';
import { ALL_NAMES, convert, FACTOR, type TYPE_CODES, typeOf, UNIT_CODES } from './units';
import { K } from './words';

const PLAIN = new RegExp(
  String.raw`^(\d+)(?:(?:['’′]| ?ft) ?(?!0*$)0*(?:\d|1[01])(?:["”″]| ?in)?|(,\d\d?|\.\d+)?(?: ?(?:${ALL_NAMES.replace(/ ~\w+/g, '').replace(/ /g, '|')}|[”’㎝㎏])?|#)| ?m ?(?!0*$)0*\d\d?(?: ?cm)?)$`,
  'i'
);

const NO_OPTIONS = Object.create(null) as CreateMeasurementParserOptions;
function fail(message: string, Type: ErrorConstructor = TypeError): never {
  throw Type(message);
}

const validUnits = Object.keys(FACTOR) as Unit[];

const checkUnit = <T extends '' | undefined>(unit: Unit | T, name: string, omit?: T): Unit | T =>
  unit === omit || validUnits.includes(unit as Unit)
    ? unit
    : fail(`${name} must be ft, in, cm, m, lb or kg`);

type ParsedResult = ParsedValue & Part;
interface PreparedParser {
  (input: string): ParsedResult | null;
  (input: string, compact: true): Part | null;
}

function prepare(options: ParseOptions | null = NO_OPTIONS): [PreparedParser, number] {
  if (typeof options !== 'object' || !options || Array.isArray(options))
    fail('options must be an object');
  const { maxLength = 1000 } = options;
  if (typeof maxLength !== 'number' || !(maxLength >= 1))
    fail('maxLength must be a number of at least 1', Error);
  const type: MeasurementType | '' = options.type ?? '';
  if ((type as string) !== 'weight' && (type as string) !== 'height' && (type as string) !== '')
    fail('type must be height or weight');
  const normalizedUnit = checkUnit(options.normalizedUnit ?? '', 'normalizedUnit', '');
  const defaultUnit = checkUnit(options.defaultUnit, 'defaultUnit');
  const fuzzy = options.fuzzy;
  if (fuzzy !== undefined && (fuzzy as unknown) !== !!(fuzzy as unknown))
    fail('fuzzy must be true or false');
  for (const name of ['allowUnqualified', 'inferUnit', 'fuzziness'])
    if ((options as Record<string, unknown>)[name] !== undefined)
      fail(
        `${name} was removed; use ${name[0] === 'f' ? 'fuzzy: true or remove it' : 'defaultUnit'}`,
        Error
      );
  const unitType = normalizedUnit && typeOf(normalizedUnit);
  const only = unitType || type;
  if (type && type !== only) fail(`normalizedUnit ${normalizedUnit} is not a ${type} unit`, Error);
  if (defaultUnit && only && typeOf(defaultUnit) !== only)
    fail('defaultUnit must match the requested measurement type', Error);

  const start = fuzzy || defaultUnit ? START : STRICT_START;

  const result = (input: string, first: Part, last?: Part): ParsedResult | null => {
    const type = typeOf(first.unit);
    const unit = type === unitType ? (normalizedUnit as Unit) : (last || first).unit;
    let value = convert(first.value, first.unit, unit);
    if (last) value = convert(last.value, last.unit, unit) + value;
    return value > 0 && value < Infinity
      ? { value, unit, type, raw: input, matches: last ? [first, last] : [first] }
      : null;
  };

  const finishPlain = (input: string, first: Part, i: number): ParsedResult | null => {
    const MINOR_WITH_UNIT = 5;
    let value: number | undefined;
    for (i = Math.max(i + 1, input.length - MINOR_WITH_UNIT); i < input.length; i++) {
      const code = input.charCodeAt(i) ^ 48;
      if (code <= 9) {
        value = code + (value ?? 0) * 10;
      }
    }
    return result(
      input,
      first,
      value !== undefined ? { value, unit: first.unit === 'ft' ? 'in' : 'cm' } : undefined
    );
  };

  const general = (input: string): ParsedResult | null => {
    const assemble = (parts: Parts | undefined): ParsedResult | null | undefined =>
      parts && result(input, parts[0], parts[1]);
    const { kind, value } = token().known;
    if ((kind & K.Number ? kindAt(1) : kind) & K.Other) return null;
    if (
      (kind & K.Word ? value > 2 && value < 9 : kind & K.Number && !token().text.includes('.')) &&
      token(1).text === '-' &&
      kindAt(2) === kind &&
      !ended(token(2)) &&
      !kindAt(3)
    ) {
      const inches = token(2).known.value;
      return type === 'height' && inches < 12
        ? result(input, { value, unit: 'ft' }, { value: inches, unit: 'in' })
        : null;
    }

    const one = assemble(expression(0, defaultUnit));
    if (!one) return null;
    const suffix = kindAt();
    if (!suffix) return !only || one.type === only ? one : null;
    const bracket = suffix & K.Open;
    if (!only || !(bracket || skip(K.Comma | K.Slash | K.And))) return null;
    const other = assemble(expression(bracket));
    return !other || kindAt() || one.type === other.type ? null : one.type === only ? one : other;
  };

  function parse(input: string): ParsedResult | null;
  function parse(input: string, compact: true): Part | null;
  function parse(input: string, compact?: true): Part | null {
    if (typeof input !== 'string' || input.length > maxLength) return null;
    let i = 0;
    if (input.length > 22 ? (i = longNumberEnd(input)) : PLAIN.test(input)) {
      const CASE_BIT = 32;
      const ZERO = 48;
      const NINE = 9;
      const SPACE = 16;
      const COMMA_TO_PERIOD = 2;
      const PERIOD = 30;
      const UNIT_INDEXES = 8_489_490;
      const UNIT_MASK = 2172;
      const UNIT_MODULUS = 28;
      const PRECISION_LIMIT = 1e15;

      let unit = defaultUnit;
      let scale = 0;
      let value = i * PRECISION_LIMIT;
      for (; i < input.length; i++) {
        const code = (input.charCodeAt(i) | CASE_BIT) ^ ZERO;
        if (code <= NINE) {
          value = code + value * 10;
          scale *= 10;
        } else if (code === SPACE || (code | COMMA_TO_PERIOD) === PERIOD) scale ||= 1;
        else {
          unit = validUnits[(UNIT_INDEXES >> (code ^ UNIT_MASK) % UNIT_MODULUS) & 7];
          break;
        }
      }
      if (!unit || (only && typeOf(unit) !== only)) return null;
      value =
        value + scale < PRECISION_LIMIT
          ? value / (scale || 1)
          : +input.slice(0, i).replace(',', '.');

      if (compact && (scale > 1 || (unit !== 'm' && unit !== 'ft'))) {
        if (normalizedUnit) {
          value = convert(value, unit, normalizedUnit);
          unit = normalizedUnit;
        }
        return value > 0 && value < Infinity ? { value, unit } : null;
      }
      return finishPlain(input, { value, unit }, i);
    }

    return scan(input, fuzzy, general, start);
  }
  return [parse, maxLength];
}

function longNumberEnd(input: string): number {
  const match = PLAIN.exec(input);
  if (!match) return 0;
  if (input.length > 1000) /$/.test('');
  return match[1].length + (match[2] || '').length;
}

const DEFAULT = prepare();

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
  return typeof input === 'string'
    ? (options === undefined ? DEFAULT : prepare(options))[0](input)
    : null;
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
  const [parse, maxLength] = prepare(options);
  const size = cacheSetting('cacheSize', 0, 0, options);
  const longest = Math.min(cacheSetting('maxCachedInputLength', 64, 1, options), maxLength);
  if (!size) return input => parse(input);
  const cache = new Map<string, ParsedValue | null>();
  return input => {
    if (typeof input !== 'string' || input.length > longest) return parse(input);
    let parsed = cache.get(input);
    if (parsed === undefined) {
      const key = ` ${input}`.slice(1);
      parsed = parse(key);
      if (cache.size >= size && !cache.has(key)) cache.delete(cache.keys().next().value!);
      cache.set(key, parsed);
    }
    return parsed && { ...parsed, matches: parsed.matches.map(part => ({ ...part })) };
  };
}

const cacheSetting = (
  name: 'cacheSize' | 'maxCachedInputLength',
  fallback: number,
  min: number,
  { [name]: value = fallback }: CreateMeasurementParserOptions = NO_OPTIONS
): number => {
  return Number.isSafeInteger(value) && value >= min
    ? value
    : fail(`${name} must be a ${min ? 'positive' : 'non-negative'} safe integer`, Error);
};

const batchParser = (
  inputs: readonly string[],
  options: ParseOptions | null | undefined
): PreparedParser => {
  if (!Array.isArray(inputs)) fail('inputs must be an array');
  return (options === undefined ? DEFAULT : prepare(options))[0];
};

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
  const parse = batchParser(inputs, options);
  const setPrototype: <T extends object>(out: T, parent: object | null) => T =
    Object.setPrototypeOf;
  const out = setPrototype(
    Array<ParsedValue | null>(Math.max(0, Math.floor(inputs.length)) || 0),
    null
  );
  for (let i = 0; i < out.length; i++) out[i] = parse(inputs[i]);
  return setPrototype(out, Array.prototype);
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
  const parse = batchParser(inputs, options);
  const units = new Uint8Array(inputs.length);
  const len = units.length;
  const types = new Uint8Array(len);
  const values = new Float64Array(len);
  for (let i = 0; i < len; i++) {
    const row = parse(inputs[i], true);
    if (row) {
      values[i] = row.value;
      units[i] =
        row.unit === 'cm'
          ? (3 satisfies typeof UNIT_CODES.cm)
          : row.unit === 'in'
            ? (2 satisfies typeof UNIT_CODES.in)
            : row.unit === 'lb'
              ? (5 satisfies typeof UNIT_CODES.lb)
              : UNIT_CODES[row.unit];
      types[i] =
        units[i] < (5 satisfies typeof UNIT_CODES.lb)
          ? (1 satisfies typeof TYPE_CODES.height)
          : (2 satisfies typeof TYPE_CODES.weight);
    } else values[i] = NaN;
  }
  return { values, units, types };
}
