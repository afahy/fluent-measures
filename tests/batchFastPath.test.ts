import { describe, expect, it, vi } from 'vitest';
import {
  parseMeasurements,
  parseMeasurementsColumnar,
  TYPE_CODES,
  UNIT_CODES,
  type ParseOptions,
} from '../src';
import * as tokenizer from '../src/tokenize';
import * as numbers from '../src/wordsToNumber';

describe('batch ASCII fast path', () => {
  it('parses plain ASCII batches without invoking openTokens, tokenize, or readNumberTokens', () => {
    const inputs = [
      '175 cm',
      '180 lbs',
      '5\'11"',
      '72.5 kg',
      '5 ft 11 in',
      '1 m 80 cm',
      '72',
      '0 lbs',
      '5 ft 12 in',
    ];
    const opts: ParseOptions = { defaultUnit: 'in' };
    const openSpy = vi.spyOn(tokenizer, 'openTokens');
    const tokenizeSpy = vi.spyOn(tokenizer, 'tokenize');
    const numberSpy = vi.spyOn(numbers, 'readNumberTokens');
    try {
      const objs = parseMeasurements(inputs, opts);
      const cols = parseMeasurementsColumnar(inputs, opts);
      expect(objs.map(item => item?.value ?? null)).toEqual([
        175,
        180,
        71,
        72.5,
        71,
        180,
        72,
        null,
        null,
      ]);
      expect(Array.from(cols.values)).toEqual([175, 180, 71, 72.5, 71, 180, 72, NaN, NaN]);
      expect(Array.from(cols.units)).toEqual([
        UNIT_CODES.cm,
        UNIT_CODES.lb,
        UNIT_CODES.in,
        UNIT_CODES.kg,
        UNIT_CODES.in,
        UNIT_CODES.cm,
        UNIT_CODES.in,
        UNIT_CODES.none,
        UNIT_CODES.none,
      ]);
      expect(Array.from(cols.types)).toEqual([
        TYPE_CODES.height,
        TYPE_CODES.weight,
        TYPE_CODES.height,
        TYPE_CODES.weight,
        TYPE_CODES.height,
        TYPE_CODES.height,
        TYPE_CODES.height,
        TYPE_CODES.none,
        TYPE_CODES.none,
      ]);
      expect(openSpy).not.toHaveBeenCalled();
      expect(tokenizeSpy).not.toHaveBeenCalled();
      expect(numberSpy).not.toHaveBeenCalled();
    } finally {
      openSpy.mockRestore();
      tokenizeSpy.mockRestore();
      numberSpy.mockRestore();
    }
  });

  it('falls back to the general parser only for non-ASCII or complex rows in a mixed batch', () => {
    const inputs = ['175 cm', '5’11”', '72,5 kg', '180 lbs', 'about 180 cm', 'N/A'];
    const openSpy = vi.spyOn(tokenizer, 'openTokens');
    try {
      const cols = parseMeasurementsColumnar(inputs);
      expect(Array.from(cols.values)).toEqual([175, 71, 72.5, 180, 180, NaN]);
      expect(Array.from(cols.units)).toEqual([
        UNIT_CODES.cm,
        UNIT_CODES.in,
        UNIT_CODES.kg,
        UNIT_CODES.lb,
        UNIT_CODES.cm,
        UNIT_CODES.none,
      ]);
      expect(openSpy).toHaveBeenCalledTimes(3);
    } finally {
      openSpy.mockRestore();
    }
  });
});
