import { describe, expect, it, vi } from 'vitest';
import type { ParsedValue, ParseOptions } from '../src';
import { CPU_LIMIT, fuzz, type FuzzRun } from './unicodeFuzz';

type Parse = (raw: string, options: ParseOptions) => unknown;

const parser = vi.hoisted((): { parse: Parse; cpuTime: number } => ({
  parse: () => null,
  cpuTime: 0,
}));

vi.mock('../src', () => ({
  parseMeasurement: (raw: string, options: ParseOptions): unknown => parser.parse(raw, options),
}));
vi.mock('node:process', async importOriginal => ({
  ...(await importOriginal<typeof import('node:process')>()),
  cpuUsage: (start?: unknown): { user: number; system: number } => ({
    user: start ? parser.cpuTime : 0,
    system: 0,
  }),
}));

const RUN = { runs: 20_000, seed: 7, timeLimit: 60_000 };
const resultWith =
  (part: Partial<ParsedValue>): Parse =>
  (raw, { type = 'height', normalizedUnit }) =>
    normalizedUnit
      ? null
      : { value: 5, unit: type === 'height' ? 'ft' : 'lb', type, matches: [], raw, ...part };
const throwsOn =
  (pattern: RegExp) =>
  (raw: string): null => {
    if (pattern.test(raw)) throw new Error('broken parser');
    return null;
  };

function failure(parse: Parse, change: Partial<FuzzRun> = {}): string {
  parser.parse = parse;
  parser.cpuTime = 0;
  try {
    fuzz({ ...RUN, ...change });
  } catch (error) {
    return (error as Error).message;
  }
  return 'no failure';
}

describe('the Unicode fuzz test with a broken parser', { timeout: 2 * RUN.timeLimit }, () => {
  it.each([
    ['a lone surrogate', /\p{Surrogate}/u, /^\p{Surrogate}$/u],
    ['a combining mark', /\p{M}/u, /^\p{M}$/u],
    ['a bidi control', /\p{Bidi_Control}/u, /^\p{Bidi_Control}$/u],
    ['a character above U+FFFF', /[\u{10000}-\u{10ffff}]/u, /^[\u{10000}-\u{10ffff}] ?$/u],
    ['a run of 1,000 equal characters', /(.)\1{999}/su, /^(.)\1{999}$/su],
    ['two periods', /\.\./, /^\.\.$/],
    ['10,000 characters', /^.{10000}/s, /^.{10000}$/s],
    ['a character inside 5 ft 11 in', /5 ft .11 in/su, /^5 ft .11 in$/su],
  ])('finds a throw on %s and prints the smallest input in ASCII', (_name, pattern, smallest) => {
    const message = failure(throwsOn(pattern));
    expect(message).toContain('broken parser');
    const printed = /Counterexample: \[(".*"),\{/.exec(message)?.[1] ?? '""';
    expect(printed).toMatch(/^[ -~]+$/);
    expect(JSON.parse(printed)).toMatch(smallest);
  });

  it.each([
    ['a value of 0', { value: 0 }],
    ['a negative value', { value: -5 }],
    ['an infinite value', { value: Infinity }],
    ['NaN', { value: NaN }],
    ['no unit', { unit: null }],
    ['a unit of the other type', { unit: 'kg' }],
  ] as const)('finds a result with %s', (_name, part) => {
    expect(failure(resultWith(part))).toContain('Property failed');
  });

  it('accepts valid results', () => {
    expect(failure(resultWith({}))).toBe('no failure');
  });

  it('finds a slow parse', () => {
    const slow = (raw: string): null => {
      parser.cpuTime = 1000 * (raw.includes('\u202e') ? CPU_LIMIT : CPU_LIMIT - 1);
      return null;
    };
    expect(failure(slow)).toContain('Counterexample: ["\\u202e",');
  });

  it('fails when the time limit stops it before the last run', () => {
    const slow = (): null => {
      const start = performance.now();
      while (performance.now() - start < 20);
      return null;
    };
    expect(failure(slow, { timeLimit: 10 })).toMatch(/interrupted after [1-9]\d* tests/);
  });

  it.each([
    ['a path with no input', { path: '0:99999' }, 'No input at path 0:99999 for seed 7'],
    ['a seed that is not a number', { seed: NaN }, 'Invalid seed NaN'],
    ['no runs', { runs: 0 }, 'number of runs 0'],
  ])('fails for %s', (_name, change, message) => {
    expect(failure(() => null, change)).toContain(message);
  });

  it('replays the smallest input from the printed seed and path', () => {
    const parse = throwsOn(/\p{Surrogate}/u);
    const message = failure(parse);
    const [, seed, path] = /\{ seed: (\d+), path: "([\d:]+)"/.exec(message) ?? [];
    expect(seed).toBe('7');
    const replay = failure(parse, { path });
    const counterexample = /Counterexample: .*/.exec(message)?.[0] ?? 'no counterexample';
    expect(replay).toContain('Property failed after 1 tests');
    expect(replay).toContain(counterexample);
  });
});
