import type { MeasurementType, Unit } from '../src';
import { typeOf } from '../src/units';
import { fuzzyWord, WORDS } from '../src/words';

export const matchAnyUnit = (word: string, fuzzy = false): Unit | null =>
  (WORDS.get(word) ?? (fuzzy ? fuzzyWord(word) : undefined))?.unit ?? null;

export function matchUnit(word: string, type: MeasurementType, fuzzy = false): Unit | null {
  const unit = matchAnyUnit(word, fuzzy);
  return unit && typeOf(unit) === type ? unit : null;
}
