import { readFileSync } from 'node:fs';
import { bench, describe } from 'vitest';
import * as parser from '../src';
import type { ParseOptions } from '../src';

const OPTIONS = { time: 100, warmupTime: 50 };
const ASCII_SAMPLES = ['175 cm', '180 lbs', '5\'11"', '72.5 kg', '5 ft 11 in'];
const MIXED_SAMPLES = [
  ...Array.from({ length: 16 }, (_, i) => ASCII_SAMPLES[i % ASCII_SAMPLES.length]),
  '5’11”',
  '72,5 kg',
  'about 180 cm',
  'N/A',
];

const NORMALIZED_HEIGHT: ParseOptions = { normalizedUnit: 'cm', type: 'height' };
const makeBatch = (samples: readonly string[], size: number): string[] =>
  Array.from({ length: size }, (_, i) => samples[i % samples.length]);

const corpusInputs = readFileSync('tests/corpus/measurements.jsonl', 'utf8')
  .trim()
  .split('\n')
  .map(line => (JSON.parse(line) as { input: string }).input);

const hasBatch = typeof parser.parseMeasurements === 'function';
const hasColumnar = typeof parser.parseMeasurementsColumnar === 'function';

function loopParse(inputs: readonly string[], options?: ParseOptions): unknown[] {
  const len = inputs.length;
  const out = new Array(len);
  for (let i = 0; i < len; i++) out[i] = parser.parseMeasurement(inputs[i], options);
  return out;
}

for (const size of [100, 10_000] as const) {
  const asciiBatch = makeBatch(ASCII_SAMPLES, size);

  describe(`batch ASCII plain (${size} items)`, () => {
    bench(
      'parseMeasurement loop',
      () => {
        loopParse(asciiBatch);
      },
      OPTIONS
    );
    if (hasBatch) {
      bench(
        'parseMeasurements',
        () => {
          parser.parseMeasurements(asciiBatch);
        },
        OPTIONS
      );
    }
    if (hasColumnar) {
      bench(
        'parseMeasurementsColumnar',
        () => {
          parser.parseMeasurementsColumnar(asciiBatch);
        },
        OPTIONS
      );
    }
  });

  describe(`batch ASCII normalized height (${size} items)`, () => {
    bench(
      'parseMeasurement loop',
      () => {
        loopParse(asciiBatch, NORMALIZED_HEIGHT);
      },
      OPTIONS
    );
    if (hasBatch) {
      bench(
        'parseMeasurements',
        () => {
          parser.parseMeasurements(asciiBatch, NORMALIZED_HEIGHT);
        },
        OPTIONS
      );
    }
    if (hasColumnar) {
      bench(
        'parseMeasurementsColumnar',
        () => {
          parser.parseMeasurementsColumnar(asciiBatch, NORMALIZED_HEIGHT);
        },
        OPTIONS
      );
    }
  });
}

describe(`batch full corpus (${corpusInputs.length} items)`, () => {
  bench(
    'parseMeasurement loop',
    () => {
      loopParse(corpusInputs);
    },
    OPTIONS
  );
  if (hasBatch) {
    bench(
      'parseMeasurements',
      () => {
        parser.parseMeasurements(corpusInputs);
      },
      OPTIONS
    );
  }
  if (hasColumnar) {
    bench(
      'parseMeasurementsColumnar',
      () => {
        parser.parseMeasurementsColumnar(corpusInputs);
      },
      OPTIONS
    );
  }
});

const shortInvalid = ['x', 'g', 'oz', 'x1', '..', '.', '0x10', 'n', 'zz', 'hello', 'abc', 'r'];
for (const [name, samples] of [
  ['short invalid fields', shortInvalid],
  ['short invalid fields without digits', shortInvalid.filter(field => !/\d/.test(field))],
  ['numbers with unsupported units', ['500 ml', '250 g', '12 stone', '8 oz', '1800 mm', '5 km']],
] as const) {
  const batch = makeBatch(samples, 10_000);
  describe(`batch ${name} (10000 items)`, () => {
    bench(
      'parseMeasurement loop',
      () => {
        loopParse(batch);
      },
      OPTIONS
    );
  });
}

const unitlessBatch = makeBatch(
  ['72', '180', '75', '172.5', '70.25', '190', '170.9', '60,5', '86', '198.25'],
  10_000
);
const defaultHeight: ParseOptions = { defaultUnit: 'cm' };

describe('batch with default unit cm (10000 items)', () => {
  if (hasBatch) {
    bench(
      'parseMeasurements',
      () => {
        parser.parseMeasurements(unitlessBatch, defaultHeight);
      },
      OPTIONS
    );
  }
  if (hasColumnar) {
    bench(
      'parseMeasurementsColumnar',
      () => {
        parser.parseMeasurementsColumnar(unitlessBatch, defaultHeight);
      },
      OPTIONS
    );
  }
});

const writtenBatch = unitlessBatch.map(input => `${input} cm`);

describe('batch with written cm and default unit cm (10000 items)', () => {
  if (hasBatch) {
    bench(
      'parseMeasurements',
      () => {
        parser.parseMeasurements(writtenBatch, defaultHeight);
      },
      OPTIONS
    );
  }
  if (hasColumnar) {
    bench(
      'parseMeasurementsColumnar',
      () => {
        parser.parseMeasurementsColumnar(writtenBatch, defaultHeight);
      },
      OPTIONS
    );
  }
});

const mixedBatch = makeBatch(MIXED_SAMPLES, 10_000);

describe('batch mixed spreadsheet 80/15/5 (10000 items)', () => {
  bench(
    'parseMeasurement loop',
    () => {
      loopParse(mixedBatch);
    },
    OPTIONS
  );
  if (hasBatch) {
    bench(
      'parseMeasurements',
      () => {
        parser.parseMeasurements(mixedBatch);
      },
      OPTIONS
    );
  }
  if (hasColumnar) {
    bench(
      'parseMeasurementsColumnar',
      () => {
        parser.parseMeasurementsColumnar(mixedBatch);
      },
      OPTIONS
    );
  }
});

if (hasColumnar) {
  describe('fixed-width columns (10000 items)', () => {
    const weights = Array.from({ length: 10_000 }, (_, i) => `${50 + (i % 50)} kg`.padStart(32));
    const mixed = weights.map((weight, i) => (i % 10 ? weight : ' '.repeat(32)));
    for (const [name, inputs] of [
      ['padded weights', weights],
      ['padded weights with blanks', mixed],
      ['26 spaces', makeBatch([' '.repeat(26)], weights.length)],
      ['27 spaces', makeBatch([' '.repeat(27)], weights.length)],
    ] as const) {
      bench(
        name,
        () => {
          parser.parseMeasurementsColumnar(inputs);
        },
        OPTIONS
      );
    }
  });

  describe('decimal columns (10000 items)', () => {
    const meters = Array.from(
      { length: 10_000 },
      (_, i) => `${((12_000 + i) / 10_000).toFixed(4)} m`
    );
    const pounds = Array.from(
      { length: 10_000 },
      (_, i) => `${((12_000 + i) / 100).toFixed(2)} lbs`
    );
    const inches = Array.from({ length: 10_000 }, (_, i) => `${((4_700 + i) / 100).toFixed(2)} in`);
    bench(
      'meters',
      () => {
        parser.parseMeasurementsColumnar(meters);
      },
      OPTIONS
    );
    bench(
      'pounds',
      () => {
        parser.parseMeasurementsColumnar(pounds);
      },
      OPTIONS
    );
    bench(
      'inches to centimeters',
      () => {
        parser.parseMeasurementsColumnar(inches, NORMALIZED_HEIGHT);
      },
      OPTIONS
    );
  });
}
