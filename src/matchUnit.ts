import { levenshtein } from './levenshtein';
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

export function matchUnit(word: string, type: MeasurementType, fuzzy?: boolean): Unit | null {
  const typo = fuzzy && (FUZZY_TYPOS.get(word) as Unit | undefined);
  if (typo && UNIT_TYPES[typo] === type) return typo;
  let closestUnit: Unit | null = null;
  for (const aliases of UNIT_ALIASES[type]) {
    for (const alias of aliases) {
      if (word === alias) return aliases[0];
      if (
        !closestUnit &&
        fuzzy &&
        !EXACT_ALIASES.has(alias) &&
        alias.length > 3 &&
        word[0] === alias[0] &&
        levenshtein(word, alias) === 1
      )
        closestUnit = aliases[0];
    }
  }
  return closestUnit;
}
