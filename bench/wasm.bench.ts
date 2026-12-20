import { readFileSync } from 'node:fs';
import { bench, describe } from 'vitest';
import { parseMeasurement, type ParseOptions } from '../src';
import {
  parseMeasurementWasm,
  parseMeasurementsColumnarWasm,
  parseMeasurementsWasm,
} from '../src/wasm';

const OPTIONS = { time: 100, warmupTime: 50 };
const SINGLE_PARSES = 1000;

const SINGLES = [
  '175 cm',
  '180 lbs',
  '72.5 kg',
  '5\'11"',
  '5 ft 11 in',
  'hello world nothing here',
];

const PLAIN_ASCII = ['175 cm', '180 lbs', '5\'11"', '72.5 kg', '5 ft 11 in'];
const COMPLEX_POOL = ['5’11”', '72,5 kg', 'five foot ten', 'about 180 cm', '1,000 lbs'];
const INVALID_POOL = ['hello world nothing here', 'not a measurement', '150-180 lbs', ''];

const HEIGHT_CM_OPTIONS: ParseOptions = { normalizedUnit: 'cm', type: 'height' };

function makePlain(size: number): string[] {
  return Array.from({ length: size }, (_, i) => PLAIN_ASCII[i % PLAIN_ASCII.length]);
}

function makeMixed(size: number): string[] {
  let plainIndex = 0;
  let complexIndex = 0;
  let invalidIndex = 0;
  return Array.from({ length: size }, (_, i) => {
    const mod = i % 20;
    if (mod < 16) return PLAIN_ASCII[plainIndex++ % PLAIN_ASCII.length];
    if (mod < 19) return COMPLEX_POOL[complexIndex++ % COMPLEX_POOL.length];
    return INVALID_POOL[invalidIndex++ % INVALID_POOL.length];
  });
}

const corpusEntries = readFileSync('tests/corpus/measurements.jsonl', 'utf8')
  .split('\n')
  .filter(Boolean)
  .map(line => JSON.parse(line) as { input: string; options?: ParseOptions });

const corpusInputs = corpusEntries.map(entry => entry.input);
const plain100 = makePlain(100);
const plain10k = makePlain(10_000);
const mixed10k = makeMixed(10_000);

describe(`WASM single-call vs JS, ${SINGLE_PARSES} parses`, () => {
  for (const input of SINGLES) {
    bench(
      `JS ${input}`,
      () => {
        for (let i = 0; i < SINGLE_PARSES; i++) parseMeasurement(input);
      },
      OPTIONS
    );
    bench(
      `WASM ${input}`,
      () => {
        for (let i = 0; i < SINGLE_PARSES; i++) parseMeasurementWasm(input);
      },
      OPTIONS
    );
  }
});

describe('WASM batch and columnar workloads', () => {
  bench(
    'JS loop: 100 plain ASCII',
    () => {
      const out = new Array(plain100.length);
      for (let i = 0; i < plain100.length; i++) out[i] = parseMeasurement(plain100[i]);
    },
    OPTIONS
  );
  bench(
    'WASM batch: 100 plain ASCII',
    () => {
      parseMeasurementsWasm(plain100);
    },
    OPTIONS
  );
  bench(
    'WASM columnar: 100 plain ASCII',
    () => {
      parseMeasurementsColumnarWasm(plain100);
    },
    OPTIONS
  );

  bench(
    `JS loop: ${corpusEntries.length} corpus (single-call with per-entry options)`,
    () => {
      for (const { input, options } of corpusEntries) parseMeasurement(input, options);
    },
    OPTIONS
  );
  bench(
    `WASM single: ${corpusEntries.length} corpus (single-call with per-entry options)`,
    () => {
      for (const { input, options } of corpusEntries) parseMeasurementWasm(input, options);
    },
    OPTIONS
  );
  bench(
    `JS loop: ${corpusEntries.length} corpus strings (no options)`,
    () => {
      const out = new Array(corpusInputs.length);
      for (let i = 0; i < corpusInputs.length; i++) out[i] = parseMeasurement(corpusInputs[i]);
    },
    OPTIONS
  );
  bench(
    `WASM batch: ${corpusEntries.length} corpus strings (no options)`,
    () => {
      parseMeasurementsWasm(corpusInputs);
    },
    OPTIONS
  );
  bench(
    `WASM columnar: ${corpusEntries.length} corpus strings (no options)`,
    () => {
      parseMeasurementsColumnarWasm(corpusInputs);
    },
    OPTIONS
  );

  bench(
    'JS loop: 10,000 plain ASCII (no options)',
    () => {
      const out = new Array(plain10k.length);
      for (let i = 0; i < plain10k.length; i++) out[i] = parseMeasurement(plain10k[i]);
    },
    OPTIONS
  );
  bench(
    'WASM batch: 10,000 plain ASCII (no options)',
    () => {
      parseMeasurementsWasm(plain10k);
    },
    OPTIONS
  );
  bench(
    'WASM columnar: 10,000 plain ASCII (no options)',
    () => {
      parseMeasurementsColumnarWasm(plain10k);
    },
    OPTIONS
  );

  bench(
    'JS loop: 10,000 plain ASCII (height cm)',
    () => {
      const out = new Array(plain10k.length);
      for (let i = 0; i < plain10k.length; i++)
        out[i] = parseMeasurement(plain10k[i], HEIGHT_CM_OPTIONS);
    },
    OPTIONS
  );
  bench(
    'WASM batch: 10,000 plain ASCII (height cm)',
    () => {
      parseMeasurementsWasm(plain10k, HEIGHT_CM_OPTIONS);
    },
    OPTIONS
  );
  bench(
    'WASM columnar: 10,000 plain ASCII (height cm)',
    () => {
      parseMeasurementsColumnarWasm(plain10k, HEIGHT_CM_OPTIONS);
    },
    OPTIONS
  );

  bench(
    'JS loop: 10,000 mixed spreadsheet (80/15/5)',
    () => {
      const out = new Array(mixed10k.length);
      for (let i = 0; i < mixed10k.length; i++) out[i] = parseMeasurement(mixed10k[i]);
    },
    OPTIONS
  );
  bench(
    'WASM batch: 10,000 mixed spreadsheet (80/15/5)',
    () => {
      parseMeasurementsWasm(mixed10k);
    },
    OPTIONS
  );
  bench(
    'WASM columnar: 10,000 mixed spreadsheet (80/15/5)',
    () => {
      parseMeasurementsColumnarWasm(mixed10k);
    },
    OPTIONS
  );
});
