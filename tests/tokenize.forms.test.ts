import { describe, expect, it } from 'vitest';
import { tokenize } from '../src/tokenize';
import { parseWithin, underStryker } from './timing';
import { readable, tokenTags } from './tokenView';

describe('tokenize: character forms', () => {
  it.each([
    ['5’11”', ['int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['5′11″', ['int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['5ʹ11ʺ', ['int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['‘5’ 11′′', ['other', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['‘5’ 11´´', ['other', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['‘5’ 11ʹʹ', ['other', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ["‘5’ 11′'", ['other', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ["‘5’ 11'′", ['other', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['5´11´´', ['int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['１８０ｃｍ', ['int:180:3', 'unit:cm']],
    ['180 ㎝', ['int:180:3', 'unit:cm']],
    ['70 ㎏', ['int:70:2', 'unit:kg']],
    ['‘tall’ 5’11”', ['other', 'tall', 'other', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['5’11’’', ['int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['72” or 70”', ['int:72:2', 'mark:in', 'other', 'int:70:2', 'mark:in']],
    ['“72” or 70”', ['other', 'int:72:2', 'mark:in', 'other', 'int:70:2', 'mark:in']],
    ['”72” or 70”', ['other', 'int:72:2', 'mark:in', 'other', 'int:70:2', 'mark:in']],
    ['72 ” or 70 ”', ['int:72:2', 'mark:in', 'other', 'int:70:2', 'mark:in']],
    ['seventy” or eighty”', ['word:70', 'mark:in', 'other', 'word:80', 'mark:in']],
    [
      'six and a half ” or seven ”',
      ['word:6', 'and', 'a', 'half', 'mark:in', 'other', 'word:7', 'mark:in'],
    ],
    ['5½” or 6¼”', ['dec:5.5', 'mark:in', 'other', 'dec:6.25', 'mark:in']],
    ['“5 ft 11”', ['other', 'int:5:1', 'unit:ft', 'int:11:2', 'mark:in']],
    ['„5 ft 11”', ['other', 'int:5:1', 'unit:ft', 'int:11:2', 'mark:in']],
    ['”5 ft 11”', ['other', 'int:5:1', 'unit:ft', 'int:11:2', 'mark:in']],
    ['‚5 ft 11’', ['other', 'int:5:1', 'unit:ft', 'int:11:2', 'mark:ft']],
    ['„1 m 80”', ['other', 'int:1:1', 'unit:m!', 'int:80:2', 'mark:in']],
    ['”1 m 80”', ['other', 'int:1:1', 'unit:m!', 'int:80:2', 'mark:in']],
    ['‚1 m 80’', ['other', 'int:1:1', 'unit:m!', 'int:80:2', 'mark:ft']],
    ['„72” kg', ['other', 'int:72:2', 'mark:in', 'unit:kg']],
    ['‚72’ kg', ['other', 'int:72:2', 'mark:ft', 'unit:kg']],
    ['‘5 ft 11’', ['other', 'int:5:1', 'unit:ft', 'int:11:2', 'mark:ft']],
    ['“1 m 80”', ['other', 'int:1:1', 'unit:m!', 'int:80:2', 'mark:in']],
    ['‘1 m 80’', ['other', 'int:1:1', 'unit:m!', 'int:80:2', 'mark:ft']],
    ['“kg 72.5”', ['other', 'unit:kg', 'dec:72.5', 'mark:in']],
    ['72’ kg', ['int:72:2', 'mark:ft', 'unit:kg']],
    ['5½’ ft', ['dec:5.5', 'mark:ft', 'unit:ft']],
    ['−5 ft', ['-', 'int:5:1', 'unit:ft']],
    ['﹣5 ft', ['-', 'int:5:1', 'unit:ft']],
    ['－5 ft', ['-', 'int:5:1', 'unit:ft']],
    ['−½ lb', ['-', 'dec:0.5', 'unit:lb']],
    ['−.5 kg', ['-', 'dec:0.5', 'unit:kg']],
    ['−,5 kg', ['-', 'dec:0.5', 'unit:kg']],
    ['kg −−5', ['unit:kg', '−', '-', 'int:5:1']],
    ['kg−70.5 or −2', ['unit:kg', '-', 'dec:70.5', 'other', '−', 'int:2:1']],
    ['often −5 ft', ['other', '-', 'int:5:1', 'unit:ft']],
    ['Someone −5 ft', ['other', '-', 'int:5:1', 'unit:ft']],
  ])('reads %s as the tokens of the converted text', (input, expected) => {
    expect(tokenTags(input)).toEqual(readable(input, expected));
  });

  it.each([
    ['5½ ft', ['dec:5.5', 'unit:ft']],
    ['150 lbs', ['int:150:3', 'unit:lb']],
    ['5\'11"', ['int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['‘180 lbs’', ['other', 'int:180:3', 'unit:lb', 'other']],
    ['“180 lbs”', ['other', 'int:180:3', 'unit:lb', 'other']],
    ['she’s', ['other', 'other', 'other']],
    ['the 70s’ fashion', ['other', 'int:70:2', 'other', 'other', 'other']],
    ['5−11', ['int:5:1', '−', 'int:11:2']],
    ['1.5−2 m', ['dec:1.5', '−', 'int:2:1', 'unit:m!']],
    ['Height − 180 cm', ['height', '−', 'int:180:3', 'unit:cm']],
    ['180− lbs', ['int:180:3', '−', 'unit:lb']],
    ['150 lbs−180 lbs', ['int:150:3', 'unit:lb', '−', 'int:180:3', 'unit:lb']],
    ['1 m −80 cm', ['int:1:1', 'unit:m!', '−', 'int:80:2', 'unit:cm']],
    ['5 ft ﹣11 in', ['int:5:1', 'unit:ft', '−', 'int:11:2', 'unit:in!']],
    ['one m−80 cm', ['word:1', 'unit:m!', '−', 'int:80:2', 'unit:cm']],
    ['Five ft﹣11 in', ['word:5', 'unit:ft', '−', 'int:11:2', 'unit:in!']],
    ['½ lb−180 lbs', ['dec:0.5', 'unit:lb', '−', 'int:180:3', 'unit:lb']],
    ['one hundred−5', ['word:1', 'mult:100', '−', 'int:5:1']],
  ])('reads %s with its characters unchanged', (input, expected) => {
    expect(tokenTags(input)).toEqual(readable(input, expected));
  });

  it('reads a long run of curly marks', () => {
    expect(tokenize('1’'.repeat(100_000))?.[1]).toHaveLength(200_000);
  });

  it('reads a long letter run before a signed number', () => {
    expect(tokenTags(`${'a'.repeat(100_000)}−5`)).toEqual(
      readable(`${'a'.repeat(100_000)}−5`, ['other', '-', 'int:5:1'])
    );
  });

  it('reads many signed numbers', () => {
    expect(tokenize('−1 '.repeat(50_000))?.[1]).toHaveLength(100_000);
  });

  it('reads many unsigned minus signs before letters', () => {
    expect(tokenize('−a'.repeat(100_000))?.[1]).toHaveLength(200_000);
  });

  it.skipIf(underStryker)('handles a long run of marks quickly', () => {
    expect(parseWithin('1’'.repeat(100_000), 350, { maxLength: Infinity })).toBeNull();
  });

  it.skipIf(underStryker).each([
    [`${'a'.repeat(100_000)}−5`, 50],
    ['−1 '.repeat(50_000), 150],
    ['−a'.repeat(100_000), 500],
  ] as const)('handles many minus signs quickly in input %#', (raw, limit) => {
    expect(parseWithin(raw, limit, { maxLength: Infinity })).toBeNull();
  });
});
