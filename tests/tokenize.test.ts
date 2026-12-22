import { describe, it, expect } from 'vitest';
import { readable, tokenTags } from './tokenView';

describe('complete-entry tokens', () => {
  it('retains explicit inch-unit identity separately from an ASCII entry close', () => {
    expect(tokenTags('"5′11″"')).toEqual(
      readable('"5′11″"', ['mark:in', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:in', 'mark:in'])
    );
    expect(tokenTags('"5ʹ11ʺ')).toEqual(
      readable('"5ʹ11ʺ', ['mark:in', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:in'])
    );
    expect(tokenTags('"5\'11"')).toEqual(
      readable('"5\'11"', ['mark:in', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:in'])
    );
    expect(tokenTags('″:72')).toEqual(readable('″:72', ['mark:in', ':', 'int:72:2']));
    expect(tokenTags('72″1/2')).toEqual(
      readable('72″1/2', ['int:72:2', 'mark:in', 'int:1:1', '/', 'int:2:1'])
    );
    expect(tokenTags('‘5’ 11″')).toEqual(
      readable('‘5’ 11″', ['other', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:in'])
    );
    expect(tokenTags("72''")).toEqual(readable("72''", ['int:72:2', 'mark:in']));
    expect(tokenTags(`"5'11''`)).toEqual(
      readable(`"5'11''`, ['mark:in', 'int:5:1', 'mark:ft', 'int:11:2', 'mark:in'])
    );
  });
  it.each([
    ['‘5’', ['other', 'int:5:1', 'mark:ft']],
    ['“72”', ['other', 'int:72:2', 'mark:in']],
    ['‘it’s five’', ['other', 'other', 'other', 'other', 'word:5', 'mark:ft']],
    ['“it’s five”', ['other', 'other', 'other', 'other', 'word:5', 'mark:in']],
    ['‘a” five’', ['other', 'a', 'other', 'word:5', 'mark:ft']],
    ['“a’ five”', ['other', 'a', 'other', 'word:5', 'mark:in']],
    ['70” KG', ['int:70:2', 'mark:in', 'unit:kg']],
    ['‘5’ eleven inches', ['other', 'int:5:1', 'mark:ft', 'word:11', 'unit:in']],
    ['“72” 60 inches', ['other', 'int:72:2', 'mark:in', 'int:60:2', 'unit:in']],
    ['“72”60 cm', ['other', 'int:72:2', 'mark:in', 'int:60:2', 'unit:cm']],
  ])('writes the closing quote in %s as a mark', (raw, expected) => {
    expect(tokenTags(raw)).toEqual(readable(raw, expected));
  });

  it.each([
    ['180 lbs', ['int:180:3', 'unit:lb']],
    ['six feet', ['word:6', 'unit:ft']],
    ['HELLO WORLD', ['other', 'other']],
    ['FiVe FeEt', ['word:5', 'unit:ft']],
    ['5\' 11"', ['int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['5\'11"', ['int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['180cm', ['int:180:3', 'unit:cm']],
    ['72.5kg', ['dec:72.5', 'unit:kg']],
    ['72.5 kg', ['dec:72.5', 'unit:kg']],
    ['5.11 meters', ['dec:5.11', 'unit:m']],
    ['72,5 kg', ['dec:72.5', 'unit:kg']],
    ['72,05kg', ['dec:72.05', 'unit:kg']],
    ['1,000 lbs', ['int:1000:4', 'unit:lb']],
    ['1,000,000 lbs', ['int:1000000:7', 'unit:lb']],
    ['12,345,678.9 lbs', ['dec:12345678.9', 'unit:lb']],
    ['-72,5 kg', ['-', 'dec:72.5', 'unit:kg']],
    ['-1,000 lbs', ['-', 'int:1000:4', 'unit:lb']],
    ['12,34,567 kg', []],
    ['1234,567 kg', []],
    ['weight, 72 kg', ['weight', ',', 'int:72:2', 'unit:kg']],
    ['72, kg', ['int:72:2', ',', 'unit:kg']],
    ['72, 5 kg', ['int:72:2', ',', 'int:5:1', 'unit:kg']],
    ['72 kg,180 cm', ['int:72:2', 'unit:kg', ',', 'int:180:3', 'unit:cm']],
    ['1,2345 lbs', ['int:1:1', ',', 'int:2345:4', 'unit:lb']],
    ['180 lb.', ['int:180:3', 'unit.lb']],
    ['72.5 kg.', ['dec:72.5', 'unit.kg']],
    ['-5 feet', ['-', 'int:5:1', 'unit:ft']],
    ['-72.5 kg', ['-', 'dec:72.5', 'unit:kg']],
    ['5-11', ['int:5:1', '-', 'int:11:2']],
    ['5-foot-11', ['int:5:1', '-', 'unit:ft', '-', 'int:11:2']],
    ['5-foot-11.5', ['int:5:1', '-', 'unit:ft', '-', 'dec:11.5']],
    ['height-5feet', ['height', '-', 'int:5:1', 'unit:ft']],
    ['height -5feet', ['height', '-', 'int:5:1', 'unit:ft']],
    ['height\t-5.5ft', ['height', '-', 'dec:5.5', 'unit:ft']],
    ['height\n-5ft', ['height', '-', 'int:5:1', 'unit:ft']],
    ['5    11', ['int:5:1', 'int:11:2']],
    ['  180  lbs  ', ['int:180:3', 'unit:lb']],
    ['5\'   11"', ['int:5:1', 'mark:ft', 'int:11:2', 'mark:in']],
    ['  ', []],
    ['', []],
    ['180@lbs', ['int:180:3', '@', 'unit:lb']],
    ['five&feet', ['word:5', '&', 'unit:ft']],
    ['72.5!kg', ['dec:72.5', '!', 'unit:kg']],
    ['5\'11" tall', ['int:5:1', 'mark:ft', 'int:11:2', 'mark:in', 'tall']],
    ['72.5kg.', ['dec:72.5', 'unit.kg']],
    ['Six-Foot-Two', ['word:6', '-', 'unit:ft', '-', 'word:2']],
    ['(kg) 72', ['(', 'unit:kg', ')', 'int:72:2']],
    ['72 in. tall', ['int:72:2', 'unit.in', 'tall']],
    ['in: 72', ['unit:in!', ':', 'int:72:2']],
    ['age 28 (m): 1.8', ['other', 'int:28:2', '(', 'unit:m!', ')', ':', 'dec:1.8']],
    ['age=28, in=72', ['other', '=', 'int:28:2', ',', 'unit:in!', '=', 'int:72:2']],
    ['72 kg; lb: 158', ['int:72:2', 'unit:kg', ';', 'unit:lb', ':', 'int:158:3']],
    ['NAME UNIT kg FIELD 5', ['other', 'other', 'unit:kg', 'other', 'int:5:1']],
    ['5 _unit kg', ['int:5:1', 'other', 'unit:kg']],
    ['6 ft.. 70 kg...', ['int:6:1', 'unit.ft', '.', 'int:70:2', 'unit.kg', 'other.']],
    ['5.5. ft', ['dec:5.5', '.', 'unit:ft']],
    ['a.b. 5 ft', ['other.', 'other.', 'int:5:1', 'unit:ft']],
    ['“+5” kg', ['other', '+', 'int:5:1', 'mark:in', 'unit:kg']],
    ['70 kg 🧊', ['int:70:2', 'unit:kg', 'other']],
    ['I’m 70 kg', ["i'm", 'int:70:2', 'unit:kg']],
  ])('retains the full normalized token sequence in %s', (raw, expected) => {
    expect(tokenTags(raw)).toEqual(readable(raw, expected));
  });

  it('retains adjacency and spacing', () => {
    expect(tokenTags('5 ft-11', false, true)).toEqual(
      readable('5 ft-11', ['int:5:1', 'unit:ft', '^-', '^int:11:2'])
    );
    expect(tokenTags('5 ft -11', false, true)).toEqual(
      readable('5 ft -11', ['int:5:1', 'unit:ft', '-', '^int:11:2'])
    );
  });

  it('retains a number word period as punctuation without changing unit labels', () => {
    expect(tokenTags('in: seventy three.', false, true)).toEqual(
      readable('in: seventy three.', ['unit:in!', '^:', 'word:70', 'word:3', '^.'])
    );
    expect(tokenTags('kg one hundred.')).toEqual(
      readable('kg one hundred.', ['unit:kg', 'word:1', 'mult:100', '.'])
    );
    expect(tokenTags('pounds six and a half.')).toEqual(
      readable('pounds six and a half.', ['unit:lb', 'word:6', 'and', 'a', 'half', '.'])
    );
    expect(tokenTags('in. 73')).toEqual(readable('in. 73', ['unit.in', 'int:73:2']));
    expect(tokenTags('kg mystery.')).toEqual(readable('kg mystery.', ['unit:kg', 'other.']));
    expect(tokenTags('kg seventy two..')).toEqual(
      readable('kg seventy two..', ['unit:kg', 'word:70', 'word:2', '.', '.'])
    );
  });

  it('retains one period after a complete decimal without splitting malformed dot runs', () => {
    expect(tokenTags('kg 72.5.', false, true)).toEqual(
      readable('kg 72.5.', ['unit:kg', 'dec:72.5', '^.'])
    );
    expect(tokenTags('kg: ½.')).toEqual(readable('kg: ½.', ['unit:kg', ':', 'dec:0.5', '.']));
    expect(tokenTags('kg .5.')).toEqual(readable('kg .5.', ['unit:kg', 'dec:0.5', '.']));
    expect(tokenTags('72. kg')).toEqual(readable('72. kg', ['tdot:72', 'unit:kg']));
    expect(tokenTags('kg 72.5..')).toEqual(readable('kg 72.5..', ['unit:kg', 'other.']));
    expect(tokenTags('kg 72..5.')).toEqual(readable('kg 72..5.', ['unit:kg', 'other.']));
    expect(tokenTags('kg mystery.')).toEqual(readable('kg mystery.', ['unit:kg', 'other.']));
  });
});
