import { readFileSync } from 'node:fs';
import { bench, describe } from 'vitest';
import * as fm from '../src';
import type { ParseOptions } from '../src';
import { groupEntries, selectedPairs } from './corpus';

const { parseMeasurement } = fm;
const OPTIONS = { time: 100, warmupTime: 50 };
const PARSES = 100;

const EXAMPLES: [input: string, options?: ParseOptions][] = [
  ['6 ft'],
  ['150 lbs'],
  ['70 kilograms'],
  ['180㎝'],
  ['185#'],
  ['1 m 80 cm'],
  ['5′11″'],
  ['5½ ft'],
  ['5 1/2 ft'],
  ['5′ 11½″'],
  ['5 1/2 ft, 70 1/2 kg', { type: 'height' }],
  ['5½ ft, 70½ kg', { type: 'weight' }],
  ['height: 5’ 11” and 70 kg', { type: 'height' }],
  ['5 ft 11,5 in'],
  ['1 m 80,5 cm'],
  ['1,234 lbs'],
  ['five foot ten', { type: 'height' }],
  ['eighty kilograms', { type: 'weight' }],
  ['5\' 11"', { type: 'height', normalizedUnit: 'cm' }],
  ['72', { defaultUnit: 'in' }],
  ['5 foots 10 inc', { fuzzy: true }],
  ['not a measurement'],
  ['unknown value'],
  ['1.75 meters tall'],
  ['seventy kilograms'],
  ['weight 72,5 kg'],
  ['one hundred and fourty pounds', { fuzzy: true }],
  ['150 lbs - 180 lbs'],
  ['I drink 8 oz of water, weight 180 lbs'],
];

describe(`Typical measurements, ${PARSES} parses`, () => {
  for (const [input, options] of EXAMPLES) {
    bench(
      [input, ...(options ? [JSON.stringify(options)] : [])].join(' '),
      () => {
        for (let parse = 0; parse < PARSES; parse++) parseMeasurement(input, options);
      },
      OPTIONS
    );
  }
});

const corpus = groupEntries(readFileSync('tests/corpus/measurements.jsonl', 'utf8'));

describe('measurement corpus by category', () => {
  for (const [category, entries] of corpus) {
    bench(
      category,
      () => {
        for (const { input, options } of entries) parseMeasurement(input, options);
      },
      OPTIONS
    );
  }
});

if ('createMeasurementParser' in fm && typeof fm.createMeasurementParser === 'function') {
  const create = fm.createMeasurementParser;
  const selected = selectedPairs(corpus).map(({ input, options }) => ({
    input,
    parse: create(options),
  }));

  if (!selected.length) throw new Error('Missing multiple measurements with selectors');
  describe('prepared parsers without caching', () => {
    const weight = create({ type: 'weight' });
    bench(
      `compact height/weight pair, ${PARSES} parses`,
      () => {
        for (let parse = 0; parse < PARSES; parse++) weight('175cm/70kg');
      },
      OPTIONS
    );

    bench(
      'accepted height and weight pairs with a selector',
      () => {
        for (const { input, parse } of selected) parse(input);
      },
      OPTIONS
    );
  });
}
