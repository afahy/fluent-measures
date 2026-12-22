import { describe, expect, it } from 'vitest';
import { wordsToNumber } from './wordsToNumber';

describe('shared complete number reading', () => {
  it.each([
    ['five', 'and', 'eleven'],
    ['one', 'hundred', 'and', 'five', 'eleven'],
    ['one', 'hundred', 'and', 'two', 'hundred'],
    ['one', 'thousand', 'and', 'two', 'thousand'],
    ['5', '11'],
    ['twenty', 'zero'],
    ['twenty', 'and', 'zero'],
    ['five', 'and', 'eleven', 'point', 'five'],
    ['one', 'hundred', 'and', 'five', 'eleven', 'point', 'five'],
    ['one', 'and', 'two', 'point', 'five'],
    ['one', 'point', 'oh', 'five'],
    ['one', 'point', 'five', 'oh'],
    ['one', 'point', 'five', 'point', 'two'],
    ['one', 'point', 'and', 'five'],
    ['one', 'point', 'five', 'and', 'two'],
    ['one', 'point', '2.5'],
    ['1.5', 'point', 'two'],
    ['1.2.3'],
    ['.'],
    ['one', 'point', 'ten'],
    ['one', 'point'],
    ['one', 'point', 'and'],
  ] as const)('reads no number from the words %j', (...tokens) => {
    expect(wordsToNumber(tokens.join(' '))).toBeNull();
  });
  it.each([
    [['one', 'hundred', 'and', 'five'], 105],
    [['one', 'hundred', 'and', 'fifty'], 150],
    [['ten', 'and', 'one'], 11],
    [['zero'], 0],
    [['one', 'hundred', 'and', 'fifty', 'point', 'two', 'five'], 150.25],
    [['point', 'zero', 'zero', 'five'], 0.005],
    [['point', '005'], 0.005],
    [['one', 'point', '9'], 1.9],
    [['zero', 'point', 'zero'], 0],
  ] as const)('returns only the complete value for %j', (tokens, value) => {
    expect(wordsToNumber(tokens.join(' '))).toBe(value);
  });
  it('reads a decimal in capitals or with spaces after it, and no decimal before and', () => {
    expect(wordsToNumber('ONE POINT FIVE')).toBe(1.5);
    expect(wordsToNumber('one point five ')).toBe(1.5);
    expect(wordsToNumber('one point five and ')).toBeNull();
    expect(wordsToNumber('one point five and and')).toBeNull();
  });
});
