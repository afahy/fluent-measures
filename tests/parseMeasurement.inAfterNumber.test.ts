import { describe, expect, it } from 'vitest';
import { parseMeasurement } from '../src';

describe('"N in" in ordinary text next to another measurement', () => {
  it.each(['6 ft and ranked 3 in the state', '6 ft, top 10 in the class'])(
    'rejects the complete entry %s (AFA-250)',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
    }
  );

  it.each([{ type: 'weight' }, { type: 'height' }, {}] as const)(
    'rejects 180 lbs, top 10 in the class with %j',
    options => {
      expect(parseMeasurement('180 lbs, top 10 in the class', options)).toBeNull();
    }
  );

  it('rejects unrelated network prose before a height', () => {
    expect(parseMeasurement('5G in the house, 6 ft')).toBeNull();
  });

  it('rejects ranked 72 in the state and 6 ft', () => {
    expect(parseMeasurement('ranked 72 in the state and 6 ft')).toBeNull();
  });

  it.each(['ranked 3 in the state and 6 ft', 'Top 10 in.the class'])('returns null for %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });
});
