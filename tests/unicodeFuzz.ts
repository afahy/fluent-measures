import fc from 'fast-check';
import type { MeasurementType } from '../src';
import { expectValidResult, validOptions, WORDS } from './invariantModel';
import { parseWithin } from './timing';

const CPU_LIMIT = 1000;
const LONGEST_RUN = 50_000;

const MEASUREMENTS = [
  '5 ft 11 in',
  `5'11"`,
  '5’11”',
  '180 lbs',
  '1.8m',
  'kg: 72.5',
  'five foot ten',
];
const LONGEST_MEASUREMENT = Math.max(...MEASUREMENTS.map(({ length }) => length));
const SPACES = [' ', '\t', '\n', '\u00a0', '\u2003', '\u3000', '\ufeff'];
const JOINERS = ['\u200b', '\u200c', '\u200d', '\u2060', '\ufe0e', '\ufe0f', '\u00ad'];
const BIDI_CONTROLS = [
  '\u061c',
  '\u200e',
  '\u200f',
  '\u202a',
  '\u202c',
  '\u202e',
  '\u2066',
  '\u2069',
];
const COMBINING_MARKS = ['\u0301', '\u0338', '\u05b0', '\u093f', '\u20e3', '\u{1d165}'];
const LOOKALIKES = [...'’”‘“′″´ʹʺ−﹣–—⁄½¾⅓↉٣５．，／ｆｔ＇＂㎝㎏ⅧK²İſßﬁ'];

const codeUnit = (min: number, max: number): fc.Arbitrary<string> =>
  fc.integer({ min, max }).map(code => String.fromCharCode(code));

const piece = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom(...WORDS, ...MEASUREMENTS) },
  { weight: 4, arbitrary: fc.constantFrom(...SPACES) },
  {
    weight: 4,
    arbitrary: fc.constantFrom(...LOOKALIKES, ...COMBINING_MARKS, ...BIDI_CONTROLS, ...JOINERS),
  },
  { weight: 2, arbitrary: fc.string({ unit: 'binary', minLength: 1, maxLength: 4 }) },
  { weight: 1, arbitrary: fc.string({ unit: 'grapheme', minLength: 1, maxLength: 4 }) },
  { weight: 1, arbitrary: codeUnit(0xd800, 0xdfff) },
  { weight: 1, arbitrary: codeUnit(0, 0xffff) }
);

const repeated = (maxLength: number): fc.Arbitrary<string> =>
  fc
    .tuple(piece, fc.nat(maxLength))
    .map(([text, length]) => text.repeat(Math.ceil(length / text.length)).slice(0, length));

const mixture = fc
  .array(fc.oneof({ weight: 20, arbitrary: piece }, { weight: 1, arbitrary: repeated(1000) }), {
    maxLength: 8,
  })
  .map(pieces => pieces.join(''));

const editedMeasurement = fc
  .tuple(
    fc.constantFrom(...MEASUREMENTS),
    fc.nat(3 * LONGEST_MEASUREMENT),
    fc.array(fc.tuple(fc.nat(LONGEST_MEASUREMENT), piece), { maxLength: 3 })
  )
  .map(([measurement, length, edits]) =>
    edits.reduce(
      (raw, [at, text]) => raw.slice(0, at) + text + raw.slice(at),
      measurement.slice(0, length)
    )
  );

const longRun = fc.tuple(mixture, repeated(LONGEST_RUN), mixture).map(parts => parts.join(''));

const escaped = (raw: string): string =>
  JSON.stringify(raw).replace(
    /[^ -~]/g,
    unit => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`
  );

const input = fc
  .oneof(
    { weight: 100, arbitrary: mixture },
    { weight: 100, arbitrary: editedMeasurement },
    { weight: 1, arbitrary: longRun }
  )
  .map(raw => ({ raw, [fc.toStringMethod]: (): string => escaped(raw) }));

const options = fc
  .tuple(validOptions, fc.option(fc.constant(Infinity), { freq: 4, nil: undefined }))
  .map(([valid, maxLength]) => ({ ...valid, maxLength }));

export interface FuzzRun {
  runs: number;
  seed: number;
  path?: string;
  timeLimit: number;
}

export function fuzz({ runs, seed, path, timeLimit }: FuzzRun): {
  types: MeasurementType[];
  slowest: number;
} {
  const types = new Set<MeasurementType>();
  let slowest = 0;
  fc.assert(
    fc.property(input, options, ({ raw }, parseOptions) => {
      const result = parseWithin(raw, CPU_LIMIT, parseOptions, time => {
        slowest = Math.max(slowest, time);
      });
      if (result === null) return;
      types.add(result.type);
      expectValidResult(result, parseOptions);
    }),
    {
      numRuns: runs,
      seed,
      path,
      endOnFailure: path !== undefined,
      includeErrorInReport: true,
      plugins: [fc.interruptAfterTimeLimit(timeLimit, { failOnInterrupt: true })],
    }
  );
  return { types: [...types].sort(), slowest };
}
