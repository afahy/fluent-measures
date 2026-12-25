import { describe, expect, it } from 'vitest';
import { parseMeasurement } from '../src';
import { countWork } from './parserWork';

describe('source defaults read the number once', () => {
  it.each([
    ['80', 'kg', 'kg', 80],
    ['72,5', 'kg', 'kg', 72.5],
    ['72.5 ', 'kg', 'kg', 72.5],
    ['1.8', 'm', 'cm', 180],
    [`${'0'.repeat(30)}72,5`, 'kg', 'kg', 72.5],
  ] as const)(
    'reads %s with a default without asking for a token',
    (raw, defaultUnit, normalizedUnit, value) => {
      const noWork = { scans: 0, tokens: 0, reads: 0, values: 0, lookups: 0 };
      const [result, work] = countWork(() =>
        parseMeasurement(raw, { defaultUnit, normalizedUnit })
      );
      expect(result).toMatchObject({ value, unit: normalizedUnit, raw });
      expect(work).toEqual(noWork);

      const [missing, missingWork] = countWork(() => parseMeasurement(raw, { normalizedUnit }));
      expect(missing).toBeNull();
      expect(missingWork).toEqual(noWork);

      const [written, writtenWork] = countWork(() =>
        parseMeasurement(`${raw} ${defaultUnit}.`, { normalizedUnit })
      );
      expect(written).toMatchObject({ value, unit: normalizedUnit });
      expect(writtenWork.scans).toBe(1);
      expect(writtenWork.values).toBeGreaterThan(0);
      expect(writtenWork.lookups).toBeGreaterThan(0);
    }
  );

  it.each([
    ['½', 'kg', 'kg', 0.5],
    ['one point eight', 'm', 'cm', 180],
    ['one hundred and eighty', 'lb', 'lb', 180],
    ['five and a half', 'ft', 'ft', 5.5],
  ] as const)(
    'reads %s with a default as often as with a written unit',
    (raw, defaultUnit, normalizedUnit, value) => {
      const [result, work] = countWork(() =>
        parseMeasurement(raw, { defaultUnit, normalizedUnit })
      );
      expect(result).toMatchObject({ value, unit: normalizedUnit, raw });
      expect(work.scans).toBe(1);

      const [written, writtenWork] = countWork(() =>
        parseMeasurement(`${raw} ${defaultUnit}.`, { normalizedUnit })
      );
      expect(written).toMatchObject({ value, unit: normalizedUnit });
      expect(writtenWork.scans).toBe(1);
      expect(work.values).toBeGreaterThan(0);
      expect(work.values).toBeLessThanOrEqual(writtenWork.values);
      expect(work.lookups).toBeLessThanOrEqual(writtenWork.lookups);
    }
  );
});
