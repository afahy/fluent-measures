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
});
