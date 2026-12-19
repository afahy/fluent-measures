export function isOneEdit(a: string, b: string): boolean {
  const aLen = a.length;
  const bLen = b.length;
  if (aLen > bLen) return isOneEdit(b, a);
  const diff = bLen - aLen;
  if (diff > 1) return false;
  let i = 0;
  let j = 0;
  let edited = false;
  while (i < aLen) {
    if (a.charCodeAt(i) === b.charCodeAt(j)) {
      i++;
      j++;
    } else {
      if (edited) return false;
      edited = true;
      if (!diff) i++;
      j++;
    }
  }
  return edited || diff === 1;
}

export function levenshtein(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = a[i - 1] === b[j - 1] ? diagonal : Math.min(above, row[j - 1], diagonal) + 1;
      diagonal = above;
    }
  }
  return row[b.length];
}
