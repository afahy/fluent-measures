import { describe, expect, it } from 'vitest';
import { parseMeasurement, type Unit } from '../src';
import { DASH } from '../src/patterns';
import { UNIT_ALIASES } from '../src/units';
import { fuzzyWord, K, WORDS } from '../src/words';
import { hyphenJoins, readTokens, tokenTags } from './tokenView';
import { FUZZY_TYPOS, NUMBER_WORD_NAMES } from './unitTypos';

const tags = (input: string, fuzzy?: boolean): string[] => tokenTags(input, fuzzy, true);

describe('tokenize: words, marks and numbers', () => {
  it('compiles closed vocabulary flags, dots, and fuzzy typos', () => {
    expect(tags('about around roughly approximately approx approx. tall tall.')).toEqual(
      hyphenJoins(['qual', 'qual', 'qual', 'qual', 'other', 'qual.', 'tall', 'tall.'])
    );
    expect(tags('nineteen hundred approximately. and. half. cm in m')).toEqual(
      hyphenJoins([
        'word:19',
        'mult:100',
        'other.',
        'other.',
        'half',
        '^.',
        'unit:cm',
        'unit:in!',
        'unit:m!',
      ])
    );
    expect(tags('lbss ibs fourty ninty lbss. fourty.', true)).toEqual(
      hyphenJoins(['unit:lb', 'unit:lb', 'word:40', 'word:90', 'unit.lb', 'word:40', '^.'])
    );
    expect(fuzzyWord('xeet')).toBeUndefined();
  });

  it.each([
    ['5ft6', ['int:5:1', '^unit:ft', 'int:6:1']],
    ['5FT6', ['int:5:1', '^unit:ft', 'int:6:1']],
    ['5ft.6', ['int:5:1', '^unit.ft', 'int:6:1']],
    ['5ft..6', ['int:5:1', '^unit.ft', '^dec:0.6']],
    ['x5ft6', ['other']],
    ['_5ft6', ['other']],
    ['²5ft6', ['other']],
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
    ['5ft6 1m80', ['int:5:1', '^unit:ft', 'int:6:1', 'int:1:1', '^unit:m!', 'int:80:2']],
    ['a€5ft6', ['a', '^other', '^int:5:1', '^unit:ft', 'int:6:1']],
    ['5xft6', ['int:5:1', '^other']],
    ['5ftx6', ['int:5:1', '^other']],
    ['a@b`c[d{e_f', ['a', '^@', '^other', '^`', '^other', '^[', '^other', '^{', '^other']],
  ] as [string, string[]][])('units: reads %j', (input, expected) => {
    expect(tags(input)).toEqual(hyphenJoins(expected));
  });

  it.each([
    ["I'm5", ["i'm", 'int:5:1']],
    ['I’m 5', ["i'm", 'int:5:1']],
    ["I'mK", ['i', '^mark:ft', '^other']],
    ["I'mİ", ['i', '^mark:ft', '^other']],
    ["I'mé", ['i', '^mark:ft', '^other']],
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
    expect(tags(input)).toEqual(hyphenJoins(expected));
  });

  it.each([
    ['phase2,180', ['other', '^,', '^int:180:3']],
    ['a1,000', ['other', '^,', '^int:0:3']],
    ['a 1,000', ['a', 'int:1000:4']],
    ['a²1,5', ['other', '^,', '^int:5:1']],
    ['5²,5', ['int:5:1', '^other', '^,', '^int:5:1']],
    ['a5²,5', ['other', '^,', '^int:5:1']],
    ['kg5 1/2', ['other.', '^int:5:1']],
    ['kg5 5/2', ['other']],
    ['kg1000000000000000000000½', ['other']],
    ['1/2²,5', ['dec:0.5', '^other', '^,', '^int:5:1']],
    ['a5€,5', ['other', '^other', '^dec:0.5']],
    ['x ²,5', ['other', 'other', '^,', '^int:5:1']],
    ['a1/2²,5', ['other', '^/', '^int:2:1', '^other', '^,', '^int:5:1']],
    ['é 1/2', ['other', 'dec:0.5']],
    ['a² 1/2', ['other', 'dec:0.5']],
  ] as [string, string[]][])('labels: reads %j', (input, expected) => {
    expect(tags(input)).toEqual(hyphenJoins(expected));
  });

  it.each([
    ['kg −−5', ['unit:kg', '−', '^-', '^int:5:1']],
    ['éone −5', ['other', '−', '^int:5:1']],
    ['é −5', ['other', '-', '^int:5:1']],
    ['2/1 −5', ['other', '−', '^int:5:1']],
    ['Kone −5', ['other', '-', '^int:5:1']],
    ['−a five', ['-', '^a', 'word:5']],
    ['−anfive', ['−', '^other']],
    ['x−a five', ['other', '^-', '^a', 'word:5']],
    ['− 5', ['−', 'int:5:1']],
    ['﹣five', ['-', '^word:5']],
  ] as [string, string[]][])('signs: reads %j', (input, expected) => {
    expect(tags(input)).toEqual(hyphenJoins(expected));
  });

  it.each([
    ['five’', ['word:5', '^mark:ft']],
    ['five’s', ['word:5', '^other', '^other']],
    ['Kfive’', ['other', '^other']],
    ['_five’', ['other', '^other']],
    ['17seventeen’', ['int:17:2', '^word:17', '^other']],
    ['5hundred’', ['int:5:1', '^mult:100', '^other']],
    ['5 and a half’', ['int:5:1', 'and', 'a', 'half', '^mark:ft']],
    ['x5 and a half’', ['other', 'and', 'a', 'half', '^mark:ft']],
    ['5↉ and a half’', ['int:5:1', 'and', 'a', 'half', '^other']],
    ['xfive and a half’', ['other', 'and', 'a', 'half', '^other']],
    ['six-and-a-half”', ['word:6', '^-', '^and', '^-', '^a', '^-', '^half', '^mark:in']],
    ['5 xand a half’', ['int:5:1', 'other', 'a', 'half', '^other']],
    ['and a half’', ['and', 'a', 'half', '^other']],
    ['5 ’ ’', ['int:5:1', 'mark:ft', 'other']],
    ['5’ ’', ['int:5:1', '^mark:ft', 'mark:ft']],
    ['½’ ’', ['dec:0.5', '^mark:ft', 'mark:ft']],
    ['5½’', ['dec:5.5', '^mark:ft']],
    ['5 1↉/2', ['dec:5.5']],
    ['5 and ahalf’', ['int:5:1', 'and', 'other', '^other']],
    ['5 and a halx’', ['int:5:1', 'and', 'a', 'other', '^other']],
    ['xyz and a half’', ['other', 'and', 'a', 'half', '^other']],
  ] as [string, string[]][])('marks: reads %j', (input, expected) => {
    expect(tags(input)).toEqual(hyphenJoins(expected));
  });

  it.each([
    ["5''", ['int:5:1', '^mark:in']],
    ["5'''", ['int:5:1', '^mark:in', '^mark:ft']],
    ['5’’', ['int:5:1', '^mark:in']],
    ["5'′", ['int:5:1', '^mark:in']],
    ["½''", ['dec:0.5', '^mark:in']],
    ["5/2''", ['other', '^mark:in']],
    ["a5''", ['other', '^mark:in']],
    ["5 ''", ['int:5:1', 'mark:ft', '^mark:ft']],
    ["5''’", ['int:5:1', '^mark:in', '^other']],
    ["5''”", ['int:5:1', '^mark:in', '^other']],
    ["5''1/2", ['int:5:1', '^mark:in', '^int:1:1', '^/', '^int:2:1']],
  ] as [string, string[]][])('inches: reads %j', (input, expected) => {
    expect(tags(input)).toEqual(hyphenJoins(expected));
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
    expect(tags(input)).toEqual(hyphenJoins(expected));
  });

  it.each([
    ['70kg😀', ['int:70:2', '^unit:kg', '^other']],
    ['a😀b', ['a', '^other', '^other']],
    ['\ud800kg', ['other', '^unit:kg']],
    ['５ｆｔ', ['int:5:1', '^unit:ft']],
    ['180 ㎝', ['int:180:3', 'unit:cm']],
    ['kg 12,34,567', ['unit:kg', 'other']],
    ['72 kg 1234,567', ['int:72:2', 'unit:kg', 'other']],
    ['½ ¼', ['dec:0.5', 'dec:0.25']],
    ['\ud800—5', ['other', '^udash', '^int:5:1']],
    ['\u{10ead}5', ['udash', '^int:5:1']],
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
    ['a1,12,34,567', ['other', '^,', '^other']],
    ['5ft', ['int:5:1', '^unit:ft']],
    ["5'", ['int:5:1', '^mark:ft']],
    ['1234,567８', ['int:1234:4', '^,', '^int:5678:4']],
    ['a1,1234,567８', ['other', '^,', '^int:1234:4', '^,', '^int:5678:4']],
    ['12,34,567 １', ['other', 'int:1:1']],
    ['−１', ['-', '^int:1:1']],
    ['1,5 a １', ['dec:1.5', 'a', 'int:1:1']],
    ["I'mＫ", ['i', '^mark:ft', '^other']],
    ['5´´', ['int:5:1', '^mark:in']],
    ["5''´", ['int:5:1', '^mark:in', '^mark:ft']],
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
    ['\ud835\udfff5ft6', ['other']],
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
    [',180', ['other']],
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
    ['5meterſ.6', ['int:5:1', '^other.', 'int:6:1']],
    ['5fx6', ['int:5:1', '^other']],
    ['5mx6', ['int:5:1', '^other']],
    ['5at6', ['int:5:1', '^other']],
    ['5mfoot6', ['int:5:1', '^other']],
    ['5ft.½', ['int:5:1', '^unit.ft', 'dec:0.5']],
    ['5ft½', ['int:5:1', '^unit:ft', 'dec:0.5']],
    ['five’@', ['word:5', '^mark:ft', '^@']],
    ['five’{', ['word:5', '^mark:ft', '^{']],
    ['»’', ['other', '^other']],
    ['¿’', ['other', '^other']],
    ['⅏’', ['other', '^other']],
    ['⅟’', ['other', '^other']],
    ['a5Ⅻ', ['other']],
    ['a5B', ['other']],
    ['a5b6C', ['other']],
    ['a5bé', ['other']],
    ['Z', ['other']],
    ['aZ', ['other']],
    ['1,,5', ['other']],
    ['1,.,5', ['other']],
    ['/½', ['/', '^other']],
    ['/,5/2', ['/', '^dec:0.5', '^/', '^int:2:1']],
    ['1⁄2', ['dec:0.5']],
    ['⅐', [`dec:${1 / 7}`]],
    ['5, 180', ['int:5:1', '^,', 'int:180:3']],
    ['5 / 180', ['int:5:1', '/', 'int:180:3']],
    ['5 ft, 180 lbs', ['int:5:1', 'unit:ft', '^,', 'int:180:3', 'unit:lb']],
    ['5 ft/ 180 lbs', ['int:5:1', 'unit:ft', '^/', 'int:180:3', 'unit:lb']],
  ] as [string, string[]][])('others: reads %j', (input, expected) => {
    expect(tags(input)).toEqual(hyphenJoins(expected));
  });

  it('normalizes form characters before fuzzy number-typo matching', () => {
    expect(tags('ｆｏｕｒｔｙ kg', true)).toEqual(hyphenJoins(['word:40', 'unit:kg']));
    expect(tags('fourty’', false)).toEqual(hyphenJoins(['other', '^other']));
    expect(tags('fourty’', true)).toEqual(hyphenJoins(['word:40', '^mark:ft']));
    expect(tags('1fourty’', true)).toEqual(hyphenJoins(['int:1:1', '^other', '^other']));
    expect(tags('1fourty', true)).toEqual(hyphenJoins(['int:1:1', '^other']));
    expect(tags('1fourty\u00a0cm', true)).toEqual(hyphenJoins(['int:1:1', '^other', 'unit:cm']));
    expect(tags('−fourty', false)).toEqual(hyphenJoins(['−', '^other']));
    expect(tags('−fourty', true)).toEqual(hyphenJoins(['-', '^word:40']));
    expect(tags('5 pou', true)).toEqual(hyphenJoins(['int:5:1', 'other']));
    expect(tags('5 _foo', true)).toEqual(hyphenJoins(['int:5:1', 'other']));
  });

  it('knows each documented word and mark, and no other', () => {
    const words = [
      ...NUMBER_WORD_NAMES,
      ...[...UNIT_ALIASES.height, ...UNIT_ALIASES.weight].flat(),
      ...Object.keys({ ...FUZZY_TYPOS.height, ...FUZZY_TYPOS.weight }).map(typo => `~${typo}`),
      ...'and a an half point i am weigh my height weight is about around roughly approximately approx. tall'.split(
        ' '
      ),
      ...["i'm", 'i’m', '′', '″', '−', '﹣', ' - ', ' -', '- ', '-'],
      ...Array.from('#,.;:=/()[]'),
    ];
    expect(new Set(words).size).toBe(words.length);
    expect([...WORDS.keys()].filter(Boolean).sort()).toEqual(words.sort());
    expect(WORDS.get('')?.kind).toBe(0);
  });

  it('assigns the multiplier mask only to hundred and thousand', () => {
    const multipliers = [...WORDS].filter(([, token]) => token.kind & K.Times);
    expect(multipliers.map(([word, token]) => [word, token.value])).toEqual([
      ['hundred', 100],
      ['thousand', 1000],
    ]);
  });

  it('preserves the positions of labels and pronouns in the primary token table', () => {
    const [tokens] = readTokens('tall height weight i am my weigh');
    expect(tokens.map(token => K.And << token.value)).toEqual([
      K.Tall,
      K.Height,
      K.Weight,
      K.I,
      K.Am,
      K.My,
      K.Weigh,
    ]);
  });

  it.each([
    ['/', ';', K.Slash],
    [':', '=', K.Colon],
    ['(', '[', K.Open],
    [')', ']', K.Close],
    ["i'm", 'i’m', K.Im],
    ['−', '﹣', K.Minus],
  ] as const)('recognizes both %s and %s', (first, second, kind) => {
    expect(WORDS.get(first)?.kind).toBe(kind);
    expect(WORDS.get(second)?.kind).toBe(kind);
  });

  it('keeps a supplementary dash intact beside a lone low surrogate', () => {
    const dash = '\u{10ead}';
    const [tokens, texts] = readTokens(`5 ft${dash}\udc0011 in\ud800`);
    expect(texts).toEqual(['5', 'ft', dash, '\udc00', '11', 'in', '\ud800']);
    expect(tokens.map(token => token.kind)).toEqual([
      K.Number,
      K.Unit,
      K.Dash,
      K.Other,
      K.Number,
      K.Unit,
      K.Other,
    ]);
    expect(parseMeasurement(`5 ft${dash}11 in`)).toMatchObject({ value: 71, unit: 'in' });
  });

  it('recognizes a dash only when it occupies the whole token', () => {
    expect(DASH.test('—')).toBe(true);
    expect(DASH.test('\u{10ead}')).toBe(true);
    expect(DASH.test('\ud800—')).toBe(false);
    expect(DASH.test('—\udc00')).toBe(false);
  });

  it('rejects a stray low surrogate after a dash or a unit mark', () => {
    expect(parseMeasurement('5 ft—11 in')).toMatchObject({ value: 71, unit: 'in' });
    expect(parseMeasurement('5 ft—\udc0011 in')).toBeNull();
    expect(parseMeasurement('5 ft—\udfff11 in')).toBeNull();
    expect(parseMeasurement('5′\udc0011″')).toBeNull();
  });

  it('matches one-edit unit words directly via fuzzyWord', () => {
    expect(fuzzyWord('foots')?.unit).toBe('ft');
    expect(fuzzyWord('inc')?.unit).toBe('in');
    expect(fuzzyWord('kilogam')?.unit).toBe('kg');
    expect(fuzzyWord('pouds')?.unit).toBe('lb');
    expect(fuzzyWord('cmetres')).toBeUndefined();
    expect(fuzzyWord('pou')).toBeUndefined();
    expect(fuzzyWord('_foo')).toBeUndefined();
    expect(fuzzyWord('zzzz')).toBeUndefined();
  });

  it('reads dotted words and 15-digit decimals', () => {
    expect.assertions(7);
    for (const [input, expected] of [
      ['approx.', ['qual.']],
      ['approx. 180 lbs', ['qual.', 'int:180:3', 'unit:lb']],
      ['.123456789012345 kg', ['dec:0.123456789012345', 'unit:kg']],
      ['123456789012345 kg', ['int:123456789012345:15', 'unit:kg']],
      ['123456789012345. kg', ['tdot:123456789012345', 'unit:kg']],
      ['five’11”', ['word:5', '^mark:ft', '^int:11:2', '^mark:in']],
      ['90071992547409935. kg', ['tdot:90071992547409940', 'unit:kg']],
    ] as [string, string[]][])
      expect(tags(input)).toEqual(hyphenJoins(expected));
  });

  it.each([
    ['5\'11"', 71, 'in'],
    ['180 lbs', 180, 'lb'],
    ['72.5 kg', 72.5, 'kg'],
    ['180cm', 180, 'cm'],
    ['five feet eleven inches', 71, 'in'],
    ['height\n-5ft', null, null],
    ['height\t\n\v\f\r 180 lbs', null, null],
    ['5\t11\r\n\v\f', null, null],
    ['5’11”', 71, 'in'],
    ['five’11”', 71, 'in'],
    ['five−10', null, null],
    ['5′11″', 71, 'in'],
    ['−5 ft', null, null],
    ['﹣5 ft', null, null],
    ['weight 72,5 kg', 72.5, 'kg'],
    ['1,000 lbs', 1000, 'lb'],
    ['12345678901234,5', null, null],
    ['5½ ft', 5.5, 'ft'],
    ["I'm about 5'11\" tall", 71, 'in'],
    ['5\'11", 180 lbs', null, null],
    ['１８０ｃｍ', 180, 'cm'],
    ['180 ㎝', 180, 'cm'],
    ['70 ㎏', 70, 'kg'],
    ['5´11´´', 71, 'in'],
    ['5ʹ11ʺ', 71, 'in'],
    ['5 1/2 ft', 5.5, 'ft'],
    ['5 9/10 ft', 5.9, 'ft'],
    ['1/2 lb', 0.5, 'lb'],
    ['1/1000000 lb', 0.000001, 'lb'],
    ['5 ½ ft', 5.5, 'ft'],
  ] as readonly (readonly [string, number | null, Unit | null])[])(
    'gives the result of the tokens in %j',
    (input, value, unit) => {
      const result = parseMeasurement(input);
      expect(result && [result.value, result.unit]).toEqual(value === null ? null : [value, unit]);
    }
  );

  it.each([
    ['fourty kg', 40, 'kg'],
    ['5 foots 10 inc', 70, 'in'],
    ['one hundred and fourty pounds', 140, 'lb'],
  ] as const)('gives the result of the tokens in %j with fuzzy only', (input, value, unit) => {
    expect(parseMeasurement(input, { fuzzy: true })).toMatchObject({ value, unit });
    expect(parseMeasurement(input)).toBeNull();
  });

  it('keeps a spaced slash without a numerator out of the number', () => {
    expect(tags('5 /2')).toEqual(hyphenJoins(['int:5:1', '/', '^int:2:1']));
  });

  it('rejects words with letters outside a-z and keeps marks apart from them', () => {
    expect(tags('5 \u212ags3')).toEqual(hyphenJoins(['int:5:1', 'other']));
    expect(tags('5 c\u025b')).toEqual(hyphenJoins(['int:5:1', 'other']));
    expect(tags('5\u2014½')).toEqual(hyphenJoins(['int:5:1', '^udash', '^dec:0.5']));
    expect(tags('5ft½')).toEqual(hyphenJoins(['int:5:1', '^unit:ft', 'dec:0.5']));
    expect(tags('5 kg€é')).toEqual(hyphenJoins(['int:5:1', 'unit:kg', '^other', '^other']));
  });

  it('tracks flags across signs, marks, multipliers, and malformed complex numbers', () => {
    expect.hasAssertions();
    expect(tags('hundred−5')).toEqual(hyphenJoins(['mult:100', '^−', '^int:5:1']));
    expect(tags('é−5')).toEqual(hyphenJoins(['other', '^-', '^int:5:1']));
    expect(tags('.−5')).toEqual(hyphenJoins(['.', '^-', '^int:5:1']));
    expect(tags('−ft hundred')).toEqual(hyphenJoins(['−', '^unit:ft', 'mult:100']));
    expect(tags('−a')).toEqual(hyphenJoins(['−', '^a']));
    expect(tags('a−1/2')).toEqual(hyphenJoins(['a', '^-', '^dec:0.5']));
    expect(tags('five’1,5')).toEqual(hyphenJoins(['word:5', '^mark:ft', '^dec:1.5']));
    expect(tags('.12 1/2')).toEqual(hyphenJoins(['other']));
    expect(tags('.12/2')).toEqual(hyphenJoins(['other']));
    expect(tags('1/.25')).toEqual(hyphenJoins(['other']));
    expect(tags('1/..')).toEqual(hyphenJoins(['int:1:1', '^/', '^other.']));
    expect(tags('1.25½')).toEqual(hyphenJoins(['other.']));
    expect(tags('1..½')).toEqual(hyphenJoins(['other.', '^other']));
    expect(tags('.25½')).toEqual(hyphenJoins(['other.']));
    expect(tags('..½')).toEqual(hyphenJoins(['other.', '^other']));
    expect(tags('½12')).toEqual(hyphenJoins(['other.']));
    expect(tags('kg/123,456')).toEqual(hyphenJoins(['unit:kg', '^/', '^int:123456:6']));
    for (const input of ["I'm²1/2²1,5", "I'm²1 ½²1,5", "I'm²½²1,5"])
      expect(tags(input)).toEqual(['i', 'mark:ft', 'other.', 'int:5:1', 'other', ',', 'int:5:1']);
    expect(tags('I’m²1/2²1,5')).toEqual(
      hyphenJoins(['i', '^other', '^other.', '^int:5:1', '^other', '^,', '^int:5:1'])
    );
  });
});
