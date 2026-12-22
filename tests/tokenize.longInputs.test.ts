import { describe, expect, it } from 'vitest';
import { parseMeasurement, type ParseOptions } from '../src';
import * as expression from '../src/expression';
import { tokenize } from '../src/tokenize';
import { hyphenJoins, readTokens, tokenTags } from './tokenView';

const tags = (input: string, fuzzy?: boolean): string[] => tokenTags(input, fuzzy, true);

const asciiForm = (input: string): string =>
  input
    .replace(/[！-～㎝㎏]/g, form => form.normalize('NFKC'))
    .replace(/[´ʹ]/g, '′')
    .replace(/ʺ/g, '″');

const wideForm = (input: string): string =>
  input.replace(/[!-~]/, char => String.fromCharCode(char.charCodeAt(0) + 0xfee0));

describe('tokens of long inputs', () => {
  it.each([
    [`${'a'.repeat(63)}😀b`, false],
    [`${'a'.repeat(70)} 5`, false],
    [`${'a'.repeat(62)}I'm 5`, false],
    [`${';'.repeat(61)}I'm 5`, false],
    [`${';'.repeat(62)}I'm 5`, false],
    [`${';'.repeat(64)}5`, false],
    [`${'a'.repeat(60)}12b34 5`, false],
    [`${'a'.repeat(62)}5b`, false],
    [`${'a'.repeat(63)}5b`, false],
    [`${' '.repeat(63)}5’a`, false],
    ['−5 −2', false],
    ['5−2', false],
    [`5${' '.repeat(70)}1/2 lbs`, false],
    [`${'5'.repeat(63)}''`, false],
    [`5${' '.repeat(70)}ft`, false],
    [`kg −a${' '.repeat(70)}five`, false],
    [`kg${' '.repeat(57)}−seventeen`, false],
    [`kg −5${' '.repeat(70)}`, false],
    [`kg ﹣a${' '.repeat(70)}five`, false],
    [`kg −a${' '.repeat(70)}x`, false],
    [`5 kg −a${' '.repeat(70)}five`, false],
    [`${'é'.repeat(70)} 5`, false],
    [`${'é'.repeat(63)}\ud801\udc00 5`, false],
    [`５ ${'é'.repeat(62)}\ud801\udc00`, false],
    [`５ ${'é'.repeat(62)}meterſ5`, false],
    [`５ ${'a'.repeat(70)}5`, false],
    [`５ ${'1'.repeat(63)}5`, false],
    [`５ ${'5'.repeat(60)}''`, false],
    [`５ ${' '.repeat(65)}1/2 lbs`, false],
    [`５ kg −a${' '.repeat(60)}five`, false],
    [`ｋg −a${' '.repeat(60)}five`, false],
    [`ｋg ${' '.repeat(56)}−thirteen`, false],
    [`５ ${' '.repeat(58)}I'm 5`, false],
    [`５ ${'é'.repeat(61)}\ud801\udc00`, false],
    [`５ ${' '.repeat(59)}1111/2222`, false],
    ['kg −a-five', false],
    ['5 １/2 lb', false],
    ['5 1／2 lb', false],
    ['5 1/２ lb', false],
    ['5 0/2 lb', false],
    ['0/2 lb', false],
    ['5 ↉ lb', false],
    ['1/1000000 lb', false],
    ['1/1000001 lb', false],
    ['123456789012345½ lb', false],
    ['123456789012345↉ lb', false],
    [`${'a'.repeat(65)} fourty`, true],
    [`${'a'.repeat(70)}fourty`, true],
    [`${' '.repeat(64)}fourty${'a'.repeat(10)}`, true],
    [`${' '.repeat(63)}fourty kg`, true],
    [`${' '.repeat(64)}fourty kg`, true],
    [`${' '.repeat(64)}ｆｏｕｒｔｙ${'ａ'.repeat(10)}`, true],
    [`${' '.repeat(64)}fourty㎝`, true],
    [`${'a'.repeat(69)}㎝fourty`, true],
    [`5 ft${' '.repeat(70)}11 in`, false],
    [`70 kg${' '.repeat(200)}`, false],
    [`5 ft ${'a5'.repeat(100)}`, false],
    [`${' '.repeat(60)}fourty kg`, true],
    [`${' '.repeat(58)}fourty5 kg`, true],
    [`${' '.repeat(58)}fourty㎝`, true],
    [`${' '.repeat(58)}fourty㎏`, true],
    [`${' '.repeat(60)}ｆｏｕｒｔｙ kg`, true],
    [`${' '.repeat(61)}ninty lbs`, true],
    [`${'a'.repeat(63)}b`, true],
    [`${'a'.repeat(63)}5`, true],
    [`${'a'.repeat(63)}㎝`, true],
    [`${'a'.repeat(63)}㎏`, true],
    [`${'a'.repeat(63)}ａ`, true],
    [`${'a'.repeat(63)}５`, true],
    [`${';'.repeat(61)}I'mＫ`, false],
    [`${' '.repeat(59)}five’ｓ`, false],
    [`${' '.repeat(62)}5´´`, false],
    [`${' '.repeat(56)}1234,567８`, false],
    [`${' '.repeat(63)}−１`, false],
    [`${'a'.repeat(64)}ａ`, false],
    [`${' '.repeat(59)}5feet5`, false],
    [`${' '.repeat(59)}5feet.5`, false],
    [`${' '.repeat(62)},5`, false],
    [`${' '.repeat(62)}/1/2`, false],
    [`${'ａ'.repeat(64)} 5 kg`, false],
    [`${' '.repeat(2)}${'5 '.repeat(35)}kg`, false],
    ['−a －five', false],
    ['kg −a －five', false],
    ['−a-－five', false],
    ['−an －hundred', false],
    ['−a\u00a0－five', false],
    ['5 ft 11 in', false],
  ] as [string, boolean][])(
    'reads input %# as its ASCII and wide forms (fuzzy=%s)',
    (input, fuzzy) => {
      expect.hasAssertions();
      const forms = [asciiForm(input), wideForm(input)].filter(form => form !== input);
      expect(forms).not.toHaveLength(0);
      for (const form of forms) expect(readTokens(form, fuzzy)).toEqual(readTokens(input, fuzzy));
    }
  );

  it('gives no pieces for an empty input', () => {
    expect(readTokens('')[1]).toEqual([]);
    expect(readTokens(' '.repeat(70))[1]).toEqual([]);
  });

  it('gives only end tokens after the last piece', () => {
    expect.assertions(4);
    for (const [input, count] of [
      ['', 0],
      ['5 ft', 2],
      ['six.', 2],
      ['5 é', 2],
    ] as const) {
      const [tokens, texts, pull] = tokenize(input);
      while (tokens.length < count + 3) pull();
      expect([tokens.slice(count).map(({ kind }) => kind), texts.slice(count)]).toEqual([
        [0, 0, 0],
        ['', '', ''],
      ]);
    }
  });

  it('ignores spaces before and after the input', () => {
    expect(readTokens('   5 ft 11 in')).toEqual(readTokens('5 ft 11 in'));
    expect(readTokens('5 ft 11 in   ')).toEqual(readTokens('5 ft 11 in'));
  });

  it('reads an invalid comma number after valid tokens as an unknown word', () => {
    expect(tags('5 ft 12,34,567')).toEqual(['int:5:1', 'unit:ft', 'other']);
    expect(tags('a1,12,34,567')).toEqual(['other', ',', 'other']);
    expect(tags('５ 1,,5 x'.padEnd(100) + '10 kg')).toEqual([
      'int:5:1',
      'other',
      'other',
      'int:10:2',
      'unit:kg',
    ]);
  });

  it('reads a sign before an article after non-ASCII punctuation', () => {
    const input = `€−a${' '.repeat(70)}five`;
    expect(tags(input)).toEqual(hyphenJoins(['other', '^-', '^a', 'word:5']));
    expect(tags('−a －five')).toEqual(hyphenJoins(['-', '^a', '-', '^word:5']));
    expect(tags('kg −a －five')).toEqual(hyphenJoins(['unit:kg', '-', '^a', '-', '^word:5']));
    expect(tags('−a-－five')).toEqual(hyphenJoins(['-', '^a', '^-', '^-', '^word:5']));
    expect(tags('−an －hundred')).toEqual(hyphenJoins(['-', '^an', '-', '^mult:100']));
    expect(tags('−a\u00a0－five')).toEqual(hyphenJoins(['-', '^a', '-', '^word:5']));
  });

  it('reads tokens that start around the 64th character', () => {
    const imTokens = tags(`${';'.repeat(61)}I'm 5`);
    expect(imTokens).toHaveLength(63);
    expect(imTokens.slice(61)).toEqual(["i'm", 'int:5:1']);

    expect(tags('−5 −2')).toEqual(hyphenJoins(['-', '^int:5:1', '−', '^int:2:1']));
    expect(tags('5−2')).toEqual(hyphenJoins(['int:5:1', '^−', '^int:2:1']));
    expect(tags(`${' '.repeat(60)}fourty kg`, true)).toEqual(hyphenJoins(['word:40', 'unit:kg']));
    expect(tags(`${'a'.repeat(70)}fourty`, true)).toEqual(hyphenJoins(['other']));
    expect(tags(`${' '.repeat(64)}fourty${'a'.repeat(10)}`, true)).toEqual(hyphenJoins(['other']));
    expect(tags(`5 ft${' '.repeat(70)}11 in`)).toEqual(
      hyphenJoins(['int:5:1', 'unit:ft', 'int:11:2', 'unit:in!'])
    );
    expect(tags(`70 kg${' '.repeat(200)}`)).toEqual(hyphenJoins(['int:70:2', 'unit:kg']));
    expect(tags(`${'\u00A0'.repeat(61)}I'mK`)).toEqual(hyphenJoins(['i', '^mark:ft', '^other']));
    expect(tags(`five${'\u00A0'.repeat(59)}’a`)).toEqual(hyphenJoins(['word:5', 'other', '^a']));
    expect(tags(`${'€'.repeat(63)}😀`)).toEqual(Array<string>(64).fill('other'));
    expect(tags(`kg${' '.repeat(57)}−seventeen`)).toEqual(
      hyphenJoins(['unit:kg', '-', '^word:17'])
    );
    expect(tags(`${' '.repeat(59)}5feet5`)).toEqual(
      hyphenJoins(['int:5:1', '^unit:ft', 'int:5:1'])
    );
    expect(tags(`${' '.repeat(59)}5feet.5`)).toEqual(
      hyphenJoins(['int:5:1', '^unit.ft', 'int:5:1'])
    );
    expect(tags(`${' '.repeat(62)},5`)).toEqual(hyphenJoins(['dec:0.5']));
    expect(tags(`${' '.repeat(62)}/1/2`)).toEqual(hyphenJoins(['/', '^int:1:1', '^/', '^int:2:1']));
    expect(tags('5 ft, 1,,5')).toEqual(hyphenJoins(['int:5:1', 'unit:ft', '^,', 'other']));
    expect(tags('5 ft / 1,,5')).toEqual(hyphenJoins(['int:5:1', 'unit:ft', '/', 'other']));
    expect(tags('5 １/2 lb')).toEqual(hyphenJoins(['dec:5.5', 'unit:lb']));
    expect(tags('5 1／2 lb')).toEqual(hyphenJoins(['dec:5.5', 'unit:lb']));
    expect(tags('5 1/２ lb')).toEqual(hyphenJoins(['dec:5.5', 'unit:lb']));
    expect(tags('kg −a-five')).toEqual(hyphenJoins(['unit:kg', '-', '^a', '^-', '^word:5']));
    expect(tags(`５ ${'a'.repeat(70)}`)).toEqual(hyphenJoins(['int:5:1', 'other']));
    expect(tags(`５ ${'5'.repeat(60)}''`)).toEqual(
      hyphenJoins(['int:5:1', `int:${+'5'.repeat(60)}:0`, '^mark:in'])
    );
    expect(tags(`５ ${' '.repeat(65)}1/2 lbs`)).toEqual(hyphenJoins(['dec:5.5', 'unit:lb']));
    expect(tags(`５ kg −a${' '.repeat(60)}five`)).toEqual(
      hyphenJoins(['int:5:1', 'unit:kg', '−', '^a', 'word:5'])
    );
    expect(tags(`ｋg −a${' '.repeat(60)}five`)).toEqual(
      hyphenJoins(['unit:kg', '-', '^a', 'word:5'])
    );
    expect(tags(`ｋg ${' '.repeat(56)}−thirteen`)).toEqual(
      hyphenJoins(['unit:kg', '-', '^word:13'])
    );
    expect(tags(`５ ${' '.repeat(58)}I'm 5`)).toEqual(hyphenJoins(['int:5:1', "i'm", 'int:5:1']));
    expect(tags(`５ ${'é'.repeat(61)}\ud801\udc00`)).toEqual(hyphenJoins(['int:5:1', 'other']));
    expect(tags(`５ ${' '.repeat(59)}1111/2222`)).toEqual(hyphenJoins(['dec:5.5']));
  });

  it('keeps the digits of a number and the value of a zero fraction', () => {
    expect(tags('72,5')).toEqual(['dec:72.5']);
    expect(tags('0/2')).toEqual(['int:0:1']);
    expect(tags('5 0/2')).toEqual(['int:5:1']);
    expect(readTokens('1234567890123456 9876543210987654 cm')[1]).toEqual([
      '1234567890123456',
      '9876543210987654',
      'cm',
    ]);
  });

  it('reads digits after point beyond the exact range of a number', () => {
    expect(parseMeasurement('five point 5000000000000000 lb')?.value).toBe(5.5);
    expect(parseMeasurement('5’11”')?.value).toBe(71);
  });

  it('reads each spacing character as a space', () => {
    expect.assertions(27);
    for (const space of ' \t\n\v\f\r\u00A0\u1680\u2000\u2005\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF')
      expect(tags(`5${space}ft${space}11`)).toEqual(['int:5:1', 'unit:ft', 'int:11:2']);
    for (const other of '\u0008\u000E\u007F\u009F\u00A1\u1FFF\u200B')
      expect(tags(`5${other}ft`)).toEqual(['int:5:1', 'other', 'unit:ft']);
    expect(readTokens('   ')[1]).toEqual([]);
    expect(readTokens('5   ')[1]).toEqual(['5']);
    expect(readTokens('')[1]).toEqual([]);
  });

  it('reads full-width characters from ！ to ～ only', () => {
    expect(parseMeasurement('180 cm．')).toMatchObject({ value: 180, unit: 'cm' });
    expect(tags('（ｃｍ）１８０')).toEqual(['(', 'unit:cm', ')', 'int:180:3']);
    expect(tags('！5')).toEqual(['!', 'int:5:1']);
    expect(tags('～5')).toEqual(['~', 'int:5:1']);
    expect(tags('\uFF005')).toEqual(['other', 'int:5:1']);
    expect(tags('｟5')).toEqual(['other', 'int:5:1']);
  });

  it.each([
    ['half’', ['half', '^other']],
    ['a half’', ['a', 'half', '^other']],
    ['’', ['other']],
    ['and a half’', ['and', 'a', 'half', '^other']],
    ['-and a half’', ['-', '^and', 'a', 'half', '^other']],
    [`${'é'.repeat(63)}\ud801\udc00`, ['other']],
    [`5 ${'1'.repeat(63)}/2`, ['other']],
    ['1 0/2 2/1a', ['int:1:1', 'other']],
    ['5', ['int:5:1']],
    [
      '1/2/3/4 kg 5/6/7/8',
      [
        'int:1:1',
        '^/',
        '^int:2:1',
        '^/',
        '^int:3:1',
        '^/',
        '^int:4:1',
        'unit:kg',
        'int:5:1',
        '^/',
        '^int:6:1',
        '^/',
        '^int:7:1',
        '^/',
        '^int:8:1',
      ],
    ],
  ] as [string, string[]][])('reads %j without the text of an earlier call', (input, expected) => {
    expect(tags('5 and a')).toEqual(['int:5:1', 'and', 'a']);
    expect(tags(input)).toEqual(hyphenJoins(expected));
  });

  it('reads many tokens', () => {
    const long = tags(`${'5ft '.repeat(128)}7in`);
    expect(long).toHaveLength(258);
    expect(long.slice(0, 2)).toEqual(['int:5:1', 'unit:ft']);
    expect(long.slice(256)).toEqual(['int:7:1', 'unit:in!']);
    expect(tags('1 '.repeat(4100))).toHaveLength(4100);
    expect(tags(`${'5 '.repeat(35)}kg`).at(-1)).toBe('unit:kg');
    expect(tags(`５ ${'5 '.repeat(40)}kg`).at(-1)).toBe('unit:kg');
    expect(tags(`５${' '.repeat(250)}kg`)).toEqual(['int:5:1', 'unit:kg']);
    expect(tags(`${'a'.repeat(200)}５${' '.repeat(10_000)}kg`)).toEqual(['other', 'unit:kg']);
    expect(parseMeasurement(`５${' '.repeat(70)}kg`)).toMatchObject({ value: 5, unit: 'kg' });
  });

  it.each([
    ['5-11', { type: 'height' }],
    ['5-lb', undefined],
    ['5 (lb)', undefined],
    ['70 kg (5 ft)', { type: 'height' }],
    ['5 ft (70 kg) tall', { type: 'weight' }],
    ['70 kg (5 ft tall) tall', { type: 'height' }],
    ['5′11″', undefined],
    ['5 ft, 11 in', undefined],
    ['5 ft (11 in)', undefined],
    ['m: one and eighty', undefined],
    ['five and a half lbs', undefined],
    ['one hundred and five lbs', undefined],
    ['ft five and a half', undefined],
    ['ft five point 0 and a half', undefined],
    ['five point 0 and a half lbs', undefined],
    ['ft one hundred and five point 0 and a half', undefined],
    ['ft five eleven', undefined],
    ['ft one hundred and five point', undefined],
    ['ft one hundred and five point 5 and a half', undefined],
    ['ft five half', undefined],
    ['ft one hundred and five', undefined],
    ['ft a hundred and weight 70 kg', { type: 'height' }],
  ] as [string, ParseOptions | undefined][])('keeps no tokens after %j', (input, options) => {
    parseMeasurement(input, options);
    expect(expression.tokens).toBeUndefined();
    expect(expression.texts).toBeUndefined();
  });
});
