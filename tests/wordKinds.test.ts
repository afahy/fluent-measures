import { describe, expect, it } from 'vitest';
import { Bit, K } from '../src/words';

describe('word kind bit masks', () => {
  it.each([
    ['Word', Bit.Word, K.Word],
    ['And', Bit.And, K.And],
    ['Comma', Bit.Comma, K.Comma],
    ['Period', Bit.Period, K.Period],
    ['Hyphen', Bit.Hyphen, K.Hyphen],
    ['Slash', Bit.Slash, K.Slash],
    ['Colon', Bit.Colon, K.Colon],
    ['Open', Bit.Open, K.Open],
    ['Close', Bit.Close, K.Close],
    ['Im', Bit.Im, K.Im],
    ['Minus', Bit.Minus, K.Minus],
    ['Tall', Bit.Tall, K.Tall],
    ['I', Bit.I, K.I],
    ['Am', Bit.Am, K.Am],
    ['My', Bit.My, K.My],
    ['About', Bit.About, K.About],
    ['Weigh', Bit.Weigh, K.Weigh],
  ] as const)('keeps %s as 1 << Bit, as learn and skipBit require', (_name, bit, kind) => {
    expect(kind).toBe(1 << bit);
  });

  it('keeps Spoken and Numeric as the low eight kind bits', () => {
    expect(K.Spoken).toBe(254);
    expect(K.Numeric).toBe(255);
    expect(K.Spoken).toBe(K.Numeric - K.Number);
  });

  it('fails when a shared mask drifts from its Bit shift, as in a #324 regression', () => {
    expect(4 === 1 << Bit.Word).toBe(false);
    expect(K.Word).toBe(1 << Bit.Word);
  });
});
