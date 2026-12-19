import { describe, expect, it, vi } from 'vitest';
import { parseMeasurement } from '../src';
import * as numbers from '../src/wordsToNumber';

describe('source defaults reuse the original numeric read', () => {
  it('reads plain ASCII digits on the fast path without readNumberTokens', () => {
    const reader = vi.spyOn(numbers, 'readNumberTokens');
    try {
      expect(parseMeasurement('80', { defaultUnit: 'kg', normalizedUnit: 'kg' })).toMatchObject({
        value: 80,
        unit: 'kg',
        raw: '80',
      });
      expect(reader).not.toHaveBeenCalled();
    } finally {
      reader.mockRestore();
    }
  });

  it.each([
    ['72,5', 'kg', 'kg', 72.5, ['72.5']],
    ['one point eight', 'm', 'cm', 180, ['one', 'point', 'eight']],
  ] as const)('reads %s only once', (raw, defaultUnit, normalizedUnit, value, expectedTokens) => {
    const reader = vi.spyOn(numbers, 'readNumberTokens');
    try {
      expect(parseMeasurement(raw, { defaultUnit, normalizedUnit })).toMatchObject({
        value,
        unit: normalizedUnit,
        raw,
      });
      expect(reader).toHaveBeenCalledTimes(1);
      expect(reader.mock.calls[0][0]).toEqual(expectedTokens);
    } finally {
      reader.mockRestore();
    }
  });
});
