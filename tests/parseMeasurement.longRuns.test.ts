import { describe, expect, it } from 'vitest';
import { parseMeasurement } from '../src';
import { parseWithin, underStryker } from './timing';

describe('long runs of periods and semicolons', () => {
  const run = (mark: string): string => mark.repeat(100_000);

  it('returns null for a long run of periods before a letter', () => {
    expect(parseWithin(`${run('.')}a`, 500, { maxLength: Infinity })).toBeNull();
  });

  it('rejects 5 ft before a long run of periods', () => {
    expect(parseWithin(`5 ft ${run('.')}a`, 500, { maxLength: Infinity })).toBeNull();
  });

  it.skipIf(underStryker)('returns null for a long run of semicolons before x kg-70.5', () => {
    expect(
      parseWithin(`${';'.repeat(200_000)}x kg-70.5`, 4000, { maxLength: Infinity })
    ).toBeNull();
  });

  const tokens: [string, number][] = [
    [';a-1', 150_000],
    [';kg-1', 120_000],
    ['.x-1', 150_000],
    ['kg-1;', 120_000],
    ['x-1;', 150_000],
  ];

  it.each(tokens)('returns null for a short token of %s repeated 3 times', part => {
    expect(parseMeasurement(part.repeat(3))).toBeNull();
  });

  it.skipIf(underStryker).each(tokens)(
    'returns null for a long token of %s repeated %i times',
    { timeout: 30_000 },
    (part, count) => {
      expect(parseWithin(part.repeat(count), 12_000, { maxLength: Infinity })).toBeNull();
    }
  );

  it('rejects signs after words and numbers with a second period', () => {
    expect(parseMeasurement('a a −1−1')).toBeNull();
    expect(parseMeasurement('one. one. one.')).toBeNull();
    expect(parseMeasurement('5.. kg')).toBeNull();
    expect(parseMeasurement('one.. kg')).toBeNull();
  });

  it.skipIf(underStryker).each([
    ['signs after words', `${'a '.repeat(50_000)}${'−1'.repeat(50_000)}`],
    ['number words with periods', 'one. '.repeat(300_000)],
    ['decimals with periods', '1.5. '.repeat(300_000)],
  ])('bounds a long run of %s', (_name, raw) => {
    expect(parseWithin(raw, 500, { maxLength: Infinity })).toBeNull();
  });

  it.skipIf(underStryker)('bounds alternating letter-digit runs after a valid prefix', () => {
    expect(parseWithin(`5 ft ${'a5'.repeat(40_000)}`, 500, { maxLength: Infinity })).toBeNull();
  });

  it.skipIf(underStryker)('bounds long fuzzy suffix runs after an invalid separator', () => {
    expect(
      parseWithin(`kg-1;${'a'.repeat(200_000)}`, 500, { fuzzy: true, maxLength: Infinity })
    ).toBeNull();
  });

  it.skipIf(underStryker)('bounds long trailing spaces after a valid measurement', () => {
    expect(parseWithin(`70 kg${' '.repeat(200_000)}`, 500, { maxLength: Infinity })).toMatchObject({
      value: 70,
      unit: 'kg',
    });
  });

  it.skipIf(underStryker)('bounds repeated curly apostrophes after a leading digit', () => {
    expect(parseWithin('1’'.repeat(100_000), 500, { maxLength: Infinity })).toBeNull();
  });
});
