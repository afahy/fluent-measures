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
import { convert, FACTOR, TYPE_CODES, typeOf, UNIT_CODES } from './units';
import { K, WORDS } from './words';

const both = (feet: number, inches: number): [Part, Part] => [
  { value: feet, unit: 'ft' },
  { value: inches, unit: 'in' },
];
const PLAIN =
  /^(?:(\d+(?:\.\d+|,\d\d?)?) ?(lbs?|kg|cm|ft|in|m)|(\d+)(?:['’]| ?ft) ?(\d+)(["”]| ?in)?)$/i;
const fail: (message: string, Type?: ErrorConstructor) => never = (message, Type = TypeError) => {
  throw Type(message);
};

const NO_OPTIONS = Object.create(null) as CreateMeasurementParserOptions;

const validUnits = Object.keys(FACTOR);
const checkUnit = (unit: Unit, name: string): Unit =>
  validUnits.includes(unit) ? unit : fail(`${name} must be ft, in, cm, m, lb or kg`);

function prepare(
  options: ParseOptions | null = NO_OPTIONS
): [(input: string) => ParsedValue | null, number] {
  if (typeof options !== 'object' || !options || Array.isArray(options))
    fail('options must be an object');
  const { maxLength = 1000 } = options;
  if (typeof maxLength !== 'number' || !(maxLength >= 1))
    fail('maxLength must be a number of at least 1', Error);
  const type: MeasurementType | '' = options.type ?? '';
  if ((type as string) !== '' && (type as string) !== 'height' && (type as string) !== 'weight')
    fail('type must be height or weight');
  const wanted = options.normalizedUnit ?? '';
  const normalizedUnit = wanted === '' ? undefined : checkUnit(wanted, 'normalizedUnit');
  const { defaultUnit } = options;
  if (defaultUnit !== undefined) checkUnit(defaultUnit, 'defaultUnit');
  const { fuzzy } = options;
  if (fuzzy !== undefined && (fuzzy as unknown) !== !!(fuzzy as unknown))
    fail('fuzzy must be true or false');
  for (const name of ['allowUnqualified', 'inferUnit', 'fuzziness'])
    if ((options as Record<string, unknown>)[name] !== undefined)
      fail(
        `${name} was removed; use ${name[0] === 'f' ? 'fuzzy: true or remove it' : 'defaultUnit'}`,
        Error
      );
  const unitType = normalizedUnit && typeOf(normalizedUnit);
  if (type && unitType && type !== unitType)
    fail(`normalizedUnit ${normalizedUnit} is not a ${type} unit`, Error);
  const only = type || unitType;
  if (defaultUnit && only && typeOf(defaultUnit) !== only)
    fail('defaultUnit must match the requested measurement type', Error);

  const result = (input: string, parts: Parts): ParsedValue | null => {
    const first = parts[0],
      last = parts[parts.length - 1];
    const type = typeOf(first.unit);
    const unit = unitType === type ? normalizedUnit! : last.unit;
    let value = convert(first.value, first.unit, unit);
    if (first !== last) value += convert(last.value, last.unit, unit);
    return value > 0 && value < Infinity ? { value, unit, type, raw: input, matches: parts } : null;
  };

  const parse = (input: string): ParsedValue | null => {
    if (typeof input !== 'string' || input.length > maxLength) return null;
    const plain = PLAIN.exec(input);
    if (plain) {
      const value = plain[1];
      const inches = +plain[4];
      if (value || (inches < 12 && (plain[5] || inches))) {
        const parts: Parts = value
          ? [
              {
                value: +value || +value.replace(',', '.'),
                unit: WORDS.get(plain[2].toLowerCase())!.unit!,
              },
            ]
          : both(+plain[3], inches);
        return only && only !== typeOf(parts[0].unit) ? null : result(input, parts);
      }
    }

    return scan(input, fuzzy, () => {
      const { kind, value } = token().known;
      if (
        (kind & K.Word ? value > 2 && value < 9 : kind & K.Number && !token().text.includes('.')) &&
        token(1).text === '-' &&
        kindAt(2) === kind &&
        !ended(token(2)) &&
        !kindAt(3)
      ) {
        const inches = token(2).known.value;
        return type === 'height' && inches < 12 ? result(input, both(value, inches)) : null;
      }

      const parts = expression(false, defaultUnit);
      if (!parts) return null;
      const one = result(input, parts);
      if (!one || !kindAt()) return only && one?.type !== only ? null : one;
      const bracket = !!(kindAt() & K.Open);
      if (!only || !(bracket || skip(K.Comma | K.Slash | K.And))) return null;
      const more = expression(bracket);
      const other = more && result(input, more);
      return !other || kindAt() || other.type === one.type ? null : one.type === only ? one : other;
    });
  };
  return [parse, maxLength];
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
  if (!size) return parse;
  const cache = new Map<string, ParsedValue | null>();
  return input => {
    if (typeof input !== 'string' || input.length > longest) return parse(input);
    let parsed = cache.get(input);
    if (parsed === undefined) {
      const key = ` ${input}`.slice(1);
      parsed = parse(key);
      if (!cache.has(key) && cache.size >= size) cache.delete(cache.keys().next().value!);
      cache.set(key, parsed);
    }
    return parsed && { ...parsed, matches: parsed.matches.map(part => ({ ...part })) };
  };
}

const batchParser = (
  inputs: readonly string[],
  options: ParseOptions | null | undefined
): ((input: string) => ParsedValue | null) => {
  if (!Array.isArray(inputs)) fail('inputs must be an array');
  return prepare(options)[0];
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
  return Array.from({ length: inputs.length }, (_, i) => parse(inputs[i]));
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
  const values = new Float64Array(len);
  const types = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    const row = parse(inputs[i]);
    if (row) {
      values[i] = row.value;
      units[i] = UNIT_CODES[row.unit!];
      types[i] = TYPE_CODES[row.type];
    } else values[i] = NaN;
  }
  return { values, units, types };
}
