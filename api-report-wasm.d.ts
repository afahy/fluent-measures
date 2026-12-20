type Unit = 'ft' | 'in' | 'cm' | 'm' | 'lb' | 'kg';
type MeasurementType = 'height' | 'weight';
interface ParseOptions {
  maxLength?: number;
  type?: MeasurementType;
  fuzzy?: boolean;
  defaultUnit?: Unit;
  normalizedUnit?: Unit;
}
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
type UnitCode = 0 | 1 | 2 | 3 | 4 | 5 | 6;
type MeasurementTypeCode = 0 | 1 | 2;
interface ColumnarMeasurements {
  readonly length: number;
  readonly values: Float64Array;
  readonly units: Uint8Array;
  readonly types: Uint8Array;
  readonly valid: Uint8Array;
}
declare const CODE_TO_UNIT: readonly [null, 'ft', 'in', 'cm', 'm', 'lb', 'kg'];
declare const CODE_TO_TYPE: readonly [null, 'height', 'weight'];
declare function getWasmBinary(): Uint8Array<ArrayBuffer>;
declare function isWasmSupported(): boolean;
declare function parseMeasurementWasm(input: string, options?: ParseOptions): ParsedValue | null;
declare function parseMeasurementsWasm(
  inputs: readonly string[],
  options?: ParseOptions
): (ParsedValue | null)[];
declare function parseMeasurementsColumnarWasm(
  inputs: readonly string[],
  options?: ParseOptions
): ColumnarMeasurements;
export {
  CODE_TO_TYPE,
  CODE_TO_UNIT,
  type ColumnarMeasurements,
  type Match,
  type MeasurementType,
  type MeasurementTypeCode,
  type ParseOptions,
  type ParsedValue,
  type Unit,
  type UnitCode,
  getWasmBinary,
  isWasmSupported,
  parseMeasurementWasm,
  parseMeasurementsColumnarWasm,
  parseMeasurementsWasm,
};
