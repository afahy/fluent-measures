import { describe, expect, it, vi } from 'vitest';
import {
  parseMeasurements,
  parseMeasurementsColumnar,
  TYPE_CODES,
  UNIT_CODES,
  type ParseOptions,
} from '../src';
import { countWork } from './parserWork';

describe('batch fast path', () => {
  it('validates only the input array when options are omitted', () => {
    const inputs = ['175 cm'];
    const checks = vi.spyOn(Array, 'isArray');
    let checked: unknown[];
    try {
      parseMeasurements(inputs);
      parseMeasurementsColumnar(inputs, undefined);
      checked = checks.mock.calls.map(([value]): unknown => value);
    } finally {
      checks.mockRestore();
    }
    expect(checked).toEqual([inputs, inputs]);
  });

  it('reads the tokens of a row only when the row is not plain', () => {
    const inputs = [
      '175 cm',
      '180 lbs',
      '5\'11"',
      '72.5 kg',
      '5 ft 11 in',
      '1 m 80 cm',
      '72',
      '0 lbs',
      '5 ft 12 in',
    ];
    const opts: ParseOptions = { defaultUnit: 'in' };
    const [objs, work] = countWork(() => parseMeasurements(inputs, opts));
    const [cols, columnWork] = countWork(() => parseMeasurementsColumnar(inputs, opts));
    expect(objs.map(item => item?.value ?? null)).toEqual([
      175,
      180,
      71,
      72.5,
      71,
      180,
      72,
      null,
      null,
    ]);
    expect(Array.from(cols.values)).toEqual([175, 180, 71, 72.5, 71, 180, 72, NaN, NaN]);
    expect(Array.from(cols.units)).toEqual([
      UNIT_CODES.cm,
      UNIT_CODES.lb,
      UNIT_CODES.in,
      UNIT_CODES.kg,
      UNIT_CODES.in,
      UNIT_CODES.cm,
      UNIT_CODES.in,
      UNIT_CODES.none,
      UNIT_CODES.none,
    ]);
    expect(Array.from(cols.types)).toEqual([
      TYPE_CODES.height,
      TYPE_CODES.weight,
      TYPE_CODES.height,
      TYPE_CODES.weight,
      TYPE_CODES.height,
      TYPE_CODES.height,
      TYPE_CODES.height,
      TYPE_CODES.none,
      TYPE_CODES.none,
    ]);
    expect(work.scans).toBe(2);
    expect(columnWork.scans).toBe(2);
    const scans = inputs.map(input => countWork(() => parseMeasurements([input], opts))[1].scans);
    expect(scans).toEqual([0, 0, 0, 0, 0, 1, 0, 0, 1]);
  });

  it('reads tokens only for the complex rows in a mixed batch', () => {
    const inputs = ['175 cm', '5’11”', '72,5 kg', '180 lbs', 'about 180 cm', 'N/A'];
    const [cols, work] = countWork(() => parseMeasurementsColumnar(inputs));
    expect(Array.from(cols.values)).toEqual([175, 71, 72.5, 180, 180, NaN]);
    expect(Array.from(cols.units)).toEqual([
      UNIT_CODES.cm,
      UNIT_CODES.in,
      UNIT_CODES.kg,
      UNIT_CODES.lb,
      UNIT_CODES.cm,
      UNIT_CODES.none,
    ]);
    expect(work.scans).toBe(1);
    const scans = inputs.map(input => countWork(() => parseMeasurementsColumnar([input]))[1].scans);
    expect(scans).toEqual([0, 0, 0, 0, 1, 0]);
  });
});
