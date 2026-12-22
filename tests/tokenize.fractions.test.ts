import { describe, expect, it } from 'vitest';
import { readable, tokenTags } from './tokenView';

describe('tokenize: fractions', () => {
  it.each([
    ['150 1/2 lbs', ['dec:150.5', 'unit:lb']],
    ['1/2 lbs', ['dec:0.5', 'unit:lb']],
    ['3 3/4', ['dec:3.75']],
    ['68 11/16 in', ['dec:68.6875', 'unit:in!']],
    ['5/2 lbs', ['other', 'unit:lb']],
    ['150 5/2 lbs', ['other', 'unit:lb']],
    ['1.25/2', ['other']],
    ['1/2.25', ['other']],
    ['3/2.25', ['other']],
    ['5.25 1/2', ['other']],
    ['.5 1/2', ['other']],
    ['.5/2', ['other']],
    ["5'7 1/2", ['int:5:1', 'mark:ft', 'dec:7.5']],
    ['5½', ['dec:5.5']],
    ['¾ kg', ['dec:0.75', 'unit:kg']],
    ['⅛', ['dec:0.125']],
    ['⅞', ['dec:0.875']],
    ['5↉', ['int:5:1']],
    ['-½', ['-', 'dec:0.5']],
    ['1000000000000000000000½', ['other']],
    ['ward 7 1/2', ['other', 'dec:7.5']],
    ['½ and ¼', ['dec:0.5', 'and', 'dec:0.25']],
    ['7,1/2', ['other']],
  ])('reads %s as the tokens of the converted text', (input, expected) => {
    expect(tokenTags(input)).toEqual(readable(input, expected));
  });

  it.each([
    ['12/25/2020', ['int:12:2', '/', 'int:25:2', '/', 'int:2020:4']],
    ['5/11/', ['int:5:1', '/', 'int:11:2', '/']],
    ['/5/11', ['/', 'int:5:1', '/', 'int:11:2']],
    ["5'10/180", ['int:5:1', 'mark:ft', 'int:10:2', '/', 'int:180:3']],
    ['5ft10/180lbs', ['int:5:1', 'unit:ft', 'int:10:2', '/', 'int:180:3', 'unit:lb']],
    ['5 ft 10/180 lbs', ['int:5:1', 'unit:ft', 'int:10:2', '/', 'int:180:3', 'unit:lb']],
    ['blood pressure 120/80', ['other', 'other', 'int:120:3', '/', 'int:80:2']],
    ['150 lbs', ['int:150:3', 'unit:lb']],
  ])('reads %s with its fractions unchanged', (input, expected) => {
    expect(tokenTags(input)).toEqual(readable(input, expected));
  });
});
