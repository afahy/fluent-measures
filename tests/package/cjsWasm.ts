import { createRequire } from 'node:module';
import { env } from 'node:process';

const load = createRequire(env.FLUENT_MEASURES_FROM ?? '');
const loaded = load('@afahy/fluent-measures/wasm') as typeof import('../../src/wasm');

export const {
  CODE_TO_TYPE,
  CODE_TO_UNIT,
  getWasmBinary,
  isWasmSupported,
  parseMeasurementWasm,
  parseMeasurementsColumnarWasm,
  parseMeasurementsWasm,
} = loaded;
