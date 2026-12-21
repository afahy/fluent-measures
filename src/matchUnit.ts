import { isOneEdit } from './levenshtein';
import { FUZZY_TYPOS, UNIT_ALIASES, UNIT_TYPES } from './units';
import { MeasurementType, Unit } from './types';

type FuzzyCandidate = readonly [alias: string, unit: Unit];

let exactUnits: Map<string, Unit> | undefined;
let fuzzyExactUnits: Map<string, Unit> | undefined;
let fuzzyCandidates: Map<number, FuzzyCandidate[]> | undefined;

function getExactUnits(): Map<string, Unit> {
  if (!exactUnits) {
    const exact = new Map<string, Unit>([
      ['′', 'ft'],
      ['″', 'in'],
    ]);
    for (const aliases of Object.values(UNIT_ALIASES).flat()) {
      for (const alias of aliases) exact.set(alias, aliases[0]);
    }
    exactUnits = exact;
  }
  return exactUnits;
}

function initFuzzyUnits(): void {
  const exactAliases = new Set([
    'centimetre',
    'centimetres',
    'metre',
    'metres',
    'kilogramme',
    'kilogrammes',
  ]);
  const exact = getExactUnits();
  const fuzzy = new Map<number, FuzzyCandidate[]>();
  for (const [alias, unit] of exact) {
    if (!exactAliases.has(alias) && alias.length > 3) {
      const key = alias.charCodeAt(0);
      const bucket = fuzzy.get(key);
      if (bucket) bucket.push([alias, unit]);
      else fuzzy.set(key, [[alias, unit]]);
    }
  }
  const fuzzyExact = new Map(exact);
  for (const [typo, unit] of FUZZY_TYPOS) {
    if ((UNIT_TYPES as Partial<typeof UNIT_TYPES>)[unit as Unit])
      fuzzyExact.set(typo, unit as Unit);
  }
  fuzzyCandidates = fuzzy;
  fuzzyExactUnits = fuzzyExact;
}

export function matchAnyUnit(word: string, fuzzy?: boolean): Unit | null {
  if (!fuzzy) return getExactUnits().get(word) ?? null;
  if (!fuzzyExactUnits) initFuzzyUnits();
  const direct = fuzzyExactUnits!.get(word);
  if (direct) return direct;
  const candidates = fuzzyCandidates!.get(word.charCodeAt(0));
  if (candidates) {
    for (const [alias, unit] of candidates) {
      if (isOneEdit(word, alias)) return unit;
    }
  }
  return null;
}

export function matchUnit(word: string, type: MeasurementType, fuzzy?: boolean): Unit | null {
  if (word === '′' || word === '″') return null;
  const unit = matchAnyUnit(word, fuzzy);
  return UNIT_TYPES[unit as Unit] === type ? unit : null;
}
