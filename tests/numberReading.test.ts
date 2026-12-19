import { describe, expect, it } from 'vitest';
import { readNumberTokens, wordsToNumber } from '../src/wordsToNumber';

describe('shared complete number reading', () => {
  it.each([
    [['five', 'and', 'eleven'], 2],
    [['one', 'hundred', 'and', 'five', 'eleven'], 4],
    [['one', 'hundred', 'and', 'two', 'hundred'], 4],
    [['one', 'thousand', 'and', 'two', 'thousand'], 4],
    [['5', '11'], 1],
    [['twenty', 'zero'], 1],
    [['twenty', 'and', 'zero'], 2],
    [['five', 'and', 'eleven', 'point', 'five'], 2],
    [['one', 'hundred', 'and', 'five', 'eleven', 'point', 'five'], 4],
    [['one', 'and', 'two', 'point', 'five'], 2],
    [['one', 'point', 'oh', 'five'], 2],
    [['one', 'point', 'five', 'oh'], 3],
    [['one', 'point', 'five', 'point', 'two'], 3],
    [['one', 'point', 'and', 'five'], 2],
    [['one', 'point', 'five', 'and', 'two'], 3],
    [['one', 'point', '2.5'], 2],
    [['1.5', 'point', 'two'], 1],
    [['1.2.3'], 0],
    [['.'], 0],
    [['one', 'point', 'ten'], 2],
    [['one', 'point'], 2],
    [['one', 'point', 'and'], 2],
  ] as const)('keeps the supplied-token failure coordinate in %j', (tokens, invalidAt) => {
    expect(readNumberTokens(tokens)).toEqual({ value: null, invalidAt });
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
    [['one', 'point', 'five', 'and', 'and'], 1.5],
  ] as const)('returns only the complete value for %j', (tokens, value) => {
    expect(readNumberTokens(tokens)).toEqual({ value, invalidAt: tokens.length });
    expect(wordsToNumber(tokens.join(' '))).toBe(value);
  });
  it('keeps decimal adapter casing and trailing-space compatibility', () => {
    expect(wordsToNumber('ONE POINT FIVE')).toBe(1.5);
    expect(wordsToNumber('one point five ')).toBe(1.5);
    expect(wordsToNumber('one point five and ')).toBeNull();
  });

  it('matches sparse token array handling without throwing', () => {
    const leadingHole = new Array<string>(2);
    leadingHole[1] = 'one';
    expect(readNumberTokens(leadingHole)).toEqual({ value: 1, invalidAt: 2 });

    const middleHole = new Array<string>(3);
    middleHole[0] = 'twenty';
    middleHole[2] = 'one';
    expect(readNumberTokens(middleHole)).toEqual({ value: 21, invalidAt: 3 });

    const decimalHole = new Array<string>(4);
    decimalHole[0] = 'one';
    decimalHole[1] = 'point';
    decimalHole[3] = 'five';
    expect(readNumberTokens(decimalHole)).toEqual({ value: null, invalidAt: 2 });

    const leadingPointHole = new Array<string>(3);
    leadingPointHole[0] = 'point';
    leadingPointHole[2] = 'five';
    expect(readNumberTokens(leadingPointHole)).toEqual({ value: null, invalidAt: 1 });
  });
});
