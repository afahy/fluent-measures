import { describe, expect, it } from 'vitest';
import { parseMeasurement } from '../src';
import { kindAt, scan, skip } from '../src/expression';
import { K } from '../src/words';
import { countWork } from './parserWork';

describe('number phrase work', () => {
  it.each([
    ['1 ', '1 '.repeat(1000) + '1 pounds'],
    ['1 and ', '1 ' + 'and '.repeat(1000) + '1 pounds'],
  ])('bounds phrase parsing work for a long run of %s', (_label, raw) => {
    const [result, work] = countWork(() => parseMeasurement(raw, { maxLength: Infinity }));
    expect(result).toBeNull();
    expect(work.scans).toBe(1);
    expect(work.tokens).toBeLessThanOrEqual(4);
    expect(work.lookups).toBe(work.tokens);
    expect(work.reads).toBeLessThan(60);
  });

  it('rejects a leading run of and without reading a number', () => {
    const raw = 'and '.repeat(1000) + '1 pounds';
    const [result, work] = countWork(() => parseMeasurement(raw, { maxLength: Infinity }));
    expect(result).toBeNull();
    expect(work.tokens).toBeLessThanOrEqual(2);
    expect(work.reads).toBeLessThan(10);
  });

  it('reads a number in a nested parse without moving the outer one', () => {
    const read = (text: string): number | undefined =>
      parseMeasurement(text, { defaultUnit: 'lb' })?.value;
    expect(
      scan('six feet', false, () => [
        read('5'),
        !!(kindAt() & K.Word),
        skip(K.Word),
        read('a'),
        !!(kindAt() & K.Unit),
      ])
    ).toEqual([5, true, true, undefined, true]);
  });
});
