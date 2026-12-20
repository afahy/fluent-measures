import {
  asciiLetter,
  asciiSpace,
  digit,
  ensureTrie,
  formChanged,
  isAlpha,
  isDigitOrFrac,
  isHotMark,
  isMark,
  isSpaceAt,
  isUnicodeFraction,
  matchFuzzySpan,
  normalizeFormChunk,
  readComplexNumber,
  T_A,
  T_AN,
  T_AND,
  T_DEC,
  T_EOF,
  T_HALF,
  T_I,
  T_IM,
  T_INT,
  T_MULT,
  T_NUM_WORD,
  T_OTHER,
  T_QUAL,
  T_TDOT_NUM,
  T_UDASH,
  T_UMINUS,
  T_UNIT,
  trieFlags,
  trieKind,
  trieNext,
  trieVal,
  U_FT,
  U_IN,
  UNI_SPACE,
  unicodeFracVal,
  walkTrie,
  WF_ALLOW_DOT,
  WF_COMPOUND_UNIT,
  WF_FUZZY_ONLY,
  WF_NEEDS_LABEL,
  WF_SPLIT_DOT,
} from './vocab';

export {
  asciiLetter,
  asciiSpace,
  digit,
  ensureTrie,
  FUZZY_BUCKETS,
  isUnicodeFraction,
  matchFuzzySpan,
  normAscii,
  normalizeFormChunk,
  skipSpaces,
  T_A,
  T_AM,
  T_AN,
  T_AND,
  T_DEC,
  T_EOF,
  T_HALF,
  T_HEIGHT,
  T_I,
  T_IM,
  T_INT,
  T_IS,
  T_MULT,
  T_MY,
  T_NUM_WORD,
  T_OTHER,
  T_POINT,
  T_QUAL,
  T_TALL,
  T_TDOT_NUM,
  T_UDASH,
  T_UMINUS,
  T_UNIT,
  T_WEIGH,
  T_WEIGHT,
  trieFlags,
  trieKind,
  trieNext,
  trieNodes,
  trieVal,
  U_FT,
  U_IN,
  U_LB,
  UNITS,
  walkTrie,
  WF_FUZZY_ONLY,
  WF_FUZZY_OPEN,
  WF_OPENING,
} from './vocab';

const enum TF {
  DOT = 1,
  NEEDS_LABEL = 2,
  MARK = 4,
  ADJ = 8,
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

export const TF_DOT: number = TF.DOT;
export const TF_NEEDS_LABEL: number = TF.NEEDS_LABEL;
export const TF_MARK: number = TF.MARK;
export const TF_ADJ: number = TF.ADJ;

export interface IntToken {
  kind: number;
  value: number;
  meta: number;
}

const UNI_WORD_START = /[\p{L}\p{M}]/u;
const UNI_WORD_CONT = /[\p{L}\p{M}\p{N}]/u;
const UNI_LETTER = /\p{L}/u;
const UNI_NUM = /\p{N}/u;
const UNI_DASH = /\p{Dash}/u;
const READ_PIECE = /[\d.]+|[^\d.]/gu;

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
const saved: LexerFrame[] = [];

const cpLen = (at: number): number => (buf.codePointAt(at)! > 0xffff ? 2 : 1);
const chAt = (i: number): number => (i < buf.length ? buf.charCodeAt(i) : 0);
const prevChar = (end: number): string => {
  const code = buf.charCodeAt(end - 1);
  return code >= 0xdc00 && code <= 0xdfff ? buf.slice(end - 2, end) : buf[end - 1];
};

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
  if (slot === tokKind.length) initLanes(slot * 2, true);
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
    if (!(flags & WF_FUZZY_ONLY) || (useFuzzy && (k !== T_NUM_WORD || !afterDigit))) {
      const v = trieVal[node];
      if (k === T_NUM_WORD || k === T_MULT) lf |= LexFlag.SEEN_NUM;
      if (hasDot) {
        if (flags & WF_SPLIT_DOT) {
          emit(k, v, 0);
          emit(46, 0, TF.DOT);
        } else {
          emit(flags & WF_ALLOW_DOT ? (k === 25 ? T_QUAL : k) : T_OTHER, v, TF.DOT);
        }
        return;
      }
      emit(k === 25 ? T_OTHER : k, v, flags & WF_NEEDS_LABEL ? TF.NEEDS_LABEL : 0);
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
  return (k === T_NUM_WORD || k === T_MULT) && (!(trieFlags[node] & WF_FUZZY_ONLY) || useFuzzy);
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
    if ((k === T_NUM_WORD || k === T_MULT) && (!(trieFlags[node] & WF_FUZZY_ONLY) || useFuzzy))
      return true;
    if (second || (k !== T_A && k !== T_AN)) return false;
    p = e;
    // Stryker disable next-line ConditionalExpression,EqualityOperator: NaN fails both dash and space checks at buf.length.
    while ((ensureBuf(p + 2), p < buf.length && (buf.charCodeAt(p) === 45 || isSpaceAt(buf, p))))
      p++;
  }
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
      const isUnit = (trieFlags[node] & WF_COMPOUND_UNIT) !== 0 && checkUnitPreceding(at);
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
    return Array.from({ length: tokCount }, (_, i) => {
      const slot = tokBase + i;
      return {
        kind: tokKind[slot],
        value: tokVal[slot],
        meta: tokMeta[slot],
      };
    });
  } finally {
    closeTokens();
  }
}
