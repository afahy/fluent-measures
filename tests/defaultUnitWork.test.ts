import { describe, expect, it } from 'vitest';
import { parseMeasurement } from '../src';
import { countWork } from './parserWork';

describe('source defaults read the number once', () => {
  it.each([
    ['80', 'kg', 'kg', 80],
    ['72,5', 'kg', 'kg', 72.5],
    ['½', 'kg', 'kg', 0.5],
    ['one point eight', 'm', 'cm', 180],
  ] as const)('reads the default %s in one scan', (raw, defaultUnit, normalizedUnit, value) => {
    const [result, work] = countWork(() => parseMeasurement(raw, { defaultUnit, normalizedUnit }));
    expect(result).toMatchObject({ value, unit: normalizedUnit, raw });
    expect(work.scans).toBe(1);
    expect(work.reads).toBeLessThan(60);
  });
});
