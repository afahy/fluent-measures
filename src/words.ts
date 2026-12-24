import type { Unit } from './types';
import { ALL_NAMES, oneEdit } from './units';

export const enum Bit {
  Word = 1,
  Times = 2,
  And = 3,
  I = 8,
  Comma = 9,
  Slash = 10,
  Colon = 11,
  Open = 12,
  Close = 13,
  Tall = 18,
  Period = 20,
  Am = 21,
  Minus = 22,
  Hyphen = 23,
  My = 25,
  About = 27,
  Weigh = 28,
  Im = 29,
}

export const enum K {
  Number = 1,
  Word = 2,
  Times = 4,
  And = 8,
  A = 16,
  An = 32,
  Half = 64,
  Point = 128,
  Spoken = 254,
  Numeric = 255,
  I = 256,
  Comma = 512,
  Slash = 1024,
  Colon = 2048,
  Open = 4096,
  Close = 8192,
  Hash = 16384,
  Is = 32768,
  Other = 65536,
  Unit = 131072,
  Tall = 262144,
  Dash = 524288,
  Period = 1048576,
  Am = 2097152,
  Minus = 4194304,
  Hyphen = 8388608,
  Height = 16777216,
  My = 33554432,
  Weight = 67108864,
  About = 134217728,
  Weigh = 268435456,
  Im = 536870912,
}

export interface Known {
  kind: number;
  value: number;
  unit?: Unit;
}

export const NW =
  'zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand';
export const WORDS = new Map<string, Known>();

for (const list of ALL_NAMES.split('|')) {
  const names = list.split(' ');
  for (const name of names) {
    WORDS.set(name, { kind: K.Unit, value: 0, unit: names[0] as Unit });
  }
}
const FUZZY_NAMES = Array.from(WORDS.keys()).filter(
  name => name.length > 3 && !/tre|mme|~/.test(name)
);

const learn = (words: string, bit: Bit, shift = 0, value = (i: number): number => i): void =>
  words
    .split('|')
    .forEach((word, i) => WORDS.set(word, { kind: 1 << (bit + (shift && i)), value: value(i) }));
learn(NW, Bit.Word, 0, i => (i > 19 ? (i - 18) * 10 : i));
learn('hundred|thousand', Bit.Times, 0, i => (i ? 1000 : 100));
learn('about|around|roughly|approximately|approx.', Bit.About);
learn(
  "and|a|an|half|point|i|,|/|:|(|)|#|is|||tall||.|am|−||height|my|weight||weigh|i'm",
  Bit.And,
  1
);
learn(' - | -|- |-', Bit.Hyphen);
WORDS.set('', { kind: 0, value: 0 });
learn('i’m', Bit.Im);
learn(';|=|[|]', Bit.Slash, 1);
learn('﹣', Bit.Minus);
export const fuzzyWord = (word: string): Known | undefined =>
  WORDS.get(`~${word}`) ??
  WORDS.get(FUZZY_NAMES.find(name => word[0] === name[0] && oneEdit(word, name))!);
