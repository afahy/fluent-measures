import { describe, expect, it } from 'vitest';
import { readable, tokenTags } from './tokenView';

describe('curly closing quotes after a number', () => {
  it.each([
    ['“5’11””', ['other', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:in', 'other']],
    ['„5’11””', ['other', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:in', 'other']],
    ['”5’11””', ['other', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:in', 'other']],
    ['“five’ ten””', ['other', 'word:5', 'mark:ft', 'word:10', 'mark:in', 'other']],
    ['‘5’11’’’', ['other', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:ft', 'mark:ft', 'other']],
    ['‚5’11’’’', ['other', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:ft', 'mark:ft', 'other']],
    ['‚six’’', ['other', 'word:6', 'mark:ft', 'other']],
    ['“72” ”', ['other', 'int:72:2', 'mark:in', 'other']],
    ['‚six’ ’', ['other', 'word:6', 'mark:ft', 'other']],
    ['‚72’ kg', ['other', 'int:72:2', 'mark:ft', 'unit:kg']],
    ['72’ kg', ['int:72:2', 'mark:ft', 'unit:kg']],
    ['5½’ ft', ['dec:5.5', 'mark:ft', 'unit:ft']],
    ['“72” or 70”', ['other', 'int:72:2', 'mark:in', 'other', 'int:70:2', 'mark:in']],
    ['”72” or 70”', ['other', 'int:72:2', 'mark:in', 'other', 'int:70:2', 'mark:in']],
  ])('writes %s as the tokens of its marks', (raw, expected) => {
    expect(tokenTags(raw)).toEqual(readable(raw, expected));
  });

  it.each([
    ['‘5’11’’’', ['other', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:ft', 'mark:ft', 'other']],
    ['‚5’11’’’', ['other', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:ft', 'mark:ft', 'other']],
    ['72’’’', ['int:72:2', 'mark:ft', 'mark:ft', 'other']],
    ["72'''", ['int:72:2', 'mark:in', 'mark:ft']],
    ['72’’', ['int:72:2', 'mark:in']],
    ["''72''", ['mark:ft', 'mark:ft', 'int:72:2', 'mark:in']],
  ])('splits %s into marks', (raw, expected) => {
    expect(tokenTags(raw)).toEqual(readable(raw, expected));
  });
});
