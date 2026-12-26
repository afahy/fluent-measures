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
import { convert, FACTOR, type TYPE_CODES, typeOf, UNIT_CODES } from './units';
import { K } from './words';

const PLAIN =
  /^(\d+)(?:(,\d\d?|\.\d+)? ?(?:lbs?|ft|c?m|kg|in)?|(?:['’]| ?ft) ?(?!0*$)0*(?:\d|1[01])(?:["”]| ?in)?)$/i;

const NO_OPTIONS = Object.create(null) as CreateMeasurementParserOptions;
function fail(message: string, Type: ErrorConstructor = TypeError): never {
  throw Type(message);
}

const validUnits = Object.keys(FACTOR) as Unit[];

const checkUnit = <T extends '' | undefined>(unit: Unit | T, name: string, omit?: T): Unit | T =>
  unit === omit || validUnits.includes(unit as Unit)
    ? unit
    : fail(`${name} must be ft, in, cm, m, lb or kg`);

type ColumnRow = Pick<ParsedValue, 'value' | 'unit'>;
interface PreparedParser {
  (input: string): ParsedValue | null;
  (input: string, compact: true): ColumnRow | null;
}

const nativeValue = (input: string, end: number): number => +input.slice(0, end).replace(',', '.');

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

  const result = (input: string, first: Part, last?: Part): ParsedValue | null => {
    const type = typeOf(first.unit);
    const unit = type === unitType ? (normalizedUnit as Unit) : (last || first).unit;
    let value = convert(first.value, first.unit, unit);
    if (last) value = convert(last.value, last.unit, unit) + value;
    return value > 0 && value < Infinity
      ? { value, unit, type, raw: input, matches: last ? [first, last] : [first] }
      : null;
  };

  const general = (input: string): ParsedValue | null => {
    const assemble = (parts: Parts | undefined): ParsedValue | null | undefined =>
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
    if (!kindAt()) return !only || one.type === only ? one : null;
    const bracket = kindAt() & K.Open;
    if (!only || !(bracket || skip(K.Comma | K.Slash | K.And))) return null;
    const other = assemble(expression(bracket));
    return !other || kindAt() || one.type === other.type ? null : one.type === only ? one : other;
  };

  function parse(input: string): ParsedValue | null;
  function parse(input: string, compact: true): ColumnRow | null;
  function parse(input: string, compact?: true): ColumnRow | null {
    if (typeof input !== 'string' || input.length > maxLength) return null;
    let i = 0;
    if (input.length > 22 ? (i = longNumberEnd(input)) : PLAIN.test(input)) {
      const CASE_BIT = 32;
      const ZERO = 48;
      const NINE = 9;
      const APOSTROPHE = 23;
      const PERIOD = 30;
      const UNIT_MASK = 841;
      const UNIT_MODULUS = 7;
      const PRECISION_LIMIT = 1e15;
      const INCHES_AND_UNIT = 5;

      let unit = defaultUnit;
      let scale = 0;
      let value = i * PRECISION_LIMIT;
      for (; i < input.length; i++) {
        const code = (input.charCodeAt(i) | CASE_BIT) ^ ZERO;
        if (code <= NINE) {
          value = code + value * 10;
          scale *= 10;
        } else if (code <= PERIOD && code !== APOSTROPHE) scale ||= 1;
        else {
          unit = validUnits[(code ^ UNIT_MASK) % UNIT_MODULUS];
          break;
        }
      }
      if (!unit || (only && typeOf(unit) !== only)) return null;
      value = value + scale < PRECISION_LIMIT ? value / (scale || 1) : nativeValue(input, i);

      const first = { value, unit };
      if (compact && !normalizedUnit && unit !== 'ft')
        return value > 0 && value < Infinity ? first : null;
      let hasInches: true | undefined;
      value = 0;
      i = Math.max(input.length - INCHES_AND_UNIT, i + 1);
      for (; i < input.length; i++) {
        const code = (input.charCodeAt(i) | CASE_BIT) ^ ZERO;
        if (code <= NINE) {
          value = code + value * 10;
          hasInches = true;
        }
      }
      return result(input, first, hasInches && { value, unit: 'in' });
    }

    return scan(input, fuzzy, general);
  }
  return [parse, maxLength];
}

function longNumberEnd(input: string): number {
  const match = PLAIN.exec(input);
  if (!match) return 0;
  if (input.length > 1000) /$/.test('');
  const [, integer, decimal = ''] = match;
  return integer.length + decimal.length;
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
  const setting = (
    name: 'cacheSize' | 'maxCachedInputLength',
    fallback: number,
    min: number
  ): number => {
    const { [name]: value = fallback } = options ?? NO_OPTIONS;
    return Number.isSafeInteger(value) && value >= min
      ? value
      : fail(`${name} must be a ${min ? 'positive' : 'non-negative'} safe integer`, Error);
  };
  const size = setting('cacheSize', 0, 0);
  const longest = Math.min(setting('maxCachedInputLength', 64, 1), maxLength);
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
              : row.unit === 'kg'
                ? (6 satisfies typeof UNIT_CODES.kg)
                : row.unit === 'ft'
                  ? (1 satisfies typeof UNIT_CODES.ft)
                  : (4 satisfies typeof UNIT_CODES.m);
      types[i] =
        units[i] < (5 satisfies typeof UNIT_CODES.lb)
          ? (1 satisfies typeof TYPE_CODES.height)
          : (2 satisfies typeof TYPE_CODES.weight);
    } else values[i] = NaN;
  }
  return { values, units, types };
}
