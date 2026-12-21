import {
  asciiLetter,
  asciiSpace,
  digit,
  ensureTrie,
  formRep,
  isAlpha,
  isDigitOrFrac,
  isHotMark,
  isMark,
  isSpace,
  isUnicodeFraction,
  isUniSpace,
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
  U_M,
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
  isAlpha,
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
  AFTER_DIGIT = 32,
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

const READ_PIECE = /[\d.]+|[^\d.]/gu;

let uniWordCont: RegExp | undefined;
let uniLetter: RegExp | undefined;
let uniNum: RegExp | undefined;
let uniDash: RegExp | undefined;

function ensureUni(): void {
  if (uniWordCont) return;
  uniLetter = new RegExp('\\p{L}', 'u');
  uniNum = new RegExp('\\p{N}', 'u');
  uniDash = new RegExp('\\p{Dash}', 'u');
  uniWordCont = new RegExp('[\\p{L}\\p{M}\\p{N}]', 'u');
}

type CursorMark = [
  number,
  number,
  number,
  string,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number[] | null,
  number,
];

type LexerFrame = [string, string, number, number, boolean, number, CursorMark];

export const tv = new Float64Array(2);
export let k0 = 0;
export let m0 = 0;
export let k1 = 0;
export let m1 = 0;
export let prevKind = 0;
export let prevMeta = 0;
export let markTop = 0;

let active = false;
let raw!: string;
let buf!: string;
let rawAt = 0;
let chunkSize = 0;
let useFuzzy!: boolean;
let pos = 0;
let lf = 0;
let unitEnd!: number;
let pending!: string;
let qHead = 0;
let q: number[] = [];
let bigHead = 0;
const bigQ: string[] = [];
// Stryker disable next-line ArrayDeclaration: overwritten by index via marks[markTop++]; initial contents are never read.
const marks: CursorMark[] = [];
const saved: LexerFrame[] = [];

export const getBigDigits = (): string => bigQ[bigHead];

const cpLen = (at: number): number => (buf.codePointAt(at)! > 0xffff ? 2 : 1);
const prevChar = (end: number): string => {
  const code = buf.charCodeAt(end - 1);
  return code >= 0xdc00 && code <= 0xdfff ? buf.slice(end - 2, end) : buf[end - 1];
};

function chAt(i: number): number {
  if (i < 0 || i >= buf.length) return 0;
  const c = buf.charCodeAt(i);
  if (
    !chunkSize &&
    // Stryker disable next-line ConditionalExpression,EqualityOperator: fast skip; formRep returns empty string for all characters < U+00B4.
    c >= 0x00b4 &&
    formRep(c)
  ) {
    buf = raw.slice(0, i);
    rawAt = i;
    chunkSize = Math.max(64, i);
    ensureBuf(i);
    return buf.charCodeAt(i);
  }
  return c;
}

function ensureBuf(at: number): void {
  while (at >= buf.length && rawAt < raw.length) {
    const end = Math.min(raw.length, rawAt + chunkSize);
    buf += normalizeFormChunk(raw, rawAt, end);
    rawAt = end;
    chunkSize *= 2;
  }
}

function more(idx: number, pad: number): boolean {
  if (!chunkSize) {
    chAt(idx);
    return chunkSize !== 0;
  }
  // Stryker disable next-line EqualityOperator: skipping growth when idx + pad === buf.length still leaves pad - 1 bytes of lookahead.
  if (rawAt >= raw.length || idx + pad < buf.length) return false;
  ensureBuf(idx + pad);
  return true;
}

function skipBufSpaces(at: number): number {
  // Stryker disable next-line ConditionalExpression,EqualityOperator: isSpace(NaN) is false at buf.length.
  while ((ensureBuf(at + 2), at < buf.length && isSpace(buf.charCodeAt(at)))) at++;
  return at;
}

function emit(kind: number, val: number, meta: number): void {
  const m = meta | (lf & LexFlag.GAP ? 0 : TF.ADJ);
  lf &= ~LexFlag.GAP;
  if (k0 < 0) {
    k0 = kind;
    tv[0] = val;
    m0 = m;
  } else if (k1 < 0) {
    k1 = kind;
    tv[1] = val;
    m1 = m;
  } else {
    q.push(kind, val, m);
  }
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
  const unitId = useFuzzy ? matchFuzzySpan(src, start, end) : 0;
  emit(unitId ? T_UNIT : T_OTHER, unitId, hasDot ? TF.DOT : 0);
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
      bigQ.push(slice);
      emit(T_INT, +slice, 0);
    }
  } else if (end - start === 1) {
    emit(46, 0, TF.DOT);
  } else if (dots === 1 || (dots === 2 && tdot && end - 1 > dot1 + 1)) {
    const valEnd = tdot ? end - 1 : end;
    const intOnly = dots === 1 && tdot;
    let val: number;
    if (digits > 15) val = +src.slice(start, valEnd);
    else if (intOnly) val = parseUInt(src, start, dot1);
    else {
      const scale = 10 ** (valEnd - dot1 - 1);
      val = (parseUInt(src, start, dot1) * scale + parseUInt(src, dot1 + 1, valEnd)) / scale;
    }
    emit(intOnly ? T_TDOT_NUM : T_DEC, val, intOnly ? TF.DOT : 0);
    if (dots === 2) emit(46, 0, TF.DOT);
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
  ensureUni();
  return !uniWordCont!.test(prevChar(number));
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
  // Stryker disable next-line ConditionalExpression,EqualityOperator: isSpace(NaN) is false at index -1.
  while (end > 0 && isSpace(buf.charCodeAt(end - 1))) end--;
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
    while (end > 0 && (buf.charCodeAt(end - 1) === 45 || isSpace(buf.charCodeAt(end - 1)))) end--;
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
    while ((ensureBuf(e + 2), isAlpha(chAt(e)))) e++;
    const after = chAt(e);
    if (after === 95 || digit(after)) return false;
    const node = walkTrie(buf, p, e);
    const k = trieKind[node];
    if ((k === T_NUM_WORD || k === T_MULT) && (!(trieFlags[node] & WF_FUZZY_ONLY) || useFuzzy))
      return true;
    if (second || (k !== T_A && k !== T_AN)) return false;
    p = e;
    let sc: number;
    while ((ensureBuf(p + 2), (sc = chAt(p)) === 45 || isSpace(sc))) p++;
  }
}

function fracAfterSpace(i: number): number {
  const p = skipBufSpaces(i + 1);
  if (isUnicodeFraction(chAt(p))) return p;
  let q = p;
  let qc: number;
  while ((ensureBuf(q + 2), (qc = chAt(q)))) {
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
  let slashPos!: number;
  let spaceStart!: number;
  let spaceEnd!: number;

  for (;;) {
    let s = buf;
    let len = s.length;
    while (i < len) {
      const c = s.charCodeAt(i);
      if (digit(c)) {
        i++;
        continue;
      }
      if (isSpace(c)) {
        // Stryker disable next-line ArithmeticOperator,ConditionalExpression,EqualityOperator: fast-skip shortcut equivalent to calling fracAfterSpace(i) directly.
        if (i + 1 < len && s.charCodeAt(i + 1) > 57 && s.charCodeAt(i + 1) < 128) break;
        const p = fracAfterSpace(i);
        if (!p) break;
        flags |= flags & 8 ? 16 : 8;
        spaceStart = i;
        spaceEnd = i = p;
        s = buf;
        len = s.length;
      } else if (c === 46) {
        flags |= 32;
        if (!dots++) dot1 = i;
        i++;
      } else if (c === 44) {
        flags |= flags & 1 ? 16 : 1;
        commaPos = i++;
      } else if (c === 47 || c === 0x2044) {
        flags |= flags & 2 ? 16 : 2;
        slashPos = i++;
      } else if (isUnicodeFraction(c)) {
        flags |= flags & 4 ? 16 : 4;
        i++;
      } else break;
    }
    if (!more(i, 4)) break;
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
          emit(g1 < 3 ? T_DEC : T_INT, g1 < 3 ? num / scale : num, g1 < 3 ? 0 : (g0 + 3) << 4);
          handled = true;
        }
      } else if ((flags & ~8) === 4 && isUnicodeFraction(buf.charCodeAt(i - 1))) {
        const fv = unicodeFracVal(buf.charCodeAt(i - 1));
        if (fv) {
          emit(T_DEC, parseUInt(buf, at, flags & 8 ? spaceStart : i - 1) + fv, 0);
          handled = true;
        }
      } else if (flags === 10 || (flags === 2 && !(lf & LexFlag.QUOTED))) {
        const num = parseUInt(buf, flags & 8 ? spaceEnd : at, slashPos);
        const den = parseUInt(buf, slashPos + 1, i);
        const val = (flags & 8 ? parseUInt(buf, at, spaceStart) : 0) + num / den;
        if (num > 0 && num < den && val >= 1e-6) {
          emit(T_DEC, val, 0);
          handled = true;
        }
      }
      if (handled)
        lf =
          (lf | LexFlag.SEEN_NUM) & ~(flags & 10 ? LexFlag.QUOTED | LexFlag.LABEL : LexFlag.QUOTED);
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
        return buf.length;
      }
      if (flags & 11) lf &= ~LexFlag.LABEL;
      for (const piece of read.match(READ_PIECE)!) {
        const c = piece.charCodeAt(0);
        if (c === 46 || digit(c)) pushNumText(piece);
        else if (isSpace(c)) {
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
  ensureUni();
  let wEnd = from;
  // Stryker disable next-line ConditionalExpression,EqualityOperator: chAt(buf.length) returns 0 < 128 and breaks.
  while (wEnd < buf.length) {
    const c = chAt(wEnd);
    // Stryker disable next-line EqualityOperator: U+0080 is not a Unicode word character, so both branches break.
    if (c < 128 || isUnicodeFraction(c)) break;
    const cl = cpLen(wEnd);
    if (!uniWordCont!.test(buf.slice(wEnd, wEnd + cl))) break;
    wEnd += cl;
  }
  lf = uniLetter!.test(prevChar(wEnd))
    ? lf | LexFlag.QUOTED | LexFlag.LABEL
    : (lf | LexFlag.LABEL) & ~LexFlag.QUOTED;
  if (wEnd - at === 6 && buf.charCodeAt(wEnd - 1) === 0x017f) {
    if (trieVal[walkTrie(buf, at, at + 5)] === U_M && checkUnitPreceding(at)) unitEnd = wEnd;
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
  if (pending && uniWordCont!.test(ch)) pending += ch;
  else {
    closePending();
    emit(uniDash!.test(ch) ? T_UDASH : T_OTHER, 0, 0);
  }
  lf &= ~(LexFlag.QUOTED | (uniNum!.test(ch) ? 0 : LexFlag.LABEL));
  return end;
}

function scanPiece(at: number): number {
  const code = buf.charCodeAt(at);
  if (code < 128) {
    if (digit(code) || code === 46 || code === 47 || (code === 44 && digit(chAt(at + 1))))
      return scanNumberRun(at);

    if (asciiLetter(code)) {
      lf =
        at > 0 && digit(buf.charCodeAt(at - 1))
          ? lf | LexFlag.AFTER_DIGIT
          : lf & ~LexFlag.AFTER_DIGIT;
      let end = at + 1;
      let node = code === 95 ? 0 : trieNext[(code | 32) - 97];
      for (;;) {
        const s = buf;
        const len = s.length;
        const next = trieNext;
        while (end < len) {
          const c = s.charCodeAt(end);
          const lo = (c | 32) - 97;
          if (lo >= 0 && lo < 26) {
            if (node) node = next[node * 26 + lo];
            end++;
          } else if (c === 95) {
            node = 0;
            end++;
          } else break;
        }
        if (!more(end, 2)) break;
      }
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
      if (!pending) {
        const dot = after === 46 && chAt(end + 1) <= 32;
        if (dot || (!digit(after) && after !== 46 && !isUnicodeFraction(after))) {
          emitWord(node, buf, at, end, dot);
          if (dot) lf &= ~LexFlag.QUOTED;
          return end + +dot;
        }
      }
      if ((trieFlags[node] & WF_COMPOUND_UNIT) !== 0 && checkUnitPreceding(at)) {
        unitEnd = end;
      }
      pending += buf.slice(at, end);
      return end;
    }

    closePending();
    if (code === 39 || code === 34) {
      emit(T_UNIT, code === 39 ? U_FT : U_IN, TF.MARK | TF.NEEDS_LABEL);
      lf = (lf | LexFlag.QUOTED) & ~LexFlag.LABEL;
    } else {
      // Stryker disable next-line EqualityOperator: space (32) is handled in fill() before scanPiece().
      emit(code > 32 ? code : T_OTHER, 0, 0);
      lf &= ~(LexFlag.QUOTED | LexFlag.LABEL);
    }
    return at + 1;
  }

  if (isHotMark(code)) return scanOther(at, code);
  if (code === 0x2044 || isUnicodeFraction(code)) return scanNumberRun(at);
  if (chAt(at) !== code) return scanPiece(at);
  if (isUniSpace(code)) {
    closePending();
    lf = (lf | LexFlag.GAP) & ~LexFlag.LABEL;
    return skipBufSpaces(at + 1);
  }

  const cl = cpLen(at);
  const ch = buf.slice(at, at + cl);
  ensureUni();
  return uniWordCont!.test(ch) && !uniNum!.test(ch)
    ? scanUniWord(at, at + cl)
    : scanOther(at, code);
}

function packMark(): CursorMark {
  return [
    pos,
    lf,
    unitEnd,
    pending,
    k0,
    tv[0],
    m0,
    k1,
    tv[1],
    m1,
    prevKind,
    prevMeta,
    bigHead,
    bigQ.length,
    q.length ? q : null,
    qHead,
  ];
}

function unpackMark(m: CursorMark): void {
  let sq: number[] | null;
  let sqh: number;
  [
    pos,
    lf,
    unitEnd,
    pending,
    k0,
    tv[0],
    m0,
    k1,
    tv[1],
    m1,
    prevKind,
    prevMeta,
    bigHead,
    bigQ.length,
    sq,
    sqh,
  ] = m;
  q = sq ?? [];
  qHead = sqh;
}

export function openTokens(input: string, fuzzy = false, start = 0): void {
  ensureTrie();
  const sliced = start ? input.slice(start) : input;
  if (active) {
    saved.push([raw, buf, rawAt, chunkSize, useFuzzy, markTop, packMark()]);
    q = [];
    qHead = 0;
    bigHead = bigQ.length;
  } else {
    active = true;
  }
  raw = buf = sliced;
  rawAt = raw.length;
  pos = chunkSize = 0;
  useFuzzy = fuzzy;
  lf = LexFlag.GAP;
  unitEnd = -1;
  pending = '';
  k0 = k1 = -1;
  prevKind = prevMeta = 0;
}

function fill(peek: boolean): number {
  while ((peek ? k1 : k0) < 0) {
    let p = pos;
    if (!(lf & LexFlag.INVALID)) {
      if (rawAt < raw.length) ensureBuf(p + 3);
      if (p < buf.length && asciiSpace(buf.charCodeAt(p))) {
        closePending();
        lf = (lf | LexFlag.GAP) & ~LexFlag.LABEL;
        p++;
        while (p < buf.length && asciiSpace(buf.charCodeAt(p))) p++;
        pos = p;
        continue;
      }
      if (p < buf.length) {
        pos = scanPiece(p);
        continue;
      }
    }
    closePending();
    // Stryker disable next-line EqualityOperator: T_EOF (0) already has tv[0]=0 and m0=0.
    if (k0 < 0) k0 = tv[0] = m0 = 0;
    // Stryker disable next-line EqualityOperator: T_EOF (0) already has tv[1]=0 and m1=0.
    if (k1 < 0) k1 = tv[1] = m1 = 0;
    break;
  }
  return peek ? k1 : k0;
}

export function curKind(): number {
  return k0 < 0 ? fill(false) : k0;
}

export function peekKind(): number {
  return k1 < 0 ? fill(true) : k1;
}

export function advance(): number {
  prevKind = k0;
  prevMeta = m0;
  if (k0 === T_INT && !(m0 >>> 4)) bigHead++;
  if (k1 >= 0) {
    k0 = k1;
    tv[0] = tv[1];
    m0 = m1;
    if (qHead < q.length) {
      k1 = q[qHead++];
      tv[1] = q[qHead++];
      m1 = q[qHead++];
      if (qHead === q.length) {
        q = [];
        qHead = 0;
      }
    } else {
      k1 = -1;
    }
    return k0;
  }
  k0 = -1;
  return fill(false);
}

export function saveMark(): number {
  const id = markTop++;
  marks[id] = packMark();
  return id;
}

export function restoreMark(id: number): void {
  unpackMark(marks[id]);
  markTop = id;
}

export function dropMark(id: number): void {
  markTop = id;
}

export function closeTokens(): void {
  if (saved.length) {
    const top = saved.length - 1;
    let m: CursorMark;
    [raw, buf, rawAt, chunkSize, useFuzzy, markTop, m] = saved[top];
    saved.length = top;
    marks.length = markTop;
    unpackMark(m);
  } else {
    active = false;
    raw = buf = pending = '';
    rawAt = pos = markTop = qHead = bigHead = bigQ.length = marks.length = 0;
    q = [];
    k0 = k1 = T_EOF;
  }
}

export function tokenize(input: string, fuzzy = false): IntToken[] {
  openTokens(input, fuzzy, 0);
  try {
    const out: IntToken[] = [];
    while (curKind()) {
      out.push({ kind: k0, value: tv[0], meta: m0 });
      advance();
    }
    return lf & LexFlag.INVALID ? [] : out;
  } finally {
    closeTokens();
  }
}
