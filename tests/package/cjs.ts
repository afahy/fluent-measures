import { createRequire } from 'node:module';
import { env } from 'node:process';

const load = createRequire(env.FLUENT_MEASURES_FROM ?? '');
const loaded = load('@afahy/fluent-measures') as typeof import('../../src');

export const {
  createMeasurementParser,
  parseMeasurement,
  parseMeasurements,
  parseMeasurementsColumnar,
  TYPE_CODES,
  UNIT_CODES,
} = loaded;
