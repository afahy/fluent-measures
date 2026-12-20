import { describe, expect, it, vi } from 'vitest';
import { parseMeasurement, type ParseOptions } from '../src';
import * as numberSpan from '../src/numberSpan';
import * as tokenizer from '../src/tokenize';

const spanWork = (calls: readonly (readonly [number, number])[]): number =>
  calls.reduce((sum, [start, end]) => sum + (end - start), 0);
const tokenWorkLimit = (raw: string): number => tokenizer.tokenize(raw).length * 4;

describe('complete-entry number work', () => {
  it.each([8, 16, 32])('bounds prefix-compound work for %i repeated values', count => {
    const raw = `ft ${'1 '.repeat(count)}1`;
    const parser = vi.spyOn(numberSpan, 'readNumberSpan');
    try {
      expect(parseMeasurement(raw)).toBeNull();
      expect(parser.mock.calls.length).toBeGreaterThan(0);
      expect(spanWork(parser.mock.calls)).toBeLessThan(tokenWorkLimit(raw));
    } finally {
      parser.mockRestore();
    }
  });
  it.each([8, 16, 32])('bounds bare-pair work for %i repeated conjunctions', count => {
    const raw = `5 ft ${'1 and '.repeat(count)}1 pounds`;
    const parser = vi.spyOn(numberSpan, 'readNumberSpan');
    try {
      expect(parseMeasurement(raw, { type: 'height' })).toBeNull();
      expect(parser.mock.calls.length).toBeGreaterThan(0);
      expect(spanWork(parser.mock.calls)).toBeLessThan(tokenWorkLimit(raw));
    } finally {
      parser.mockRestore();
    }
  });
  it.each([8, 16, 32])('bounds decimal split work for %i repeated values', count => {
    expect.hasAssertions();
    const parser = vi.spyOn(numberSpan, 'readNumberSpan');
    try {
      for (const raw of [
        `ft ${'1 '.repeat(count)}eleven point five`,
        `5 ft ${'1 and '.repeat(count)}one point five pounds`,
      ]) {
        parser.mockClear();
        expect(parseMeasurement(raw, { type: 'height' })).toBeNull();
        expect(parser.mock.calls.length).toBeGreaterThan(0);
        expect(spanWork(parser.mock.calls)).toBeLessThan(tokenWorkLimit(raw));
      }
    } finally {
      parser.mockRestore();
    }
  });
});

describe('complete prefix-pair reader work', () => {
  it.each([8, 16, 32])('bounds prefix-pair work for %i conjunctions', count => {
    expect.hasAssertions();
    const reader = vi.spyOn(numberSpan, 'readNumberSpan');
    try {
      for (const prefix of ['kg 1 and ', 'cm: 1 and ']) {
        reader.mockClear();
        const raw = prefix + '1 and '.repeat(count) + '1 pounds';
        expect(parseMeasurement(raw, { type: 'weight' })).toBeNull();
        expect(reader.mock.calls.length).toBeGreaterThan(0);
        expect(spanWork(reader.mock.calls)).toBeLessThan(tokenWorkLimit(raw));
      }
    } finally {
      reader.mockRestore();
    }
  });
});

describe('complete prefix scalar reader work', () => {
  it.each([
    ['kg seventy two', 72, 'kg', 'weight'],
    ['kg seventy two.', 72, 'kg', 'weight'],
    ['m: one point eight', 1.8, 'm', 'height'],
    ['ft five', 5, 'ft', 'height'],
    ['ft a hundred and five', 105, 'ft', 'height'],
    ['ft five and a half', 5.5, 'ft', 'height'],
    ['m: one and eighty', 180, 'm', 'height'],
    ['m: one hundred and eighty', 180, 'm', 'height'],
    ['ft twenty and one', 21, 'ft', 'height'],
    ['pounds six and a half', 6.5, 'lb', 'weight'],
    ['pounds two and a half thousand', 2500, 'lb', 'weight'],
  ] as const)('does not reread the successful complete phrase in %s', (raw, value, unit, type) => {
    const reader = vi.spyOn(numberSpan, 'readNumberSpan');
    try {
      expect(parseMeasurement(raw)).toEqual({
        value,
        unit,
        type,
        raw,
        matches: [{ value, unit }],
      });
      expect(reader).toHaveBeenCalledTimes(1);
    } finally {
      reader.mockRestore();
    }
  });

  it.each([
    ['kg 72.5.', 72.5, 'kg', 'weight'],
    ['kg: ½.', 0.5, 'kg', 'weight'],
  ] as const)(
    'reads standalone digit prefix scalar %s directly from typed lanes without readNumberSpan',
    (raw, value, unit, type) => {
      const open = vi.spyOn(tokenizer, 'openTokens');
      const reader = vi.spyOn(numberSpan, 'readNumberSpan');
      try {
        expect(parseMeasurement(raw)).toEqual({
          value,
          unit,
          type,
          raw,
          matches: [{ value, unit }],
        });
        expect(open).toHaveBeenCalledTimes(1);
        expect(reader).not.toHaveBeenCalled();
      } finally {
        open.mockRestore();
        reader.mockRestore();
      }
    }
  );
});

describe('marked compound reader work', () => {
  it.each(['5′11″', 'about 5′11″', '5’11”', 'about 5\'11"', "about 5'11''"])(
    'reads each complete numeric part without readNumberSpan in %s',
    raw => {
      const open = vi.spyOn(tokenizer, 'openTokens');
      const reader = vi.spyOn(numberSpan, 'readNumberSpan');
      try {
        expect(parseMeasurement(raw)).toEqual({
          value: 71,
          unit: 'in',
          type: 'height',
          raw,
          matches: [
            { value: 5, unit: 'ft' },
            { value: 11, unit: 'in' },
          ],
        });
        expect(open).toHaveBeenCalledTimes(1);
        expect(reader).not.toHaveBeenCalled();
      } finally {
        open.mockRestore();
        reader.mockRestore();
      }
    }
  );

  it.each(['5\'11"', "5'11''"])('reads plain ASCII marked compound %s on the fast path', raw => {
    const open = vi.spyOn(tokenizer, 'openTokens');
    const reader = vi.spyOn(numberSpan, 'readNumberSpan');
    try {
      expect(parseMeasurement(raw)).toEqual({
        value: 71,
        unit: 'in',
        type: 'height',
        raw,
        matches: [
          { value: 5, unit: 'ft' },
          { value: 11, unit: 'in' },
        ],
      });
      expect(open).not.toHaveBeenCalled();
      expect(reader).not.toHaveBeenCalled();
    } finally {
      open.mockRestore();
      reader.mockRestore();
    }
  });
});

describe('earlier prefix numeric failure reader work', () => {
  it.each([
    ['ft five eleven and weight 70 kg', 71, 'in', 5, 11, 2],
    ['ft five eleven and a half and weight 70 kg', 71.5, 'in', 5, 11.5, 2],
    ['ft a hundred and five eleven and weight 70 kg', 1271, 'in', 105, 11, 5],
    ['ft zero eleven and weight 70 kg', 11, 'in', 0, 11, 2],
    ['m: one 80 and weight 70 kg', 180, 'cm', 1, 80, 3],
  ] as const)(
    'keeps supplied indices and one bounded split for %s',
    (raw, value, unit, large, small, splitAt) => {
      const reader = vi.spyOn(numberSpan, 'readNumberSpan');
      try {
        expect(parseMeasurement(raw, { type: 'height' })).toEqual({
          value,
          unit,
          type: 'height',
          raw,
          matches: [
            { value: large, unit: unit === 'in' ? 'ft' : 'm' },
            { value: small, unit },
          ],
        });
        expect(reader.mock.calls.length).toBeGreaterThan(0);
        expect(reader.mock.results[0].value).toBeNull();
        expect(reader.mock.calls[1][1]).toBe(splitAt);
        expect(reader.mock.calls.length).toBeLessThanOrEqual(6);
        expect(spanWork(reader.mock.calls)).toBeLessThan(tokenWorkLimit(raw));
      } finally {
        reader.mockRestore();
      }
    }
  );

  it.each([8, 16, 32])('bounds invalid prefix pairs with %i repeated tokens', count => {
    expect.hasAssertions();
    const reader = vi.spyOn(numberSpan, 'readNumberSpan');
    try {
      for (const raw of [
        `ft ${'1 '.repeat(count)}1 and weight 70 kg`,
        `ft five eleven ${'and '.repeat(count)}weight 70 kg`,
      ]) {
        reader.mockClear();
        expect(parseMeasurement(raw, { type: 'weight' })).toBeNull();
        expect(reader.mock.calls.length).toBeGreaterThan(0);
        expect(spanWork(reader.mock.calls)).toBeLessThan(tokenWorkLimit(raw));
      }
    } finally {
      reader.mockRestore();
    }
  });
});

describe('explicit prefix-compound reader work', () => {
  it.each([
    ['m: one and eighty and five cm', 185, 1, 85],
    ['m: one hundred and one and eighty cm', 10180, 101, 80],
    ['m: one hundred and eighty cm', 10080, 100, 80],
  ] as const)('reads only one split with complete parts in %s', (raw, value, meters, cm) => {
    const reader = vi.spyOn(numberSpan, 'readNumberSpan');
    try {
      expect(parseMeasurement(raw)).toEqual({
        value,
        unit: 'cm',
        type: 'height',
        raw,
        matches: [
          { value: meters, unit: 'm' },
          { value: cm, unit: 'cm' },
        ],
      });
      expect(reader).toHaveBeenCalledTimes(3);
      expect(spanWork(reader.mock.calls)).toBeLessThan(tokenWorkLimit(raw));
    } finally {
      reader.mockRestore();
    }
  });

  it.each([8, 16, 32])('bounds malformed anchored compounds with %i conjunctions', count => {
    const raw = `m: one and ${'eighty and '.repeat(count)}five cm`;
    const reader = vi.spyOn(numberSpan, 'readNumberSpan');
    try {
      expect(parseMeasurement(raw)).toBeNull();
      expect(reader.mock.calls.length).toBeGreaterThan(0);
      expect(spanWork(reader.mock.calls)).toBeLessThan(tokenWorkLimit(raw));
    } finally {
      reader.mockRestore();
    }
  });
});

describe('pair reader work', () => {
  it.each([
    '5\'11", 70 kg',
    '5\'11"; 70 kg',
    '5\'11" / 70 kg',
    '5\'11" and 70 kg',
    '5\'11" (70 kg)',
    '5\'11" [70 kg]',
  ])('reads the three numeric parts without readNumberSpan in %s', raw => {
    const open = vi.spyOn(tokenizer, 'openTokens');
    const reader = vi.spyOn(numberSpan, 'readNumberSpan');
    try {
      expect(parseMeasurement(raw, { type: 'height' })).toEqual({
        value: 71,
        unit: 'in',
        type: 'height',
        raw,
        matches: [
          { value: 5, unit: 'ft' },
          { value: 11, unit: 'in' },
        ],
      });
      expect(open).toHaveBeenCalledTimes(1);
      expect(reader).not.toHaveBeenCalled();
    } finally {
      open.mockRestore();
      reader.mockRestore();
    }
  });
});

describe('fast-path boundary and non-numeric reader work', () => {
  it.each(['kg .', '. kg', 'foo kg'])('skips readNumberSpan for non-numeric start in %s', raw => {
    const reader = vi.spyOn(numberSpan, 'readNumberSpan');
    try {
      expect(parseMeasurement(raw)).toBeNull();
      expect(reader).not.toHaveBeenCalled();
    } finally {
      reader.mockRestore();
    }
  });

  it.each([
    ['5-lb', 5, 'lb', 'weight'],
    ['180-lbs', 180, 'lb', 'weight'],
  ] as const)('keeps hyphenated digit-unit %s on the digit fast path', (raw, value, unit, type) => {
    const reader = vi.spyOn(numberSpan, 'readNumberSpan');
    try {
      expect(parseMeasurement(raw)).toEqual({
        value,
        unit,
        type,
        raw,
        matches: [{ value, unit }],
      });
      expect(reader).not.toHaveBeenCalled();
    } finally {
      reader.mockRestore();
    }
  });

  it.each(['5-', '5 -hundred', '5(one)'])(
    'stays on the digit fast path for non-continuing token after digit in %s',
    raw => {
      const reader = vi.spyOn(numberSpan, 'readNumberSpan');
      try {
        expect(parseMeasurement(raw)).toBeNull();
        expect(reader).not.toHaveBeenCalled();
      } finally {
        reader.mockRestore();
      }
    }
  );

  it.each([
    ['1-hundred lbs', 100, 'lb', 'weight'],
    ['5-and-a-half feet', 5.5, 'ft', 'height'],
  ] as const)(
    'falls through from digit fast path for hyphenated phrase %s',
    (raw, value, unit, type) => {
      expect(parseMeasurement(raw)).toEqual({
        value,
        unit,
        type,
        raw,
        matches: [{ value, unit }],
      });
    }
  );

  it('maps single- and multi-hyphen failure boundaries back to token indices', () => {
    expect(parseMeasurement('ft twenty-one five')).toEqual({
      value: 257,
      unit: 'in',
      type: 'height',
      raw: 'ft twenty-one five',
      matches: [
        { value: 21, unit: 'ft' },
        { value: 5, unit: 'in' },
      ],
    });
    expect(parseMeasurement('ft one hundred-and-twenty-one five')).toEqual({
      value: 1457,
      unit: 'in',
      type: 'height',
      raw: 'ft one hundred-and-twenty-one five',
      matches: [
        { value: 121, unit: 'ft' },
        { value: 5, unit: 'in' },
      ],
    });
    expect(parseMeasurement('ft twenty-one point')).toBeNull();
  });

  it('preserves article-offset and repeated-and failure boundaries', () => {
    const reader = vi.spyOn(numberSpan, 'readNumberSpan');
    try {
      expect(parseMeasurement('ft a hundred and and five')).toBeNull();
      expect(reader.mock.calls).toEqual([
        [1, 6],
        [1, 3],
        [4, 6],
      ]);
    } finally {
      reader.mockRestore();
    }
    expect(parseMeasurement('one hundred and twenty and and five lbs')).toBeNull();
    expect(parseMeasurement('ft a hundred and weight 70 kg', { type: 'height' })).toEqual({
      value: 100,
      unit: 'ft',
      type: 'height',
      raw: 'ft a hundred and weight 70 kg',
      matches: [{ value: 100, unit: 'ft' }],
    });
    expect(parseMeasurement('ft a hundred and a half and 70 kg', { type: 'height' })).toEqual({
      value: 100.5,
      unit: 'ft',
      type: 'height',
      raw: 'ft a hundred and a half and 70 kg',
      matches: [{ value: 100.5, unit: 'ft' }],
    });
  });

  it('avoids stale-split retries and duplicate reads in compound fallbacks', () => {
    const reader = vi.spyOn(numberSpan, 'readNumberSpan');
    try {
      expect(parseMeasurement('5 ft 11 and 70 kg', { type: 'height' })).toEqual({
        value: 71,
        unit: 'in',
        type: 'height',
        raw: '5 ft 11 and 70 kg',
        matches: [
          { value: 5, unit: 'ft' },
          { value: 11, unit: 'in' },
        ],
      });
      expect(reader.mock.calls).toEqual([[2, 5]]);

      reader.mockClear();
      expect(parseMeasurement('5 ft in: one and a half one and')).toBeNull();
      expect(reader.mock.calls).toEqual([
        [4, 10],
        [4, 8],
      ]);

      reader.mockClear();
      expect(parseMeasurement('5 ft, one two')).toBeNull();
      expect(reader.mock.calls).toEqual([[3, 5]]);

      reader.mockClear();
      expect(parseMeasurement('5 ft zero')).toBeNull();
      expect(reader.mock.calls).toEqual([[2, 3]]);

      reader.mockClear();
      expect(parseMeasurement('ft and five')).toBeNull();
      expect(reader.mock.calls).toEqual([[1, 3]]);
    } finally {
      reader.mockRestore();
    }
  });

  it('does not probe compound continuation after non-compound first unit', () => {
    const raw = '70 kg, 5\'11"';
    const open = vi.spyOn(tokenizer, 'openTokens');
    const reader = vi.spyOn(numberSpan, 'readNumberSpan');
    try {
      expect(parseMeasurement(raw, { type: 'weight' })).toEqual({
        value: 70,
        unit: 'kg',
        type: 'weight',
        raw,
        matches: [{ value: 70, unit: 'kg' }],
      });
      expect(open).toHaveBeenCalledTimes(1);
      expect(reader).not.toHaveBeenCalled();

      expect(parseMeasurement('5. kg')?.value).toBe(5);
      expect(parseMeasurement('5\'and 11"')?.value).toBe(71);
      expect(reader).not.toHaveBeenCalled();
    } finally {
      open.mockRestore();
      reader.mockRestore();
    }
  });
});

describe('wrapped entry reader work', () => {
  it.each([
    ['"5′11″"', {}],
    ['"5\'11""', {}],
    ['about "5′11″"', {}],
    ["'5′11″'", {}],
    ['"5\'11"', {}],
    ['ft five eleven and (70 kg)', { type: 'height' }],
    ['m: "one and eighty" cm', {}],
    ["m: 'one and eighty' cm", {}],
    ['ft "twenty and one" in', {}],
    ["ft 'twenty and one' in", {}],
    ['"5\'11", 70 kg"', { type: 'height' }],
    ['"5\'11"; 70 kg"', { type: 'height' }],
    ['"5\'11" / 70 kg"', { type: 'height' }],
    ['"5\'11" and 70 kg"', { type: 'height' }],
    ['"5\'11" (70 kg)"', { type: 'height' }],
    ['"5\'11" [70 kg]"', { type: 'height' }],
  ] as const)('rejects %s with %j in bounded work', (raw, options: ParseOptions) => {
    const reader = vi.spyOn(numberSpan, 'readNumberSpan');
    try {
      expect(parseMeasurement(raw, options)).toBeNull();
      expect(spanWork(reader.mock.calls)).toBeLessThan(tokenWorkLimit(raw));
    } finally {
      reader.mockRestore();
    }
  });
});

describe('end-of-input scalar compound guard', () => {
  it.each([
    ['ft five', 5, 'ft', 'height'],
    ['m: one point eight', 1.8, 'm', 'height'],
    ['six ft', 6, 'ft', 'height'],
    ['six ft.', 6, 'ft', 'height'],
    ['one hundred eighty cm tall', 180, 'cm', 'height'],
  ] as const)(
    'calls readNumberSpan once with no empty compound retries for word scalar %s',
    (raw, value, unit, type) => {
      const reader = vi.spyOn(numberSpan, 'readNumberSpan');
      try {
        expect(parseMeasurement(raw)).toEqual({
          value,
          unit,
          type,
          raw,
          matches: [{ value, unit }],
        });
        expect(reader).toHaveBeenCalledTimes(1);
        expect(reader.mock.calls.every(([start, end]) => end > start)).toBe(true);
      } finally {
        reader.mockRestore();
      }
    }
  );

  it.each([
    ['6 ft', 6, 'ft', 'height'],
    ["5'", 5, 'ft', 'height'],
    ['1.80 m', 1.8, 'm', 'height'],
  ] as const)(
    'reads plain ASCII digit scalar %s on the fast path without openTokens or readNumberSpan',
    (raw, value, unit, type) => {
      const open = vi.spyOn(tokenizer, 'openTokens');
      const reader = vi.spyOn(numberSpan, 'readNumberSpan');
      try {
        expect(parseMeasurement(raw)).toEqual({
          value,
          unit,
          type,
          raw,
          matches: [{ value, unit }],
        });
        expect(open).not.toHaveBeenCalled();
        expect(reader).not.toHaveBeenCalled();
      } finally {
        open.mockRestore();
        reader.mockRestore();
      }
    }
  );

  it.each([
    ['about 6 ft', 6, 'ft', 'height'],
    ["about 5'", 5, 'ft', 'height'],
    ['about 1.80 m', 1.8, 'm', 'height'],
    ['6 ft.', 6, 'ft', 'height'],
    ['180 cm tall', 180, 'cm', 'height'],
  ] as const)(
    'reads standalone digit scalar %s without readNumberSpan or empty retries',
    (raw, value, unit, type) => {
      const open = vi.spyOn(tokenizer, 'openTokens');
      const reader = vi.spyOn(numberSpan, 'readNumberSpan');
      try {
        expect(parseMeasurement(raw)).toEqual({
          value,
          unit,
          type,
          raw,
          matches: [{ value, unit }],
        });
        expect(open).toHaveBeenCalledTimes(1);
        expect(reader).not.toHaveBeenCalled();
      } finally {
        open.mockRestore();
        reader.mockRestore();
      }
    }
  );

  it.each([
    ['180 lbs (5 ft)', { type: 'height' }, 5, 'ft', 'height', 6],
    ['70 kg [1.80 m]', { type: 'height' }, 1.8, 'm', 'height', 6],
    ['70 kg, 6 ft', { type: 'height' }, 6, 'ft', 'height', 5],
  ] as const)(
    'avoids empty compound retries at inner and pair limits for digits in %s',
    (raw, options, value, unit, type, eofIndex) => {
      const reader = vi.spyOn(numberSpan, 'readNumberSpan');
      const tokenSpy = vi.spyOn(tokenizer, 'tokenAt');
      try {
        expect(parseMeasurement(raw, options)).toEqual({
          value,
          unit,
          type,
          raw,
          matches: [{ value, unit }],
        });
        expect(reader).not.toHaveBeenCalled();
        const nonEofReads = tokenSpy.mock.calls.map(([idx]) => idx).filter(idx => idx < eofIndex);
        expect(nonEofReads).toEqual(Array.from({ length: eofIndex }, (_, i) => i));
      } finally {
        reader.mockRestore();
        tokenSpy.mockRestore();
      }
    }
  );

  it.each([
    ['5 ft -11', 3],
    ['ft: 5-11', 4],
  ] as const)('skips compound readPart on rejected dash in %s', (raw, maxReadIndex) => {
    const reader = vi.spyOn(numberSpan, 'readNumberSpan');
    const tokenSpy = vi.spyOn(tokenizer, 'tokenAt');
    try {
      expect(parseMeasurement(raw)).toBeNull();
      expect(reader).not.toHaveBeenCalled();
      expect(Math.max(...tokenSpy.mock.calls.map(([idx]) => idx))).toBeLessThanOrEqual(
        maxReadIndex
      );
    } finally {
      reader.mockRestore();
      tokenSpy.mockRestore();
    }
  });

  it.each([
    ['eighty kg (five ft)', { type: 'height' }, 5, 'ft', 'height'],
    ['seventy kg, six ft', { type: 'height' }, 6, 'ft', 'height'],
  ] as const)(
    'avoids empty compound retries at inner and pair limits for words in %s',
    (raw, options, value, unit, type) => {
      const reader = vi.spyOn(numberSpan, 'readNumberSpan');
      try {
        expect(parseMeasurement(raw, options)).toEqual({
          value,
          unit,
          type,
          raw,
          matches: [{ value, unit }],
        });
        expect(reader).toHaveBeenCalledTimes(2);
        expect(reader.mock.calls.every(([start, end]) => end > start)).toBe(true);
      } finally {
        reader.mockRestore();
      }
    }
  );
});
