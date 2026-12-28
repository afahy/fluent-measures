import { describe, expect, it } from 'vitest';
import { Bit, K, WORDS } from '../src/words';

type BitName = keyof typeof Bit;
type BitKinds = {
  readonly [Name in BitName]: readonly [(typeof Bit)[Name], (typeof K)[Name]];
};

const BIT_KINDS: BitKinds = {
  Word: [Bit.Word, K.Word],
  And: [Bit.And, K.And],
  Comma: [Bit.Comma, K.Comma],
  Period: [Bit.Period, K.Period],
  Hyphen: [Bit.Hyphen, K.Hyphen],
  Slash: [Bit.Slash, K.Slash],
  Colon: [Bit.Colon, K.Colon],
  Open: [Bit.Open, K.Open],
  Close: [Bit.Close, K.Close],
  Im: [Bit.Im, K.Im],
  Minus: [Bit.Minus, K.Minus],
  Tall: [Bit.Tall, K.Tall],
  I: [Bit.I, K.I],
  Am: [Bit.Am, K.Am],
  My: [Bit.My, K.My],
  About: [Bit.About, K.About],
  Weigh: [Bit.Weigh, K.Weigh],
};

describe('word kind bit masks', () => {
  it.each(Object.entries(BIT_KINDS))(
    'keeps %s as 1 << Bit, as learn and skipBit require',
    (_name, [bit, kind]) => {
      expect(kind).toBe(1 << bit);
    }
  );

  it('keeps Spoken and Numeric as the low eight kind bits', () => {
    const spoken = K.Word | K.Times | K.And | K.A | K.An | K.Half | K.Point;
    expect(K.Spoken).toBe(254);
    expect(K.Numeric).toBe(255);
    expect(K.Spoken).toBe(K.Numeric - K.Number);
    expect(K.Spoken).toBe(spoken);
    expect(K.Numeric).toBe(K.Number | K.Spoken);
  });

  it('keeps learned number words on 1 << Bit.Word and distinct from K.Times', () => {
    const wordBit = 1 << Bit.Word;
    expect(WORDS.get('one')?.kind).toBe(wordBit);
    expect(WORDS.get('one')?.kind).toBe(K.Word);
    expect(WORDS.get('hundred')?.kind).toBe(K.Times);
    expect(WORDS.get('hundred')?.kind).not.toBe(wordBit);
    expect(K.Times).not.toBe(wordBit);
  });
});
