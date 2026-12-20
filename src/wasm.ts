import { parseMeasurement } from './parseMeasurement';
import { UNIT_TYPES } from './units';
import type { Match, MeasurementType, ParseOptions, ParsedValue, Unit } from './types';
import {
  CHUNK_ITEMS,
  DATA_CAPACITY,
  DATA_OFFSET,
  FALLBACK_OFFSET,
  MEMORY_BYTES,
  OFFSETS_OFFSET,
  OUT_STATUS_OFFSET,
  OUT_TYPE_OFFSET,
  OUT_U1_OFFSET,
  OUT_U2_OFFSET,
  OUT_UNIT_OFFSET,
  OUT_V1_OFFSET,
  OUT_V2_OFFSET,
  OUT_VALID_OFFSET,
  OUT_VALUES_OFFSET,
  STATUS_COMPOUND,
  STATUS_FALLBACK,
  STATUS_NULL,
  UNIT_CODE_BY_NAME,
  emitParserWasm,
} from './wasmEmitter';

export type { Match, MeasurementType, ParseOptions, ParsedValue, Unit };

/** Unit code stored in columnar typed arrays (`0` means no match). */
export type UnitCode = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** Measurement type code stored in columnar typed arrays (`0` none, `1` height, `2` weight). */
export type MeasurementTypeCode = 0 | 1 | 2;

/** Columnar typed-array result from `parseMeasurementsColumnarWasm`. */
export interface ColumnarMeasurements {
  /** Number of inputs processed. */
  readonly length: number;
  /** Parsed numeric value per input, or `NaN` when the input had no valid measurement. */
  readonly values: Float64Array;
  /**
   * Canonical unit code per input:
   * `0` = none, `1` = `ft`, `2` = `in`, `3` = `cm`, `4` = `m`, `5` = `lb`, `6` = `kg`.
   */
  readonly units: Uint8Array;
  /** Measurement type code per input: `0` = none, `1` = `height`, `2` = `weight`. */
  readonly types: Uint8Array;
  /** `1` when the input produced a valid measurement, `0` otherwise. */
  readonly valid: Uint8Array;
}

/** Maps a columnar `UnitCode` back to its canonical unit string or `null`. */
export const CODE_TO_UNIT: readonly [null, 'ft', 'in', 'cm', 'm', 'lb', 'kg'] = Object.freeze([
  null,
  'ft',
  'in',
  'cm',
  'm',
  'lb',
  'kg',
] as const);

/** Maps a columnar `MeasurementTypeCode` back to its measurement type or `null`. */
export const CODE_TO_TYPE: readonly [null, 'height', 'weight'] = Object.freeze([
  null,
  'height',
  'weight',
] as const);

interface WasmExports {
  memory: WebAssembly.Memory;
  parseOne: (len: number, onlyType: number, defaultUnit: number, normalizedUnit: number) => number;
  parseBatch: (
    count: number,
    onlyType: number,
    defaultUnit: number,
    normalizedUnit: number
  ) => number;
}

interface WasmEngine {
  parseOne: WasmExports['parseOne'];
  parseBatch: WasmExports['parseBatch'];
  memU8: Uint8Array;
  offsets: Uint32Array;
  outValues: Float64Array;
  outV1: Float64Array;
  outV2: Float64Array;
  fallbackSlots: Uint32Array;
  outStatus: Uint8Array;
  outUnit: Uint8Array;
  outType: Uint8Array;
  outValid: Uint8Array;
  outU1: Uint8Array;
  outU2: Uint8Array;
}

interface ResolvedOptions {
  maxLength: number;
  onlyType: number;
  defaultUnit: number;
  normalizedUnit: number;
  fallback: ParseOptions | undefined;
}

const DEFAULT_RESOLVED: ResolvedOptions = {
  maxLength: 1000,
  onlyType: 0,
  defaultUnit: 0,
  normalizedUnit: 0,
  fallback: undefined,
};

let cachedEngine: WasmEngine | null | undefined;
let engineBusy = false;
// Stryker disable next-line ArrayDeclaration: pre-allocating fixed chunk capacity avoids per-chunk array growth and is behaviorally equivalent to [].
const chunkInputs: string[] = new Array<string>(CHUNK_ITEMS);

function getEngine(): WasmEngine | null {
  if (cachedEngine !== undefined) return cachedEngine;
  try {
    const mod = new globalThis.WebAssembly.Module(emitParserWasm());
    const instance = new globalThis.WebAssembly.Instance(mod);
    const exports = instance.exports as unknown as WasmExports;
    const buf = exports.memory.buffer;
    const offsets = new Uint32Array(buf, OFFSETS_OFFSET, CHUNK_ITEMS + 1);
    offsets[0] = 1;
    if (new DataView(buf, OFFSETS_OFFSET, 4).getUint32(0, true) !== 1) {
      cachedEngine = null;
      return null;
    }
    cachedEngine = {
      parseOne: exports.parseOne,
      parseBatch: exports.parseBatch,
      memU8: new Uint8Array(buf),
      offsets,
      outValues: new Float64Array(buf, OUT_VALUES_OFFSET, CHUNK_ITEMS),
      outV1: new Float64Array(buf, OUT_V1_OFFSET, CHUNK_ITEMS),
      outV2: new Float64Array(buf, OUT_V2_OFFSET, CHUNK_ITEMS),
      fallbackSlots: new Uint32Array(buf, FALLBACK_OFFSET, CHUNK_ITEMS),
      outStatus: new Uint8Array(buf, OUT_STATUS_OFFSET, CHUNK_ITEMS),
      outUnit: new Uint8Array(buf, OUT_UNIT_OFFSET, CHUNK_ITEMS),
      outType: new Uint8Array(buf, OUT_TYPE_OFFSET, CHUNK_ITEMS),
      outValid: new Uint8Array(buf, OUT_VALID_OFFSET, CHUNK_ITEMS),
      outU1: new Uint8Array(buf, OUT_U1_OFFSET, CHUNK_ITEMS),
      outU2: new Uint8Array(buf, OUT_U2_OFFSET, CHUNK_ITEMS),
    };
  } catch {
    cachedEngine = null;
  }
  return cachedEngine;
}

function unitOption(value: unknown, name: 'defaultUnit' | 'normalizedUnit'): Unit | undefined {
  if (value === undefined || (name === 'normalizedUnit' && (value === null || value === ''))) {
    return undefined;
  }
  if (typeof value !== 'string' || !(UNIT_TYPES as Partial<typeof UNIT_TYPES>)[value as Unit]) {
    throw new TypeError(`${name} must be ft, in, cm, m, lb or kg`);
  }
  return value as Unit;
}

function resolveOptions(options: ParseOptions | null | undefined): ResolvedOptions {
  if (options === undefined) return DEFAULT_RESOLVED;
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('options must be an object');
  }
  let maxLength = 1000;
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
  const requestedType = rawType || undefined;
  const normalizedUnit = unitOption(options.normalizedUnit, 'normalizedUnit');
  const defaultUnit = unitOption(options.defaultUnit, 'defaultUnit');
  const fuzzy = options.fuzzy;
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
  const unitType = normalizedUnit && UNIT_TYPES[normalizedUnit];
  if (requestedType && unitType && requestedType !== unitType) {
    throw new Error(`normalizedUnit ${normalizedUnit} is not a ${requestedType} unit`);
  }
  const onlyType = requestedType || unitType;
  if (defaultUnit && onlyType && UNIT_TYPES[defaultUnit] !== onlyType) {
    throw new Error('defaultUnit must match the requested measurement type');
  }
  const fallback = Object.assign(Object.create(null) as ParseOptions, {
    maxLength,
    type: requestedType,
    normalizedUnit,
    defaultUnit,
    fuzzy,
  });
  return {
    maxLength,
    onlyType: onlyType === 'height' ? 1 : onlyType === 'weight' ? 2 : 0,
    defaultUnit: defaultUnit ? UNIT_CODE_BY_NAME[defaultUnit] : 0,
    normalizedUnit: normalizedUnit ? UNIT_CODE_BY_NAME[normalizedUnit] : 0,
    fallback,
  };
}

function isAsciiFastLead(code: number): boolean {
  // Stryker disable next-line ConditionalExpression,EqualityOperator,LogicalOperator: equivalent fast-path prefilter; non-matching leads always return STATUS_FALLBACK in WASM and fall back to parseMeasurement.
  return (code >= 48 && code <= 57) || code === 46 || code === 32 || (code >= 9 && code <= 13);
}

function buildObjectResult(
  outValues: Float64Array,
  outV1: Float64Array,
  outV2: Float64Array,
  outUnit: Uint8Array,
  outType: Uint8Array,
  outU1: Uint8Array,
  outU2: Uint8Array,
  slot: number,
  status: number,
  raw: string
): ParsedValue {
  const unit = CODE_TO_UNIT[outUnit[slot]] as Unit;
  const type = CODE_TO_TYPE[outType[slot]] as MeasurementType;
  const value = outValues[slot];
  const u1 = CODE_TO_UNIT[outU1[slot]] as Unit;
  const matches: Match[] =
    status === STATUS_COMPOUND
      ? [
          { value: outV1[slot], unit: u1 },
          { value: outV2[slot], unit: CODE_TO_UNIT[outU2[slot]] },
        ]
      : [{ value: outV1[slot], unit: u1 }];
  return { value, unit, type, raw, matches };
}

function assertInputsArray(inputs: readonly string[]): void {
  if (!Array.isArray(inputs)) {
    throw new TypeError('inputs must be an array');
  }
}

function runWasmChunks(
  engine: WasmEngine,
  inputs: readonly string[],
  total: number,
  resolved: ResolvedOptions,
  onChunk: (
    chunkStart: number,
    count: number,
    fallbackCount: number,
    raws: readonly string[]
  ) => void
): void {
  const { memU8, offsets, parseBatch } = engine;
  const { maxLength, onlyType, defaultUnit, normalizedUnit } = resolved;
  let chunkStart = 0;
  let slot = 0;
  let writePos = DATA_OFFSET;
  offsets[0] = DATA_OFFSET;

  engineBusy = true;
  try {
    for (let i = 0; i < total; i++) {
      const raw = inputs[i];
      const len = typeof raw === 'string' && raw.length <= maxLength ? raw.length : 0;
      const candidate = len > 0 && len <= DATA_CAPACITY && isAsciiFastLead(raw.charCodeAt(0));
      const needed = candidate ? len : 1;

      // Stryker disable next-line ConditionalExpression,EqualityOperator: early-flush mutations (true/!==/>=) are behaviorally equivalent; false overflow mutations are covered by CHUNK_ITEMS and DATA_CAPACITY boundary tests.
      if (slot === CHUNK_ITEMS || writePos + needed > MEMORY_BYTES) {
        const fbCount = parseBatch(slot, onlyType, defaultUnit, normalizedUnit);
        onChunk(chunkStart, slot, fbCount, chunkInputs);
        chunkStart = i;
        slot = 0;
        writePos = DATA_OFFSET;
        offsets[0] = DATA_OFFSET;
      }

      chunkInputs[slot] = raw;
      if (candidate) {
        const base = writePos;
        let ascii = true;
        for (let j = 0; j < len; j++) {
          const code = raw.charCodeAt(j);
          // Stryker disable next-line EqualityOperator: 0x80 is the fallback sentinel byte, so < 128 and <= 128 both route 0x80 to JS fallback.
          if (!(code < 128)) {
            ascii = false;
            break;
          }
          memU8[base + j] = code;
        }
        if (ascii) {
          writePos = base + len;
        } else {
          memU8[base] = 0x80;
          writePos = base + 1;
        }
      } else if (len > 0) {
        memU8[writePos++] = 0x80;
      }
      offsets[++slot] = writePos;
    }

    const fbCount = parseBatch(slot, onlyType, defaultUnit, normalizedUnit);
    onChunk(chunkStart, slot, fbCount, chunkInputs);
  } finally {
    // Stryker disable next-line StringLiteral,CallExpression: overwriting slots with an interned string only releases caller references for GC without shrinking the pre-allocated buffer.
    chunkInputs.fill('', 0, total);
    engineBusy = false;
  }
}

/**
 * Returns a fresh copy of the deterministic WebAssembly MVP module bytes (`< 4,096` bytes)
 * for inspection or standalone `WebAssembly.Module` / `WebAssembly.compile` verification.
 */
export function getWasmBinary(): Uint8Array<ArrayBuffer> {
  return emitParserWasm();
}

/**
 * Reports whether synchronous WebAssembly compilation and instantiation succeeded in this runtime
 * on a little-endian host. Returns `false` when `WebAssembly` is unavailable, blocked by Content
 * Security Policy (for example, when `'wasm-unsafe-eval'` is not permitted), or on big-endian
 * hosts. Never throws.
 */
export function isWasmSupported(): boolean {
  return getEngine() !== null;
}

/**
 * Reads one height or weight from a string using the compiled WebAssembly fast path,
 * falling back to `parseMeasurement` for complex/non-ASCII entries, re-entrant calls,
 * or strict-CSP runtimes. For single calls on short ASCII scalars, prefer `parseMeasurement`
 * to avoid JS-to-WASM copy and call overhead.
 *
 * @returns The measurement, or `null` when the text has no valid measurement.
 * @throws When an option is invalid.
 */
export function parseMeasurementWasm(input: string, options?: ParseOptions): ParsedValue | null {
  if (typeof input !== 'string') return null;
  const resolved = resolveOptions(options);
  const len = input.length;
  if (len === 0 || len > resolved.maxLength) return null;
  const engine = engineBusy ? null : getEngine();
  if (!engine || len > DATA_CAPACITY || !isAsciiFastLead(input.charCodeAt(0))) {
    return parseMeasurement(input, resolved.fallback);
  }
  const { memU8 } = engine;
  for (let i = 0; i < len; i++) {
    const code = input.charCodeAt(i);
    // Stryker disable next-line EqualityOperator: 0x80 is never accepted as an ASCII measurement byte, so < 128 and <= 128 both route 0x80 to JS fallback.
    if (!(code < 128)) return parseMeasurement(input, resolved.fallback);
    memU8[DATA_OFFSET + i] = code;
  }
  const status = engine.parseOne(
    len,
    resolved.onlyType,
    resolved.defaultUnit,
    resolved.normalizedUnit
  );
  if (status === STATUS_NULL) return null;
  if (status === STATUS_FALLBACK) return parseMeasurement(input, resolved.fallback);
  return buildObjectResult(
    engine.outValues,
    engine.outV1,
    engine.outV2,
    engine.outUnit,
    engine.outType,
    engine.outU1,
    engine.outU2,
    0,
    status,
    input
  );
}

/**
 * Reads an array of measurement strings in bounded WebAssembly linear-memory batches,
 * returning one `ParsedValue | null` per input with exact parity to `parseMeasurement`.
 * Most beneficial when sharing `options` across a plain-ASCII batch; for maximum batch
 * throughput and minimal allocation, prefer `parseMeasurementsColumnarWasm`.
 *
 * @throws When `inputs` is not an array or an option is invalid.
 */
export function parseMeasurementsWasm(
  inputs: readonly string[],
  options?: ParseOptions
): (ParsedValue | null)[] {
  assertInputsArray(inputs);
  const resolved = resolveOptions(options);
  const total = inputs.length;
  // Stryker disable next-line ArrayDeclaration: pre-allocating array capacity is equivalent to starting empty.
  const results = new Array<ParsedValue | null>(total);
  const engine = engineBusy ? null : getEngine();
  if (!engine) {
    for (let i = 0; i < total; i++) {
      results[i] = parseMeasurement(inputs[i], resolved.fallback);
    }
    return results;
  }
  const { outStatus, outValues, outV1, outV2, outUnit, outType, outU1, outU2 } = engine;
  runWasmChunks(engine, inputs, total, resolved, (chunkStart, count, _fbCount, raws) => {
    for (let slot = 0; slot < count; slot++) {
      const idx = chunkStart + slot;
      const status = outStatus[slot];
      if (status === STATUS_NULL) {
        results[idx] = null;
      } else if (status === STATUS_FALLBACK) {
        results[idx] = parseMeasurement(raws[slot], resolved.fallback);
      } else {
        results[idx] = buildObjectResult(
          outValues,
          outV1,
          outV2,
          outUnit,
          outType,
          outU1,
          outU2,
          slot,
          status,
          raws[slot]
        );
      }
    }
  });
  return results;
}

/**
 * Reads an array of measurement strings in bounded WebAssembly linear-memory batches,
 * writing results directly into columnar typed arrays with minimal JS object allocation.
 *
 * @throws When `inputs` is not an array or an option is invalid.
 */
export function parseMeasurementsColumnarWasm(
  inputs: readonly string[],
  options?: ParseOptions
): ColumnarMeasurements {
  assertInputsArray(inputs);
  const resolved = resolveOptions(options);
  const total = inputs.length;
  const values = new Float64Array(total);
  const units = new Uint8Array(total);
  const types = new Uint8Array(total);
  const valid = new Uint8Array(total);
  const engine = engineBusy ? null : getEngine();
  if (!engine) {
    for (let i = 0; i < total; i++) {
      const parsed = parseMeasurement(inputs[i], resolved.fallback);
      if (parsed) {
        values[i] = parsed.value;
        units[i] = UNIT_CODE_BY_NAME[parsed.unit as Unit];
        types[i] = parsed.type === 'weight' ? 2 : 1;
        valid[i] = 1;
      } else {
        values[i] = NaN;
      }
    }
    return { length: total, values, units, types, valid };
  }
  runWasmChunks(engine, inputs, total, resolved, (chunkStart, count, fbCount, raws) => {
    values.set(engine.outValues.subarray(0, count), chunkStart);
    units.set(engine.outUnit.subarray(0, count), chunkStart);
    types.set(engine.outType.subarray(0, count), chunkStart);
    valid.set(engine.outValid.subarray(0, count), chunkStart);
    const { fallbackSlots } = engine;
    for (let f = 0; f < fbCount; f++) {
      const slot = fallbackSlots[f];
      const idx = chunkStart + slot;
      const parsed = parseMeasurement(raws[slot], resolved.fallback);
      if (parsed) {
        values[idx] = parsed.value;
        units[idx] = UNIT_CODE_BY_NAME[parsed.unit as Unit];
        types[idx] = parsed.type === 'weight' ? 2 : 1;
        valid[idx] = 1;
      }
    }
  });
  return { length: total, values, units, types, valid };
}
