import { describe, expect, it, vi } from 'vitest';
import { parseMeasurement } from '../src';
import * as numbers from '../src/wordsToNumber';

describe('source defaults reuse the original numeric read', () => {
  it.each([
    ['80', 'kg', 'kg', 80],
    ['one point eight', 'm', 'cm', 180],
  ] as const)('reads %s only once', (raw, defaultUnit, normalizedUnit, value) => {
    const reader = vi.spyOn(numbers, 'readNumberTokens');
    try {
      expect(parseMeasurement(raw, { defaultUnit, normalizedUnit })).toMatchObject({
        value,
        unit: normalizedUnit,
        raw,
      });
      expect(reader).toHaveBeenCalledTimes(1);
      expect(reader.mock.calls[0][0]).toEqual(raw.split(' '));
    } finally {
      reader.mockRestore();
    }
  });
});
