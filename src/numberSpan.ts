import {
  getBigDigits,
  T_A,
  T_AN,
  T_AND,
  T_HALF,
  T_INT,
  T_MULT,
  T_NUM_WORD,
  T_POINT,
  tokBase,
  tokKind,
  tokMeta,
  tokVal,
} from './tokenize';

export let spanInvalidAt = 0;

function fail(at: number): null {
  spanInvalidAt = at;
  return null;
}

export function readNumberSpan(start: number, end: number): number | null {
  const base = tokBase;
  let bodyStart = start;
  const k0 = tokKind[base + start];
  if (k0 === T_A || k0 === T_AN) {
    let next = start + 1;
    // Stryker disable next-line ConditionalExpression,EqualityOperator: next >= end below rejects any out-of-range result.
    while (next < end && tokKind[base + next] === 45) next++;
    if (next >= end || (tokKind[base + next] !== T_NUM_WORD && tokKind[base + next] !== T_MULT))
      return fail(start);
    bodyStart = next;
  }

  if (tokKind[base + bodyStart] === T_AND) return fail(bodyStart);

  let halfIdx = 0;
  for (let i = bodyStart + 1; i < end; i++) {
    if (tokKind[base + i] === T_HALF) {
      halfIdx = i;
      break;
    }
  }

  let trimEnd = end;
  if (halfIdx) {
    let beforeHalfA = halfIdx - 1;
    while (tokKind[base + beforeHalfA] === 45) beforeHalfA--;
    if (tokKind[base + beforeHalfA] !== T_A) return fail(bodyStart);
    let beforeHalfAnd = beforeHalfA - 1;
    while (tokKind[base + beforeHalfAnd] === 45) beforeHalfAnd--;
    if (tokKind[base + beforeHalfAnd] !== T_AND) return fail(bodyStart);
    trimEnd = beforeHalfAnd;
  }

  let pointIdx = -1;
  let andAt = 0;
  let wordCount = 0;
  let prevWordNum = 0;
  let prevMult = 0;
  let hasHundred = false;
  let hasThousand = false;
  let total = 0;
  let current = 0;

  for (let i = bodyStart; i < trimEnd; i++) {
    const slot = base + i;
    const k = tokKind[slot];
    if (k === 45) continue;
    if (k === T_AND) {
      if (andAt) return fail(andAt);
      andAt = i;
      continue;
    }
    andAt = 0;
    if (k === T_POINT) {
      pointIdx = i;
      break;
    }
    const val = tokVal[slot];
    if (k <= T_NUM_WORD) {
      const wordNum = k === T_NUM_WORD ? val : 0;
      if (wordCount > 0) {
        if (wordCount === 1 && prevWordNum > 0 && prevWordNum < 10 && wordNum >= 20) {
          current *= 100;
          hasHundred = true;
        } else if (
          prevMult
            ? val >= prevMult
            : !(prevWordNum >= 10 && prevWordNum % 10 === 0 && val > 0 && val < 10)
        )
          return fail(i);
      }
      current += val;
      prevWordNum = wordNum;
      prevMult = 0;
      wordCount++;
    } else if (k === T_MULT) {
      if (val === 100) {
        if (hasHundred) return fail(i);
        hasHundred = true;
        current = (current || 1) * 100;
      } else {
        if (hasThousand) return fail(i);
        hasThousand = true;
        hasHundred = false;
        total += (current || 1) * 1000;
        current = 0;
      }
      prevMult = val;
      wordCount++;
    } else return fail(i);
  }

  if (andAt) return fail(andAt);

  let wholeVal = wordCount ? total + current : 0;
  if (pointIdx >= 0) {
    if (!Number.isInteger(wholeVal)) return fail(pointIdx);
    let digits = '';
    for (let i = pointIdx + 1; i < trimEnd; i++) {
      const slot = base + i;
      const k = tokKind[slot];
      if (k === 45) continue;
      if (k === T_INT) {
        const dCount = tokMeta[slot] >>> 4;
        digits += dCount ? String(tokVal[slot]).padStart(dCount, '0') : getBigDigits(slot);
      } else if (k === T_NUM_WORD && tokVal[slot] < 10) {
        digits += String(tokVal[slot]);
      } else return fail(i);
    }
    if (!digits) return fail(trimEnd);
    wholeVal += Number(`0.${digits}`);
  }

  if (!halfIdx) return wholeVal;
  if (!Number.isInteger(wholeVal)) return fail(bodyStart);

  let value = wholeVal + 0.5;
  let previous = wholeVal;
  for (let i = halfIdx + 1; i < end; i++) {
    const k = tokKind[base + i];
    if (k === 45) continue;
    if (k !== T_MULT || tokVal[base + i] <= previous) return fail(i);
    previous = tokVal[base + i];
    value *= previous;
  }
  return value;
}
