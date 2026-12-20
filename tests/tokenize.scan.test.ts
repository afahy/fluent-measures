import { describe, expect, it, vi } from 'vitest';
import { closeTokens, FUZZY_BUCKETS, openTokens, tokenAt, tokenize } from '../src/tokenize';
import { tokenTags } from './tokenView';

const tags = (input: string, fuzzy?: boolean): string[] => tokenTags(input, fuzzy, true);

function countRegexExecs(input: string, fuzzy?: boolean): number {
  const originalExec = RegExp.prototype.exec;
  let calls = 0;
  const execSpy = vi.spyOn(RegExp.prototype, 'exec').mockImplementation(function (
    this: RegExp,
    value: string
  ) {
    calls++;
    return originalExec.call(this, value);
  });
  try {
    tokenize(input, fuzzy);
    return calls;
  } finally {
    execSpy.mockRestore();
  }
}

describe('tokenize: the single scan', () => {
  it('compiles closed vocabulary flags, dots, and fuzzy typos', () => {
    expect(tags('about around roughly approximately approx approx. tall tall.')).toEqual([
      'qual',
      'qual',
      'qual',
      'qual',
      'other',
      'qual.',
      'tall',
      'tall.',
    ]);
    expect(tags('nineteen hundred approximately. and. half. cm in m')).toEqual([
      'word:19',
      'mult:100',
      'other.',
      'other.',
      'half',
      '^.',
      'unit:cm',
      'unit:in!',
      'unit:m!',
    ]);
    expect(tags('lbss ibs fourty ninty', true)).toEqual([
      'unit:lb',
      'unit:lb',
      'word:40',
      'word:90',
    ]);
    expect(FUZZY_BUCKETS[23]).toEqual([]);
  });

  it.each([
    ['5ft6', ['int:5:1', '^unit:ft', 'int:6:1']],
    ['5FT6', ['int:5:1', '^unit:ft', 'int:6:1']],
    ['5ft.6', ['int:5:1', '^unit.ft', 'int:6:1']],
    ['5ft..6', ['int:5:1', '^unit.ft', '^dec:0.6']],
    ['x5ft6', ['other']],
    ['_5ft6', ['other']],
    ['²5ft6', ['other', '^int:5:1', '^other']],
    ['𝐀5ft6', ['other']],
    ['5.5ft6', ['dec:5.5', '^unit:ft', 'int:6:1']],
    ['.5ft6', ['dec:0.5', '^unit:ft', 'int:6:1']],
    ['1.2.3ft6', ['other', '^other']],
    ['5.ft6', ['tdot:5', '^other']],
    ['a.5ft6', ['other.', '^int:5:1', '^other']],
    ['5½ft6', ['dec:5.5', '^unit:ft', 'int:6:1']],
    ['½m80', ['dec:0.5', '^unit:m!', 'int:80:2']],
    ['5meterſ6', ['int:5:1', '^other', 'int:6:1']],
    ['5metres6', ['int:5:1', '^unit:m', 'int:6:1']],
    ['1.8m80', ['dec:1.8', '^unit:m!', 'int:80:2']],
    ['5ftm6', ['int:5:1', '^other']],
    ['5ft5ft6', ['int:5:1', '^unit:ft', 'int:5:1', '^other']],
    ['kg12ft5', ['other']],
    ['5 ft6', ['int:5:1', 'unit:ft', 'int:6:1']],
    ['a€5ft6', ['a', '^other', '^int:5:1', '^unit:ft', 'int:6:1']],
    ['5xft6', ['int:5:1', '^other']],
    ['5ftx6', ['int:5:1', '^other']],
    ['a@b`c[d{e_f', ['a', '^@', '^other', '^`', '^other', '^[', '^other', '^{', '^other']],
  ] as [string, string[]][])('units: reads %j', (input, expected) => {
    expect(tags(input)).toEqual(expected);
  });

  it.each([
    ["I'm5", ["i'm", 'int:5:1']],
    ['I’m 5', ["i'm", 'int:5:1']],
    ["I'mK", ['i', '^mark:ft', '^other']],
    ["I'mİ", ['i', '^mark:ft', '^other']],
    ["I'mé", ["i'm", '^other']],
    ["i'm_", ['i', '^mark:ft', '^other']],
    ["I'M", ["i'm"]],
    ['5i’m', ['int:5:1', "^i'm"]],
    ['a5i’m', ['other', '^other', '^unit:m!']],
    ["hi'm", ['other', '^mark:ft', '^unit:m!']],
    ["I'm.5", ["i'm", '^.', 'int:5:1']],
    ["I'm,5", ["i'm", '^,', '^int:5:1']],
    ["I'm½", ["i'm", 'dec:0.5']],
    ['I-m', ['i', '^-', '^unit:m!']],
    ["I'x", ['i', '^mark:ft', '^other']],
    ["I'm 1/2", ["i'm", 'int:1:1', '^/', '^int:2:1']],
  ] as [string, string[]][])('words: reads %j', (input, expected) => {
    expect(tags(input)).toEqual(expected);
  });

  it.each([
    ['phase2,180', ['other', '^,', '^int:180:3']],
    ['a1,000', ['other', '^,', '^int:0:3']],
    ['a 1,000', ['a', 'int:1000:4']],
    ['a²1,5', ['other', '^,', '^int:5:1']],
    ['5²,5', ['int:5:1', '^other', '^dec:0.5']],
    ['a5²,5', ['other', '^,', '^int:5:1']],
    ['kg5 1/2', ['other.', '^int:5:1']],
    ['kg5 5/2', ['other']],
    ['kg1000000000000000000000½', ['other']],
    ['1/2²,5', ['dec:0.5', '^other', '^dec:0.5']],
    ['a5€,5', ['other', '^other', '^dec:0.5']],
    ['x ²,5', ['other', 'other', '^dec:0.5']],
    ['a1/2²,5', ['other', '^/', '^int:2:1', '^other', '^dec:0.5']],
    ['é 1/2', ['other', 'dec:0.5']],
    ['a² 1/2', ['other', 'dec:0.5']],
  ] as [string, string[]][])('labels: reads %j', (input, expected) => {
    expect(tags(input)).toEqual(expected);
  });

  it.each([
    ['kg −−5', ['unit:kg', '−', '^-', '^int:5:1']],
    ['éone −5', ['other', '-', '^int:5:1']],
    ['Kone −5', ['other', '-', '^int:5:1']],
    ['−a five', ['-', '^a', 'word:5']],
    ['−anfive', ['−', '^other']],
    ['x−a five', ['other', '^-', '^a', 'word:5']],
    ['− 5', ['−', 'int:5:1']],
    ['﹣five', ['-', '^word:5']],
  ] as [string, string[]][])('signs: reads %j', (input, expected) => {
    expect(tags(input)).toEqual(expected);
  });

  it.each([
    ['five’', ['word:5', '^mark:ft']],
    ['five’s', ['word:5', '^other', '^other']],
    ['Kfive’', ['other', '^other']],
    ['5 and a half’', ['int:5:1', 'and', 'a', 'half', '^mark:ft']],
    ['xfive and a half’', ['other', 'and', 'a', 'half', '^other']],
    ['six-and-a-half”', ['word:6', '^-', '^and', '^-', '^a', '^-', '^half', '^mark:in']],
    ['5 xand a half’', ['int:5:1', 'other', 'a', 'half', '^other']],
    ['and a half’', ['and', 'a', 'half', '^other']],
    ['5 ’ ’', ['int:5:1', 'mark:ft', 'other']],
    ['5’ ’', ['int:5:1', '^mark:ft', 'mark:ft']],
    ['5½’', ['dec:5.5', '^mark:ft']],
    ['5 and ahalf’', ['int:5:1', 'and', 'other', '^other']],
    ['5 and a halx’', ['int:5:1', 'and', 'a', 'other', '^other']],
    ['xyz and a half’', ['other', 'and', 'a', 'half', '^other']],
  ] as [string, string[]][])('marks: reads %j', (input, expected) => {
    expect(tags(input)).toEqual(expected);
  });

  it.each([
    ["5''", ['int:5:1', '^mark:in']],
    ["5'''", ['int:5:1', '^mark:ft', '^mark:ft', '^mark:ft']],
    ['5’’', ['int:5:1', '^mark:in']],
    ["5'′", ['int:5:1', '^mark:in']],
    ["½''", ['dec:0.5', '^mark:in']],
    ["5/2''", ['other', '^mark:ft', '^mark:ft']],
    ["a5''", ['other', '^mark:in']],
    ["5 ''", ['int:5:1', 'mark:ft', '^mark:ft']],
    ["5''’", ['int:5:1', '^mark:ft', '^mark:ft', '^other']],
    ["5''”", ['int:5:1', '^mark:in', '^other']],
    ["5''1/2", ['int:5:1', '^mark:in', '^int:1:1', '^/', '^int:2:1']],
  ] as [string, string[]][])('inches: reads %j', (input, expected) => {
    expect(tags(input)).toEqual(expected);
  });

  it.each([
    ['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa5', ['other']],
    ['1111111111111111111111111111111111111111kg', ['int:1.1111111111111112e+39:0', '^unit:kg']],
    ['........................................5', ['other']],
    ['abababababababababababababababababababab1ft2', ['other']],
    ['5                                        1/2', ['dec:5.5']],
    ['5　　ft', ['int:5:1', 'unit:ft']],
    ['\t5\tft\n', ['int:5:1', 'unit:ft']],
    ['5 \u00a0½', ['dec:5.5']],
    ['5\u00a0½', ['dec:5.5']],
    ['1/2 3 kg', ['dec:0.5', 'int:3:1', 'unit:kg']],
  ] as [string, string[]][])('runs: reads %j', (input, expected) => {
    expect(tags(input)).toEqual(expected);
  });

  it.each([
    ['70kg😀', ['int:70:2', '^unit:kg', '^other']],
    ['a😀b', ['a', '^other', '^other']],
    ['\ud800kg', ['other', '^unit:kg']],
    ['５ｆｔ', ['int:5:1', '^unit:ft']],
    ['180 ㎝', ['int:180:3', 'unit:cm']],
    ['kg 12,34,567', []],
    ['72 kg 1234,567', []],
    ['½ ¼', ['dec:0.5', 'dec:0.25']],
    ['Ⓜ', ['other']],
    ['Ⅻ 5', ['other', 'int:5:1']],
    ['5Ⓐ', ['int:5:1', '^other']],
    ['aⅫ', ['other']],
    ['Ⅰ', ['other']],
    ['5/2kg', ['other']],
    ['\x085\x0e', ['other', '^int:5:1', '^other']],
    ['\x80', ['other']],
    ['\t\n\v\f\r 5', ['int:5:1']],
    ['5 \t\n\v\f\r 11', ['int:5:1', 'int:11:2']],
    [' 5', ['int:5:1']],
    ['180 lbs\r\n', ['int:180:3', 'unit:lb']],
    ["I'm", ["i'm"]],
    ['I’m', ["i'm"]],
    ['five”', ['word:5', '^mark:in']],
    ['a1,12,34,567', []],
    ['5ft', ['int:5:1', '^unit:ft']],
    ["5'", ['int:5:1', '^mark:ft']],
    ['1234,567８', ['int:1234:4', '^,', '^int:5678:4']],
    ['a1,1234,567８', ['other', '^,', '^int:1234:4', '^,', '^int:5678:4']],
    ['12,34,567 １', []],
    ['−１', ['-', '^int:1:1']],
    ['1,5 a １', ['dec:1.5', 'a', 'int:1:1']],
    ["I'mＫ", ['i', '^mark:ft', '^other']],
    ['5´´', ['int:5:1', '^mark:in']],
    ["5''´", ['int:5:1', '^mark:ft', '^mark:ft', '^mark:ft']],
    ['five’ｓ', ['word:5', '^other', '^other']],
    ['aａ', ['other']],
    ['！～', ['!', '^~']],
    ['\uFF00｟', ['other', '^other']],
    ['approx 180 lbs', ['other', 'int:180:3', 'unit:lb']],
    ['approx. 180 lbs', ['qual.', 'int:180:3', 'unit:lb']],
    ['123456789012345.6. kg', ['dec:123456789012345.6', '^.', 'unit:kg']],
    ['−five5', ['−', '^other']],
    ['−five_', ['−', '^other']],
    ['five−10', ['word:5', '^−', '^int:10:2']],
    ['café½', ['other.', '^int:5:1']],
    ['café€', ['other', '^other']],
    ['abcdeſ', ['other']],
    ['kg.) −5', ['unit.kg', '^)', '-', '^int:5:1']],
    ['a5. −5', ['other.', '−', '^int:5:1']],
    ['a\ufe145ft6', ['a', '^other', '^int:5:1', '^unit:ft', 'int:6:1']],
    ['\ud835\udfff5ft6', ['other', '^int:5:1', '^other']],
    ['a😀5ft6', ['a', '^other', '^int:5:1', '^unit:ft', 'int:6:1']],
    ["5.5'”", ['dec:5.5', '^mark:ft', '^mark:in']],
    ['hundred and a half’', ['mult:100', 'and', 'a', 'half', '^mark:ft']],
    ['height 5 and a half’', ['height', 'int:5:1', 'and', 'a', 'half', '^mark:ft']],
    ['1.5 and a half’', ['dec:1.5', 'and', 'a', 'half', '^mark:ft']],
    ['1-and a half’', ['int:1:1', '^-', '^and', 'a', 'half', '^mark:ft']],
    ['1and a half’', ['int:1:1', '^and', 'a', 'half', '^other']],
    ['−an hundred', ['-', '^an', 'mult:100']],
    ['−a a five', ['−', '^a', 'a', 'word:5']],
    ['1234,5 1/2', ['other']],
    [',5 1/2', ['other']],
    ['.5 1/2/3', ['dec:0.5', 'int:1:1', '^/', '^int:2:1', '^/', '^int:3:1']],
    ['5 1⁄2', ['dec:5.5']],
    [',180', []],
    ['a5½²,5', ['other.', '^int:5:1', '^other', '^,', '^int:5:1']],
    ['a1 0/2 2/1', ['other', 'other']],
    ['a1⁄2', ['other', '^other', '^int:2:1']],
    ['éft', ['other']],
    ['é 1/2', ['other', 'int:1:1', '^/', '^int:2:1']],
    ['éa 1/2', ['other', 'int:1:1', '^/', '^int:2:1']],
    ['é_ 1/2', ['other', 'dec:0.5']],
    ['e\u0301 1/2', ['other', 'dec:0.5']],
    ['\ud801\udc00 1/2', ['other', 'int:1:1', '^/', '^int:2:1']],
    ['\ud840\udfff 1/2', ['other', 'int:1:1', '^/', '^int:2:1']],
    ['é\ud835\udfff 1/2', ['other', 'dec:0.5']],
    ['é\ufe20 1/2', ['other', 'dec:0.5']],
    ['5é6', ['int:5:1', '^other']],
    ['5meteré6', ['int:5:1', '^other']],
    ['5meteréſ6', ['int:5:1', '^other']],
    ['5threeſ6', ['int:5:1', '^other']],
    ['5abcdeſ6', ['int:5:1', '^other']],
    ['5poundſ6', ['int:5:1', '^other']],
    ['a5meterſ6', ['other']],
    ['a’ 1/2', ['a', '^other', 'dec:0.5']],
    ['_ero', ['other']],
    ['5 .5/2', ['other']],
    ['5 ,5/2', ['other']],
    ['5€1/2', ['int:5:1', '^other', '^dec:0.5']],
    ['ft€', ['unit:ft', '^other']],
    ['a½', ['other.', '^int:5:1']],
    ['⁄1/2', ['other', '^int:1:1', '^/', '^int:2:1']],
    ['\uffff5', ['other', '^int:5:1']],
    ["I'm\u0130", ['i', '^mark:ft', '^other']],
    ["I'm\u212a", ['i', '^mark:ft', '^other']],
    ['ft. 1/2', ['unit.ft', 'dec:0.5']],
  ] as [string, string[]][])('others: reads %j', (input, expected) => {
    expect(tags(input)).toEqual(expected);
  });

  it('normalizes form characters before fuzzy number-typo matching', () => {
    expect(tags('ｆｏｕｒｔｙ kg', true)).toEqual(['word:40', 'unit:kg']);
    expect(tags('−fourty', false)).toEqual(['−', '^other']);
    expect(tags('−fourty', true)).toEqual(['-', '^word:40']);
    expect(tags('5 pou', true)).toEqual(['int:5:1', 'other']);
    expect(tags('5 _foo', true)).toEqual(['int:5:1', 'other']);
  });

  it('avoids String.prototype.slice on dotted ASCII words and 15-digit decimals', () => {
    const slice = vi.spyOn(String.prototype, 'slice');
    try {
      expect(tags('approx.')).toEqual(['qual.']);
      expect(tags('approx. 180 lbs')).toEqual(['qual.', 'int:180:3', 'unit:lb']);
      expect(tags('.123456789012345 kg')).toEqual(['dec:0.123456789012345', 'unit:kg']);
      expect(tags('123456789012345 kg')).toEqual(['int:123456789012345:15', 'unit:kg']);
      expect(tags('123456789012345. kg')).toEqual(['tdot:123456789012345', 'unit:kg']);
      expect(tags('five’11”')).toEqual(['word:5', '^mark:ft', '^int:11:2', '^mark:in']);
      expect(slice).not.toHaveBeenCalled();
    } finally {
      slice.mockRestore();
    }
    expect(tags('90071992547409935. kg')).toEqual(['tdot:90071992547409940', 'unit:kg']);
  });

  it.each([
    '5\'11"',
    '180 lbs',
    '72.5 kg',
    '180cm',
    'five feet eleven inches',
    'height\n-5ft',
    'height\t\n\v\f\r 180 lbs',
    '5\t11\r\n\v\f',
    '5’11”',
    'five’11”',
    'five−10',
    '5′11″',
    '−5 ft',
    '﹣5 ft',
    'weight 72,5 kg',
    '1,000 lbs',
    '12345678901234,5',
    '5½ ft',
    "I'm about 5'11\" tall",
    '5\'11", 180 lbs',
    '１８０ｃｍ',
    '180 ㎝',
    '70 ㎏',
    '5´11´´',
    '5ʹ11ʺ',
  ])('executes zero RegExps on hot-path input %j', input => {
    expect(countRegexExecs(input)).toBe(0);
  });

  it.each(['fourty kg', '5 foots 10 inc', 'one hundred and fourty pounds'])(
    'executes zero RegExps in fuzzy mode for %j',
    input => {
      expect(countRegexExecs(input, true)).toBe(0);
    }
  );

  it('does not merge space-separated slash without numerator digits into a number run', () => {
    const originalExec = RegExp.prototype.exec;
    let calls = 0;
    const execSpy = vi.spyOn(RegExp.prototype, 'exec').mockImplementation(function (
      this: RegExp,
      value: string
    ) {
      calls++;
      return originalExec.call(this, value);
    });
    openTokens('5 /2');
    try {
      expect(tokenAt(0)).toBeGreaterThan(0);
      expect(calls).toBe(0);
    } finally {
      closeTokens();
      execSpy.mockRestore();
    }
  });

  it('rejects out-of-range trie indices and non-space/non-word Unicode boundaries', () => {
    expect(tags('5 \u212ags3')).toEqual(['int:5:1', 'other']);
    expect(tags('5 c\u025b')).toEqual(['int:5:1', 'other']);
    expect(tags('5\u2014½')).toEqual(['int:5:1', '^udash', '^dec:0.5']);
    expect(tags('5ft½')).toEqual(['int:5:1', '^unit:ft', 'dec:0.5']);
    expect(tags('5 kg€é')).toEqual(['int:5:1', 'unit:kg', '^other', '^other']);
  });

  it('tracks flags across signs, marks, multipliers, and malformed complex numbers', () => {
    expect(tags('hundred−5')).toEqual(['mult:100', '^−', '^int:5:1']);
    expect(tags('é−5')).toEqual(['other', '^-', '^int:5:1']);
    expect(tags('.−5')).toEqual(['.', '^-', '^int:5:1']);
    expect(tags('−ft hundred')).toEqual(['−', '^unit:ft', 'mult:100']);
    expect(tags('−a')).toEqual(['−', '^a']);
    expect(tags('a−1/2')).toEqual(['a', '^-', '^dec:0.5']);
    expect(tags('five’1,5')).toEqual(['word:5', '^mark:ft', '^dec:1.5']);
    expect(tags('.12 1/2')).toEqual(['other']);
    expect(tags('.12/2')).toEqual(['other']);
    expect(tags('1/.25')).toEqual(['other']);
    expect(tags('1/..')).toEqual(['int:1:1', '^/', '^other.']);
    expect(tags('1.25½')).toEqual(['other.']);
    expect(tags('1..½')).toEqual(['other.', '^other']);
    expect(tags('.25½')).toEqual(['other.']);
    expect(tags('..½')).toEqual(['other.', '^other']);
    expect(tags('½12')).toEqual(['other.']);
    expect(tags('kg/123,456')).toEqual(['unit:kg', '^/', '^int:123456:6']);
  });
});
