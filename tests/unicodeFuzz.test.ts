import { env } from 'node:process';
import { describe, expect, it } from 'vitest';
import { fuzz } from './unicodeFuzz';

const { FUZZ_RUNS, FUZZ_SEED, FUZZ_PATH, STRYKER_MUTATOR_WORKER } = env;
const runs = Number(FUZZ_RUNS ?? (STRYKER_MUTATOR_WORKER === undefined ? 2000 : 100));
const seed = Number(FUZZ_SEED ?? 20261219);
const timeLimit = FUZZ_RUNS === undefined ? 60_000 : 20 * 60_000;
const readTypes = FUZZ_PATH === undefined ? ['height', 'weight'] : (expect.any(Array) as unknown);

describe('parseMeasurement with any Unicode string', () => {
  it(
    'never throws, is never slow, and gives null or a finite value above 0 in a unit of its type',
    { timeout: 2 * timeLimit },
    () => {
      const { parsed, types, slowest } = fuzz({ runs, seed, path: FUZZ_PATH, timeLimit });
      console.warn(`fuzz: ${parsed} inputs, seed ${seed}, slowest parse ${Math.round(slowest)} ms`);
      expect(types).toEqual(readTypes);
    }
  );
});
