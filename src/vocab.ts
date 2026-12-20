import { FUZZY_TYPOS, LABEL_ALIASES, UNIT_ALIASES, UNIT_TYPES } from './units';
import { Unit } from './types';

export const T_EOF = 0;
export const T_INT = 1;
export const T_DEC = 2;
export const T_TDOT_NUM = 3;
export const T_NUM_WORD = 4;
export const T_MULT = 5;
export const T_AND = 6;
export const T_A = 7;
export const T_AN = 8;
export const T_HALF = 9;
export const T_POINT = 10;
export const T_I = 11;
export const T_AM = 12;
export const T_WEIGH = 13;
export const T_MY = 14;
export const T_HEIGHT = 15;
export const T_WEIGHT = 16;
export const T_IS = 17;
export const T_QUAL = 18;
export const T_TALL = 19;
export const T_UNIT = 20;
export const T_IM = 21;
export const T_UMINUS = 22;
export const T_UDASH = 23;
export const T_OTHER = 24;

const enum WF {
  OPENING = 1,
  FUZZY_OPEN = 2,
  COMPOUND_UNIT = 4,
  NEEDS_LABEL = 8,
  SPLIT_DOT = 16,
  FUZZY_ONLY = 32,
  ALLOW_DOT = 64,
}

export const U_FT = 0;
export const U_IN = 1;
export const U_LB = 4;
export const UNITS: readonly Unit[] = Object.keys(UNIT_TYPES) as Unit[];

export const WF_OPENING: number = WF.OPENING;
export const WF_FUZZY_OPEN: number = WF.FUZZY_OPEN;
export const WF_COMPOUND_UNIT: number = WF.COMPOUND_UNIT;
export const WF_NEEDS_LABEL: number = WF.NEEDS_LABEL;
export const WF_SPLIT_DOT: number = WF.SPLIT_DOT;
export const WF_FUZZY_ONLY: number = WF.FUZZY_ONLY;
export const WF_ALLOW_DOT: number = WF.ALLOW_DOT;

export let trieNext: Uint16Array;
export let trieKind: Uint8Array;
export let trieVal: Int16Array;
export let trieFlags: Uint8Array;
export let FUZZY_BUCKETS: (readonly [string, number])[][];
export let trieNodes = 1;

export function ensureTrie(): void {
  if (trieNodes > 1) return;
  const next = new Uint16Array(512 * 26);
  const kind = new Uint8Array(512);
  const val = new Int16Array(512);
  const flags = new Uint8Array(512);
  const buckets: (readonly [string, number])[][] = Array.from({ length: 26 }, () => []);
  let nodes = 1;
  const addWord = (word: string, k: number, v: number, f: number): void => {
    let node = 0;
    for (let i = 0; i < word.length; i++) {
      const idx = node * 26 + (word.charCodeAt(i) - 97);
      node = next[idx] || (next[idx] = nodes++);
    }
    kind[node] = k;
    val[node] = v;
    flags[node] = f;
  };

  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand'
    .split(' ')
    .forEach((w, i) =>
      addWord(
        w,
        i < 28 ? T_NUM_WORD : T_MULT,
        i <= 19 ? i : i <= 28 ? (i - 18) * 10 : 1000,
        WF.OPENING | WF.SPLIT_DOT
      )
    );

  [...UNIT_ALIASES.height, ...UNIT_ALIASES.weight].forEach((aliases, unitId) => {
    const compound = unitId === U_FT || unitId === 3 ? WF.COMPOUND_UNIT : 0;
    for (const alias of aliases) {
      const code = alias.charCodeAt(0);
      if (code === 39 || code === 34) continue;
      addWord(
        alias,
        T_UNIT,
        unitId,
        WF.OPENING | WF.ALLOW_DOT | compound | (LABEL_ALIASES.has(alias) ? WF.NEEDS_LABEL : 0)
      );
      if (alias.length > 3 && !/(?:re|me)s?$/.test(alias)) {
        buckets[code - 97].push([alias, unitId]);
      }
    }
  });

  for (const [typo, target] of FUZZY_TYPOS) {
    let targetNode = 0;
    for (let i = 0; i < target.length; i++) {
      targetNode = next[targetNode * 26 + (target.charCodeAt(i) - 97)];
    }
    addWord(
      typo,
      kind[targetNode],
      val[targetNode],
      WF.FUZZY_ONLY | WF.FUZZY_OPEN | (flags[targetNode] & (WF.ALLOW_DOT | WF.SPLIT_DOT))
    );
  }

  'and a an half point i am weigh my height weight is about around roughly approximately approx tall'
    .split(' ')
    .forEach((w, i) => {
      addWord(
        w,
        i < 13 ? T_AND + i : i < 16 ? T_QUAL : i === 16 ? 25 : T_TALL,
        0,
        ((0x1f7b6 >> i) & 1) | (i === 3 ? WF.SPLIT_DOT : 0) | (i > 15 ? WF.ALLOW_DOT : 0)
      );
    });

  FUZZY_BUCKETS = buckets;
  trieKind = kind;
  trieVal = val;
  trieFlags = flags;
  trieNext = next;
  trieNodes = nodes;
}

export function walkTrie(src: string, start: number, end: number): number {
  let node = 0;
  for (let i = start; i < end; i++) {
    const idx = (src.charCodeAt(i) | 32) - 97;
    if (idx < 0 || idx > 25 || !(node = trieNext[node * 26 + idx])) return 0;
  }
  return node;
}

const FRAC_2150 = '17191:132315253545165618385878';
export const UNI_SPACE = /\s/;
const SLASH_FRACTION =
  /(?<![\d/⁄.])(?:(\d+(?:\.\d+)?|\.\d+)\s+|(?=[\d.])(?<![\p{L}'"′″]\s*))(\d+(?:\.\d+)?|\.\d+)[/⁄](\d+(?:\.\d+)?|\.\d+)(?![\d/⁄])/gu;
const UNICODE_FRACTION = /(?<![\d/.])(?:(\d+(?:\.\d+)?|\.\d+)\s*)?([¼-¾⅐-⅞↉])(\d+)?/gu;
const LABEL_NUMERALS = /^[\d.¼-¾⅐-⅞↉]*,/;
const COMMA_NUMBER = /[.,]?\d(?:[\d.,]*\d)?/g;

export const digit = (code: number): boolean => code > 47 && code < 58;
export const isAlpha = (code: number): boolean => (code | 32) > 96 && (code | 32) < 123;
export const asciiLetter = (code: number): boolean => code === 95 || isAlpha(code);
export const asciiSpace = (code: number): boolean => code === 32 || (code > 8 && code < 14);
export const isHotMark = (c: number): boolean =>
  c === 0x2019 || c === 0x2212 || c === 0x201d || c === 0x2032 || c === 0x2033 || c === 0xfe63;
export const isSpaceAt = (src: string, idx: number): boolean => {
  const code = src.charCodeAt(idx);
  // Stryker disable next-line EqualityOperator: DEL (127) is not a Unicode space, so both branches return false.
  return asciiSpace(code) || (code > 127 && !isHotMark(code) && UNI_SPACE.test(src[idx]));
};
export const normAscii = (code: number): number =>
  code >= 0xff01 && code <= 0xff5e ? code - 0xfee0 : code;
export const isMark = (code: number): boolean => code === 39 || code === 0x2019 || code === 0x2032;
export const isUnicodeFraction = (code: number): boolean =>
  (code >= 0x00bc && code <= 0x00be) || (code >= 0x2150 && code <= 0x215e) || code === 0x2189;
export const isDigitOrFrac = (code: number): boolean => digit(code) || isUnicodeFraction(code);
export const unicodeFracVal = (code: number): number => {
  if (code <= 0x00be) return (code - 0x00bb) / 4;
  if (code === 0x2189) return 0;
  const o = (code - 0x2150) * 2;
  return (FRAC_2150.charCodeAt(o) - 48) / (FRAC_2150.charCodeAt(o + 1) - 48);
};

export function skipSpaces(input: string, from: number): number {
  while (from < input.length && isSpaceAt(input, from)) from++;
  return from;
}

export function matchFuzzySpan(src: string, start: number, end: number): number {
  const bucket = FUZZY_BUCKETS[(src.charCodeAt(start) | 32) - 97] as
    | readonly (readonly [string, number])[]
    | undefined;
  if (!bucket) return -1;
  const aLen = end - start;
  for (const [alias, unitId] of bucket) {
    const bLen = alias.length;
    const diff = bLen - aLen;
    if (diff > 1) continue;
    for (let i = 0, j = 0, edited = false; ; ) {
      if (i === aLen) return unitId;
      if ((src.charCodeAt(start + i) | 32) === alias.charCodeAt(j)) {
        i++;
        j++;
      } else if (edited) break;
      else {
        edited = true;
        if (diff <= 0) i++;
        if (diff >= 0) j++;
      }
    }
  }
  return -1;
}

export let formChanged!: boolean;

export function normalizeFormChunk(src: string, start: number, end: number): string {
  let out = '';
  let last = start;
  for (let i = start; i < end; i++) {
    const c = src.charCodeAt(i);
    // Stryker disable next-line ConditionalExpression: fast skip for characters < U+00B4; normAscii and forms leave them unchanged.
    if (c < 0x00b4) continue;
    const na = normAscii(c);
    const rep =
      na !== c
        ? String.fromCharCode(na)
        : c === 0x339d
          ? 'cm'
          : c === 0x338f
            ? 'kg'
            : c === 0x02ba
              ? '″'
              : c === 0x00b4 || c === 0x02b9
                ? '′'
                : '';
    if (rep) {
      out += src.slice(last, i) + rep;
      last = i + 1;
    }
  }
  const res =
    last === start
      ? !start && end === src.length
        ? src
        : src.slice(start, end)
      : out + src.slice(last, end);
  formChanged = last !== start;
  return res;
}

export function readComplexNumber(
  run: string,
  labelFlag: boolean,
  quotedFlag: boolean
): string | undefined {
  const skip = (labelFlag && LABEL_NUMERALS.exec(run)?.[0].length) || 0;
  let valid = true as boolean;
  const commas =
    run.slice(0, skip) +
    run.slice(skip).replace(COMMA_NUMBER, num => {
      if (!/,\d{1,3}(?!\d)/.test(num)) return num;
      if (!/^(?:\d{1,3}(?:,\d{3})+|\d*)(?:,\d{1,2}|\.\d*)?$/.test(num)) {
        valid = false;
        // Stryker disable next-line StringLiteral: valid is false, so readComplexNumber returns undefined and never uses this value (AFA-165).
        return '';
      }
      return num.replace(/,(?=\d{1,2}$)/, '.').replace(/,/g, '');
    });
  if (!valid) return undefined;
  return (
    (quotedFlag ? 'a' : '') +
    commas.replace(
      UNICODE_FRACTION,
      (_text: string, whole: string | undefined, frac: string, trailing: string | undefined) => {
        if (trailing || whole?.includes('.')) return 'x.';
        const str = String(+(whole || 0) + unicodeFracVal(frac.charCodeAt(0)));
        return str.includes('e') ? 'x' : str;
      }
    )
  )
    .replace(SLASH_FRACTION, (text: string, whole = '', num: string, den: string) => {
      const value = String(+whole + +num / +den);
      return +num < +den && !text.includes('.') && !value.includes('e') ? value : 'x';
    })
    .slice(+quotedFlag);
}
