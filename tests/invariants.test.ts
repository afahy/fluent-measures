import fc from 'fast-check';
import { env } from 'node:process';
import { describe, expect, it } from 'vitest';
import { parseMeasurement, type MeasurementType } from '../src';
import { expectValidResult, validOptions, WORDS } from './invariantModel';

const input = fc
  .array(fc.tuple(fc.constantFrom(' ', ''), fc.constantFrom(...WORDS)), {
    minLength: 1,
    maxLength: 6,
  })
  .map(pairs => pairs.map(([join, word], at) => (at ? join : '') + word).join(''));

const NUM_RUNS = env.STRYKER_MUTATOR_WORKER === undefined ? 2000 : 100;

describe('invariants', () => {
  it('never throws, and gives null or a finite value above 0 in a unit of its type', () => {
    expect.hasAssertions();
    const types: MeasurementType[] = [];
    fc.assert(
      fc.property(input, validOptions, (raw, parseOptions) => {
        const result = parseMeasurement(raw, parseOptions);
        if (result === null) return;
        types.push(result.type);
        expectValidResult(result, parseOptions);
      }),
      {
        numRuns: NUM_RUNS,
        seed: 26,
        examples: [
          [`0.${'0'.repeat(322)}1`, { type: 'height', defaultUnit: 'in', normalizedUnit: 'ft' }],
          [`0.${'0'.repeat(322)}1`, { type: 'height', defaultUnit: 'in', normalizedUnit: 'm' }],
          [`0.${'0'.repeat(323)}5`, { type: 'weight', defaultUnit: 'lb', normalizedUnit: 'kg' }],
        ],
      }
    );
    expect(types).toContain('height');
    expect(types).toContain('weight');
  });
});
