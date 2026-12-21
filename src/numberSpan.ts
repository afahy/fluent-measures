import {
  advance,
  dropMark,
  getBigDigits,
  k0,
  m0,
  m1,
  markTop,
  peekKind,
  restoreMark,
  saveMark,
  T_A,
  T_AN,
  T_AND,
  T_HALF,
  T_INT,
  T_MULT,
  T_NUM_WORD,
  T_POINT,
  T_TDOT_NUM,
  TF_ADJ,
  tv,
} from './tokenize';

const isNumericKind = (k: number): boolean => k > 0 && k <= T_POINT;
const isDigitKind = (k: number): boolean => k <= T_TDOT_NUM;

let spanFirstAndMark = -1;
export let spanFirstAndVal = 0;

export function consumeFirstAndMark(): number {
  const mark = spanFirstAndMark;
  spanFirstAndMark = -1;
  return mark;
}

function abort(base: number): null {
  dropMark(base);
  return null;
}

function step(): number {
  const prev = k0;
  advance();
  if (k0 === 45 && (m0 & TF_ADJ) !== 0) {
    const nk = peekKind();
    if (
      (m1 & TF_ADJ) !== 0 &&
      (((isNumericKind(nk) || nk === 46) && !isDigitKind(prev)) ||
        (nk > T_TDOT_NUM && nk <= T_POINT))
    ) {
      advance();
    }
  }
  return k0;
}

function matchAHalf(): boolean {
  if (k0 !== T_A) return false;
  const aMark = saveMark();
  if (step() === T_HALF) {
    step();
    return true;
  }
  restoreMark(aMark);
  return false;
}

export function readNumberSpan(trackFirstAnd: boolean): number | null {
  const base = markTop;
  if (k0 === T_AND || k0 === T_HALF) return null;
  if (k0 === T_A || k0 === T_AN) {
    const nk = step();
    if (nk !== T_NUM_WORD && nk !== T_MULT) return null;
  }

  let firstAndMark = -1;
  let firstAndVal = 0;
  let pendingAndMark = -1;
  let wordCount = 0;
  let prevWordNum = 0;
  let prevMult = 0;
  let hasHundred = false;
  let hasThousand = false;
  let total = 0;
  let current = 0;
  let mode = 0;

  while (isNumericKind(k0)) {
    const k = k0;
    if (k === T_AND) {
      if (pendingAndMark >= 0) break;
      const valSoFar = total + current;
      if (trackFirstAnd && firstAndMark < 0) {
        firstAndMark = saveMark();
        firstAndVal = valSoFar;
      }
      pendingAndMark = saveMark();
      step();
      if (matchAHalf()) {
        dropMark(pendingAndMark);
        pendingAndMark = -1;
        mode = 2;
        break;
      }
      continue;
    }
    if (k === T_POINT) {
      if (!Number.isInteger(total + current)) break;
      mode = 1;
    } else if (k <= T_NUM_WORD) {
      const val = tv[0];
      const wordNum = k === T_NUM_WORD ? val : 0;
      if (wordCount > 0) {
        if (wordCount === 1 && prevWordNum > 0 && prevWordNum < 10 && wordNum >= 20) {
          current *= 100;
          hasHundred = true;
        } else if (
          prevMult
            ? val >= prevMult
            : !(prevWordNum >= 10 && prevWordNum % 10 === 0 && val > 0 && val < 10)
        ) {
          break;
        }
      }
      current += val;
      prevWordNum = wordNum;
      prevMult = 0;
    } else if (k === T_MULT) {
      const val = tv[0];
      if (val === 100 ? hasHundred : hasThousand) break;
      if (val === 100) {
        hasHundred = true;
        current = (current || 1) * 100;
      } else {
        hasThousand = true;
        hasHundred = false;
        total += (current || 1) * 1000;
        current = 0;
      }
      prevMult = val;
    } else {
      break;
    }
    if (pendingAndMark >= 0) {
      dropMark(pendingAndMark);
      pendingAndMark = -1;
    }
    wordCount++;
    step();
    if (mode) break;
  }

  if (pendingAndMark >= 0) {
    restoreMark(pendingAndMark);
    dropMark(base);
    return total + current;
  }

  let wholeVal = total + current;

  if (mode === 1) {
    let digits = '';
    while (isNumericKind(k0)) {
      const pk = k0;
      if (pk === T_INT || (pk === T_NUM_WORD && tv[0] < 10)) {
        const dCount = pk === T_INT ? m0 >>> 4 : 1;
        digits += dCount ? String(tv[0]).padStart(dCount, '0') : getBigDigits();
        step();
      } else {
        if (pk === T_AND) {
          const andMark = saveMark();
          step();
          if (matchAHalf()) {
            if (trackFirstAnd && firstAndMark < 0) firstAndMark = andMark;
            else dropMark(andMark);
            mode = 2;
            break;
          }
          restoreMark(andMark);
        }
        break;
      }
    }
    if (!digits) return abort(base);
    wholeVal += Number(`0.${digits}`);
  }

  if (mode === 2) {
    if (!Number.isInteger(wholeVal)) return abort(base);
    let previous = wholeVal;
    wholeVal += 0.5;
    while (isNumericKind(k0)) {
      if (k0 !== T_MULT || tv[0] <= previous) break;
      previous = tv[0];
      wholeVal *= previous;
      step();
    }
  }

  spanFirstAndMark = firstAndMark;
  spanFirstAndVal = firstAndVal;
  return wholeVal;
}
