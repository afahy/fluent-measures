import type { Unit } from './types';
import { FUZZY_NAMES, NAMES, oneEdit } from './units';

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
  Am = 512,
  Weigh = 1024,
  My = 2048,
  Height = 4096,
  Weight = 8192,
  Is = 16384,
  Tall = 32768,
  Im = 65536,
  Comma = 131072,
  Hyphen = 262144,
  Hash = 524288,
  Period = 1048576,
  Minus = 2097152,
  Dash = 4194304,
  Unit = 8388608,
  About = 16777216,
  Slash = 33554432,
  Colon = 67108864,
  Open = 134217728,
  Close = 268435456,
  Other = 536870912,
}

export const SPACE_BEFORE = 1;
export const TIGHT = 3;

export interface Known {
  kind: number;
  value: number;
  unit?: Unit;
}

export const NW =
  'zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand';
export const WORDS = new Map<string, Known>();

const learn = (words: string, kind: number, shift = 0, value = (i: number): number => i): void =>
  words
    .split('|')
    .forEach((word, i) => WORDS.set(word, { kind: kind << (shift && i), value: value(i) }));
learn(NW, K.Word, 0, i => (i > 19 ? i * 10 - 180 : i));
learn('hundred|thousand', K.Times, 0, i => 10 ** (i + 2));
learn("and|a|an|half|point|i|am|weigh|my|height|weight|is|tall|i'm|,||#|.|−||||/|:|(|)", K.And, 1);
learn('about|around|roughly|approximately|approx.', K.About);
learn(' - | -|- |-', K.Hyphen);
learn(';|=|[|]', K.Slash, 1);
learn('i’m', K.Im);
learn('﹣', K.Minus);
learn('', 0);
for (const name of Object.keys(NAMES))
  WORDS.set(name, { kind: K.Unit, value: 0, unit: NAMES[name] });

export const fuzzyWord = (word: string): Known | undefined =>
  WORDS.get(`~${word}`) ??
  WORDS.get(FUZZY_NAMES.find(name => word[0] === name[0] && oneEdit(word, name))!);
