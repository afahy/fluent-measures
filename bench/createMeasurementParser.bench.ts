import { bench, describe } from 'vitest';
import * as fm from '../src';
import type { ParseOptions } from '../src';

const OPTIONS = { time: 100, warmupTime: 50 };
const PARSES = 100;

const HEIGHT_OPTIONS: ParseOptions = {
  type: 'height',
  normalizedUnit: 'cm',
  defaultUnit: 'cm',
  fuzzy: false,
  maxLength: 1000,
};
const WEIGHT_OPTIONS: ParseOptions = { normalizedUnit: 'kg' };
const PAIR_OPTIONS: ParseOptions = { type: 'height', normalizedUnit: 'cm' };

const CASES: [label: string, input: string, options: ParseOptions][] = [
  ['175 cm (full height options)', '175 cm', HEIGHT_OPTIONS],
  ['180 lbs (normalizedUnit kg)', '180 lbs', WEIGHT_OPTIONS],
  ['five feet eleven inches (height options)', 'five feet eleven inches', HEIGHT_OPTIONS],
  ['5\'11", 180 lbs (pair height cm)', '5\'11", 180 lbs', PAIR_OPTIONS],
];

describe(`parseMeasurement with options, ${PARSES} parses`, () => {
  for (const [label, input, options] of CASES) {
    bench(
      label,
      () => {
        for (let parse = 0; parse < PARSES; parse++) fm.parseMeasurement(input, options);
      },
      OPTIONS
    );
  }
});

if ('createMeasurementParser' in fm && typeof fm.createMeasurementParser === 'function') {
  const create = fm.createMeasurementParser;

  describe(`createMeasurementParser pre-validated (uncached), ${PARSES} parses`, () => {
    for (const [label, input, options] of CASES) {
      const parser = create(options);
      bench(
        label,
        () => {
          for (let parse = 0; parse < PARSES; parse++) parser(input);
        },
        OPTIONS
      );
    }
  });

  describe(`createMeasurementParser cached hit, ${PARSES} parses`, () => {
    for (const [label, input, options] of CASES) {
      const parser = create({ ...options, cacheSize: 256 });
      parser(input);
      bench(
        label,
        () => {
          for (let parse = 0; parse < PARSES; parse++) parser(input);
        },
        OPTIONS
      );
    }
  });

  describe(`createMeasurementParser cached miss, ${PARSES} parses`, () => {
    const uniqueInputs = Array.from({ length: PARSES }, (_, index) => `${100 + index} cm`);
    bench(
      '100 unique heights (cacheSize 32, evicting)',
      () => {
        const parser = create({ ...HEIGHT_OPTIONS, cacheSize: 32 });
        for (let parse = 0; parse < PARSES; parse++) parser(uniqueInputs[parse]);
      },
      OPTIONS
    );
  });
}
