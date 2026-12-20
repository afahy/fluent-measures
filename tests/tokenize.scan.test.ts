import { describe, expect, it, vi } from 'vitest';
import { tokenize } from '../src/tokenize';

const tokens = (input: string, fuzzy?: boolean): [string, number, number][] =>
  tokenize(input, fuzzy).map(({ text, start, end }) => [text, start, end]);

function measureFastPathWork(
  input: string,
  fuzzy?: boolean
): { formTestCalls: number; formReplaceCalls: number; pieceExecCalls: number } {
  const originalExec = RegExp.prototype.exec;
  let formTestCalls = 0;
  let pieceExecCalls = 0;
  const execSpy = vi.spyOn(RegExp.prototype, 'exec').mockImplementation(function (
    this: RegExp,
    value: string
  ) {
    if (this.unicode && this.sticky) pieceExecCalls++;
    else if (!this.global && this.source.includes('㎝')) formTestCalls++;
    return originalExec.call(this, value);
  });
  const replaceSpy = vi.spyOn(String.prototype, 'replace');
  try {
    tokenize(input, fuzzy);
    const formReplaceCalls = replaceSpy.mock.calls.filter(
      ([pattern]) => pattern instanceof RegExp && pattern.global && pattern.source.includes('㎝')
    ).length;
    return { formTestCalls, formReplaceCalls, pieceExecCalls };
  } finally {
    execSpy.mockRestore();
    replaceSpy.mockRestore();
  }
}

describe('tokenize: the single scan', () => {
  it.each([
    [
      '5ft6',
      [
        ['5', 0, 1],
        ['ft', 1, 3],
        ['6', 4, 5],
      ],
    ],
    [
      '5FT6',
      [
        ['5', 0, 1],
        ['ft', 1, 3],
        ['6', 4, 5],
      ],
    ],
    [
      '5ft.6',
      [
        ['5', 0, 1],
        ['ft.', 1, 4],
        ['6', 5, 6],
      ],
    ],
    [
      '5ft..6',
      [
        ['5', 0, 1],
        ['ft.', 1, 4],
        ['.6', 4, 6],
      ],
    ],
    ['x5ft6', [['x5ft6', 0, 5]]],
    ['_5ft6', [['_5ft6', 0, 5]]],
    [
      '²5ft6',
      [
        ['²', 0, 1],
        ['5', 1, 2],
        ['ft6', 2, 5],
      ],
    ],
    ['𝐀5ft6', [['𝐀5ft6', 0, 6]]],
    [
      '5.5ft6',
      [
        ['5.5', 0, 3],
        ['ft', 3, 5],
        ['6', 6, 7],
      ],
    ],
    [
      '.5ft6',
      [
        ['.5', 0, 2],
        ['ft', 2, 4],
        ['6', 5, 6],
      ],
    ],
    [
      '1.2.3ft6',
      [
        ['1.2.3', 0, 5],
        ['ft6', 5, 8],
      ],
    ],
    [
      '5.ft6',
      [
        ['5.', 0, 2],
        ['ft6', 2, 5],
      ],
    ],
    [
      'a.5ft6',
      [
        ['a.', 0, 2],
        ['5', 2, 3],
        ['ft6', 3, 6],
      ],
    ],
    [
      '5½ft6',
      [
        ['5.5', 0, 3],
        ['ft', 3, 5],
        ['6', 6, 7],
      ],
    ],
    [
      '½m80',
      [
        ['0.5', 0, 3],
        ['m', 3, 4],
        ['80', 5, 7],
      ],
    ],
    [
      '5meterſ6',
      [
        ['5', 0, 1],
        ['meterſ', 1, 7],
        ['6', 8, 9],
      ],
    ],
    [
      '5metres6',
      [
        ['5', 0, 1],
        ['metres', 1, 7],
        ['6', 8, 9],
      ],
    ],
    [
      '1.8m80',
      [
        ['1.8', 0, 3],
        ['m', 3, 4],
        ['80', 5, 7],
      ],
    ],
    [
      '5ftm6',
      [
        ['5', 0, 1],
        ['ftm6', 1, 5],
      ],
    ],
    [
      '5ft5ft6',
      [
        ['5', 0, 1],
        ['ft', 1, 3],
        ['5', 4, 5],
        ['ft6', 5, 8],
      ],
    ],
    ['kg12ft5', [['kg12ft5', 0, 7]]],
    [
      '5 ft6',
      [
        ['5', 0, 1],
        ['ft', 2, 4],
        ['6', 5, 6],
      ],
    ],
    [
      'a€5ft6',
      [
        ['a', 0, 1],
        ['€', 1, 2],
        ['5', 2, 3],
        ['ft', 3, 5],
        ['6', 6, 7],
      ],
    ],
    [
      '5xft6',
      [
        ['5', 0, 1],
        ['xft6', 1, 5],
      ],
    ],
    [
      '5ftx6',
      [
        ['5', 0, 1],
        ['ftx6', 1, 5],
      ],
    ],
    [
      'a@b`c[d{e_f',
      [
        ['a', 0, 1],
        ['@', 1, 2],
        ['b', 2, 3],
        ['`', 3, 4],
        ['c', 4, 5],
        ['[', 5, 6],
        ['d', 6, 7],
        ['{', 7, 8],
        ['e_f', 8, 11],
      ],
    ],
  ] as [string, [string, number, number][]][])('units: reads %j', (input, expected) => {
    expect(tokens(input)).toEqual(expected);
  });

  it.each([
    [
      "I'm5",
      [
        ["i'm", 0, 3],
        ['5', 4, 5],
      ],
    ],
    [
      'I’m 5',
      [
        ['i’m', 0, 3],
        ['5', 4, 5],
      ],
    ],
    [
      "I'mK",
      [
        ['i', 0, 1],
        ["'", 1, 2],
        ['mk', 2, 4],
      ],
    ],
    [
      "I'mİ",
      [
        ['i', 0, 1],
        ["'", 1, 2],
        ['mi̇', 2, 5],
      ],
    ],
    [
      "I'mé",
      [
        ["i'm", 0, 3],
        ['é', 3, 4],
      ],
    ],
    [
      "i'm_",
      [
        ['i', 0, 1],
        ["'", 1, 2],
        ['m_', 2, 4],
      ],
    ],
    ["I'M", [["i'm", 0, 3]]],
    [
      '5i’m',
      [
        ['5', 0, 1],
        ['i’m', 1, 4],
      ],
    ],
    [
      'a5i’m',
      [
        ['a5i', 0, 3],
        ['’', 3, 4],
        ['m', 4, 5],
      ],
    ],
    [
      "hi'm",
      [
        ['hi', 0, 2],
        ["'", 2, 3],
        ['m', 3, 4],
      ],
    ],
    [
      "I'm.5",
      [
        ["i'm", 0, 3],
        ['.', 3, 4],
        ['5', 5, 6],
      ],
    ],
    [
      "I'm,5",
      [
        ["i'm", 0, 3],
        [',', 3, 4],
        ['5', 4, 5],
      ],
    ],
    [
      "I'm½",
      [
        ["i'm", 0, 3],
        ['0.5', 4, 7],
      ],
    ],
    [
      'I-m',
      [
        ['i', 0, 1],
        ['-', 1, 2],
        ['m', 2, 3],
      ],
    ],
    [
      "I'x",
      [
        ['i', 0, 1],
        ["'", 1, 2],
        ['x', 2, 3],
      ],
    ],
    [
      "I'm 1/2",
      [
        ["i'm", 0, 3],
        ['1', 4, 5],
        ['/', 5, 6],
        ['2', 6, 7],
      ],
    ],
  ] as [string, [string, number, number][]][])('words: reads %j', (input, expected) => {
    expect(tokens(input)).toEqual(expected);
  });

  it.each([
    [
      'phase2,180',
      [
        ['phase2', 0, 6],
        [',', 6, 7],
        ['180', 7, 10],
      ],
    ],
    [
      'a1,000',
      [
        ['a1', 0, 2],
        [',', 2, 3],
        ['000', 3, 6],
      ],
    ],
    [
      'a 1,000',
      [
        ['a', 0, 1],
        ['1000', 2, 6],
      ],
    ],
    [
      'a²1,5',
      [
        ['a²1', 0, 3],
        [',', 3, 4],
        ['5', 4, 5],
      ],
    ],
    [
      '5²,5',
      [
        ['5', 0, 1],
        ['²', 1, 2],
        ['.5', 2, 4],
      ],
    ],
    [
      'a5²,5',
      [
        ['a5²', 0, 3],
        [',', 3, 4],
        ['5', 4, 5],
      ],
    ],
    [
      'kg5 1/2',
      [
        ['kg5.', 0, 4],
        ['5', 4, 5],
      ],
    ],
    ['kg5 5/2', [['kgx', 0, 3]]],
    ['kg1000000000000000000000½', [['kgx', 0, 3]]],
    [
      '1/2²,5',
      [
        ['0.5', 0, 3],
        ['²', 3, 4],
        ['.5', 4, 6],
      ],
    ],
    [
      'a5€,5',
      [
        ['a5', 0, 2],
        ['€', 2, 3],
        ['.5', 3, 5],
      ],
    ],
    [
      'x ²,5',
      [
        ['x', 0, 1],
        ['²', 2, 3],
        ['.5', 3, 5],
      ],
    ],
    [
      'a1/2²,5',
      [
        ['a1', 0, 2],
        ['/', 2, 3],
        ['2', 3, 4],
        ['²', 4, 5],
        ['.5', 5, 7],
      ],
    ],
    [
      'é 1/2',
      [
        ['é', 0, 2],
        ['0.5', 3, 6],
      ],
    ],
    [
      'a² 1/2',
      [
        ['a²', 0, 2],
        ['0.5', 3, 6],
      ],
    ],
  ] as [string, [string, number, number][]][])('labels: reads %j', (input, expected) => {
    expect(tokens(input)).toEqual(expected);
  });

  it.each([
    [
      'kg −−5',
      [
        ['kg', 0, 2],
        ['−', 3, 4],
        ['-', 4, 5],
        ['5', 5, 6],
      ],
    ],
    [
      'éone −5',
      [
        ['éone', 0, 4],
        ['−', 5, 6],
        ['5', 6, 7],
      ],
    ],
    [
      'Kone −5',
      [
        ['kone', 0, 4],
        ['-', 5, 6],
        ['5', 6, 7],
      ],
    ],
    [
      '−a five',
      [
        ['-', 0, 1],
        ['a', 1, 2],
        ['five', 3, 7],
      ],
    ],
    [
      '−anfive',
      [
        ['−', 0, 1],
        ['anfive', 1, 7],
      ],
    ],
    [
      'x−a five',
      [
        ['x', 0, 1],
        ['-', 1, 2],
        ['a', 2, 3],
        ['five', 4, 8],
      ],
    ],
    [
      '− 5',
      [
        ['−', 0, 1],
        ['5', 2, 3],
      ],
    ],
    [
      '﹣five',
      [
        ['-', 0, 1],
        ['five', 1, 5],
      ],
    ],
  ] as [string, [string, number, number][]][])('signs: reads %j', (input, expected) => {
    expect(tokens(input)).toEqual(expected);
  });

  it.each([
    [
      'five’',
      [
        ['five', 0, 4],
        ["'", 4, 5],
      ],
    ],
    [
      'five’s',
      [
        ['five', 0, 4],
        ['’', 4, 5],
        ['s', 5, 6],
      ],
    ],
    [
      'Kfive’',
      [
        ['kfive', 0, 5],
        ['’', 5, 6],
      ],
    ],
    [
      '17seventeen’',
      [
        ['17', 0, 2],
        ['seventeen', 2, 11],
        ['’', 11, 12],
      ],
    ],
    [
      '5 and a half’',
      [
        ['5', 0, 1],
        ['and', 2, 5],
        ['a', 6, 7],
        ['half', 8, 12],
        ["'", 12, 13],
      ],
    ],
    [
      'x5 and a half’',
      [
        ['x5', 0, 2],
        ['and', 3, 6],
        ['a', 7, 8],
        ['half', 9, 13],
        ["'", 13, 14],
      ],
    ],
    [
      'xfive and a half’',
      [
        ['xfive', 0, 5],
        ['and', 6, 9],
        ['a', 10, 11],
        ['half', 12, 16],
        ['’', 16, 17],
      ],
    ],
    [
      'six-and-a-half”',
      [
        ['six', 0, 3],
        ['-', 3, 4],
        ['and', 4, 7],
        ['-', 7, 8],
        ['a', 8, 9],
        ['-', 9, 10],
        ['half', 10, 14],
        ['"', 14, 15],
      ],
    ],
    [
      '5 xand a half’',
      [
        ['5', 0, 1],
        ['xand', 2, 6],
        ['a', 7, 8],
        ['half', 9, 13],
        ['’', 13, 14],
      ],
    ],
    [
      'and a half’',
      [
        ['and', 0, 3],
        ['a', 4, 5],
        ['half', 6, 10],
        ['’', 10, 11],
      ],
    ],
    [
      '5 ’ ’',
      [
        ['5', 0, 1],
        ["'", 2, 3],
        ['’', 4, 5],
      ],
    ],
    [
      '5’ ’',
      [
        ['5', 0, 1],
        ["'", 1, 2],
        ["'", 3, 4],
      ],
    ],
    [
      '5½’',
      [
        ['5.5', 0, 3],
        ["'", 3, 4],
      ],
    ],
    [
      '5 and ahalf’',
      [
        ['5', 0, 1],
        ['and', 2, 5],
        ['ahalf', 6, 11],
        ['’', 11, 12],
      ],
    ],
    [
      '5 and a halx’',
      [
        ['5', 0, 1],
        ['and', 2, 5],
        ['a', 6, 7],
        ['halx', 8, 12],
        ['’', 12, 13],
      ],
    ],
    [
      'xyz and a half’',
      [
        ['xyz', 0, 3],
        ['and', 4, 7],
        ['a', 8, 9],
        ['half', 10, 14],
        ['’', 14, 15],
      ],
    ],
  ] as [string, [string, number, number][]][])('marks: reads %j', (input, expected) => {
    expect(tokens(input)).toEqual(expected);
  });

  it.each([
    [
      "5''",
      [
        ['5', 0, 1],
        ['″', 1, 2],
      ],
    ],
    [
      "5'''",
      [
        ['5', 0, 1],
        ["'", 1, 2],
        ["'", 2, 3],
        ["'", 3, 4],
      ],
    ],
    [
      '5’’',
      [
        ['5', 0, 1],
        ['″', 1, 2],
      ],
    ],
    [
      "5'′",
      [
        ['5', 0, 1],
        ['″', 1, 2],
      ],
    ],
    [
      "½''",
      [
        ['0.5', 0, 3],
        ['″', 3, 4],
      ],
    ],
    [
      "5/2''",
      [
        ['x', 0, 1],
        ["'", 1, 2],
        ["'", 2, 3],
      ],
    ],
    [
      "a5''",
      [
        ['a5', 0, 2],
        ['″', 2, 3],
      ],
    ],
    [
      "5 ''",
      [
        ['5', 0, 1],
        ["'", 2, 3],
        ["'", 3, 4],
      ],
    ],
    [
      "5''’",
      [
        ['5', 0, 1],
        ["'", 1, 2],
        ["'", 2, 3],
        ['’', 3, 4],
      ],
    ],
    [
      "5''”",
      [
        ['5', 0, 1],
        ['″', 1, 2],
        ['”', 2, 3],
      ],
    ],
    [
      "5''1/2",
      [
        ['5', 0, 1],
        ['″', 1, 2],
        ['1', 2, 3],
        ['/', 3, 4],
        ['2', 4, 5],
      ],
    ],
  ] as [string, [string, number, number][]][])('inches: reads %j', (input, expected) => {
    expect(tokens(input)).toEqual(expected);
  });

  it.each([
    [
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa5',
      [['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa5', 0, 41]],
    ],
    [
      '1111111111111111111111111111111111111111kg',
      [
        ['1111111111111111111111111111111111111111', 0, 40],
        ['kg', 40, 42],
      ],
    ],
    [
      '........................................5',
      [['........................................5', 0, 41]],
    ],
    [
      'abababababababababababababababababababab1ft2',
      [['abababababababababababababababababababab1ft2', 0, 44]],
    ],
    ['5                                        1/2', [['5.5', 0, 3]]],
    [
      '5　　ft',
      [
        ['5', 0, 1],
        ['ft', 3, 5],
      ],
    ],
    [
      '\t5\tft\n',
      [
        ['5', 1, 2],
        ['ft', 3, 5],
      ],
    ],
    ['5  ½', [['5.5', 0, 3]]],
    [
      '1/2 3 kg',
      [
        ['0.5', 0, 3],
        ['3', 4, 5],
        ['kg', 6, 8],
      ],
    ],
  ] as [string, [string, number, number][]][])('runs: reads %j', (input, expected) => {
    expect(tokens(input)).toEqual(expected);
  });

  it.each([
    [
      '70kg😀',
      [
        ['70', 0, 2],
        ['kg', 2, 4],
        ['😀', 4, 6],
      ],
    ],
    [
      'a😀b',
      [
        ['a', 0, 1],
        ['😀', 1, 3],
        ['b', 3, 4],
      ],
    ],
    [
      '\ud800kg',
      [
        ['\ud800', 0, 1],
        ['kg', 1, 3],
      ],
    ],
    [
      '５ｆｔ',
      [
        ['5', 0, 1],
        ['ft', 1, 3],
      ],
    ],
    [
      '180 ㎝',
      [
        ['180', 0, 3],
        ['cm', 4, 6],
      ],
    ],
    ['kg 12,34,567', []],
    ['72 kg 1234,567', []],
    [
      '½ ¼',
      [
        ['0.5', 0, 3],
        ['0.25', 4, 8],
      ],
    ],
    ['Ⓜ', [['ⓜ', 0, 1]]],
    [
      'Ⅻ 5',
      [
        ['ⅻ', 0, 1],
        ['5', 2, 3],
      ],
    ],
    [
      '5Ⓐ',
      [
        ['5', 0, 1],
        ['ⓐ', 1, 2],
      ],
    ],
    ['aⅫ', [['aⅻ', 0, 2]]],
    ['Ⅰ', [['ⅰ', 0, 1]]],
    ['5/2kg', [['xkg', 0, 3]]],
    [
      '\x085\x0e',
      [
        ['\x08', 0, 1],
        ['5', 1, 2],
        ['\x0e', 2, 3],
      ],
    ],
    ['\t\n\v\f\r 5', [['5', 6, 7]]],
    [
      '5 \t\n\v\f\r 11',
      [
        ['5', 0, 1],
        ['11', 8, 10],
      ],
    ],
    [' 5', [['5', 1, 2]]],
    [
      '180 lbs\r\n',
      [
        ['180', 0, 3],
        ['lbs', 4, 7],
      ],
    ],
    ["I'm", [["i'm", 0, 3]]],
    ['I’m', [['i’m', 0, 3]]],
    [
      'five”',
      [
        ['five', 0, 4],
        ['"', 4, 5],
      ],
    ],
    ['a1,12,34,567', []],
    [
      '5ft',
      [
        ['5', 0, 1],
        ['ft', 1, 3],
      ],
    ],
    [
      "5'",
      [
        ['5', 0, 1],
        ["'", 1, 2],
      ],
    ],
    [
      '1234,567８',
      [
        ['1234', 0, 4],
        [',', 4, 5],
        ['5678', 5, 9],
      ],
    ],
    [
      'a1,1234,567８',
      [
        ['a1', 0, 2],
        [',', 2, 3],
        ['1234', 3, 7],
        [',', 7, 8],
        ['5678', 8, 12],
      ],
    ],
    ['12,34,567 １', []],
    [
      '−１',
      [
        ['-', 0, 1],
        ['1', 1, 2],
      ],
    ],
    [
      '1,5 a １',
      [
        ['1.5', 0, 3],
        ['a', 4, 5],
        ['1', 6, 7],
      ],
    ],
    [
      "I'mＫ",
      [
        ['i', 0, 1],
        ["'", 1, 2],
        ['mk', 2, 4],
      ],
    ],
    [
      '5´´',
      [
        ['5', 0, 1],
        ['″', 1, 2],
      ],
    ],
    [
      "5''´",
      [
        ['5', 0, 1],
        ["'", 1, 2],
        ["'", 2, 3],
        ['′', 3, 4],
      ],
    ],
    [
      'five’ｓ',
      [
        ['five', 0, 4],
        ['’', 4, 5],
        ['s', 5, 6],
      ],
    ],
    ['aａ', [['aa', 0, 2]]],
    [
      '！～',
      [
        ['!', 0, 1],
        ['~', 1, 2],
      ],
    ],
    [
      '\uFF00｟',
      [
        ['\uFF00', 0, 1],
        ['｟', 1, 2],
      ],
    ],
    [
      '5meterſ.6',
      [
        ['5', 0, 1],
        ['meterſ.', 1, 8],
        ['6', 9, 10],
      ],
    ],
    [
      '5fx6',
      [
        ['5', 0, 1],
        ['fx6', 1, 4],
      ],
    ],
    [
      '5mx6',
      [
        ['5', 0, 1],
        ['mx6', 1, 4],
      ],
    ],
    [
      '5at6',
      [
        ['5', 0, 1],
        ['at6', 1, 4],
      ],
    ],
    [
      '5mfoot6',
      [
        ['5', 0, 1],
        ['mfoot6', 1, 7],
      ],
    ],
    [
      '5ft.½',
      [
        ['5', 0, 1],
        ['ft.', 1, 4],
        ['0.5', 5, 8],
      ],
    ],
    [
      '5ft½',
      [
        ['5', 0, 1],
        ['ft', 1, 3],
        ['0.5', 4, 7],
      ],
    ],
    [
      'five’@',
      [
        ['five', 0, 4],
        ["'", 4, 5],
        ['@', 5, 6],
      ],
    ],
    [
      'five’{',
      [
        ['five', 0, 4],
        ["'", 4, 5],
        ['{', 5, 6],
      ],
    ],
    [
      '»’',
      [
        ['»', 0, 1],
        ['’', 1, 2],
      ],
    ],
    [
      '¿’',
      [
        ['¿', 0, 1],
        ['’', 1, 2],
      ],
    ],
    [
      '⅏’',
      [
        ['⅏', 0, 1],
        ['’', 1, 2],
      ],
    ],
    [
      '⅟’',
      [
        ['⅟', 0, 1],
        ['’', 1, 2],
      ],
    ],
    ['a5Ⅻ', [['a5ⅻ', 0, 3]]],
    ['a5B', [['a5b', 0, 3]]],
    ['a5b6C', [['a5b6c', 0, 5]]],
    ['a5bé', [['a5bé', 0, 4]]],
    ['Z', [['z', 0, 1]]],
    ['aZ', [['az', 0, 2]]],
    ['5 .5/2', [['x', 0, 1]]],
    ['5 ,5/2', [['x', 0, 1]]],
    ['1,,5', []],
    ['1,.,5', []],
    [
      '/½',
      [
        ['/', 0, 1],
        ['½', 1, 2],
      ],
    ],
    [
      '/,5/2',
      [
        ['/', 0, 1],
        ['.5', 1, 3],
        ['/', 3, 4],
        ['2', 4, 5],
      ],
    ],
    ['1⁄2', [['0.5', 0, 3]]],
    [
      '⁄1/2',
      [
        ['⁄', 0, 1],
        ['1', 1, 2],
        ['/', 2, 3],
        ['2', 3, 4],
      ],
    ],
    ['⅐', [['0.14285714285714285', 0, 19]]],
    [
      '5, 180',
      [
        ['5', 0, 1],
        [',', 1, 2],
        ['180', 3, 6],
      ],
    ],
    [
      '5 / 180',
      [
        ['5', 0, 1],
        ['/', 2, 3],
        ['180', 4, 7],
      ],
    ],
    [
      '5 ft, 180 lbs',
      [
        ['5', 0, 1],
        ['ft', 2, 4],
        [',', 4, 5],
        ['180', 6, 9],
        ['lbs', 10, 13],
      ],
    ],
    [
      '5 ft/ 180 lbs',
      [
        ['5', 0, 1],
        ['ft', 2, 4],
        ['/', 4, 5],
        ['180', 6, 9],
        ['lbs', 10, 13],
      ],
    ],
  ] as [string, [string, number, number][]][])('others: reads %j', (input, expected) => {
    expect(tokens(input)).toEqual(expected);
  });

  it('normalizes form characters before fuzzy number-typo replacement', () => {
    expect(tokens('ｆｏｕｒｔｙ kg', true)).toEqual([
      ['forty', 0, 5],
      ['kg', 6, 8],
    ]);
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
    '5′11″',
    '−5 ft',
  ])('skips FORM test, FORM replacement, and PIECE regex for %j', input => {
    expect(measureFastPathWork(input)).toEqual({
      formTestCalls: 0,
      formReplaceCalls: 0,
      pieceExecCalls: 0,
    });
  });

  it.each(['70 kg 🧊', '70 kg 🧊 🧊', 'é é é é', '5　　ft', 'aé'])(
    'checks HAS_FORM once and skips FORM replacement for non-form Unicode %j',
    input => {
      const { formTestCalls, formReplaceCalls } = measureFastPathWork(input);
      expect({ formTestCalls, formReplaceCalls }).toEqual({
        formTestCalls: 1,
        formReplaceCalls: 0,
      });
    }
  );

  it.each(['fourty kg', 'é é é é'])(
    'checks HAS_FORM once and skips FORM replacement in fuzzy mode for %j',
    input => {
      const { formTestCalls, formReplaceCalls } = measureFastPathWork(input, true);
      expect({ formTestCalls, formReplaceCalls }).toEqual({
        formTestCalls: 1,
        formReplaceCalls: 0,
      });
    }
  );

  it.each(['１８０ｃｍ', '１８０ 🧊', '180 ㎝', '70 ㎏', '5´11´´', '5ʹ11ʺ'])(
    'checks HAS_FORM once and runs FORM replacement once for %j',
    input => {
      const { formTestCalls, formReplaceCalls } = measureFastPathWork(input);
      expect({ formTestCalls, formReplaceCalls }).toEqual({
        formTestCalls: 1,
        formReplaceCalls: 1,
      });
    }
  );
});
