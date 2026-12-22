import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

const slashes = (path: string): string => path.replace(/\\/g, '/');
const SRC_URL = new URL('../src/', import.meta.url);
const SRC_DIR = slashes(fileURLToPath(SRC_URL));
const SRC_HREF = SRC_URL.href;
const THIS_FILE = slashes(fileURLToPath(import.meta.url));
const THIS_HREF = import.meta.url;

const fromSrc = (): boolean => {
  const frames = (new Error().stack ?? '').split('\n').slice(1);
  for (const rawFrame of frames) {
    const frame = slashes(rawFrame);
    if (frame.includes(THIS_FILE) || frame.includes(THIS_HREF)) continue;
    return frame.includes(SRC_DIR) || frame.includes(SRC_HREF);
  }
  return false;
};

interface Counts {
  regex: number;
  map: number;
  set: number;
}

function stubAllocators(): { counts: () => Counts; resetCounts: () => void } {
  let regex = 0;
  let map = 0;
  let set = 0;
  vi.resetModules();
  vi.stubGlobal(
    'RegExp',
    new Proxy(RegExp, {
      apply: (target, _self, args): RegExp => {
        if (fromSrc()) regex++;
        return Reflect.apply(target, undefined, args) as RegExp;
      },
      construct: (target, args): RegExp => {
        if (fromSrc()) regex++;
        return Reflect.construct(target, args) as RegExp;
      },
    })
  );
  vi.stubGlobal(
    'Map',
    new Proxy(Map, {
      construct: (target, args, newTarget): Map<unknown, unknown> => {
        if (fromSrc()) map++;
        return Reflect.construct(target, args, newTarget) as Map<unknown, unknown>;
      },
    })
  );
  vi.stubGlobal(
    'Set',
    new Proxy(Set, {
      construct: (target, args, newTarget): Set<unknown> => {
        if (fromSrc()) set++;
        return Reflect.construct(target, args, newTarget) as Set<unknown>;
      },
    })
  );
  return {
    counts: (): Counts => ({ regex, map, set }),
    resetCounts: (): void => {
      regex = 0;
      map = 0;
      set = 0;
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('module initialization', () => {
  it('builds each regular expression and one word table on import, and none in a later call', async () => {
    const { counts, resetCounts } = stubAllocators();
    const { parseMeasurement, parseMeasurements, parseMeasurementsColumnar } = await import(
      '../src'
    );
    expect(counts()).toEqual({ regex: 10, map: 1, set: 0 });
    resetCounts();

    expect(parseMeasurement('175 cm')).toMatchObject({ value: 175, unit: 'cm', type: 'height' });
    expect(parseMeasurement('180 lbs')).toMatchObject({ value: 180, unit: 'lb', type: 'weight' });
    expect(parseMeasurement('5\' 11"')).toMatchObject({ value: 71, unit: 'in', type: 'height' });
    expect(parseMeasurement('72', { defaultUnit: 'in' })).toMatchObject({
      value: 72,
      unit: 'in',
      type: 'height',
    });
    expect(parseMeasurement(';5 ft')).toBeNull();
    expect(parseMeasurements(['175 cm', '180 lbs'])).toHaveLength(2);
    expect(Array.from(parseMeasurementsColumnar(['175 cm', '180 lbs']).values)).toEqual([175, 180]);

    expect(parseMeasurement('175 centimeters')).toMatchObject({ value: 175, unit: 'cm' });
    expect(parseMeasurement('5’11”')).toMatchObject({ value: 71, unit: 'in', type: 'height' });
    expect(parseMeasurement('1/2 ft')).toMatchObject({ value: 0.5, unit: 'ft' });
    expect(parseMeasurement('1 1/2 ft')).toMatchObject({ value: 1.5, unit: 'ft' });
    expect(parseMeasurement('1.5/2 ft')).toBeNull();
    expect(parseMeasurement('180 ponds', { fuzzy: true })).toMatchObject({
      value: 180,
      unit: 'lb',
    });
    expect(parseMeasurement('5 ft −11 in')).toMatchObject({ value: 71, unit: 'in' });
    expect(parseMeasurement('five foot ten')).toMatchObject({ value: 70, unit: 'in' });
    expect(parseMeasurement('in: 70')).toMatchObject({ value: 70, unit: 'in' });
    expect(parseMeasurement('m: 2')).toMatchObject({ value: 2, unit: 'm' });
    expect(parseMeasurement('in 70')).toBeNull();
    expect(parseMeasurement('m 2')).toBeNull();
    expect(counts()).toEqual({ regex: 0, map: 0, set: 0 });
  });

  it.each([
    ['a non-ASCII word', '5 kg é', null, '6 kg ö', null],
    [
      'a non-ASCII dash',
      '5 ft —11 in',
      { value: 71, unit: 'in' },
      '6 ft –2 in',
      { value: 74, unit: 'in' },
    ],
    ['a Unicode number', '5 kg ²', null, '6 kg ³', null],
    ['a letter after an ASCII word', '5 kg aé', null, '6 kg bö', null],
    ['a mark before a joined unit', '5’5ft6', null, '6”6ft7', null],
  ] as const)(
    'reads %s the same way in the first call and in a later call',
    async (_label, first, firstExpected, second, secondExpected) => {
      vi.resetModules();
      const { parseMeasurement } = await import('../src');
      const read = (raw: string): object | null => {
        const result = parseMeasurement(raw);
        return result && { value: result.value, unit: result.unit };
      };
      expect(read(first)).toEqual(firstExpected);
      expect(read(second)).toEqual(secondExpected);
      expect(read(first)).toEqual(firstExpected);
    }
  );

  it('distinguishes Unicode letters, numbers, and dashes', async () => {
    vi.resetModules();
    const { tokenTags } = await import('./tokenView');
    expect(tokenTags('²')).toEqual(['other']);
    expect(tokenTags('é5ft6')).toEqual(['other']);
    expect(tokenTags('€5ft6')).toEqual(['other', 'int:5:1', 'unit:ft', 'int:6:1']);
    expect(tokenTags('a² 1/2')).toEqual(['other', 'dec:0.5']);
    expect(tokenTags('aé 1/2')).toEqual(['other', 'int:1:1', '/', 'int:2:1']);
    expect(tokenTags('—')).toEqual(['udash']);
  });
});
