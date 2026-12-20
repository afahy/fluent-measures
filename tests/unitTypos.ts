import type { MeasurementType, Unit } from '../src';

export const UNIT_NAMES: Readonly<Record<MeasurementType, readonly (readonly [Unit, string[]])[]>> =
  {
    height: [
      ['ft', ['ft', 'feet', 'foot']],
      ['in', ['in', 'inch', 'inches']],
      ['cm', ['cm', 'cms', 'centimeter', 'centimeters', 'centimetre', 'centimetres']],
      ['m', ['m', 'meter', 'meters', 'metre', 'metres']],
    ],
    weight: [
      ['lb', ['lb', 'lbs', 'pound', 'pounds']],
      ['kg', ['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms', 'kilogramme', 'kilogrammes']],
    ],
  };

const BRITISH = new Set([
  'centimetre',
  'centimetres',
  'metre',
  'metres',
  'kilogramme',
  'kilogrammes',
]);

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

export function oneEdits(name: string): Set<string> {
  const words = new Set<string>();
  for (let at = 0; at <= name.length; at++) {
    for (const letter of LETTERS) {
      words.add(name.slice(0, at) + letter + name.slice(at));
      if (at < name.length && letter !== name[at]) {
        words.add(name.slice(0, at) + letter + name.slice(at + 1));
      }
    }
    if (at < name.length) words.add(name.slice(0, at) + name.slice(at + 1));
  }
  return words;
}

export const FUZZY_TYPOS: Readonly<
  Record<MeasurementType, Readonly<Partial<Record<string, Unit>>>>
> = {
  height: { cenitmeters: 'cm' },
  weight: { kilgrm: 'kg', lbss: 'lb', ibs: 'lb' },
};

export const NUMBER_TYPOS: Readonly<Record<string, { word: string; value: number }>> = {
  fourty: { word: 'forty', value: 40 },
  ninty: { word: 'ninety', value: 90 },
};

export const NUMBER_WORD_NAMES = new Set(
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand'.split(
    ' '
  )
);

const SPELLINGS = new Map<MeasurementType, Map<string, Unit>>();

export function oneEditSpellings(type: MeasurementType): Map<string, Unit> {
  const cached = SPELLINGS.get(type);
  if (cached) return cached;
  const exact = new Set(UNIT_NAMES[type].flatMap(([, names]) => names));
  const spellings = new Map<string, Unit>();
  for (const [unit, names] of UNIT_NAMES[type]) {
    for (const name of names) {
      if (name.length < 4 || BRITISH.has(name)) continue;
      for (const word of oneEdits(name)) {
        if (word[0] === name[0] && !exact.has(word) && !spellings.has(word)) {
          spellings.set(word, unit);
        }
      }
    }
  }
  SPELLINGS.set(type, spellings);
  return spellings;
}

export function expectedUnit(word: string, type: MeasurementType, fuzzy: boolean): Unit | null {
  const exact = UNIT_NAMES[type].find(([, names]) => names.includes(word));
  if (exact) return exact[0];
  if (!fuzzy) return null;
  return FUZZY_TYPOS[type][word] ?? oneEditSpellings(type).get(word) ?? null;
}
