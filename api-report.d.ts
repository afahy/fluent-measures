type Unit = 'ft' | 'in' | 'cm' | 'm' | 'lb' | 'kg';
type MeasurementType = 'height' | 'weight';
type UnitCode = 0 | 1 | 2 | 3 | 4 | 5 | 6;
type MeasurementTypeCode = 0 | 1 | 2;
interface ParseOptions {
  maxLength?: number;
  type?: MeasurementType;
  fuzzy?: boolean;
  defaultUnit?: Unit;
  normalizedUnit?: Unit;
}
interface CreateMeasurementParserOptions extends ParseOptions {
  cacheSize?: number;
  maxCachedInputLength?: number;
}
type MeasurementParser = (input: string) => ParsedValue | null;
interface Match {
  value: number;
  unit: Unit | null;
}
interface ParsedValue {
  value: number;
  unit: Unit | null;
  type: MeasurementType;
  matches: Match[];
  raw: string;
}
interface MeasurementColumns {
  values: Float64Array;
  units: Uint8Array;
  types: Uint8Array;
}
declare function parseMeasurement(input: string, options?: ParseOptions): ParsedValue | null;
declare function createMeasurementParser(
  options?: CreateMeasurementParserOptions
): MeasurementParser;
declare function parseMeasurements(
  inputs: readonly string[],
  options?: ParseOptions
): (ParsedValue | null)[];
declare function parseMeasurementsColumnar(
  inputs: readonly string[],
  options?: ParseOptions
): MeasurementColumns;
declare const UNIT_CODES: Readonly<{
  readonly none: 0;
  readonly ft: 1;
  readonly in: 2;
  readonly cm: 3;
  readonly m: 4;
  readonly lb: 5;
  readonly kg: 6;
}>;
declare const TYPE_CODES: Readonly<{
  readonly none: 0;
  readonly height: 1;
  readonly weight: 2;
}>;
export {
  type CreateMeasurementParserOptions,
  type MeasurementColumns,
  type MeasurementParser,
  type MeasurementType,
  type MeasurementTypeCode,
  type ParseOptions,
  type ParsedValue,
  TYPE_CODES,
  UNIT_CODES,
  type Unit,
  type UnitCode,
  createMeasurementParser,
  parseMeasurement,
  parseMeasurements,
  parseMeasurementsColumnar,
};
