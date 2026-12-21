import { readFileSync } from 'node:fs';
import { bench, describe } from 'vitest';
import { parseMeasurement, type ParseOptions } from '../src';

interface Entry {
  input: string;
  options?: ParseOptions;
  category: string;
}

const OPTIONS = { time: 100, warmupTime: 50 };
const PARSES = 100;

const EXAMPLES: [input: string, options?: ParseOptions][] = [
  ['6 ft'],
  ['150 lbs'],
  ['five foot ten', { type: 'height' }],
  ['eighty kilograms', { type: 'weight' }],
  ['5\' 11"', { type: 'height', normalizedUnit: 'cm' }],
  ['72', { defaultUnit: 'in' }],
  ['5 foots 10 inc', { fuzzy: true }],
  ['not a measurement'],
  ['weight 72,5 kg'],
  ['one hundred and fourty pounds', { fuzzy: true }],
  ['150 lbs - 180 lbs'],
  ['I drink 8 oz of water, weight 180 lbs'],
];

describe(`README.md and PARSING.md examples, ${PARSES} parses`, () => {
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

const corpus = new Map<string, Entry[]>();
for (const line of readFileSync('tests/corpus/measurements.jsonl', 'utf8').split('\n')) {
  if (!line) continue;
  const entry = JSON.parse(line) as Entry;
  corpus.set(entry.category, [...(corpus.get(entry.category) ?? []), entry]);
}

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
