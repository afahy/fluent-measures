import { describe, expect, it } from 'vitest';
import { parseMeasurement, type ParseOptions } from '../src';
import { tokenTags } from './tokenView';

const off: (ParseOptions | undefined)[] = [undefined, {}, { fuzzy: false }];

describe('the unit typos on the fuzzy typo list', () => {
  it.each([
    ['180 lbss', 180, 'lb', 'weight'],
    ['180lbss', 180, 'lb', 'weight'],
    ['180 Ibs', 180, 'lb', 'weight'],
    ['180 ibs', 180, 'lb', 'weight'],
    ['180 cenitmeters', 180, 'cm', 'height'],
    ['70 kilgrm', 70, 'kg', 'weight'],
    ['70kilgrm', 70, 'kg', 'weight'],
  ] as const)('reads %s with fuzzy only', (raw, value, unit, type) => {
    expect.assertions(4);
    expect(parseMeasurement(raw, { fuzzy: true })).toEqual({
      value,
      unit,
      type,
      raw,
      matches: [{ value, unit }],
    });
    for (const options of off) expect(parseMeasurement(raw, options)).toBeNull();
  });
});

describe('the number-word typos on the fuzzy typo list', () => {
  it.each([
    ['fourty kg', 40, 'kg'],
    ['Fourty kg', 40, 'kg'],
    ['ninty kg', 90, 'kg'],
    ['fourty-two kg', 42, 'kg'],
    ['fourty two kg', 42, 'kg'],
    ['ninty five pounds', 95, 'lb'],
    ['one hundred and fourty pounds', 140, 'lb'],
    ['one fourty lbs', 140, 'lb'],
    ['fourty kg.', 40, 'kg'],
    ['I weigh about fourty kg', 40, 'kg'],
  ] as const)('reads %s with fuzzy only', (raw, value, unit) => {
    expect.assertions(4);
    expect(parseMeasurement(raw, { fuzzy: true })).toEqual({
      value,
      unit,
      type: 'weight',
      raw,
      matches: [{ value, unit }],
    });
    for (const options of off) expect(parseMeasurement(raw, options)).toBeNull();
  });

  it('reads a number-word typo with a default unit', () => {
    expect(parseMeasurement('fourty', { fuzzy: true, defaultUnit: 'kg' })).toMatchObject({
      value: 40,
      unit: 'kg',
    });
    expect(parseMeasurement('fourty', { defaultUnit: 'kg' })).toBeNull();
  });

  it('reads each typo in a pair', () => {
    const raw = 'fourty in, ninty kg';
    expect(parseMeasurement(raw, { fuzzy: true, type: 'weight' })).toMatchObject({
      value: 90,
      unit: 'kg',
    });
    expect(parseMeasurement(raw, { fuzzy: true, type: 'height' })).toMatchObject({
      value: 40,
      unit: 'in',
    });
    expect(parseMeasurement(raw, { type: 'weight' })).toBeNull();
  });

  it.each([
    'fourtyfive kg',
    'fourty5 kg',
    'xfourty kg',
    'm: 1fourty',
    'm: 1ninty cm',
    'm: 1fourty\u00a0cm',
  ])('returns null for %s', raw => {
    expect(parseMeasurement(raw, { fuzzy: true })).toBeNull();
  });

  it.each(['5meteré,6', '5meteré.,6', '5feeé,6', '5feeé.,6', '5meterſ,6', '5kilö,6', '5 kilö,60'])(
    'does not join a comma number to the non-ASCII word in %s',
    raw => {
      expect(parseMeasurement(raw, { fuzzy: true })).toBeNull();
      expect(parseMeasurement(raw)).toBeNull();
    }
  );

  it.each(['five’İnch: 5', 'five’i\u0307nch: 5'])('reads the dotted capital I in %s', raw => {
    expect(parseMeasurement(raw, { fuzzy: true })).toMatchObject({ value: 65, unit: 'in' });
    expect(parseMeasurement(raw)).toBeNull();
  });

  it('resolves fuzzy number-word and unit typos in fuzzy mode only', () => {
    expect.assertions(4);
    expect(tokenTags('fourty kilgrm NINTY', true)).toEqual(['word:40', 'unit:kg', 'word:90']);
    for (const word of ['fourty', 'kilgrm', 'NINTY']) expect(tokenTags(word)).toBeNull();
  });
});

describe('T6', () => {
  it('reads 5 fet 11 inchs as 71 in with fuzzy only', () => {
    expect(parseMeasurement('5 fet 11 inchs', { fuzzy: true })).toMatchObject({
      value: 71,
      unit: 'in',
    });
    expect(parseMeasurement('5 fet 11 inchs')).toBeNull();
  });
});
