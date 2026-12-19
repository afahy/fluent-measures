import { isOneEdit } from './levenshtein';
import { FUZZY_TYPOS, UNIT_ALIASES, UNIT_TYPES } from './units';
import { MeasurementType, Unit } from './types';

const EXACT_ALIASES = new Set([
  'centimetre',
  'centimetres',
  'metre',
  'metres',
  'kilogramme',
  'kilogrammes',
]);

type FuzzyCandidate = readonly [alias: string, unit: Unit];

interface UnitLookup {
  exact: Map<string, Unit>;
  fuzzyExact: Map<string, Unit>;
  fuzzy: Map<number, FuzzyCandidate[]>;
}

function buildLookup(
  groups: [Unit, ...string[]][],
  type?: MeasurementType,
  extra?: readonly [string, Unit][]
): UnitLookup {
  const exact = new Map<string, Unit>(extra);
  const fuzzy = new Map<number, FuzzyCandidate[]>();
  for (const aliases of groups) {
    const unit = aliases[0];
    for (const alias of aliases) {
      exact.set(alias, unit);
      if (!EXACT_ALIASES.has(alias) && alias.length > 3) {
        const key = alias.charCodeAt(0);
        fuzzy.set(key, ([] as FuzzyCandidate[]).concat(fuzzy.get(key) ?? [], [[alias, unit]]));
      }
    }
  }
  const fuzzyExact = new Map(exact);
  for (const [typo, unit] of FUZZY_TYPOS) {
    const typoType = UNIT_TYPES[unit as Unit];
    if (type ? typoType === type : typoType) fuzzyExact.set(typo, unit as Unit);
  }
  return { exact, fuzzyExact, fuzzy };
}

const BY_TYPE: Partial<Record<MeasurementType, UnitLookup>> = {};
const allGroups: [Unit, ...string[]][] = [];

for (const [type, groups] of Object.entries(UNIT_ALIASES) as [
  MeasurementType,
  [Unit, ...string[]][],
][]) {
  BY_TYPE[type] = buildLookup(groups, type);
  allGroups.push(...groups);
}

const ANY_UNIT = buildLookup(allGroups, undefined, [
  ['′', 'ft'],
  ['″', 'in'],
]);

function lookupUnit(table: UnitLookup, word: string, fuzzy?: boolean): Unit | null {
  const direct = (fuzzy ? table.fuzzyExact : table.exact).get(word);
  if (direct) return direct;
  if (!fuzzy) return null;
  const candidates = table.fuzzy.get(word.charCodeAt(0));
  if (candidates) {
    for (const [alias, unit] of candidates) {
      if (isOneEdit(word, alias)) return unit;
    }
  }
  return null;
}

export function matchUnit(word: string, type: MeasurementType, fuzzy?: boolean): Unit | null {
  return lookupUnit(BY_TYPE[type]!, word, fuzzy);
}

export function matchAnyUnit(word: string, fuzzy?: boolean): Unit | null {
  return lookupUnit(ANY_UNIT, word, fuzzy);
}
