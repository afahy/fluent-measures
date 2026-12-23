import type { MeasurementType, Unit } from './types';

/** Numeric unit codes stored in `MeasurementColumns.units`. */
export const UNIT_CODES = Object.freeze({
  none: 0,
  ft: 1,
  in: 2,
  cm: 3,
  m: 4,
  lb: 5,
  kg: 6,
} as const);

/** Numeric measurement type codes stored in `MeasurementColumns.types`. */
export const TYPE_CODES = Object.freeze({ none: 0, height: 1, weight: 2 } as const);

type Names = [Unit, ...string[]];
const ALL_NAMES =
  'ft feet foot \' ′|in inch inches " ″|cm cms centimeter centimeters centimetre centimetres ~cenitmeters|m meter meters metre metres|lb lbs pound pounds ~lbss ~ibs|kg kgs kilo kilos kilogram kilograms kilogramme kilogrammes ~kilgrm';
const namesOf = (start: number, end: number): Names[] =>
  ALL_NAMES.split('|')
    .slice(start, end)
    .map(list => list.split(' ').filter(name => !/[′″~]/.test(name)) as Names);

export const UNIT_ALIASES: Record<MeasurementType, Names[]> = {
  get height(): Names[] {
    return namesOf(0, 4);
  },
  get weight(): Names[] {
    return namesOf(4, 6);
  },
};

export const NAMES = Object.create(null) as Partial<Record<string, Unit>>;
for (const list of ALL_NAMES.split('|')) {
  const names = list.split(' ');
  for (const name of names) NAMES[name] = names[0] as Unit;
}
export const FUZZY_NAMES = Object.keys(NAMES).filter(
  name => name.length > 3 && !/tre|mme|~/.test(name)
);

export const FACTOR: Record<Unit, number> = { in: 1, ft: 12, kg: 1, cm: 1, m: 100, lb: 0.45359237 };
const inch = (unit: Unit): number => (unit === 'ft' || unit === 'in' ? 2.54 : 1);

export const oneEdit = (a: string, b: string, aTail = a.slice(1), bTail = b.slice(1)): boolean =>
  a && b && a[0] === b[0] ? oneEdit(aTail, bTail) : aTail === bTail || a === bTail || aTail === b;

export const convert = (v: number, from: Unit, to: Unit): number => {
  if (from === to) return v;
  let x = inch(from),
    y = inch(to);
  if (x === y) x = y = 1;
  const scale = FACTOR[from],
    p = scale * x,
    q = FACTOR[to] * y,
    result = (v * scale * x) / q;
  if (result < Infinity) return result;
  // Stryker disable next-line EqualityOperator: both formulas give v when p equals q
  return p > q ? v / (q / p) : v * (p / q);
};

export const typeOf = (unit: Unit): MeasurementType =>
  unit === 'kg' || unit === 'lb' ? 'weight' : 'height';
