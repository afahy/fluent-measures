import type { Unit } from './types';
import { ALL_NAMES, oneEdit } from './units';

export const enum Bit {
  Word = 1,
  Times = 2,
  And = 3,
  Comma = 10,
  Hyphen = 11,
  Period = 15,
  Slash = 16,
  Colon = 17,
  Open = 18,
  Close = 19,
  Im = 20,
  Minus = 21,
  Tall = 22,
  I = 25,
  Am = 26,
  My = 27,
  About = 28,
  Weigh = 29,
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
  Unit = 256,
  Other = 512,
  Comma = 1024,
  Hyphen = 2048,
  Dash = 4096,
  Is = 8192,
  Hash = 16384,
  Period = 32768,
  Slash = 65536,
  Colon = 131072,
  Open = 262144,
  Close = 524288,
  Im = 1048576,
  Minus = 2097152,
  Tall = 4194304,
  Height = 8388608,
  Weight = 16777216,
  I = 33554432,
  Am = 67108864,
  My = 134217728,
  About = 268435456,
  Weigh = 536870912,
}

export interface Known {
  kind: number;
  value: number;
  unit?: Unit;
}

export const NW =
  'zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand';
export const WORDS = new Map<string, Known>();

const FUZZY_NAMES = ALL_NAMES.split('|').flatMap(list =>
  list.split(' ').filter((name, _, names) => {
    WORDS.set(name, { kind: K.Unit, value: 0, unit: names[0] as Unit });
    return name.length > 3 && !/tre|mme|~/.test(name);
  })
);

const learn = (words: string, bit: Bit, shift = 0, value = (i: number): number => i): void =>
  words
    .split('|')
    .forEach((word, i) =>
      WORDS.set(word, { kind: word ? 1 << (bit + shift * i) : 0, value: value(i) })
    );
learn(NW, Bit.Word, 0, i => (i > 19 ? (i - 18) * 10 : i));
learn('hundred|thousand', Bit.Times, 0, i => (i ? 1000 : 100));
learn('about|around|roughly|approximately|approx.', Bit.About);
learn(
  "and|a|an|half|point|||,|||is|#|.|/|:|(|)|i'm|−|tall|height|weight|i|am|my||weigh",
  Bit.And,
  1
);
learn(' - | -|- |-', Bit.Hyphen);
learn(';|=|[|]|i’m|﹣', Bit.Slash, 1);

export const fuzzyWord = (word: string): Known | undefined =>
  WORDS.get(`~${word}`) ??
  WORDS.get(FUZZY_NAMES.find(name => word[0] === name[0] && oneEdit(word, name))!);
