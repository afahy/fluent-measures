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

const WORKING_SET = [
  '175 cm',
  '180 cm',
  '5\' 11"',
  '6 ft',
  '1.82 m',
  'five feet eleven inches',
  '5 ft 9 in',
  'not a measurement',
];

export let sink = 0;

describe(`parseMeasurement with options, ${PARSES} parses`, () => {
  for (const [label, input, options] of CASES) {
    bench(
      label,
      () => {
        let total = 0;
        for (let parse = 0; parse < PARSES; parse++) {
          const result = fm.parseMeasurement(input, options);
          if (result) total += result.value;
        }
        sink = total;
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
          let total = 0;
          for (let parse = 0; parse < PARSES; parse++) {
            const result = parser(input);
            if (result) total += result.value;
          }
          sink = total;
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
          let total = 0;
          for (let parse = 0; parse < PARSES; parse++) {
            const result = parser(input);
            if (result) total += result.value;
          }
          sink = total;
        },
        OPTIONS
      );
    }

    const workingSetParser = create({ ...HEIGHT_OPTIONS, cacheSize: 256 });
    for (const entry of WORKING_SET) workingSetParser(entry);
    bench(
      '8-key rotating working set (height options)',
      () => {
        let total = 0;
        for (let parse = 0; parse < PARSES; parse++) {
          const result = workingSetParser(WORKING_SET[parse & 7]);
          if (result) total += result.value;
        }
        sink = total;
      },
      OPTIONS
    );
  });

  describe(`createMeasurementParser cached miss (steady-state evicting), ${PARSES} parses`, () => {
    const uniqueInputs = Array.from({ length: PARSES }, (_, index) => `${100 + index} cm`);
    const evictingParser = create({ ...HEIGHT_OPTIONS, cacheSize: 32 });
    for (let i = 0; i < 32; i++) evictingParser(uniqueInputs[i]);
    bench(
      '100 unique heights (cacheSize 32, pre-warmed)',
      () => {
        let total = 0;
        for (let parse = 0; parse < PARSES; parse++) {
          const result = evictingParser(uniqueInputs[parse]);
          if (result) total += result.value;
        }
        sink = total;
      },
      OPTIONS
    );
  });
}
