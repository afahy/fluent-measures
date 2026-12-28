import { describe, expect, it, vi } from 'vitest';
import {
  parseMeasurements,
  parseMeasurementsColumnar,
  TYPE_CODES,
  UNIT_CODES,
  type ParseOptions,
} from '../src';
import * as units from '../src/units';
import { countWork } from './parserWork';

describe('batch fast path', () => {
  it('writes centimeter, inch and pound codes without a table lookup', () => {
    const codes = vi.spyOn(units, 'UNIT_CODES', 'get');
    try {
      const columns = parseMeasurementsColumnar(['180 cm', '72 in', '150 lb']);
      expect(Array.from(columns.units)).toEqual([3, 2, 5]);
      expect(codes).not.toHaveBeenCalled();
      expect(Array.from(parseMeasurementsColumnar(['70 kg']).units)).toEqual([6]);
      expect(codes).toHaveBeenCalledOnce();
    } finally {
      codes.mockRestore();
    }
  });

  it('converts written units and metric pairs before checking the column value', () => {
    const inputs = [
      '2 inches',
      '2′',
      '2 m',
      '0 m 05 cm',
      '0 in',
      '1 kilogram',
      '9'.repeat(308) + ' in',
    ];
    const [rows, work] = countWork(() =>
      parseMeasurementsColumnar(inputs, { normalizedUnit: 'cm' })
    );
    expect(Array.from(rows.values)).toEqual([5.08, 60.96, 200, 5, NaN, NaN, NaN]);
    expect(Array.from(rows.units)).toEqual([3, 3, 3, 3, 0, 0, 0]);
    expect(Array.from(rows.types)).toEqual([1, 1, 1, 1, 0, 0, 0]);
    expect(work.scans).toBe(0);
  });

  it('stops at the first unit letter for validated scalar columns', () => {
    const read = vi.spyOn(String.prototype, 'charCodeAt');
    let columns;
    let indices: number[];
    try {
      columns = parseMeasurementsColumnar(['175 cm', '180 lbs', '72,5 kg']);
      indices = read.mock.calls.map(([index]) => index);
    } finally {
      read.mockRestore();
    }
    expect(Array.from(columns.values)).toEqual([175, 180, 72.5]);
    expect(Array.from(columns.units)).toEqual([UNIT_CODES.cm, UNIT_CODES.lb, UNIT_CODES.kg]);
    expect(indices).toEqual([0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 5]);
  });

  it('skips the second part lookup for decimal feet and meters in columns', () => {
    const read = vi.spyOn(String.prototype, 'charCodeAt');
    let columns;
    let indices: number[];
    try {
      columns = parseMeasurementsColumnar(['5.5 feet', '1,8 meters']);
      indices = read.mock.calls.map(([index]) => index);
    } finally {
      read.mockRestore();
    }
    expect(Array.from(columns.values)).toEqual([5.5, 1.8]);
    expect(Array.from(columns.units)).toEqual([UNIT_CODES.ft, UNIT_CODES.m]);
    expect(indices).toEqual([0, 1, 2, 3, 4, 0, 1, 2, 3, 4]);
  });

  it('keeps zero feet with inches but rejects zero or overflowing scalars', () => {
    const columns = parseMeasurementsColumnar(
      ['0', '0 kg', '9'.repeat(310) + ' cm', '0 ft 5 in', '5 ft 0 in', '72.5'],
      { defaultUnit: 'kg' }
    );
    expect(Array.from(columns.values)).toEqual([NaN, NaN, NaN, 5, 60, 72.5]);
    expect(Array.from(columns.units)).toEqual([
      UNIT_CODES.none,
      UNIT_CODES.none,
      UNIT_CODES.none,
      UNIT_CODES.in,
      UNIT_CODES.in,
      UNIT_CODES.kg,
    ]);
    expect(Array.from(columns.types)).toEqual([
      TYPE_CODES.none,
      TYPE_CODES.none,
      TYPE_CODES.none,
      TYPE_CODES.height,
      TYPE_CODES.height,
      TYPE_CODES.weight,
    ]);
  });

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
    expect(work.scans).toBe(1);
    expect(columnWork.scans).toBe(1);
    const scans = inputs.map(input => countWork(() => parseMeasurements([input], opts))[1].scans);
    expect(scans).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 1]);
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
