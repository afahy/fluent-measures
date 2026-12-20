import {
  type IntToken,
  T_A,
  T_AM,
  T_AN,
  T_AND,
  T_DEC,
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
  TF_ADJ,
  TF_DOT,
  TF_MARK,
  TF_NEEDS_LABEL,
  tokenize,
  UNITS,
} from '../src/tokenize';

const WORD_KINDS: Record<number, string> = {
  [T_AND]: 'and',
  [T_A]: 'a',
  [T_AN]: 'an',
  [T_HALF]: 'half',
  [T_POINT]: 'point',
  [T_I]: 'i',
  [T_AM]: 'am',
  [T_WEIGH]: 'weigh',
  [T_MY]: 'my',
  [T_HEIGHT]: 'height',
  [T_WEIGHT]: 'weight',
  [T_IS]: 'is',
  [T_QUAL]: 'qual',
  [T_TALL]: 'tall',
  [T_IM]: "i'm",
  [T_UMINUS]: '−',
  [T_UDASH]: 'udash',
};

export function formatToken({ kind, value, meta }: IntToken, includeAdj = false): string {
  const prefix = includeAdj && meta & TF_ADJ ? '^' : '';
  if (kind === T_INT) return `${prefix}int:${value}:${meta >>> 4}`;
  if (kind === T_DEC) return `${prefix}dec:${value}`;
  if (kind === T_TDOT_NUM) return `${prefix}tdot:${value}`;
  if (kind === T_NUM_WORD) return `${prefix}word:${value}`;
  if (kind === T_MULT) return `${prefix}mult:${value}`;
  if (kind === T_UNIT) {
    const u = UNITS[value] ?? '?';
    if (meta & TF_MARK) return `${prefix}mark:${u}`;
    if (meta & TF_DOT) return `${prefix}unit.${u}`;
    return `${prefix}unit:${u}${meta & TF_NEEDS_LABEL ? '!' : ''}`;
  }
  if (kind === T_OTHER) return `${prefix}${meta & TF_DOT ? 'other.' : 'other'}`;
  if (kind > 32) return `${prefix}${String.fromCharCode(kind)}`;
  const word = WORD_KINDS[kind] ?? `?${kind}`;
  return `${prefix}${word}${meta & TF_DOT ? '.' : ''}`;
}

export function tokenTags(input: string, fuzzy = false, includeAdj = false): string[] {
  return tokenize(input, fuzzy).map(token => formatToken(token, includeAdj));
}
