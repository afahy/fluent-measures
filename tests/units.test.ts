import { describe, expect, it } from 'vitest';
import { convert, FACTOR, typeOf, UNIT_ALIASES } from '../src/units';
import { K, WORDS } from '../src/words';
import type { Unit } from '../src/types';

const from =
  (unit: Unit, to: Unit) =>
  (value: number): number =>
    convert(value, unit, to);
const ftToIn = from('ft', 'in');
const inToFt = from('in', 'ft');
const mToCm = from('m', 'cm');
const cmToM = from('cm', 'm');
const inToCm = from('in', 'cm');
const cmToIn = from('cm', 'in');
const ftToCm = from('ft', 'cm');
const cmToFt = from('cm', 'ft');
const lbToKg = from('lb', 'kg');
const kgToLb = from('kg', 'lb');

describe('unit conversions', () => {
  describe('height conversions', () => {
    it('converts feet to inches', () => {
      expect(ftToIn(1)).toBe(12);
      expect(ftToIn(5.5)).toBe(66);
    });

    it('converts inches to feet', () => {
      expect(inToFt(12)).toBe(1);
      expect(inToFt(66)).toBe(5.5);
    });

    it('converts meters to centimeters', () => {
      expect(mToCm(1)).toBe(100);
      expect(mToCm(1.8)).toBe(180);
    });

    it('converts centimeters to meters', () => {
      expect(cmToM(100)).toBe(1);
      expect(cmToM(180)).toBe(1.8);
    });

    it('converts inches to centimeters', () => {
      expect(inToCm(1)).toBe(2.54);
      expect(inToCm(12)).toBe(30.48);
    });

    it('converts centimeters to inches', () => {
      expect(cmToIn(2.54)).toBe(1);
      expect(cmToIn(30.48)).toBe(12);
    });

    it('converts feet to centimeters', () => {
      expect(ftToCm(1)).toBe(30.48);
      expect(ftToCm(6)).toBe(182.88);
    });

    it('converts centimeters to feet', () => {
      expect(cmToFt(30.48)).toBe(1);
      expect(cmToFt(182.88)).toBe(6);
    });
  });

  describe('weight conversions', () => {
    it('converts pounds to kilograms', () => {
      expect(lbToKg(1)).toBe(0.45359237);
      expect(lbToKg(100)).toBe(45.359237);
    });

    it('converts kilograms to pounds', () => {
      expect(kgToLb(0.45359237)).toBe(1);
      expect(kgToLb(45.359237)).toBe(100);
    });
  });
});

describe('unit table invariants', () => {
  it('never starts a unit alias or unit-typo key with a digit or period', () => {
    const words = [...WORDS]
      .filter(([, entry]) => entry.kind & K.Unit)
      .map(([name]) => name.replace('~', ''));
    expect(words).toEqual(
      expect.arrayContaining(Object.values(UNIT_ALIASES).flatMap(groups => groups.flat()))
    );
    const bad = words.filter(word => /^[0-9.]/.test(word));
    expect(bad).toEqual([]);
  });

  it('keeps aliases unique across units and fuzzy-eligible first letters disjoint across types', () => {
    const allAliases = [...Object.values(UNIT_ALIASES).flatMap(groups => groups.flat()), '′', '″'];
    expect(new Set(allAliases).size).toBe(allAliases.length);

    const heightStarts = new Set(
      UNIT_ALIASES.height
        .flat()
        .filter(alias => alias.length > 3)
        .map(alias => alias[0])
    );
    const sharedStarts = UNIT_ALIASES.weight
      .flat()
      .filter(alias => alias.length > 3 && heightStarts.has(alias[0]));
    expect(sharedStarts).toEqual([]);
  });

  it('gives each unit the type of its aliases', () => {
    expect(Object.keys(FACTOR).sort()).toEqual(['cm', 'ft', 'in', 'kg', 'lb', 'm']);
    expect(UNIT_ALIASES.height.map(([unit]) => typeOf(unit))).toEqual(Array(4).fill('height'));
    expect(UNIT_ALIASES.weight.map(([unit]) => typeOf(unit))).toEqual(Array(2).fill('weight'));
  });
});
