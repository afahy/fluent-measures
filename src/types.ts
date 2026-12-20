/** A supported unit: feet, inches, centimeters, meters, pounds or kilograms. */
export type Unit = 'ft' | 'in' | 'cm' | 'm' | 'lb' | 'kg';

/** The kind of measurement. */
export type MeasurementType = 'height' | 'weight';

/** Options for `parseMeasurement`. Invalid values throw. */
export interface ParseOptions {
  /**
   * The largest raw `input.length`, checked before trimming. Defaults to 1000.
   * Use `Infinity` for no limit.
   */
  maxLength?: number;
  /** The measurement type to return from a valid entry. */
  type?: MeasurementType;
  /** Read a unit name with one spelling error, such as `foots` or `ponds`. */
  fuzzy?: boolean;
  /**
   * The unit of a number written without one. Without it, a bare number returns `null`.
   * Written units win.
   */
  defaultUnit?: Unit;
  /**
   * The unit of the result. It also selects the measurement type.
   * It never supplies a unit for a bare number.
   */
  normalizedUnit?: Unit;
}

/** Options for `createMeasurementParser`. Invalid values throw. */
export interface CreateMeasurementParserOptions extends ParseOptions {
  /**
   * Maximum number of unique inputs to cache on this parser. Defaults to `0` (disabled).
   * Must be a non-negative safe integer.
   */
  cacheSize?: number;
  /**
   * Maximum raw `input.length` eligible for caching. Defaults to `64`.
   * Must be a positive safe integer. Longer inputs parse without being cached.
   */
  maxCachedInputLength?: number;
}

/** A reusable measurement parser created by `createMeasurementParser`. */
export type MeasurementParser = (input: string) => ParsedValue | null;

/** One part of a measurement, in the unit written in the text. */
export interface Match {
  /** The value of this part. */
  value: number;
  /** The unit of this part. */
  unit: Unit | null;
}

/** A measurement read from text. */
export interface ParsedValue {
  /** The value of the measurement. */
  value: number;
  /** The unit of `value`. */
  unit: Unit | null;
  /** The measurement type. */
  type: MeasurementType;
  /** Each part of the measurement in its written unit, as 5 ft and 11 in for `5' 11"`. */
  matches: Match[];
  /** The input text. */
  raw: string;
}
