import { describe, expect, it, vi } from 'vitest';
import { parseMeasurement } from '../src';
import * as numberSpan from '../src/numberSpan';
import * as tokenizer from '../src/tokenize';

describe('source defaults reuse the original numeric read', () => {
  it('reads plain ASCII digits on the fast path without openTokens or readNumberSpan', () => {
    const open = vi.spyOn(tokenizer, 'openTokens');
    const reader = vi.spyOn(numberSpan, 'readNumberSpan');
    try {
      expect(parseMeasurement('80', { defaultUnit: 'kg', normalizedUnit: 'kg' })).toMatchObject({
        value: 80,
        unit: 'kg',
        raw: '80',
      });
      expect(open).not.toHaveBeenCalled();
      expect(reader).not.toHaveBeenCalled();
    } finally {
      open.mockRestore();
      reader.mockRestore();
    }
  });

  it.each([
    ['72,5', 'kg', 'kg', 72.5],
    ['½', 'kg', 'kg', 0.5],
  ] as const)(
    'reads fallback single-token digit default %s directly from typed lanes without readNumberSpan',
    (raw, defaultUnit, normalizedUnit, value) => {
      const open = vi.spyOn(tokenizer, 'openTokens');
      const reader = vi.spyOn(numberSpan, 'readNumberSpan');
      try {
        expect(parseMeasurement(raw, { defaultUnit, normalizedUnit })).toMatchObject({
          value,
          unit: normalizedUnit,
          raw,
        });
        expect(open).toHaveBeenCalledTimes(1);
        expect(reader).not.toHaveBeenCalled();
      } finally {
        open.mockRestore();
        reader.mockRestore();
      }
    }
  );

  it('reads multi-token word defaults only once', () => {
    const reader = vi.spyOn(numberSpan, 'readNumberSpan');
    try {
      expect(
        parseMeasurement('one point eight', { defaultUnit: 'm', normalizedUnit: 'cm' })
      ).toMatchObject({
        value: 180,
        unit: 'cm',
        raw: 'one point eight',
      });
      expect(reader).toHaveBeenCalledTimes(1);
      expect(reader).toHaveBeenCalledWith(false);
    } finally {
      reader.mockRestore();
    }
  });
});
