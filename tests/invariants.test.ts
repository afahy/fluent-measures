import fc from 'fast-check';
import { env } from 'node:process';
import { describe, expect, it } from 'vitest';
import { parseMeasurement, type MeasurementType, type ParseOptions, type Unit } from '../src';

const WORDS = [
  '5',
  '11',
  '180',
  '1.8',
  '72.5',
  '9'.repeat(400),
  `0.${'0'.repeat(330)}1`,
  `0.${'0'.repeat(322)}1`,
  `0.${'0'.repeat(323)}5`,
  '0',
  '-3',
  '1/2',
  '½',
  'five',
  'ten',
  'hundred',
  'and',
  'a',
  'half',
  'ft',
  'feet',
  'foot',
  "'",
  '"',
  'in',
  'inches',
  'cm',
  'm',
  'meters',
  'metres',
  'lb',
  'lbs',
  'pounds',
  '#',
  'kg',
  'kilos',
  '(kg)',
  'kg:',
  'st',
  'oz',
  'constructor',
  '__proto__',
  'toString',
  'was',
  'food',
  ',',
  ';',
  '-',
];

const UNITS: Record<MeasurementType, readonly Unit[]> = {
  height: ['ft', 'in', 'cm', 'm'],
  weight: ['lb', 'kg'],
};

const input = fc
  .array(fc.tuple(fc.constantFrom(' ', ''), fc.constantFrom(...WORDS)), {
    minLength: 1,
    maxLength: 6,
  })
  .map(pairs => pairs.map(([join, word], at) => (at ? join : '') + word).join(''));

const options: fc.Arbitrary<ParseOptions> = fc
  .record({
    type: fc.option(fc.constantFrom<MeasurementType>('height', 'weight'), { nil: undefined }),
    unitType: fc.constantFrom<MeasurementType>('height', 'weight'),
    unitAt: fc.nat(3),
    withUnit: fc.boolean(),
    withDefault: fc.boolean(),
    defaultAt: fc.nat(3),
    fuzzy: fc.option(fc.boolean(), { nil: undefined }),
  })
  .map(({ type, unitType, unitAt, withUnit, withDefault, defaultAt, fuzzy }) => {
    const units = UNITS[type ?? unitType];
    return {
      type,
      normalizedUnit: withUnit ? units[unitAt % units.length] : undefined,
      defaultUnit: withDefault ? units[defaultAt % units.length] : undefined,
      fuzzy,
    };
  });

const NUM_RUNS = env.STRYKER_MUTATOR_WORKER === undefined ? 2000 : 100;

describe('invariants', () => {
  it('never throws, and gives null or a finite value above 0 in a unit of its type', () => {
    expect.hasAssertions();
    const types: MeasurementType[] = [];
    fc.assert(
      fc.property(input, options, (raw, parseOptions) => {
        const result = parseMeasurement(raw, parseOptions);
        if (result === null) return;
        types.push(result.type);
        expect(typeof result.value).toBe('number');
        expect(Number.isFinite(result.value)).toBe(true);
        expect(result.value).toBeGreaterThan(0);
        expect(UNITS[result.type]).toContain(result.unit);
        expect(result.type).toBe(parseOptions.type ?? result.type);
        expect(result.unit).toBe(parseOptions.normalizedUnit ?? result.unit);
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
