import { MeasurementType, MeasurementTypeCode, Unit, UnitCode } from './types';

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
export const TYPE_CODES = Object.freeze({
  none: 0,
  height: 1,
  weight: 2,
} as const);

export const CODE_TO_UNIT: readonly [undefined, 'ft', 'in', 'cm', 'm', 'lb', 'kg'] = [
  undefined,
  'ft',
  'in',
  'cm',
  'm',
  'lb',
  'kg',
];

export type ValidUnitCode = Exclude<UnitCode, 0>;
export type ValidTypeCode = Exclude<MeasurementTypeCode, 0>;

export const UNIT_ALIASES: Record<MeasurementType, [Unit, ...string[]][]> = {
  height: [
    ['ft', 'feet', 'foot', "'"],
    ['in', 'inch', 'inches', '"'],
    ['cm', 'cms', 'centimeter', 'centimeters', 'centimetre', 'centimetres'],
    ['m', 'meter', 'meters', 'metre', 'metres'],
  ],
  weight: [
    ['lb', 'lbs', 'pound', 'pounds'],
    ['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms', 'kilogramme', 'kilogrammes'],
  ],
};

export const FUZZY_TYPOS: ReadonlyMap<string, string> = new Map([
  ['kilgrm', 'kg'],
  ['lbss', 'lb'],
  ['ibs', 'lb'],
  ['cenitmeters', 'cm'],
  ['fourty', 'forty'],
  ['ninty', 'ninety'],
]);

const TYPES: Record<Unit, MeasurementType> = {
  ft: 'height',
  in: 'height',
  cm: 'height',
  m: 'height',
  lb: 'weight',
  kg: 'weight',
};
export const UNIT_TYPES: Readonly<Record<Unit, MeasurementType>> = Object.assign(
  Object.create(null) as object,
  TYPES
);

export const LABEL_ALIASES = new Set(['in', 'm']);

export const NEXT_PART: Readonly<Partial<Record<Unit, Unit>>> = Object.assign(
  Object.create(null) as Partial<Record<Unit, Unit>>,
  {
    ft: 'in',
    m: 'cm',
  }
);

export const ftToIn = (value: number): number => value * 12;

export const inToFt = (value: number): number => value / 12;

export const mToCm = (value: number): number => value * 100;

export const cmToM = (value: number): number => value / 100;

export const inToCm = (value: number): number => value * 2.54;

export const cmToIn = (value: number): number => value / 2.54;

export const ftToCm = (value: number): number => value * 12 * 2.54;

export const cmToFt = (value: number): number => value / (12 * 2.54);

export const lbToKg = (value: number): number => value * 0.45359237;

export const kgToLb = (value: number): number => value / 0.45359237;

const finiteOr = (value: number, fallback: number): number =>
  Number.isFinite(value) ? value : fallback;

export const unitConversions: Record<Unit, Partial<Record<Unit, (value: number) => number>>> = {
  ft: { in: ftToIn, cm: ftToCm, m: value => finiteOr(cmToM(ftToCm(value)), value * 0.3048) },
  in: { ft: inToFt, cm: inToCm, m: value => finiteOr(cmToM(inToCm(value)), value * 0.0254) },
  cm: { in: cmToIn, ft: cmToFt, m: cmToM },
  m: {
    cm: mToCm,
    in: value => finiteOr(cmToIn(mToCm(value)), value / 0.0254),
    ft: value => finiteOr(cmToFt(mToCm(value)), value / 0.3048),
  },
  lb: { kg: lbToKg },
  kg: { lb: kgToLb },
};
