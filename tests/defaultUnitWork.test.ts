import { describe, expect, it, vi } from 'vitest';
import { parseMeasurement } from '../src';
import * as numbers from '../src/wordsToNumber';

describe('source defaults reuse the original numeric read', () => {
  it('reads single-token digit defaults once via parseDecimal without readNumberTokens', () => {
    const reader = vi.spyOn(numbers, 'readNumberTokens');
    const decimal = vi.spyOn(numbers, 'parseDecimal');
    try {
      expect(parseMeasurement('80', { defaultUnit: 'kg', normalizedUnit: 'kg' })).toMatchObject({
        value: 80,
        unit: 'kg',
        raw: '80',
      });
      expect(reader).not.toHaveBeenCalled();
      expect(decimal).toHaveBeenCalledTimes(1);
      expect(decimal).toHaveBeenCalledWith('80');
    } finally {
      reader.mockRestore();
      decimal.mockRestore();
    }
  });

  it('reads multi-token word defaults only once', () => {
    const reader = vi.spyOn(numbers, 'readNumberTokens');
    try {
      expect(
        parseMeasurement('one point eight', { defaultUnit: 'm', normalizedUnit: 'cm' })
      ).toMatchObject({
        value: 180,
        unit: 'cm',
        raw: 'one point eight',
      });
      expect(reader).toHaveBeenCalledTimes(1);
      expect(reader.mock.calls[0][0]).toEqual(['one', 'point', 'eight']);
    } finally {
      reader.mockRestore();
    }
  });
});
