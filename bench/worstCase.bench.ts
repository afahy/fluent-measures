import { bench, describe } from 'vitest';
import { parseMeasurement } from '../src';

const OPTIONS = { time: 100, warmupTime: 50 };
const PARSES = 100;
const MAX_LENGTH = 1000;

const TIMING_TESTS: [name: string, input: string][] = [
  ['periods before a letter', `${'.'.repeat(100_000)}a`],
  ['5 ft before periods', `5 ft ${'.'.repeat(100_000)}a`],
  ['semicolons before x kg-70.5', `${';'.repeat(200_000)}x kg-70.5`],
  [';a-1', ';a-1'.repeat(150_000)],
  [';kg-1', ';kg-1'.repeat(120_000)],
  ['.x-1', '.x-1'.repeat(150_000)],
  ['kg-1;', 'kg-1;'.repeat(120_000)],
  ['x-1;', 'x-1;'.repeat(150_000)],
  ['periods before 5, −11 in', `${'.'.repeat(16_000)}5, −11 in`],
  ['slashes before 5, −11 in', `${'/'.repeat(16_000)}5, −11 in`],
  ['periods before 5, ﹣11 in', `${'.'.repeat(16_000)}5, ﹣11 in`],
  ['slashes before 5, ﹣11 in', `${'/'.repeat(16_000)}5, ﹣11 in`],
  ['1’', '1’'.repeat(100_000)],
  ['letters before −5', `${'a'.repeat(100_000)}−5`],
  ['−1 and a space', '−1 '.repeat(50_000)],
  ['−a', '−a'.repeat(100_000)],
  ['1 and zeros before lbs', `1${'0'.repeat(100_000)} lbs`],
  ['kg: -5', 'kg: -5 '.repeat(20_000)],
  ['spaces in a bracket label', `(${' '.repeat(200_000)}in) 72`],
];

describe('timing test inputs', () => {
  for (const [name, input] of TIMING_TESTS) {
    bench(
      name,
      () => {
        parseMeasurement(input, { maxLength: Infinity });
      },
      OPTIONS
    );
  }
});

const atMaxLength = (unit: string): string =>
  unit.repeat(Math.ceil(MAX_LENGTH / unit.length)).slice(0, MAX_LENGTH);

describe(`inputs at maxLength, ${PARSES} parses`, () => {
  const unitless = '175'.padStart(MAX_LENGTH, '0');
  bench(
    'valid number with default unit cm',
    () => {
      for (let parse = 0; parse < PARSES; parse++)
        parseMeasurement(unitless, { defaultUnit: 'cm' });
    },
    OPTIONS
  );

  const paddedHeight = '5 ft 11 in'.padStart(MAX_LENGTH, '0');
  bench(
    'zero-padded feet with inches',
    () => {
      for (let parse = 0; parse < PARSES; parse++) parseMeasurement(paddedHeight);
    },
    OPTIONS
  );

  const paddedWeight = 'about ' + '5  kg'.padStart(MAX_LENGTH - 'about '.length, '0');
  bench(
    'zero-padded weight with repeated spaces before the unit',
    () => {
      for (let parse = 0; parse < PARSES; parse++) parseMeasurement(paddedWeight);
    },
    OPTIONS
  );

  const decimal = `5.${'0'.repeat(MAX_LENGTH - 6)}1 cm`;
  bench(
    'valid decimal',
    () => {
      for (let parse = 0; parse < PARSES; parse++) parseMeasurement(decimal);
    },
    OPTIONS
  );

  const prefix = '1/2 ft, ';
  const pair = prefix + '1/2 kg'.padStart(MAX_LENGTH - prefix.length, '0');
  bench(
    'two fractions with a zero-padded second measurement',
    () => {
      for (let parse = 0; parse < PARSES; parse++) parseMeasurement(pair, { type: 'height' });
    },
    OPTIONS
  );

  const invalidSuffix = '5x'.padStart(MAX_LENGTH, '0');
  bench(
    'digits followed by an unknown unit',
    () => {
      for (let parse = 0; parse < PARSES; parse++) parseMeasurement(invalidSuffix);
    },
    OPTIONS
  );

  for (const unit of [
    '5 ft 11 in ',
    '180 lbs, ',
    '1,5 ',
    'one hundred ',
    '1½ ',
    '5.5½ ',
    '½1 ',
    '1’',
    '1”',
    '−a',
    ';a-1',
    'kg: -5 ',
    ' ',
    'a',
    '1',
  ]) {
    const input = atMaxLength(unit);
    bench(
      JSON.stringify(unit),
      () => {
        for (let parse = 0; parse < PARSES; parse++) parseMeasurement(input);
      },
      OPTIONS
    );
  }
});
