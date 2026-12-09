import { describe, expect, it } from 'vitest';
import { tokenize } from '../src/tokenize';

const tokenTexts = (input: string): string[] => tokenize(input).map(({ text }) => text);

describe('tokenize: fractions', () => {
  it.each([
    ['150 1/2 lbs', ['150.5', 'lbs']],
    ['1/2 lbs', ['0.5', 'lbs']],
    ['3 3/4', ['3.75']],
    ['68 11/16 in', ['68.6875', 'in']],
    ['5/2 lbs', ['x', 'lbs']],
    ['150 5/2 lbs', ['x', 'lbs']],
    ['1.25/2', ['x']],
    ['1/2.25', ['x']],
    ['5.25 1/2', ['x']],
    ['.5 1/2', ['x']],
    ['.5/2', ['x']],
    ["5'7 1/2", ['5', "'", '7.5']],
    ['5½', ['5.5']],
    ['¾ kg', ['0.75', 'kg']],
    ['⅛', ['0.125']],
    ['⅞', ['0.875']],
    ['5↉', ['5']],
    ['-½', ['-', '0.5']],
    ['1000000000000000000000½', ['x']],
    ['ward 7 1/2', ['ward', '7.5']],
    ['½ and ¼', ['0.5', 'and', '0.25']],
    ['7,1/2', ['x']],
  ])('reads %s as the tokens of the converted text', (input, expected) => {
    expect(tokenTexts(input)).toEqual(expected);
  });

  it.each([
    ['12/25/2020', ['12', '/', '25', '/', '2020']],
    ['5/11/', ['5', '/', '11', '/']],
    ['/5/11', ['/', '5', '/', '11']],
    ["5'10/180", ['5', "'", '10', '/', '180']],
    ['5ft10/180lbs', ['5', 'ft', '10', '/', '180', 'lbs']],
    ['5 ft 10/180 lbs', ['5', 'ft', '10', '/', '180', 'lbs']],
    ['blood pressure 120/80', ['blood', 'pressure', '120', '/', '80']],
    ['150 lbs', ['150', 'lbs']],
  ])('reads %s with its fractions unchanged', (input, expected) => {
    expect(tokenTexts(input)).toEqual(expected);
  });
});
