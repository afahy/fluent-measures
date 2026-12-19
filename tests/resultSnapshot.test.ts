import { describe, expect, it } from 'vitest';
import { parseMeasurement, type ParseOptions } from '../src';

type Groups = readonly (readonly [weight: number, words: readonly string[]])[];

const NUMBERS: Groups = [
  [10, ['0', '1', '2', '5', '6', '11', '12', '70', '72', '80', '150', '180', '1000']],
  [4, ['5.5', '1.8', '1.75', '72.5', '.5', '0.75', '180.0', '5.11']],
  [3, ['1,000', '72,5', '1,234.5', '12,345', '1,8']],
  [3, ['1/2', '3/4', '5/2', '10/180', '½', '¼', '¾', '5½']],
  [
    5,
    [
      'five',
      'six',
      'eleven',
      'twelve',
      'seventy',
      'eighty',
      'one',
      'hundred',
      'zero',
      'one-eighty',
    ],
  ],
];

const UNITS: Groups = [
  [8, ['ft', 'feet', 'foot', 'in', 'inch', 'inches', 'cm', 'centimeter', 'centimeters']],
  [8, ['m', 'meter', 'meters', 'lb', 'lbs', 'pound', 'pounds']],
  [6, ['kg', 'kilo', 'kilos', 'kilogram', 'kilograms']],
  [3, ['st', 'stone', 'oz', 'ounces', 'g', 'grams']],
  [2, ['kilogams', 'fet', 'inchs', 'poundz', 'metres', 'centimetre', 'centimetres', '#']],
  [6, ["'", '"', "''", '’', '”', '‘', '“', '′', '″', '´']],
];

const OTHERS: Groups = [
  [3, ['and', 'a', 'half']],
  [3, ['-', '–', '−']],
  [3, ['(kg)', 'kg:', 'in=', 'in.', '(in)', 'm:', 'lbs:', 'height:', 'weight=']],
  [3, [',', ';', '&', '=', '5G']],
  [4, ['in', 'm', 'the', 'Top', 'tall', 'about', 'age', 'Oct', '1st']],
];

const JOINERS = [' ', ' ', '', '-', ','];

const OPTION_SETS: readonly (readonly [name: string, options: ParseOptions])[] = [
  ['-', {}],
  ['h', { type: 'height' }],
  ['w', { type: 'weight' }],
  ['cm', { normalizedUnit: 'cm' }],
  ['f2', { fuzzy: true }],
  ['hu', { type: 'height', defaultUnit: 'cm' }],
];

const INPUT_COUNT = 1800;

const METRE_INPUTS = [
  'metre',
  '1.8 metre',
  '1.8metre',
  '1 metre 80 cm',
  'metre: 1.8',
  '(metre) 1.8',
  '180 cm (1.8 metre)',
  '6 ft = 1.83 metre',
];

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeInputs(): string[] {
  const next = random(86);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)];
  const word = (groups: Groups): string => {
    let roll = next() * groups.reduce((sum, [weight]) => sum + weight, 0);
    return pick((groups.find(([weight]) => (roll -= weight) < 0) ?? groups[0])[1]);
  };
  const chunk = (): string => {
    const roll = next();
    if (roll < 0.6) return word(NUMBERS) + pick(JOINERS) + word(UNITS);
    return word(roll < 0.75 ? NUMBERS : roll < 0.85 ? UNITS : OTHERS);
  };
  const inputs = new Set<string>();
  while (inputs.size < INPUT_COUNT) {
    let input = chunk();
    for (let count = Math.floor(next() * 3); count > 0; count--) input += pick(JOINERS) + chunk();
    inputs.add(input);
  }
  return [...inputs, ...METRE_INPUTS];
}

function describeResult(raw: string, options: ParseOptions): string {
  try {
    const result = parseMeasurement(raw, options);
    if (!result) return 'null';
    const total = `${result.value} ${String(result.unit)}`;
    const parts = result.matches.map(({ value, unit }) => `${value} ${String(unit)}`).join(' + ');
    return `${total} ${result.type}${parts === total ? '' : ` = ${parts}`}`;
  } catch (error) {
    return `throws: ${error instanceof Error ? error.message : String(error)}`;
  }
}

describe('result snapshot', () => {
  it('gives the same result for each generated input and option set', async () => {
    const lines = makeInputs().flatMap(raw =>
      OPTION_SETS.map(([name, options]) => `${raw}\t${name}\t${describeResult(raw, options)}`)
    );
    await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot('__snapshots__/resultSnapshot.txt');
  });
});
