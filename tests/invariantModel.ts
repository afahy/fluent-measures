import fc from 'fast-check';
import { expect } from 'vitest';
import type { MeasurementType, ParsedValue, ParseOptions, Unit } from '../src';

export const WORDS = [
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

export const validOptions: fc.Arbitrary<ParseOptions> = fc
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

export function expectValidResult(result: ParsedValue, options: ParseOptions): void {
  expect(typeof result.value).toBe('number');
  expect(Number.isFinite(result.value)).toBe(true);
  expect(result.value).toBeGreaterThan(0);
  expect(UNITS[result.type]).toContain(result.unit);
  expect(result.type).toBe(options.type ?? result.type);
  expect(result.unit).toBe(options.normalizedUnit ?? result.unit);
}
