import { describe, expect, it, vi } from 'vitest';
import { parseMeasurement } from '../src';
import * as expression from '../src/expression';

describe('parser state', () => {
  it('holds no tokens before or after a parse', () => {
    expect(expression.tokens).toBeUndefined();
    expect(parseMeasurement('about 5 ft 11 in')).toMatchObject({ value: 71, unit: 'in' });
    expect(expression.tokens).toBeUndefined();
    expect(expression.texts).toBeUndefined();
  });

  it('holds no tokens after an error in the tokenizer or in the grammar', () => {
    const trim = vi.spyOn(String.prototype, 'trim').mockImplementation(() => {
      throw new Error('trim-boom');
    });
    try {
      expect(() => parseMeasurement('about 5 ft')).toThrow('trim-boom');
    } finally {
      trim.mockRestore();
    }
    expect(expression.tokens).toBeUndefined();
    expect(() =>
      expression.scan('70 kilos', false, () => {
        throw new Error('scan-boom');
      })
    ).toThrow('scan-boom');
    expect(expression.tokens).toBeUndefined();
  });

  it('checks the options of a call only when the call has options', () => {
    const isArray = vi.spyOn(Array, 'isArray');
    const checks: number[] = [];
    try {
      parseMeasurement('180 lbs');
      parseMeasurement('about 5 ft', undefined);
      checks.push(isArray.mock.calls.length);
      parseMeasurement('180 lbs', {});
      checks.push(isArray.mock.calls.length);
    } finally {
      isArray.mockRestore();
    }
    expect(checks).toEqual([0, 1]);
  });

  it('gives each nested scan its own tokens and position', () => {
    expect.assertions(3);
    const texts = expression.scan('5 ft', false, () => {
      expect(expression.skip(expression.kindAt())).toBe(true);
      const kind = expression.kindAt();
      const inner = expression.scan('about 70 kg', false, () => {
        expression.token(2);
        return [...expression.texts];
      });
      expect(expression.kindAt()).toBe(kind);
      return [[...expression.texts], inner];
    });
    expect(texts).toEqual([
      ['5', 'ft'],
      ['about', '70', 'kg'],
    ]);
  });
});
