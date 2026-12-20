import { describe, expect, it, vi } from 'vitest';
import { parseMeasurement, type ParseOptions } from '../src';
import * as unitMatcher from '../src/matchUnit';
import * as numbers from '../src/wordsToNumber';

describe('complete-entry number work', () => {
  it.each([8, 16, 32])('bounds prefix-compound work for %i repeated values', count => {
    const raw = `ft ${'1 '.repeat(count)}1`;
    const parser = vi.spyOn(numbers, 'readNumberTokens');
    try {
      expect(parseMeasurement(raw)).toBeNull();
      expect(parser.mock.calls.length).toBeGreaterThan(0);
      const chars = parser.mock.calls.reduce((sum, [phrase]) => sum + phrase.join(' ').length, 0);
      expect(chars).toBeLessThan(raw.length * 4);
    } finally {
      parser.mockRestore();
    }
  });
  it.each([8, 16, 32])('bounds bare-pair work for %i repeated conjunctions', count => {
    const raw = `5 ft ${'1 and '.repeat(count)}1 pounds`;
    const parser = vi.spyOn(numbers, 'readNumberTokens');
    try {
      expect(parseMeasurement(raw, { type: 'height' })).toBeNull();
      expect(parser.mock.calls.length).toBeGreaterThan(0);
      const chars = parser.mock.calls.reduce((sum, [phrase]) => sum + phrase.join(' ').length, 0);
      expect(chars).toBeLessThan(raw.length * 4);
    } finally {
      parser.mockRestore();
    }
  });
  it.each([8, 16, 32])('bounds decimal split work for %i repeated values', count => {
    expect.hasAssertions();
    const parser = vi.spyOn(numbers, 'readNumberTokens');
    try {
      for (const raw of [
        `ft ${'1 '.repeat(count)}eleven point five`,
        `5 ft ${'1 and '.repeat(count)}one point five pounds`,
      ]) {
        parser.mockClear();
        expect(parseMeasurement(raw, { type: 'height' })).toBeNull();
        expect(parser.mock.calls.length).toBeGreaterThan(0);
        const chars = parser.mock.calls.reduce((sum, [phrase]) => sum + phrase.join(' ').length, 0);
        expect(chars).toBeLessThan(raw.length * 4);
      }
    } finally {
      parser.mockRestore();
    }
  });
});

describe('complete prefix-pair reader work', () => {
  it.each([8, 16, 32])('bounds prefix-pair work for %i conjunctions', count => {
    expect.hasAssertions();
    const reader = vi.spyOn(numbers, 'readNumberTokens');
    try {
      for (const prefix of ['kg 1 and ', 'cm: 1 and ']) {
        reader.mockClear();
        const raw = prefix + '1 and '.repeat(count) + '1 pounds';
        expect(parseMeasurement(raw, { type: 'weight' })).toBeNull();
        expect(reader.mock.calls.length).toBeGreaterThan(0);
        const chars = reader.mock.calls.reduce((sum, [tokens]) => sum + tokens.join(' ').length, 0);
        expect(chars).toBeLessThan(raw.length * 4);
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
    const reader = vi.spyOn(numbers, 'readNumberTokens');
    try {
      expect(parseMeasurement(raw)).toEqual({
        value,
        unit,
        type,
        raw,
        matches: [{ value, unit }],
      });
      expect(reader.mock.calls.length).toBeGreaterThan(0);
      expect(reader.mock.calls.filter(([tokens]) => tokens.length > 0)).toHaveLength(1);
    } finally {
      reader.mockRestore();
    }
  });

  it.each([
    ['kg 72.5.', 72.5, 'kg', 'weight', '72.5'],
    ['kg: ½.', 0.5, 'kg', 'weight', '0.5'],
  ] as const)(
    'reads standalone digit prefix scalar %s once via parseDecimal without readNumberTokens',
    (raw, value, unit, type, token) => {
      const reader = vi.spyOn(numbers, 'readNumberTokens');
      const decimal = vi.spyOn(numbers, 'parseDecimal');
      try {
        expect(parseMeasurement(raw)).toEqual({
          value,
          unit,
          type,
          raw,
          matches: [{ value, unit }],
        });
        expect(reader).not.toHaveBeenCalled();
        expect(decimal).toHaveBeenCalledTimes(1);
        expect(decimal).toHaveBeenCalledWith(token);
      } finally {
        reader.mockRestore();
        decimal.mockRestore();
      }
    }
  );
});

describe('marked compound reader work', () => {
  it.each(['5´11´´', 'about 5´11´´', '5′ (11″)', 'about 5\' (11")', "about 5' (11'')"])(
    'reads each complete numeric part once in %s',
    raw => {
      const reader = vi.spyOn(numbers, 'readNumberTokens');
      const decimal = vi.spyOn(numbers, 'parseDecimal');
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
        expect(reader).not.toHaveBeenCalled();
        expect(decimal).toHaveBeenCalledTimes(2);
        expect(decimal.mock.calls.reduce((sum, [token]) => sum + token.length, 0)).toBe(3);
      } finally {
        reader.mockRestore();
        decimal.mockRestore();
      }
    }
  );

  it.each(['5\'11"', "5'11''", '5′11″', 'about 5′11″', '5’11”', 'about 5\'11"', "about 5'11''"])(
    'reads marked compound %s on the fast path',
    raw => {
      const reader = vi.spyOn(numbers, 'readNumberTokens');
      const decimal = vi.spyOn(numbers, 'parseDecimal');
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
        expect(reader).not.toHaveBeenCalled();
        expect(decimal).not.toHaveBeenCalled();
      } finally {
        reader.mockRestore();
        decimal.mockRestore();
      }
    }
  );
});

describe('earlier prefix numeric failure reader work', () => {
  it.each([
    ['ft five eleven and weight 70 kg', 71, 'in', 5, 11, 1],
    ['ft five eleven and a half and weight 70 kg', 71.5, 'in', 5, 11.5, 1],
    ['ft a hundred and five eleven and weight 70 kg', 1271, 'in', 105, 11, 3],
    ['ft zero eleven and weight 70 kg', 11, 'in', 0, 11, 1],
    ['m: one 80 and weight 70 kg', 180, 'cm', 1, 80, 1],
  ] as const)(
    'keeps supplied indices and one bounded split for %s',
    (raw, value, unit, large, small, invalidAt) => {
      const reader = vi.spyOn(numbers, 'readNumberTokens');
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
        expect(reader.mock.results[0].value).toEqual({ value: null, invalidAt });
        expect(
          reader.mock.calls.filter(([tokens]) => tokens.length > 0).length
        ).toBeLessThanOrEqual(6);
        const chars = reader.mock.calls.reduce((sum, [tokens]) => sum + tokens.join(' ').length, 0);
        expect(chars).toBeLessThan(raw.length * 4);
      } finally {
        reader.mockRestore();
      }
    }
  );

  it.each([8, 16, 32])('bounds invalid prefix pairs with %i repeated tokens', count => {
    expect.hasAssertions();
    const reader = vi.spyOn(numbers, 'readNumberTokens');
    try {
      for (const raw of [
        `ft ${'1 '.repeat(count)}1 and weight 70 kg`,
        `ft five eleven ${'and '.repeat(count)}weight 70 kg`,
      ]) {
        reader.mockClear();
        expect(parseMeasurement(raw, { type: 'weight' })).toBeNull();
        expect(reader.mock.calls.length).toBeGreaterThan(0);
        const chars = reader.mock.calls.reduce((sum, [tokens]) => sum + tokens.join(' ').length, 0);
        expect(chars).toBeLessThan(raw.length * 4);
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
    const reader = vi.spyOn(numbers, 'readNumberTokens');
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
      expect(reader.mock.calls.length).toBeGreaterThan(0);
      expect(reader.mock.calls.filter(([tokens]) => tokens.length > 0)).toHaveLength(3);
      const chars = reader.mock.calls.reduce((sum, [tokens]) => sum + tokens.join(' ').length, 0);
      expect(chars).toBeLessThan(raw.length * 4);
    } finally {
      reader.mockRestore();
    }
  });

  it.each([8, 16, 32])('bounds malformed anchored compounds with %i conjunctions', count => {
    const raw = `m: one and ${'eighty and '.repeat(count)}five cm`;
    const reader = vi.spyOn(numbers, 'readNumberTokens');
    try {
      expect(parseMeasurement(raw)).toBeNull();
      expect(reader.mock.calls.length).toBeGreaterThan(0);
      const chars = reader.mock.calls.reduce((sum, [tokens]) => sum + tokens.join(' ').length, 0);
      expect(chars).toBeLessThan(raw.length * 4);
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
  ])('reads the three numeric parts once in %s', raw => {
    const reader = vi.spyOn(numbers, 'readNumberTokens');
    const decimal = vi.spyOn(numbers, 'parseDecimal');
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
      expect(reader).not.toHaveBeenCalled();
      expect(decimal).toHaveBeenCalledTimes(3);
      expect(decimal.mock.calls.reduce((sum, [token]) => sum + token.length, 0)).toBe(5);
    } finally {
      reader.mockRestore();
      decimal.mockRestore();
    }
  });
});

describe('fast-path boundary and non-numeric reader work', () => {
  it.each(['kg .', '. kg', 'foo kg'])('skips readNumberTokens for non-numeric start in %s', raw => {
    const reader = vi.spyOn(numbers, 'readNumberTokens');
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
  ] as const)('reads hyphenated digit-unit %s on the fast path', (raw, value, unit, type) => {
    const reader = vi.spyOn(numbers, 'readNumberTokens');
    const decimal = vi.spyOn(numbers, 'parseDecimal');
    try {
      expect(parseMeasurement(raw)).toEqual({
        value,
        unit,
        type,
        raw,
        matches: [{ value, unit }],
      });
      expect(reader).not.toHaveBeenCalled();
      expect(decimal).not.toHaveBeenCalled();
    } finally {
      reader.mockRestore();
      decimal.mockRestore();
    }
  });

  it.each([
    ['5-㎏', 5, 'kg', 'weight', '5'],
    ['180-㎝', 180, 'cm', 'height', '180'],
  ] as const)(
    'keeps fallback hyphenated digit-unit %s on the digit fast path',
    (raw, value, unit, type, token) => {
      const reader = vi.spyOn(numbers, 'readNumberTokens');
      const decimal = vi.spyOn(numbers, 'parseDecimal');
      try {
        expect(parseMeasurement(raw)).toEqual({
          value,
          unit,
          type,
          raw,
          matches: [{ value, unit }],
        });
        expect(reader).not.toHaveBeenCalled();
        expect(decimal).toHaveBeenCalledTimes(1);
        expect(decimal).toHaveBeenCalledWith(token);
      } finally {
        reader.mockRestore();
        decimal.mockRestore();
      }
    }
  );

  it.each(['5-', '5 -hundred', '5(one)'])(
    'stays on the digit fast path for non-continuing token after digit in %s',
    raw => {
      const reader = vi.spyOn(numbers, 'readNumberTokens');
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
    const reader = vi.spyOn(numbers, 'readNumberTokens');
    try {
      expect(parseMeasurement('ft a hundred and and five')).toBeNull();
      expect(reader.mock.calls.map(([tokens]) => tokens)).toEqual([
        ['hundred', 'and', 'and', 'five'],
        ['hundred'],
        ['and', 'five'],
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
    const reader = vi.spyOn(numbers, 'readNumberTokens');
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
      expect(reader.mock.calls.map(([tokens]) => tokens)).toEqual([['11', 'and', '70']]);

      reader.mockClear();
      expect(parseMeasurement('5 ft in: one and a half one and')).toBeNull();
      expect(reader.mock.calls.map(([tokens]) => tokens)).toEqual([['one'], ['one']]);

      reader.mockClear();
      expect(parseMeasurement('5 ft, one two')).toBeNull();
      expect(reader.mock.calls.map(([tokens]) => tokens)).toEqual([['one', 'two']]);

      reader.mockClear();
      expect(parseMeasurement('5 ft zero')).toBeNull();
      expect(reader.mock.calls.map(([tokens]) => tokens)).toEqual([['zero']]);

      reader.mockClear();
      expect(parseMeasurement('ft and five')).toBeNull();
      expect(reader.mock.calls.map(([tokens]) => tokens)).toEqual([['and', 'five']]);
    } finally {
      reader.mockRestore();
    }
  });

  it('does not probe compound continuation after non-compound first unit', () => {
    const raw = '70 kg, 5\'11"';
    const reader = vi.spyOn(numbers, 'readNumberTokens');
    const decimal = vi.spyOn(numbers, 'parseDecimal');
    try {
      expect(parseMeasurement(raw, { type: 'weight' })).toEqual({
        value: 70,
        unit: 'kg',
        type: 'weight',
        raw,
        matches: [{ value: 70, unit: 'kg' }],
      });
      expect(reader).not.toHaveBeenCalled();
      expect(decimal).toHaveBeenCalledTimes(3);
      expect(decimal.mock.calls.reduce((sum, [token]) => sum + token.length, 0)).toBe(5);
    } finally {
      reader.mockRestore();
      decimal.mockRestore();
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
    const reader = vi.spyOn(numbers, 'readNumberTokens');
    try {
      expect(parseMeasurement(raw, options)).toBeNull();
      const chars = reader.mock.calls.reduce((sum, [tokens]) => sum + tokens.join(' ').length, 0);
      expect(chars).toBeLessThan(raw.length * 4);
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
    'calls readNumberTokens once with no empty compound retries for word scalar %s',
    (raw, value, unit, type) => {
      const reader = vi.spyOn(numbers, 'readNumberTokens');
      try {
        expect(parseMeasurement(raw)).toEqual({
          value,
          unit,
          type,
          raw,
          matches: [{ value, unit }],
        });
        expect(reader).toHaveBeenCalledTimes(1);
        expect(reader.mock.calls.every(([words]) => words.length > 0)).toBe(true);
      } finally {
        reader.mockRestore();
      }
    }
  );

  it.each([
    ['6 ft', 6, 'ft', 'height'],
    ["5'", 5, 'ft', 'height'],
    ['1.80 m', 1.8, 'm', 'height'],
    ['about 6 ft', 6, 'ft', 'height'],
    ["about 5'", 5, 'ft', 'height'],
    ['about 1.80 m', 1.8, 'm', 'height'],
    ['6 ft.', 6, 'ft', 'height'],
    ['180 cm tall', 180, 'cm', 'height'],
  ] as const)(
    'reads digit scalar %s on the fast path without readNumberTokens or parseDecimal',
    (raw, value, unit, type) => {
      const reader = vi.spyOn(numbers, 'readNumberTokens');
      const decimal = vi.spyOn(numbers, 'parseDecimal');
      try {
        expect(parseMeasurement(raw)).toEqual({
          value,
          unit,
          type,
          raw,
          matches: [{ value, unit }],
        });
        expect(reader).not.toHaveBeenCalled();
        expect(decimal).not.toHaveBeenCalled();
      } finally {
        reader.mockRestore();
        decimal.mockRestore();
      }
    }
  );

  it.each([
    ['6 (ft)', 6, 'ft', 'height', ['6']],
    ['5 (′)', 5, 'ft', 'height', ['5']],
    ['1.80 (m)', 1.8, 'm', 'height', ['1.80']],
    ['6. ft', 6, 'ft', 'height', ['6.']],
    ['180 ㎝ tall', 180, 'cm', 'height', ['180']],
  ] as const)(
    'reads standalone digit scalar %s without readNumberTokens or empty retries',
    (raw, value, unit, type, tokens) => {
      const reader = vi.spyOn(numbers, 'readNumberTokens');
      const decimal = vi.spyOn(numbers, 'parseDecimal');
      try {
        expect(parseMeasurement(raw)).toEqual({
          value,
          unit,
          type,
          raw,
          matches: [{ value, unit }],
        });
        expect(reader).not.toHaveBeenCalled();
        expect(decimal.mock.calls.map(([token]) => token)).toEqual(tokens);
      } finally {
        reader.mockRestore();
        decimal.mockRestore();
      }
    }
  );

  it.each([
    ['180 lbs (5 ft)', { type: 'height' }, 5, 'ft', 'height', ['180', '5']],
    ['70 kg [1.80 m]', { type: 'height' }, 1.8, 'm', 'height', ['70', '1.80']],
    ['70 kg, 6 ft', { type: 'height' }, 6, 'ft', 'height', ['70', '6']],
  ] as const)(
    'avoids empty compound retries at inner and pair limits for digits in %s',
    (raw, options, value, unit, type, tokens) => {
      const reader = vi.spyOn(numbers, 'readNumberTokens');
      const decimal = vi.spyOn(numbers, 'parseDecimal');
      const unitSpy = vi.spyOn(unitMatcher, 'matchAnyUnit');
      try {
        expect(parseMeasurement(raw, options)).toEqual({
          value,
          unit,
          type,
          raw,
          matches: [{ value, unit }],
        });
        expect(reader).not.toHaveBeenCalled();
        expect(decimal.mock.calls.map(([token]) => token)).toEqual(tokens);
        expect(unitSpy.mock.calls.map(([word]) => word)).not.toContain(')');
        expect(unitSpy.mock.calls.map(([word]) => word)).not.toContain(']');
      } finally {
        reader.mockRestore();
        decimal.mockRestore();
        unitSpy.mockRestore();
      }
    }
  );

  it.each([
    ['eighty kg (five ft)', { type: 'height' }, 5, 'ft', 'height'],
    ['seventy kg, six ft', { type: 'height' }, 6, 'ft', 'height'],
  ] as const)(
    'avoids empty compound retries at inner and pair limits for words in %s',
    (raw, options, value, unit, type) => {
      const reader = vi.spyOn(numbers, 'readNumberTokens');
      try {
        expect(parseMeasurement(raw, options)).toEqual({
          value,
          unit,
          type,
          raw,
          matches: [{ value, unit }],
        });
        expect(reader).toHaveBeenCalledTimes(2);
        expect(reader.mock.calls.every(([words]) => words.length > 0)).toBe(true);
      } finally {
        reader.mockRestore();
      }
    }
  );
});
