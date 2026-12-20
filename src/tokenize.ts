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

const enum TF {
  DOT = 1,
  NEEDS_LABEL = 2,
  MARK = 4,
  ADJ = 8,
}

const enum WF {
  OPENING = 1,
  FUZZY_OPEN = 2,
  COMPOUND_UNIT = 4,
  NEEDS_LABEL = 8,
  SPLIT_DOT = 16,
  FUZZY_ONLY = 32,
  ALLOW_DOT = 64,
}

const enum LexFlag {
  QUOTED = 1,
  LABEL = 2,
  SEEN_NUM = 4,
  INVALID = 8,
  GAP = 16,
  REPLACED = 32,
  AFTER_DIGIT = 64,
}

export const U_FT = 0;
export const U_IN = 1;
export const U_LB = 4;
export const UNITS: readonly Unit[] = Object.keys(UNIT_TYPES) as Unit[];

export const TF_DOT: number = TF.DOT;
export const TF_NEEDS_LABEL: number = TF.NEEDS_LABEL;
export const TF_MARK: number = TF.MARK;
export const TF_ADJ: number = TF.ADJ;

export const WF_OPENING: number = WF.OPENING;
export const WF_FUZZY_OPEN: number = WF.FUZZY_OPEN;
export const WF_FUZZY_ONLY: number = WF.FUZZY_ONLY;

export interface IntToken {
  kind: number;
  value: number;
  meta: number;
}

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
const UNI_SPACE = /\s/;
const UNI_WORD_START = /[\p{L}\p{M}]/u;
const UNI_WORD_CONT = /[\p{L}\p{M}\p{N}]/u;
const UNI_LETTER = /\p{L}/u;
const UNI_NUM = /\p{N}/u;
const UNI_DASH = /\p{Dash}/u;
const SLASH_FRACTION =
  /(?<![\d/⁄.])(?:(\d+(?:\.\d+)?|\.\d+)\s+|(?=[\d.])(?<![\p{L}'"′″]\s*))(\d+(?:\.\d+)?|\.\d+)[/⁄](\d+(?:\.\d+)?|\.\d+)(?![\d/⁄])/gu;
const UNICODE_FRACTION = /(?<![\d/.])(?:(\d+(?:\.\d+)?|\.\d+)\s*)?([¼-¾⅐-⅞↉])(\d+)?/gu;
const LABEL_NUMERALS = /^[\d.¼-¾⅐-⅞↉]*,/;
const COMMA_NUMBER = /[.,]?\d(?:[\d.,]*\d)?/g;
const READ_PIECE = /[\d.]+|[^\d.]/gu;

export const digit = (code: number): boolean => code > 47 && code < 58;
const isAlpha = (code: number): boolean => (code | 32) > 96 && (code | 32) < 123;
export const asciiLetter = (code: number): boolean => code === 95 || isAlpha(code);
export const asciiSpace = (code: number): boolean => code === 32 || (code > 8 && code < 14);
const isHotMark = (c: number): boolean =>
  c === 0x2019 || c === 0x2212 || c === 0x201d || c === 0x2032 || c === 0x2033 || c === 0xfe63;
const isSpaceAt = (src: string, idx: number): boolean => {
  const code = src.charCodeAt(idx);
  // Stryker disable next-line EqualityOperator: DEL (127) is not a Unicode space, so both branches return false.
  return asciiSpace(code) || (code > 127 && !isHotMark(code) && UNI_SPACE.test(src[idx]));
};
export const normAscii = (code: number): number =>
  code >= 0xff01 && code <= 0xff5e ? code - 0xfee0 : code;
const isMark = (code: number): boolean => code === 39 || code === 0x2019 || code === 0x2032;
export const isUnicodeFraction = (code: number): boolean =>
  (code >= 0x00bc && code <= 0x00be) || (code >= 0x2150 && code <= 0x215e) || code === 0x2189;
const isDigitOrFrac = (code: number): boolean => digit(code) || isUnicodeFraction(code);
const unicodeFracVal = (code: number): number => {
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

export let tokKind = new Uint8Array(256);
export let tokMeta = new Uint8Array(256);
export let tokVal = new Float64Array(256);
export let tokBase = 0;
export let tokCount = 0;

function initLanes(cap: number, copy: boolean): void {
  const nk = new Uint8Array(cap);
  const nm = new Uint8Array(cap);
  const nv = new Float64Array(cap);
  if (copy) {
    nk.set(tokKind);
    nm.set(tokMeta);
    nv.set(tokVal);
  }
  tokKind = nk;
  tokMeta = nm;
  tokVal = nv;
}

const bigDigits = new Map<number, string>();
export const getBigDigits = (slot: number): string => bigDigits.get(slot)!;

type LexerFrame = [
  string,
  number,
  number,
  number,
  boolean,
  string,
  number,
  number,
  number,
  number,
  number,
  string,
];

let active = false;
let raw!: string;
let rawStart = 0;
let rawAt = 0;
let chunkSize = 64;
let useFuzzy!: boolean;
let buf!: string;
let pos = 0;
let lf = 0;
let unitEnd!: number;
let pending!: string;
let formChanged!: boolean;
const saved: LexerFrame[] = [];

const cpLen = (at: number): number => (buf.codePointAt(at)! > 0xffff ? 2 : 1);
const chAt = (i: number): number => (i < buf.length ? buf.charCodeAt(i) : 0);
const prevChar = (end: number): string => {
  const code = buf.charCodeAt(end - 1);
  return code >= 0xdc00 && code <= 0xdfff ? buf.slice(end - 2, end) : buf[end - 1];
};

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

function ensureBuf(at: number): void {
  while (at >= buf.length && rawAt < raw.length) {
    const end = Math.min(raw.length, rawAt + chunkSize);
    const chunk = normalizeFormChunk(raw, rawAt, end);
    if (formChanged) lf |= LexFlag.REPLACED;
    buf = !buf ? chunk : lf & LexFlag.REPLACED ? buf + chunk : raw.slice(rawStart, end);
    rawAt = end;
    chunkSize *= 2;
  }
}

function skipBufSpaces(at: number): number {
  // Stryker disable next-line ConditionalExpression,EqualityOperator: isSpaceAt returns false for NaN at buf.length.
  while ((ensureBuf(at + 2), at < buf.length && isSpaceAt(buf, at))) at++;
  return at;
}

function emit(kind: number, val: number, meta: number): void {
  const slot = tokBase + tokCount;
  if (slot >= tokKind.length) initLanes(tokKind.length * 2, true);
  tokKind[slot] = kind;
  tokVal[slot] = val;
  tokMeta[slot] = meta | (lf & LexFlag.GAP ? 0 : TF.ADJ);
  lf &= ~LexFlag.GAP;
  tokCount++;
}

function emitWord(node: number, src: string, start: number, end: number, hasDot: boolean): void {
  const afterDigit = lf & LexFlag.AFTER_DIGIT;
  lf &= ~LexFlag.AFTER_DIGIT;
  const k = trieKind[node];
  if (k) {
    const flags = trieFlags[node];
    if (!(flags & WF.FUZZY_ONLY) || (useFuzzy && (k !== T_NUM_WORD || !afterDigit))) {
      const v = trieVal[node];
      if (k === T_NUM_WORD || k === T_MULT) lf |= LexFlag.SEEN_NUM;
      if (hasDot) {
        if (flags & WF.SPLIT_DOT) {
          emit(k, v, 0);
          emit(46, 0, TF.DOT);
        } else {
          emit(flags & WF.ALLOW_DOT ? (k === 25 ? T_QUAL : k) : T_OTHER, v, TF.DOT);
        }
        return;
      }
      emit(k === 25 ? T_OTHER : k, v, flags & WF.NEEDS_LABEL ? TF.NEEDS_LABEL : 0);
      return;
    }
  }
  const unitId = useFuzzy ? matchFuzzySpan(src, start, end) : -1;
  emit(
    unitId >= 0 ? T_UNIT : T_OTHER,
    // Stryker disable next-line EqualityOperator: both branches yield 0 when unitId === 0.
    unitId >= 0 ? unitId : 0,
    hasDot ? TF.DOT : 0
  );
}

function parseUInt(src: string, start: number, end: number): number {
  let n = 0;
  for (let i = start; i < end; i++) n = n * 10 + (src.charCodeAt(i) - 48);
  return n;
}

function emitDigits(src: string, start: number, end: number, dots: number, dot1: number): void {
  const digits = end - start - dots;
  if (digits) lf |= LexFlag.SEEN_NUM;
  const tdot = src.charCodeAt(end - 1) === 46;
  if (!dots) {
    if (digits <= 15) emit(T_INT, parseUInt(src, start, end), digits << 4);
    else {
      const slice = src.slice(start, end);
      bigDigits.set(tokBase + tokCount, slice);
      emit(T_INT, +slice, 0);
    }
  } else if (end - start === 1) {
    emit(46, 0, TF.DOT);
  } else if (dots === 1 || (dots === 2 && tdot && end - 1 > dot1 + 1)) {
    if (dots === 1 && tdot) {
      emit(
        T_TDOT_NUM,
        digits <= 15 ? parseUInt(src, start, dot1) : +src.slice(start, dot1),
        TF.DOT
      );
    } else {
      const valEnd = tdot ? end - 1 : end;
      let val: number;
      if (digits <= 15) {
        const scale = 10 ** (valEnd - dot1 - 1);
        val = (parseUInt(src, start, dot1) * scale + parseUInt(src, dot1 + 1, valEnd)) / scale;
      } else {
        val = +src.slice(start, valEnd);
      }
      emit(T_DEC, val, 0);
      if (dots === 2) emit(46, 0, TF.DOT);
    }
  } else {
    emit(T_OTHER, 0, tdot ? TF.DOT : 0);
  }
}

function closePending(): void {
  if (!pending) return;
  const s = pending;
  pending = '';
  const hasDot = s.charCodeAt(s.length - 1) === 46;
  const low = s.slice(0, s.length - +hasDot).toLowerCase();
  const node = walkTrie(low, 0, low.length);
  if (!node && wordEnd(low, low.length)) lf |= LexFlag.SEEN_NUM;
  emitWord(node, low, 0, low.length, hasDot);
}

function pushNumText(digits: string): void {
  lf &= ~LexFlag.QUOTED;
  if (pending) {
    const dot = digits.indexOf('.') + 1;
    if (!dot) {
      pending += digits;
      lf |= LexFlag.SEEN_NUM;
      return;
    }
    pending += digits.slice(0, dot);
    if (dot > 1) lf |= LexFlag.SEEN_NUM;
    closePending();
    digits = digits.slice(dot);
  }
  if (digits) {
    let dots = 0;
    let dot1 = 0;
    // Stryker disable next-line EqualityOperator: charCodeAt(digits.length) is NaN !== 46.
    for (let i = 0; i < digits.length; i++) {
      if (digits.charCodeAt(i) === 46 && !dots++) dot1 = i;
    }
    emitDigits(digits, 0, digits.length, dots, dot1);
  }
}

function checkUnitPreceding(start: number): boolean {
  const fraction = isUnicodeFraction(chAt(start - 1)) ? start - 1 : start;
  let number = fraction;
  let dots = 0;
  while (chAt(number - 1) === 46 || digit(chAt(number - 1))) {
    if (buf.charCodeAt(--number) === 46) dots++;
  }
  if (dots >= 2 || chAt(fraction - 1) === 46) return false;
  if (!number) return true;
  const prev = buf.charCodeAt(number - 1);
  // Stryker disable next-line EqualityOperator: U+0080 is neither an ASCII letter nor a Unicode word character, so both branches return true.
  if (prev < 128) return !asciiLetter(prev);
  return !UNI_WORD_CONT.test(prevChar(number));
}

function wordEnd(src: string, end: number): boolean {
  let start = end;
  // Stryker disable next-line ConditionalExpression,EqualityOperator: isAlpha(NaN) is false at index -1.
  while (start > 0 && isAlpha(src.charCodeAt(start - 1))) start--;
  const prev = src.charCodeAt(start - 1);
  if (digit(prev) || prev === 95) return false;
  const node = walkTrie(src, start, end);
  const k = trieKind[node];
  return (k === T_NUM_WORD || k === T_MULT) && (!(trieFlags[node] & WF.FUZZY_ONLY) || useFuzzy);
}

function afterNumber(at: number): boolean {
  let end = at;
  // Stryker disable next-line ConditionalExpression,EqualityOperator: isSpaceAt returns false for NaN at index -1.
  while (end > 0 && isSpaceAt(buf, end - 1)) end--;
  const last = buf.charCodeAt(end - 1);
  if (isDigitOrFrac(last) || (isMark(last) && isDigitOrFrac(buf.charCodeAt(end - 2)))) return true;
  if (!isAlpha(last) || isAlpha(chAt(at + 1))) return false;
  if (wordEnd(buf, end)) return true;
  for (const want of [T_HALF, T_A, T_AND]) {
    let s = end;
    // Stryker disable next-line ConditionalExpression,EqualityOperator: isAlpha(NaN) is false at index -1.
    while (s > 0 && isAlpha(buf.charCodeAt(s - 1))) s--;
    if (trieKind[walkTrie(buf, s, end)] !== want) return false;
    end = s;
    // Stryker disable next-line ConditionalExpression,EqualityOperator: NaN fails both dash and space checks at index -1.
    while (end > 0 && (buf.charCodeAt(end - 1) === 45 || isSpaceAt(buf, end - 1))) end--;
    if (end === s) return false;
  }
  return digit(buf.charCodeAt(end - 1)) || wordEnd(buf, end);
}

function checkSignedAt(at: number): boolean {
  let p = at;
  const c = chAt(p);
  // Stryker disable next-line EqualityOperator: DEL (127) is neither a Unicode fraction nor a signed ASCII prefix, so both branches return false.
  if (c > 127) return isUnicodeFraction(c);
  if (digit(c)) return true;
  if (c === 46 || c === 44) return digit(chAt(p + 1));
  for (let second = false; ; second = true) {
    let e = p;
    // Stryker disable next-line ConditionalExpression,EqualityOperator: isAlpha(NaN) is false at buf.length.
    while ((ensureBuf(e + 2), e < buf.length && isAlpha(buf.charCodeAt(e)))) e++;
    const after = chAt(e);
    if (after === 95 || digit(after)) return false;
    const node = walkTrie(buf, p, e);
    const k = trieKind[node];
    if ((k === T_NUM_WORD || k === T_MULT) && (!(trieFlags[node] & WF.FUZZY_ONLY) || useFuzzy))
      return true;
    if (second || (k !== T_A && k !== T_AN)) return false;
    p = e;
    // Stryker disable next-line ConditionalExpression,EqualityOperator: NaN fails both dash and space checks at buf.length.
    while ((ensureBuf(p + 2), p < buf.length && (buf.charCodeAt(p) === 45 || isSpaceAt(buf, p))))
      p++;
  }
}

function readComplexNumber(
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

function fracAfterSpace(i: number): number {
  const p = skipBufSpaces(i + 1);
  if (isUnicodeFraction(chAt(p))) return p;
  let q = p;
  let qc = 0;
  // Stryker disable next-line ConditionalExpression,EqualityOperator: charCodeAt(buf.length) is NaN and hits else break.
  while ((ensureBuf(q + 2), q < buf.length)) {
    qc = buf.charCodeAt(q);
    if (digit(qc) || qc === 46 || qc === 44 || isUnicodeFraction(qc)) q++;
    else break;
  }
  return q > p && (qc === 47 || qc === 0x2044) ? p : 0;
}

function scanNumberRun(at: number): number {
  if (at === unitEnd) {
    const isDot = buf.charCodeAt(at) === 46;
    if (isDigitOrFrac(chAt(at + +isDot))) {
      if (isDot) {
        pushNumText('.');
        at++;
      }
      closePending();
      lf = (lf | LexFlag.GAP) & ~LexFlag.LABEL;
    }
  }

  let i = at;
  let flags = 0;
  let dots = 0;
  let dot1 = 0;
  let commaPos!: number;

  for (;;) {
    // Stryker disable next-line EqualityOperator: at i === buf.length, charCodeAt is NaN and hits else break.
    while (i < buf.length) {
      const c = buf.charCodeAt(i);
      if (digit(c)) {
        i++;
        continue;
      }
      if (c === 46) {
        flags |= 32;
        if (!dots++) dot1 = i;
        i++;
      } else if (c === 44) {
        flags |= flags & 1 ? 16 : 1;
        commaPos = i++;
      } else if (c === 47 || c === 0x2044) {
        flags |= 2;
        i++;
      } else if (isUnicodeFraction(c)) {
        flags |= flags & 4 ? 16 : 4;
        i++;
      } else if (isSpaceAt(buf, i)) {
        const p = fracAfterSpace(i);
        if (!p) break;
        flags |= 8;
        i = p;
      } else break;
    }
    if (rawAt >= raw.length) break;
    // Stryker disable next-line EqualityOperator: skipping growth when i + 4 === buf.length still leaves 3 bytes of lookahead for double-mark checks.
    if (i + 4 < buf.length) break;
    ensureBuf(i + 4);
  }

  let endedWithDigit = true;
  if (!(flags & 31)) {
    if (pending) pushNumText(buf.slice(at, i));
    else {
      lf &= ~LexFlag.QUOTED;
      emitDigits(buf, at, i, dots, dot1);
    }
    endedWithDigit = digit(buf.charCodeAt(i - 1));
  } else {
    let handled = false;
    if (!pending && i - at <= 16) {
      if (flags === 1 && !(lf & LexFlag.LABEL)) {
        const g0 = commaPos - at;
        const g1 = i - 1 - commaPos;
        if (g1 > 0 && (g1 < 3 || (g1 === 3 && g0 > 0 && g0 < 4))) {
          const scale = 10 ** g1;
          const num = parseUInt(buf, at, commaPos) * scale + parseUInt(buf, commaPos + 1, i);
          lf = (lf | LexFlag.SEEN_NUM) & ~(LexFlag.QUOTED | LexFlag.LABEL);
          if (g1 < 3) emit(T_DEC, num / scale, 0);
          else emit(T_INT, num, (g0 + 3) << 4);
          handled = true;
        }
      } else if (flags === 4 && isUnicodeFraction(buf.charCodeAt(i - 1))) {
        const fv = unicodeFracVal(buf.charCodeAt(i - 1));
        const val = parseUInt(buf, at, i - 1) + fv;
        lf = (lf | LexFlag.SEEN_NUM) & ~LexFlag.QUOTED;
        emit(fv ? T_DEC : T_INT, val, fv ? 0 : String(val).length << 4);
        handled = true;
      }
    }
    if (!handled) {
      const read = readComplexNumber(
        buf.slice(at, i),
        (lf & LexFlag.LABEL) !== 0,
        (lf & LexFlag.QUOTED) !== 0
      );
      if (read === undefined) {
        lf |= LexFlag.INVALID;
        pending = '';
        emit(T_OTHER, 0, 0);
        rawAt = raw.length;
        return buf.length;
      }
      if (flags & 11) lf &= ~LexFlag.LABEL;
      for (const piece of read.match(READ_PIECE)!) {
        const c = piece.charCodeAt(0);
        if (c === 46 || digit(c)) pushNumText(piece);
        else if (isSpaceAt(piece, 0)) {
          closePending();
          lf = (lf | LexFlag.GAP) & ~LexFlag.LABEL;
        } else if (c === 120) {
          pending += 'x';
          lf |= LexFlag.SEEN_NUM;
        } else {
          closePending();
          emit(c === 44 || c === 47 ? c : T_OTHER, 0, 0);
        }
      }
      endedWithDigit = digit(read.charCodeAt(read.length - 1));
    }
  }

  if (endedWithDigit && isMark(chAt(i)) && isMark(chAt(i + 1)) && !isMark(chAt(i + 2))) {
    closePending();
    emit(T_UNIT, U_IN, TF.MARK | TF.NEEDS_LABEL);
    lf = (lf | LexFlag.QUOTED) & ~LexFlag.LABEL;
    return i + 2;
  }
  return i;
}

function scanUniWord(at: number, from: number): number {
  let wEnd = from;
  // Stryker disable next-line EqualityOperator: at wEnd === buf.length, charCodeAt is NaN and UNI_WORD_CONT fails on the empty slice and breaks.
  while (wEnd < buf.length) {
    const c = buf.charCodeAt(wEnd);
    // Stryker disable next-line EqualityOperator: U+0080 is not a Unicode word character, so both branches break.
    if (c < 128 || isUnicodeFraction(c)) break;
    const cl = cpLen(wEnd);
    if (!UNI_WORD_CONT.test(buf.slice(wEnd, wEnd + cl))) break;
    wEnd += cl;
  }
  lf = UNI_LETTER.test(prevChar(wEnd))
    ? lf | LexFlag.QUOTED | LexFlag.LABEL
    : (lf | LexFlag.LABEL) & ~LexFlag.QUOTED;
  if (wEnd - at === 6 && buf.charCodeAt(wEnd - 1) === 0x017f) {
    const mNode = walkTrie(buf, at, at + 5);
    if (trieKind[mNode] === T_UNIT && trieVal[mNode] === 3 && checkUnitPreceding(at))
      unitEnd = wEnd;
  }
  pending += buf.slice(at, wEnd);
  return wEnd;
}

function scanOther(at: number, code: number): number {
  if (code === 0x2212 || code === 0xfe63) {
    closePending();
    const signed = !(lf & LexFlag.SEEN_NUM) && checkSignedAt(at + 1);
    emit(signed ? 45 : T_UMINUS, 0, 0);
    lf = (signed ? lf | LexFlag.SEEN_NUM : lf) & ~(LexFlag.QUOTED | LexFlag.LABEL);
    return at + 1;
  }
  if (code === 0x2019 || code === 0x201d || code === 0x2032 || code === 0x2033) {
    closePending();
    const isUnit = code >= 0x2032 || afterNumber(at);
    emit(
      isUnit ? T_UNIT : T_OTHER,
      isUnit ? (code === 0x201d || code === 0x2033 ? U_IN : U_FT) : 0,
      isUnit ? TF.MARK | TF.NEEDS_LABEL : 0
    );
    lf = (isUnit ? lf | LexFlag.QUOTED : lf & ~LexFlag.QUOTED) & ~LexFlag.LABEL;
    return at + 1;
  }
  const end = at + cpLen(at);
  const ch = buf.slice(at, end);
  if (pending && UNI_WORD_CONT.test(ch)) pending += ch;
  else {
    closePending();
    emit(UNI_DASH.test(ch) ? T_UDASH : T_OTHER, 0, 0);
  }
  lf &= ~(LexFlag.QUOTED | (UNI_NUM.test(ch) ? 0 : LexFlag.LABEL));
  return end;
}

function eatSpace(at: number): number {
  closePending();
  lf = (lf | LexFlag.GAP) & ~LexFlag.LABEL;
  return skipBufSpaces(at + 1);
}

function scanPiece(at: number): number {
  const code = buf.charCodeAt(at);
  if (code < 128) {
    if (asciiSpace(code)) return eatSpace(at);

    if (digit(code) || code === 46 || code === 47 || (code === 44 && digit(chAt(at + 1))))
      return scanNumberRun(at);

    if (asciiLetter(code)) {
      lf = digit(buf.charCodeAt(at - 1)) ? lf | LexFlag.AFTER_DIGIT : lf & ~LexFlag.AFTER_DIGIT;
      let end = at;
      let node = 0;
      for (;;) {
        // Stryker disable next-line EqualityOperator: at end === buf.length, charCodeAt is NaN and breaks.
        while (end < buf.length) {
          const c = buf.charCodeAt(end);
          const lo = (c | 32) - 97;
          if (lo >= 0 && lo < 26) {
            node = trieNext[node * 26 + lo] || 511;
            end++;
          } else if (c === 95) {
            node = 511;
            end++;
          } else break;
        }
        if (rawAt >= raw.length) break;
        // Stryker disable next-line EqualityOperator: skipping growth when end + 2 === buf.length still leaves 1 byte of lookahead for after/dot checks.
        if (end + 2 < buf.length) break;
        ensureBuf(end + 2);
      }
      const isUnit = (trieFlags[node] & WF.COMPOUND_UNIT) !== 0 && checkUnitPreceding(at);
      const after = chAt(end);
      if (
        // Stryker disable next-line EqualityOperator: DEL (127) is not a hot mark, fraction, or Unicode word char.
        after > 127 &&
        !isHotMark(after) &&
        !isUnicodeFraction(after)
      ) {
        return scanUniWord(at, end);
      }
      if (
        !pending &&
        trieKind[node] === T_I &&
        (after === 39 || after === 0x2019) &&
        (chAt(end + 1) | 32) === 109
      ) {
        const nc = chAt(end + 2);
        if (!asciiLetter(nc) && nc !== 0x0130 && nc !== 0x212a) {
          emit(T_IM, 0, 0);
          lf |= LexFlag.QUOTED | LexFlag.LABEL;
          return (unitEnd = end + 2);
        }
      }
      lf = isAlpha(buf.charCodeAt(end - 1))
        ? lf | LexFlag.QUOTED | LexFlag.LABEL
        : (lf | LexFlag.LABEL) & ~LexFlag.QUOTED;
      if (isUnit) unitEnd = end;
      if (!pending) {
        const dot = after === 46 && chAt(end + 1) <= 32;
        if (dot || (!digit(after) && after !== 46 && !isUnicodeFraction(after))) {
          emitWord(node, buf, at, end, dot);
          if (dot) lf &= ~LexFlag.QUOTED;
          return end + +dot;
        }
      }
      pending += buf.slice(at, end);
      return end;
    }

    closePending();
    if (code === 39 || code === 34) {
      emit(T_UNIT, code === 39 ? U_FT : U_IN, TF.MARK | TF.NEEDS_LABEL);
      lf = (lf | LexFlag.QUOTED) & ~LexFlag.LABEL;
    } else {
      // Stryker disable next-line EqualityOperator: space (32) already returned via asciiSpace above.
      emit(code > 32 ? code : T_OTHER, 0, 0);
      lf &= ~(LexFlag.QUOTED | LexFlag.LABEL);
    }
    return at + 1;
  }

  if (isHotMark(code)) return scanOther(at, code);
  if (code === 0x2044 || isUnicodeFraction(code)) return scanNumberRun(at);
  if (UNI_SPACE.test(buf[at])) return eatSpace(at);

  const cl = cpLen(at);
  return UNI_WORD_START.test(buf.slice(at, at + cl))
    ? scanUniWord(at, at + cl)
    : scanOther(at, code);
}

export function openTokens(input: string, fuzzy = false, start = 0): void {
  ensureTrie();
  if (active) {
    saved.push([
      raw,
      rawStart,
      rawAt,
      chunkSize,
      useFuzzy,
      buf,
      pos,
      tokBase,
      tokCount,
      lf,
      unitEnd,
      pending,
    ]);
    tokBase += tokCount;
  } else {
    active = true;
    tokBase = 0;
  }
  raw = input;
  rawStart = rawAt = start;
  chunkSize = 64;
  useFuzzy = fuzzy;
  buf = pending = '';
  pos = tokCount = 0;
  lf = LexFlag.GAP;
  unitEnd = -1;
}

export function tokenAt(index: number): number {
  while (tokCount <= index && (pos < buf.length || rawAt < raw.length)) {
    ensureBuf(pos + 3);
    pos = scanPiece(pos);
  }
  if (tokCount <= index) closePending();
  return index < tokCount ? tokKind[tokBase + index] : T_EOF;
}

export function closeTokens(): void {
  // Stryker disable next-line ConditionalExpression: avoids MapIterator allocation when bigDigits is empty; an empty loop is a no-op.
  if (bigDigits.size) for (const k of bigDigits.keys()) if (k >= tokBase) bigDigits.delete(k);
  if (saved.length) {
    [raw, rawStart, rawAt, chunkSize, useFuzzy, buf, pos, tokBase, tokCount, lf, unitEnd, pending] =
      saved.pop()!;
  } else {
    active = false;
    raw = buf = pending = '';
    rawStart = rawAt = pos = tokBase = tokCount = 0;
    if (tokKind.length > 4096) initLanes(256, false);
  }
}

export function tokenize(input: string, fuzzy = false): IntToken[] {
  openTokens(input, fuzzy, 0);
  try {
    buf = normalizeFormChunk(input, 0, input.length);
    rawAt = input.length;
    while (pos < buf.length) pos = scanPiece(pos);
    closePending();
    if (lf & LexFlag.INVALID) return [];
    const out: IntToken[] = [];
    for (let i = 0; i < tokCount; i++) {
      const slot = tokBase + i;
      out.push({
        kind: tokKind[slot],
        value: tokVal[slot],
        meta: tokMeta[slot],
      });
    }
    return out;
  } finally {
    closeTokens();
  }
}
