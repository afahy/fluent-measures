import { describe, expect, it, vi } from 'vitest';
import { parseMeasurement } from '../src';
import * as numbers from '../src/wordsToNumber';

describe('source defaults reuse the original numeric read', () => {
  it('reads plain ASCII digits on the fast path without readNumberTokens or parseDecimal', () => {
    const reader = vi.spyOn(numbers, 'readNumberTokens');
    const decimal = vi.spyOn(numbers, 'parseDecimal');
    try {
      expect(parseMeasurement('80', { defaultUnit: 'kg', normalizedUnit: 'kg' })).toMatchObject({
        value: 80,
        unit: 'kg',
        raw: '80',
      });
      expect(reader).not.toHaveBeenCalled();
      expect(decimal).not.toHaveBeenCalled();
    } finally {
      reader.mockRestore();
      decimal.mockRestore();
    }
  });

  it.each([
    ['72,5', 'kg', 'kg', 72.5, '72.5'],
    ['½', 'kg', 'kg', 0.5, '0.5'],
  ] as const)(
    'reads fallback single-token digit default %s once via parseDecimal without readNumberTokens',
    (raw, defaultUnit, normalizedUnit, value, expectedToken) => {
      const reader = vi.spyOn(numbers, 'readNumberTokens');
      const decimal = vi.spyOn(numbers, 'parseDecimal');
      try {
        expect(parseMeasurement(raw, { defaultUnit, normalizedUnit })).toMatchObject({
          value,
          unit: normalizedUnit,
          raw,
        });
        expect(reader).not.toHaveBeenCalled();
        expect(decimal).toHaveBeenCalledTimes(1);
        expect(decimal).toHaveBeenCalledWith(expectedToken);
      } finally {
        reader.mockRestore();
        decimal.mockRestore();
      }
    }
  );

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
