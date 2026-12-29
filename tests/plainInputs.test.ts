import fc from 'fast-check';
import { env } from 'node:process';
import { describe, expect, it, vi } from 'vitest';
import {
  parseMeasurement,
  type MeasurementType,
  type ParsedValue,
  type ParseOptions,
  type Unit,
} from '../src';
import { GATE } from '../src/patterns';
import { START, STRICT_START } from '../src/tokenize';
import { ALL_NAMES } from '../src/units';
import { countWork } from './parserWork';
import { parseWithin } from './timing';

const PARITY_RUNS = {
  numRuns: env.STRYKER_MUTATOR_WORKER === undefined ? 500 : 40,
  seed: 20261219,
};

const NO_SCAN_FORMS = [
  '.',
  '-5 ft',
  '5′11″',
  '5’11”',
  '72,5 kg',
  '1000000000000000 kg',
  '0000000000000001 kg',
  '0.000000000000001 kg',
  '180 a',
  '180 A',
  '180 z',
  '180 Z',
  '1 g',
  '5 st',
  '5 oz',
  '175 centimeters' + 'x',
  '5 fts',
  '5 ins',
  '180 lbx',
  '5 inc',
  '180 ponds',
  '5 stone',
];

function stripRaw(result: ParsedValue | null): Omit<ParsedValue, 'raw'> | null {
  if (!result) return null;
  const { raw: _raw, ...rest } = result;
  return rest;
}

describe('plain inputs', () => {
  it.each(['', ' ', '   ', '\t\n\v\f\r '])('returns null for empty or ASCII whitespace %j', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each([
    ['180 lbs', 180, 'lb', 'weight'],
    ['180lbs', 180, 'lb', 'weight'],
    ['180 lb', 180, 'lb', 'weight'],
    ['180 LB', 180, 'lb', 'weight'],
    ['180 LBS', 180, 'lb', 'weight'],
    ['180 pound', 180, 'lb', 'weight'],
    ['180 pounds', 180, 'lb', 'weight'],
    ['180 POUNDS', 180, 'lb', 'weight'],
    ['185#', 185, 'lb', 'weight'],
    ['185# ', 185, 'lb', 'weight'],
    ['175 cm', 175, 'cm', 'height'],
    ['175 CM', 175, 'cm', 'height'],
    ['175 cms', 175, 'cm', 'height'],
    ['175 CMS', 175, 'cm', 'height'],
    ['175 centimeter', 175, 'cm', 'height'],
    ['175 centimeters', 175, 'cm', 'height'],
    ['175 centimetre', 175, 'cm', 'height'],
    ['175 centimetres', 175, 'cm', 'height'],
    ['72.5 kg', 72.5, 'kg', 'weight'],
    ['72.25 KG', 72.25, 'kg', 'weight'],
    ['70 kgs', 70, 'kg', 'weight'],
    ['70 KGS', 70, 'kg', 'weight'],
    ['70 kilo', 70, 'kg', 'weight'],
    ['70 kilos', 70, 'kg', 'weight'],
    ['70 kilogram', 70, 'kg', 'weight'],
    ['70 kilograms', 70, 'kg', 'weight'],
    ['70 kilogramme', 70, 'kg', 'weight'],
    ['70 kilogrammes', 70, 'kg', 'weight'],
    ['1.80 m', 1.8, 'm', 'height'],
    ['2 M', 2, 'm', 'height'],
    ['1 meter', 1, 'm', 'height'],
    ['2 meters', 2, 'm', 'height'],
    ['1 metre', 1, 'm', 'height'],
    ['2 metres', 2, 'm', 'height'],
    ['.5 m', 0.5, 'm', 'height'],
    ['.125 m', 0.125, 'm', 'height'],
    ["6'", 6, 'ft', 'height'],
    ["6' ", 6, 'ft', 'height'],
    ["6 '", 6, 'ft', 'height'],
    ['6 ft', 6, 'ft', 'height'],
    ['6 FT', 6, 'ft', 'height'],
    ['6 foot', 6, 'ft', 'height'],
    ['6 feet', 6, 'ft', 'height'],
    ['72"', 72, 'in', 'height'],
    ['72 "', 72, 'in', 'height'],
    ["72''", 72, 'in', 'height'],
    ["72'' ", 72, 'in', 'height'],
    ['72 in', 72, 'in', 'height'],
    ['72 IN', 72, 'in', 'height'],
    ['72 inch', 72, 'in', 'height'],
    ['72 inches', 72, 'in', 'height'],
    ['\t\n\v\f\r 90\t\n\v\f\r kg\t\n\v\f\r ', 90, 'kg', 'weight'],
    ['999999999999999 kg', 999999999999999, 'kg', 'weight'],
    ['000000000000001 kg', 1, 'kg', 'weight'],
    ['.123456789012345 kg', 0.123456789012345, 'kg', 'weight'],
    ['5.00000000000001 m', 5.00000000000001, 'm', 'height'],
  ] as const)('parses scalar %j', (raw, value, unit, type) => {
    expect(parseMeasurement(raw)).toEqual({
      value,
      unit,
      type,
      raw,
      matches: [{ value, unit }],
    });
  });

  it.each([
    ['5\'11"', 5, 'ft', 11, 'in', 71],
    ['5\' 11"', 5, 'ft', 11, 'in', 71],
    ["5' 11 in", 5, 'ft', 11, 'in', 71],
    ['5 ft 11"', 5, 'ft', 11, 'in', 71],
    ["5'11''", 5, 'ft', 11, 'in', 71],
    ["5'11'' ", 5, 'ft', 11, 'in', 71],
    ['5\'0"', 5, 'ft', 0, 'in', 60],
    ["5'0''", 5, 'ft', 0, 'in', 60],
    ["5'.5", 5, 'ft', 0.5, 'in', 60.5],
    ["5' .5", 5, 'ft', 0.5, 'in', 60.5],
    ['0\'11"', 0, 'ft', 11, 'in', 11],
    ['5 ft 11 in', 5, 'ft', 11, 'in', 71],
    ['5 ft 11 in ', 5, 'ft', 11, 'in', 71],
    ['5 ft 11', 5, 'ft', 11, 'in', 71],
    ['5ft11', 5, 'ft', 11, 'in', 71],
    ['5foot11', 5, 'ft', 11, 'in', 71],
    ['5ft11in', 5, 'ft', 11, 'in', 71],
    ['5ft11in ', 5, 'ft', 11, 'in', 71],
    ['5ft0in', 5, 'ft', 0, 'in', 60],
    ['5 ft .5', 5, 'ft', 0.5, 'in', 60.5],
    ['5.0ft11', 5, 'ft', 11, 'in', 71],
    ['5 feet 11 inches', 5, 'ft', 11, 'in', 71],
    ['5 ft 11.5 in', 5, 'ft', 11.5, 'in', 71.5],
    ['5 ft 11.0000000000001 in', 5, 'ft', 11.0000000000001, 'in', 71.0000000000001],
    ['1 m 80 cm', 1, 'm', 80, 'cm', 180],
    ['1 m 80', 1, 'm', 80, 'cm', 180],
    ['1m80', 1, 'm', 80, 'cm', 180],
    ['1meter80', 1, 'm', 80, 'cm', 180],
    ['1metre80', 1, 'm', 80, 'cm', 180],
    ['1m80cm', 1, 'm', 80, 'cm', 180],
    ['1 m 0 cm', 1, 'm', 0, 'cm', 100],
    ['1 m .80', 1, 'm', 0.8, 'cm', 100.8],
    ['0 m 80', 0, 'm', 80, 'cm', 80],
    ['1.0m80', 1, 'm', 80, 'cm', 180],
    ['1 m 99.5', 1, 'm', 99.5, 'cm', 199.5],
    ['1 meter 80 centimeters', 1, 'm', 80, 'cm', 180],
  ] as const)('parses compound %j', (raw, v1, u1, v2, u2, value) => {
    expect(parseMeasurement(raw)).toEqual({
      value,
      unit: u2,
      type: 'height',
      raw,
      matches: [
        { value: v1, unit: u1 },
        { value: v2, unit: u2 },
      ],
    });
  });

  it.each([
    ['72', undefined, 'in', undefined, 72, 'in', 'height', [{ value: 72, unit: 'in' }]],
    ['72', 'height', 'in', 'cm', 182.88, 'cm', 'height', [{ value: 72, unit: 'in' }]],
    [' 80 ', 'weight', 'kg', 'kg', 80, 'kg', 'weight', [{ value: 80, unit: 'kg' }]],
    [
      '180 lbs',
      'weight',
      undefined,
      'kg',
      81.6466266,
      'kg',
      'weight',
      [{ value: 180, unit: 'lb' }],
    ],
    [
      '5\'11"',
      'height',
      undefined,
      'cm',
      180.34,
      'cm',
      'height',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
    [
      '5 ft 11',
      'height',
      'in',
      undefined,
      71,
      'in',
      'height',
      [
        { value: 5, unit: 'ft' },
        { value: 11, unit: 'in' },
      ],
    ],
  ] as const)(
    'handles options for %j',
    (raw, onlyType, defaultUnit, normalizedUnit, value, unit, type, matches) => {
      const actual = parseMeasurement(raw, { type: onlyType, defaultUnit, normalizedUnit });
      expect(actual).toMatchObject({ unit, type, raw, matches });
      expect(actual?.value).toBeCloseTo(value, 10);
    }
  );

  it.each([
    ['72', undefined, undefined, undefined],
    ['0', undefined, 'kg', undefined],
    ['0 lbs', undefined, undefined, undefined],
    ['180 lbs', 'height', undefined, undefined],
    ['175 cm', 'weight', undefined, undefined],
    ['5\'11"', 'weight', undefined, undefined],
    ['5 ft 11', 'weight', undefined, undefined],
    ['5.5 ft 6 in', undefined, undefined, undefined],
    ['5 ft 12', undefined, undefined, undefined],
    ['5 ft 12 in', undefined, undefined, undefined],
    ['5 ft 0', undefined, undefined, undefined],
    ['5 ft 000', undefined, undefined, undefined],
    ['5ft0', undefined, undefined, undefined],
    ['1 m 100', undefined, undefined, undefined],
    ['1 m 100 cm', undefined, undefined, undefined],
    ['1 m 0', undefined, undefined, undefined],
    ['0 ft 0 in', undefined, undefined, undefined],
    ['0 m 0 cm', undefined, undefined, undefined],
  ] as readonly (readonly [
    string,
    MeasurementType | undefined,
    Unit | undefined,
    Unit | undefined,
  ])[])(
    'returns null deterministically for %j (%s, %s, %s)',
    (raw, onlyType, defaultUnit, normalizedUnit) => {
      expect(parseMeasurement(raw, { type: onlyType, defaultUnit, normalizedUnit })).toBeNull();
    }
  );

  it.each([
    'five feet',
    'kg 70',
    'about 180 cm',
    '-5 ft',
    '(180 cm)',
    '5-11',
    '5\'-11"',
    '1,000 lbs',
    '72,5 kg',
    '1/2 ft',
    '5½ ft',
    '5′11″',
    '5’11”',
    '.',
    '. kg',
    '5.',
    '5. kg',
    '5..5 kg',
    '1.2.3 kg',
    '1000000000000000 kg',
    '0000000000000001 kg',
    '0.000000000000001 kg',
    '5 ft 11.00000000000001 in',
    '/5 lbs',
    ':5 lbs',
    '5/ lbs',
    '5: lbs',
    '\x08180 lbs',
    '\x0e180 lbs',
    '\x1f180 lbs',
    '!180 lbs',
    '\u00a0180 lbs',
    '180\x08lbs',
    '180\x0elbs',
    '180 lbs\x08',
    '180 lbs\x0e',
    '180 lbs\u00a0',
    '180 a',
    '180 A',
    '180 z',
    '180 Z',
    '180 lb@',
    '180 lb[',
    '180 lb`',
    '180 lb{',
    '180 lb_',
    '60 k\u0167',
    '5 f\u6674',
    '5 \u01fa',
    '5 \u212ags3',
    '5 c\u025b',
    '180 d\u6862',
    '180 l\u6c42',
    '5 ft 11 a\u696e',
    '5 l\u0442',
    '180,\u6c42',
    '1m80!\u426d',
    '5$\u6674',
    '5 ft 11 $\u696e',
    '175 centimeters' + 'x',
    '180 ' + 'x'.repeat(20),
    '180 ' + 'x'.repeat(990),
    '5 @ft',
    '5 [ft',
    '5 `ft',
    '5 {ft',
    '1 g',
    '5 st',
    '5 oz',
    '5 fts',
    '5 ins',
    '180 lbx',
    '5 inc',
    '180 ponds',
    '5 stone',
    "72 ''",
    "72'''",
    "72''’",
    "72'’",
    '185 #',
    '185##',
    '72""',
    "5''11",
    '180 lbs.',
    '180 lbs 2',
    '180 lbs2',
    '1m.80',
    '1 m.80',
    '5ft.5',
    '5 ft.5',
    '5ft.11in.',
    '5ft11in2',
    '5ft11in\x08',
    '5ft11in\x0e',
    '1 m 80 kg',
    '5 ft 11 lbs',
    "5ft11'",
    '5 ft 11 in extra',
    '5 ft 11 in.',
    '5 ft 11 in\u00a0',
    '5\'11", 180 lbs',
    '5\'11" tall',
    "5 ft 11 ''",
    "5 ft 11'''",
    '5 ft 11 inc',
    '5 ft abc',
    '5 ft in',
    '5\'"',
    '1 m cm',
    '5 ft 11.',
  ])('gives %j the same result as the general parser', raw => {
    const [result, work] = countWork(() => parseMeasurement(raw));
    const [general, generalWork] = countWork(() => parseMeasurement(`\u00a0${raw}`));
    expect(stripRaw(result)).toEqual(stripRaw(general));
    expect(work.scans).toBe(NO_SCAN_FORMS.includes(raw) ? 0 : 1);
    expect(generalWork.scans).toBe(1);
  });
});

describe('the fast path and the general parser', () => {
  const directUnits = [
    ['ft', "ft feet foot ' ’ ′"],
    ['in', 'in inch inches " ” ″'],
    ['cm', 'cm cms centimeter centimeters centimetre centimetres ㎝'],
    ['m', 'm meter meters metre metres'],
    ['lb', 'lb lbs pound pounds #'],
    ['kg', 'kg kgs kilo kilos kilogram kilograms kilogramme kilogrammes ㎏'],
  ] as const;

  it('covers every exact spelling inserted into the plain input pattern', () => {
    expect.hasAssertions();
    for (const group of ALL_NAMES.split('|')) {
      const names = group.split(' ');
      const aliases = directUnits.find(([unit]) => unit === names[0])?.[1].split(' ');
      expect(aliases).toEqual(expect.arrayContaining(names.filter(name => !name.startsWith('~'))));
    }
  });

  it.each(directUnits)('reads every exact %s suffix directly', (unit, aliases) => {
    expect.hasAssertions();
    for (const alias of aliases.split(' ')) {
      for (const raw of [
        '12.5' + alias,
        '12,5' + (alias === '#' ? '' : ' ') + alias.toUpperCase(),
      ]) {
        const [result, work] = countWork(() => parseMeasurement(raw));
        expect(result).toMatchObject({ raw, unit, value: 12.5, matches: [{ value: 12.5, unit }] });
        expect(work.scans).toBe(0);
      }
    }
  });

  it.each([
    ['123456.123456 kilograms', 'kg'],
    ['123456.123456 centimetre', 'cm'],
    ['123456.123456 centimeters', 'cm'],
    ['123456.123456 kilogrammes', 'kg'],
  ])('recognizes the long decimal and exact unit in %j before rejecting suffixes', (raw, unit) => {
    const [result, work] = countWork(() => parseMeasurement(raw));
    expect(result).toMatchObject({ raw, unit, value: 123456.123456 });
    expect(work.scans).toBe(0);
  });

  it.each([
    ['1m01', 1, 1],
    ['0 M 9 cm', 0, 9],
    ['1 m 00cm', 1, 0],
    ['1m00099 CM', 1, 99],
    [`1 m ${'0'.repeat(990)}80 cm`, 1, 80],
  ] as const)('reads both metric parts directly in %j', (raw, metres, centimetres) => {
    const [result, work] = countWork(() => parseMeasurement(raw));
    expect(result).toEqual({
      raw,
      type: 'height',
      unit: 'cm',
      value: metres * 100 + centimetres,
      matches: [
        { value: metres, unit: 'm' },
        { value: centimetres, unit: 'cm' },
      ],
    });
    expect(work.scans).toBe(0);
  });

  it.each([
    '5 ft 11 iŮ',
    '1 m 80 cŭ',
    '2.5m05',
    '1m00',
    '1 m 0100 cm',
    '50 #',
    '5 ~ibs',
    '5 ~kilgrm',
    '5 lbss',
  ])('rejects %j without interpreting part of the suffix as a unit', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each([
    ['7fT', 7, 'ft', 'height'],
    ['9In', 9, 'in', 'height'],
    ['163.00000000000001 cM', 163, 'cm', 'height'],
    ['1,80 M', 1.8, 'm', 'height'],
    ['90,5 kG', 90.5, 'kg', 'weight'],
    ['00000000000000000180 LbS', 180, 'lb', 'weight'],
    ['9007199254740991lB', Number.MAX_SAFE_INTEGER, 'lb', 'weight'],
    ['123456789012345,25 kg', 123456789012345.25, 'kg', 'weight'],
    ['0.000000000000000000000000000001 m', 1e-30, 'm', 'height'],
    [`0.${'0'.repeat(323)}5 kg`, Number.MIN_VALUE, 'kg', 'weight'],
  ] as const)('keeps the written unit and precision of %j', (raw, value, unit, type) => {
    const [result, work] = countWork(() => parseMeasurement(raw));
    expect(result).toEqual({ value, unit, type, raw, matches: [{ value, unit }] });
    expect(work.scans).toBe(0);
  });

  it.each([
    ['5’000”', 0],
    ['5 ft 000 in', 0],
    ["5'0001", 1],
    ['5Ft0010iN', 10],
    ['5 ft 0011 in', 11],
  ] as const)('reads zero-padded inches in %j', (raw, inches) => {
    const [result, work] = countWork(() => parseMeasurement(raw));
    expect(result).toEqual({
      value: 60 + inches,
      unit: 'in',
      type: 'height',
      raw,
      matches: [
        { value: 5, unit: 'ft' },
        { value: inches, unit: 'in' },
      ],
    });
    expect(work.scans).toBe(0);
  });

  it('bounds the work for a long run of leading zeroes in inches', () => {
    const raw = `5'${'0'.repeat(100_000)}7"`;
    expect(parseWithin(raw, 500, { maxLength: Infinity })).toMatchObject({ value: 67, unit: 'in' });
  });

  it.each([
    [`5.${'0'.repeat(994)}1 cm`, 5, 'cm'],
    [`70.${'1'.repeat(990)} kg`, 70.11111111111111, 'kg'],
    [`${'0'.repeat(990)}90,25 kg`, 90.25, 'kg'],
    [`5'${'0'.repeat(995)}7"`, 67, 'in'],
    [`5 ft ${'0'.repeat(990)}11 in`, 71, 'in'],
    ['5 ft 11 in'.padStart(1000, '0'), 71, 'in'],
    [`${'0'.repeat(990)}5’11”`, 71, 'in'],
    [`${'0'.repeat(18)}70 kg`, 70, 'kg'],
  ] as const)('bounds digit reads after validating %j', (raw, value, unit) => {
    const read = vi.spyOn(String.prototype, 'charCodeAt');
    const search = vi.spyOn(String.prototype, 'search');
    const gate = vi.spyOn(GATE, 'test');
    let result: ParsedValue | null;
    let calls: number;
    let searches: number;
    try {
      result = parseMeasurement(raw);
      calls = read.mock.calls.length;
      searches = search.mock.calls.length + gate.mock.calls.length;
    } finally {
      gate.mockRestore();
      search.mockRestore();
      read.mockRestore();
    }
    expect(result).toMatchObject({ value, unit, raw });
    expect(calls).toBeLessThanOrEqual(7);
    expect(searches).toBe(0);
  });

  it('reads a 17-digit decimal and a three-letter unit directly', () => {
    const raw = '163.00000000000001 lbs';
    const read = vi.spyOn(String.prototype, 'charCodeAt');
    let result: ParsedValue | null;
    let calls: number;
    try {
      result = parseMeasurement(raw);
      calls = read.mock.calls.length;
    } finally {
      read.mockRestore();
    }
    expect(result).toMatchObject({ value: 163, unit: 'lb', raw });
    expect(calls).toBe(raw.length);
  });

  it.each([
    [' '.repeat(26), null],
    [' '.repeat(27), null],
    ['75 kg'.padStart(24), { value: 75, unit: 'kg' }],
    ['75 kg'.padStart(26, '\t'), { value: 75, unit: 'kg' }],
    ['75 kg'.padStart(32), { value: 75, unit: 'kg' }],
    ['75 kg'.padEnd(32), { value: 75, unit: 'kg' }],
    ['1.75 meters tall', { value: 1.75, unit: 'm' }],
    ['seventy kilograms', { value: 70, unit: 'kg' }],
  ] as const)('limits the whole-field check to 26 characters for %j', (raw, expected) => {
    const strict = vi.spyOn(STRICT_START, 'test');
    const start = vi.spyOn(START, 'test');
    try {
      const result = parseMeasurement(raw);
      expect(result && { value: result.value, unit: result.unit, raw: result.raw }).toEqual(
        expected && { ...expected, raw }
      );
      expect(strict).toHaveBeenCalledTimes(raw.length <= 26 ? 1 : 0);
      expect(start).toHaveBeenCalledTimes(raw.length > 26 ? 1 : 0);
    } finally {
      start.mockRestore();
      strict.mockRestore();
    }
  });

  it.each([undefined, { fuzzy: true }] as const)(
    'checks only the first pair of spaces before collapsing a long run with %j',
    options => {
      const raw = `175${' '.repeat(990)}cm`;
      const search = vi.spyOn(String.prototype, 'search');
      const test = vi.spyOn(RegExp.prototype, 'test');
      let result: ParsedValue | null;
      let guards: RegExp[];
      try {
        result = parseMeasurement(raw, options);
        expect(search).not.toHaveBeenCalled();
        guards = test.mock.contexts.flatMap(pattern =>
          pattern instanceof RegExp && pattern !== GATE && pattern !== START ? [pattern] : []
        );
      } finally {
        test.mockRestore();
        search.mockRestore();
      }
      expect(result).toMatchObject({ value: 175, unit: 'cm', raw });
      const matches = guards.flatMap(guard => raw.match(guard)?.[0] ?? []);
      expect(matches).toEqual(['  ']);
    }
  );

  it('reads each character of a plain decimal once without rewriting the number', () => {
    const raw = '70,25 kg';
    const read = vi.spyOn(String.prototype, 'charCodeAt');
    const rewrite = vi.spyOn(String.prototype, 'replace');
    let result: ParsedValue | null;
    let indices: number[];
    let replacements: number;
    try {
      result = parseMeasurement(raw);
      indices = read.mock.calls.map(([index]) => index);
      replacements = rewrite.mock.calls.length;
    } finally {
      rewrite.mockRestore();
      read.mockRestore();
    }
    expect(result).toMatchObject({ value: 70.25, unit: 'kg' });
    expect(indices).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(replacements).toBe(0);
  });

  it('uses native conversion at the precision cutoff for decimal commas', () => {
    const rewrite = vi.spyOn(String.prototype, 'replace');
    let below: ParsedValue | null;
    let boundary: ParsedValue | null;
    let replacements: number;
    let total: number;
    try {
      below = parseMeasurement('9999999999998,99 kg');
      replacements = rewrite.mock.calls.length;
      boundary = parseMeasurement('9999999999999,00 kg');
      total = rewrite.mock.calls.length;
    } finally {
      rewrite.mockRestore();
    }
    expect(below?.value).toBe(9999999999998.99);
    expect(boundary?.value).toBe(9999999999999);
    expect([replacements, total]).toEqual([0, 1]);
  });

  it('preserves parseMeasurement function arity', () => {
    expect(parseMeasurement.length).toBe(1);
  });

  it.each([
    '60 k\u0167',
    '5 f\u6674',
    '5 \u01fa',
    '5 \u212ags3',
    '5 c\u025b',
    '180 d\u6862',
    '180 l\u6c42',
    '5 ft 11 a\u696e',
    '5 l\u0442',
    '180,\u6c42',
    '1m80!\u426d',
    '5$\u6674',
    '5 ft 11 $\u696e',
  ])('rejects non-ASCII code points whose lower bits collide with ASCII units: %j', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each([
    ['180 lbs', undefined, 180, 'lb', 'weight'],
    ['1000000000000000 kgs', undefined, 1e15, 'kg', 'weight'],
    ['0000000000000001 kgs', undefined, 1, 'kg', 'weight'],
    ['1 m 80 cm', undefined, 180, 'cm', 'height'],
    ["6'", undefined, 6, 'ft', 'height'],
    ['72"', undefined, 72, 'in', 'height'],
    ['185#', undefined, 185, 'lb', 'weight'],
    ['175 cm', undefined, 175, 'cm', 'height'],
    ['72.5 kg', undefined, 72.5, 'kg', 'weight'],
    ['5\'11"', undefined, 71, 'in', 'height'],
    ['5 ft 11 in', undefined, 71, 'in', 'height'],
    ['5ft11', undefined, 71, 'in', 'height'],
    ['5ft11in', undefined, 71, 'in', 'height'],
    ['10 ft 2 in', undefined, 122, 'in', 'height'],
    ['180lb', undefined, 180, 'lb', 'weight'],
    ['180 lbs', { fuzzy: true }, 180, 'lb', 'weight'],
    ['72', { defaultUnit: 'in' }, 72, 'in', 'height'],
  ] as readonly (readonly [string, ParseOptions | undefined, number, Unit, MeasurementType])[])(
    'parses %j without tokens',
    (raw, options, value, unit, type) => {
      const [result, work] = countWork(() => parseMeasurement(raw, options));
      expect(result).toMatchObject({ value, unit, type, raw });
      expect(work.scans).toBe(0);
    }
  );

  it.each([
    ['0 ft 11 in', undefined, 11, 'in'],
    ['five feet eleven inches', undefined, 71, 'in'],
    ['about 5 feet 11 inches tall', undefined, 71, 'in'],
    ['about 5\'11"', undefined, 71, 'in'],
    ['5′ 11″', undefined, 71, 'in'],
    ['weight: 180 pounds', undefined, 180, 'lb'],
    ['175cm/70kg', { type: 'weight' }, 70, 'kg'],
    ['5 ft 11 in/180 lbs', { type: 'height' }, 71, 'in'],
    ['180 lbs/5 ft 11 in', { type: 'weight', fuzzy: true }, 180, 'lb'],
    ['5 ft /180 lbs', { type: 'height' }, 5, 'ft'],
    ['72', { defaultUnit: 'in' }, 72, 'in'],
    [' 72', { defaultUnit: 'in' }, 72, 'in'],
  ] as readonly (readonly [string, ParseOptions | undefined, number, Unit])[])(
    'reads %j without searching for or replacing text to normalize',
    (raw, options, value, unit) => {
      const search = vi.spyOn(String.prototype, 'search');
      const gate = vi.spyOn(GATE, 'test');
      const replace = vi.spyOn(String.prototype, 'replace');
      let result: ParsedValue | null;
      let searches: number;
      let replacements: number;
      try {
        result = parseMeasurement(raw, options);
        searches =
          search.mock.calls.length +
          gate.mock.results.filter(result => result.type === 'return' && result.value).length;
        replacements = replace.mock.calls.length;
      } finally {
        replace.mockRestore();
        gate.mockRestore();
        search.mockRestore();
      }
      expect(result).toMatchObject({ value, unit, raw });
      expect(searches).toBe(0);
      expect(replacements).toBe(0);
    }
  );

  it.each([
    ['70 1/2 kg', 70.5, 'kg'],
    ['1m80', 180, 'cm'],
    ['７０ ㎏', 70, 'kg'],
    ['five feet\u00a0eleven inches', 71, 'in'],
  ] as const)('normalizes %j in at most one replacement pass', (raw, value, unit) => {
    const replace = vi.spyOn(String.prototype, 'replace');
    let result: ParsedValue | null;
    let calls: number;
    try {
      result = parseMeasurement(raw);
      calls = replace.mock.calls.length;
    } finally {
      replace.mockRestore();
    }
    expect(result).toMatchObject({ value, unit, raw });
    expect(calls).toBeLessThanOrEqual(1);
  });

  it.each([
    ['about 1 m 80 cm', undefined, 180, 'cm'],
    ["about 6'", undefined, 6, 'ft'],
    ['about 72"', undefined, 72, 'in'],
    [' 72', { defaultUnit: 'in' }, 72, 'in'],
    ['1m.80', undefined, 180, 'cm'],
    ['1 m.80', undefined, 180, 'cm'],
    ['5ft.5', undefined, 65, 'in'],
    ['5 ft.5', undefined, 65, 'in'],
    ['about 185#', undefined, 185, 'lb'],
    ['5 ft 11 inc', { fuzzy: true }, 71, 'in'],
    ['180 ponds', { fuzzy: true }, 180, 'lb'],
    ['72.5 kg.', undefined, 72.5, 'kg'],
    ['5\'11", 180 lbs', { type: 'weight' }, 180, 'lb'],
    ['about 1000000000000000 kgs', undefined, 1e15, 'kg'],
    ['about 0000000000000001 kgs', undefined, 1, 'kg'],
  ] as readonly (readonly [string, ParseOptions | undefined, number, Unit])[])(
    'parses %j in one scan',
    (raw, options, value, unit) => {
      const [result, work] = countWork(() => parseMeasurement(raw, options));
      expect(result).toMatchObject({ value, unit, raw });
      expect(work.scans).toBe(1);
    }
  );

  it('matches the general parser across generated ASCII inputs and options', () => {
    expect.hasAssertions();
    const space = fc.constantFrom('', ' ', '  ', '\t', '\n', '\r\n');
    const num = fc.oneof(
      fc.integer({ min: 0, max: 300 }).map(String),
      fc
        .tuple(fc.integer({ min: 0, max: 99 }), fc.integer({ min: 0, max: 99 }))
        .map(([whole, frac]) => `${whole}.${frac}`),
      fc.integer({ min: 0, max: 99 }).map(frac => `.${frac}`),
      fc.constantFrom('0', '0.0', '5.0', '1.0', '0000000000000001', '999999999999999')
    );
    const unit = fc.constantFrom(
      'ft',
      'FT',
      'foot',
      'feet',
      "'",
      'in',
      'IN',
      'inch',
      'inches',
      '"',
      "''",
      'cm',
      'cms',
      'centimeter',
      'centimeters',
      'centimetre',
      'centimetres',
      'm',
      'M',
      'meter',
      'meters',
      'metre',
      'metres',
      'lb',
      'lbs',
      'LBS',
      'pound',
      'pounds',
      '#',
      'kg',
      'kgs',
      'kilo',
      'kilos',
      'kilogram',
      'kilograms',
      'kilogramme',
      'kilogrammes',
      'oz',
      'xyz',
      'a'.repeat(12)
    );
    const tail = fc.constantFrom('', '.', ' extra', '!', '\u0167', '\u6674');
    const candidate = fc.oneof(
      fc.tuple(space, num, space).map(([s0, n1, s1]) => `${s0}${n1}${s1}`),
      fc
        .tuple(space, num, space, unit, tail, space)
        .map(([s0, n1, s1, u1, t, s2]) => `${s0}${n1}${s1}${u1}${t}${s2}`),
      fc
        .tuple(space, num, space, unit, space, num, space, fc.option(unit, { nil: '' }), tail)
        .map(
          ([s0, n1, s1, u1, s2, n2, s3, u2, t]) => `${s0}${n1}${s1}${u1}${s2}${n2}${s3}${u2}${t}`
        )
    );
    const options = fc.constantFrom<ParseOptions | undefined>(
      undefined,
      {},
      { type: 'height' },
      { type: 'weight' },
      { defaultUnit: 'in' },
      { defaultUnit: 'kg' },
      { normalizedUnit: 'cm' },
      { normalizedUnit: 'kg' },
      { type: 'height', defaultUnit: 'in', normalizedUnit: 'cm' },
      { type: 'weight', defaultUnit: 'lb', normalizedUnit: 'kg' },
      { fuzzy: true }
    );

    fc.assert(
      fc.property(candidate, options, (raw, opts) => {
        expect(stripRaw(parseMeasurement(raw, opts))).toEqual(
          stripRaw(parseMeasurement(`\u00a0${raw}`, opts))
        );
      }),
      PARITY_RUNS
    );
  });
});

describe('bare numbers', () => {
  const options: ParseOptions[] = [
    {},
    { normalizedUnit: 'cm' },
    { defaultUnit: 'cm' },
    { defaultUnit: 'in', normalizedUnit: 'cm' },
    { type: 'weight', defaultUnit: 'lb', normalizedUnit: 'kg', fuzzy: true },
  ];

  it.each([
    ['175', 175],
    ['175 ', 175],
    ['172.50', 172.5],
    ['72,5', 72.5],
    ['72,05 ', 72.05],
    ['007.50', 7.5],
    ['0', null],
    ['0,0', null],
    ['0.30000000000000004', 0.30000000000000004],
    ['999999999999999', 999999999999999],
    ['1000000000000000', 1e15],
    ['9999999999998,99', 9999999999998.99],
    ['9999999999999,99', 9999999999999.99],
    ['9007199254740993', 9007199254740992],
    ['72,5 '.padStart(22, '0'), 72.5],
    ['72,5 '.padStart(23, '0'), 72.5],
    ['72,5 '.padStart(24, '0'), 72.5],
    [`5.${'0'.repeat(994)}1`, 5],
    ['9'.repeat(400), null],
  ] as const)('reads %j as the general parser does, without a scan', (raw, value) => {
    const read = options.map(opts => countWork(() => parseMeasurement(raw, opts)));
    const expected = [
      null,
      null,
      value && { value, unit: 'cm', type: 'height', matches: [{ value, unit: 'cm' }] },
      value && {
        value: value * 2.54,
        unit: 'cm',
        type: 'height',
        matches: [{ value, unit: 'in' }],
      },
      value && {
        value: value * 0.45359237,
        unit: 'kg',
        type: 'weight',
        matches: [{ value, unit: 'lb' }],
      },
    ];
    expect(read.map(([result]) => result)).toEqual(expected.map(row => row && { ...row, raw }));
    const general = options.map(opts => stripRaw(parseMeasurement(`\u00a0${raw}`, opts)));
    expect(general).toEqual(expected);
    expect(read.map(([, work]) => work.scans)).toEqual(options.map(() => 0));
  });

  it.each([
    [' 175', 175],
    ['175  ', 175],
    ['.5', 0.5],
    ['5.', 5],
    ['1,000', 1000],
    ['1,234.5', 1234.5],
    ['１７５', 175],
    ['７２，５', 72.5],
    ['5½', 5.5],
    ['5 1/2', 5.5],
    ['↉', null],
    ['5,', null],
    ['72,', null],
    ['1.2.3', null],
    ['1,2,3', null],
    ['72,5.', null],
    ['1e3', null],
    ['0x10', null],
    ['٢١', null],
    ['5 11', null],
    ['5-11', null],
  ] as const)('leaves %j to the general parser', (raw, value) => {
    const [result, work] = countWork(() => parseMeasurement(raw, { defaultUnit: 'cm' }));
    expect(result?.value ?? null).toBe(value);
    expect(work.scans).toBe(1);
  });

  it.each(['-175', '+175'])('rejects %j before applying a default unit', raw => {
    const options = { defaultUnit: 'cm' } as const;
    const [result, work] = countWork(() => parseMeasurement(raw, options));
    expect(result).toBeNull();
    expect(work.scans).toBe(0);
    const [general, generalWork] = countWork(() => parseMeasurement(` ${raw}`, options));
    expect(general).toBeNull();
    expect(generalWork.scans).toBe(1);
  });

  it.each([
    ['72,5 '.padStart(23, '0'), 72.5],
    [`5.${'0'.repeat(994)}1`, 5],
    [`${'0'.repeat(990)}72,5 `, 72.5],
    [`${'0'.repeat(990)}175`, 175],
  ] as const)('does not read the digits of %j again after validating them', (raw, value) => {
    const read = vi.spyOn(String.prototype, 'charCodeAt');
    const search = vi.spyOn(String.prototype, 'search');
    const gate = vi.spyOn(GATE, 'test');
    let result: ParsedValue | null;
    let indices: number[];
    let searches: number;
    try {
      result = parseMeasurement(raw, { defaultUnit: 'cm' });
      indices = read.mock.calls.map(([index]) => index);
      searches = search.mock.calls.length + gate.mock.calls.length;
    } finally {
      gate.mockRestore();
      search.mockRestore();
      read.mockRestore();
    }
    expect(result).toMatchObject({ value, unit: 'cm', raw });
    expect(indices).toEqual(raw.endsWith(' ') ? [raw.length - 1] : []);
    expect(searches).toBe(0);
  });
});

describe('the bounds of the fast path', () => {
  const defaultUnit = 'cm';
  const inputs = [
    ['175', 175, 'cm', 'height'],
    ['72,5 ', 72.5, 'cm', 'height'],
    [`${'0'.repeat(30)}72.5`, 72.5, 'cm', 'height'],
    ['5 kg', 5, 'kg', 'weight'],
    ['180 lbs', 180, 'lb', 'weight'],
    ['6 ft', 6, 'ft', 'height'],
    ["5'11", 71, 'in', 'height', 11],
    ['5 ft 11 in', 71, 'in', 'height', 11],
    [`5'${'0'.repeat(30)}7"`, 67, 'in', 'height', 7],
  ] as const;

  it.each(inputs.map(([raw]) => raw))('reads no character outside %j', raw => {
    const read = vi.spyOn(String.prototype, 'charCodeAt');
    let indices: number[];
    try {
      parseMeasurement(raw, { defaultUnit });
      indices = read.mock.calls.map(([index]) => index);
    } finally {
      read.mockRestore();
    }
    expect(indices.filter(index => !(index >= 0 && index < raw.length))).toEqual([]);
  });

  it.each([
    ['String', String.prototype],
    ['Array', Array.prototype],
    ['Object', Object.prototype],
  ])('reads no numeric property inherited from %s.prototype', (_name, prototype) => {
    expect.hasAssertions();
    for (const [raw, value, unit, type, inches] of inputs) {
      const matches =
        inches === undefined
          ? [{ value, unit }]
          : [
              { value: 5, unit: 'ft' },
              { value: inches, unit: 'in' },
            ];
      const expected = { raw, value, unit, type, matches };
      expect(parseMeasurement(raw, { defaultUnit })).toEqual(expected);
      for (let index = 0; index < 8; index++) {
        const touched = vi.fn();
        let result: ParsedValue | null;
        Object.defineProperty(prototype, index, { configurable: true, get: touched });
        try {
          result = parseMeasurement(raw, { defaultUnit });
        } finally {
          Reflect.deleteProperty(prototype, index);
        }
        expect(result).toEqual(expected);
        expect(touched).not.toHaveBeenCalled();
      }
    }
  });

  it.each(['175', '72,5', `${'0'.repeat(30)}5 `])(
    'finds that %j has no unit before it converts the value',
    raw => {
      expect.hasAssertions();
      const factor = vi.fn(() => 1);
      for (const normalizedUnit of ['ft', 'in', 'cm', 'm', 'lb', 'kg'] as const) {
        let result: ParsedValue | null;
        Object.defineProperty(Object.prototype, 'undefined', { configurable: true, get: factor });
        try {
          result = parseMeasurement(raw, { normalizedUnit });
        } finally {
          Reflect.deleteProperty(Object.prototype, 'undefined');
        }
        expect(result).toBeNull();
      }
      expect(factor).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['a bare integer', `${'0'.repeat(2000)}175`, 175],
    ['a bare decimal', `175.5${'0'.repeat(2000)}`, 175.5],
    ['a bare number with a decimal comma', `${'0'.repeat(2000)}72,5`, 72.5],
    ['a written unit', `${'0'.repeat(2000)}175 cm`, 175],
    ['padded inches', `5'${'0'.repeat(2000)}7"`, 67],
  ])('releases the text of %s after a match', (_name, raw, value) => {
    const result = parseMeasurement(raw, { defaultUnit, maxLength: Infinity });
    const retained = Reflect.get(RegExp, 'input').length;
    expect(result?.value).toBe(value);
    expect(retained).toBe(0);
  });

  it.each([
    ['no default unit', '175'.padStart(2000, '0'), {}],
    ['a mismatched type', '175 cm'.padStart(2000, '0'), { type: 'weight' }],
    ['numeric overflow', '9'.repeat(2000), { defaultUnit }],
  ] as const)('releases the text after rejecting a long match for %s', (_name, raw, options) => {
    const result = parseMeasurement(raw, { ...options, maxLength: Infinity });
    const retained = Reflect.get(RegExp, 'input').length;
    expect(result).toBeNull();
    expect(retained).toBe(0);
  });

  it('runs a second match only for text above the default limit', () => {
    const retained = [1000, 1001].map(length => {
      parseMeasurement('175'.padStart(length, '0'), { defaultUnit, maxLength: Infinity });
      return Reflect.get(RegExp, 'input').length;
    });
    expect(retained).toEqual([1000, 0]);
  });
});
