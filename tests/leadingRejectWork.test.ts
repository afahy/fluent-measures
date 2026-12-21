import { describe, expect, it, vi } from 'vitest';
import { parseMeasurement, type ParseOptions } from '../src';
import * as tokenizeModule from '../src/tokenize';

describe('early rejection skips tokenization', () => {
  it.each([
    ['', {}],
    ['   \t\n\r\v\f\u00A0\u3000', {}],
    [';5 ft', {}],
    [';'.repeat(200_000) + 'x kg-70.5', { maxLength: Infinity }, '200k semicolons'],
    ['-5 ft', {}],
    ['+5 ft', {}],
    ['/5 ft', {}],
    ['#150', {}],
    ['_kg 70', {}],
    ['＿kg 70', {}],
    ['..5 kg', {}],
    ['.a', {}],
    [',a', {}],
    ['. ', {}],
    [', ', {}],
    ['．a', {}],
    ['，a', {}],
    ['"5\'11"', {}],
    ['"5′11″"', {}],
    ["'5′11″'", {}],
    ["＂5'11＂", {}],
    ["＇5'11＇", {}],
    ['′5', {}],
    ['″72', {}],
    ['´5', {}],
    ['ʹ5', {}],
    ['ʺ72', {}],
    ['“5′11″”', {}],
    ['‘5’ 11″', {}],
    ['„5 ft 11”', {}],
    ['‚5 ft 11’', {}],
    ['−5 ft', {}],
    ['﹣5 ft', {}],
    ['－5 ft', {}],
    ['；5 ft', {}],
    ['hello world nothing here', {}],
    ['and 5 ft', {}],
    ['half kg', {}],
    ['age=28, kg=72', {}],
    ['fet 5', {}],
    ['fourty kg', {}],
    ['ninty kg', {}],
    ['kilgrm 70', {}],
    ['heavy 70 kg', { fuzzy: true }],
    ['zebra 70 kg', { fuzzy: true }],
    ['x5 70 kg', { fuzzy: true }],
    ['x'.repeat(200_000), { maxLength: Infinity }, '200k letters'],
    [`${'x'.repeat(200_000)}é`, { maxLength: Infinity }, '200k letters + non-ASCII'],
    [`f${'a'.repeat(200_000)}`, { fuzzy: true, maxLength: Infinity }, '200k fuzzy word'],
    [`${'a'.repeat(14)}é`, {}],
    ['from 5 ft', { fuzzy: true }],
    ['item 5 ft', { fuzzy: true }],
    ['cat 5 ft', { fuzzy: true }],
    ['man 5 ft', { fuzzy: true }],
    ['pet 5 ft', { fuzzy: true }],
    ['key 5 ft', { fuzzy: true }],
    ['重 70 kg', {}],
    ['😀 70 kg', {}],
    ['\u0008 5 ft', {}],
    ['\u000E 5 ft', {}],
    ['\u007F 5 ft', {}],
    ['x\u007F 5 ft', {}],
    ['\u00A1 5 ft', {}],
    ['\uFF00 5 ft', {}],
    ['\uFF5F 5 ft', {}],
  ] as [string, ParseOptions, string?][])(
    'rejects case %# before opening the tokenizer',
    (raw, options) => {
      const open = vi.spyOn(tokenizeModule, 'openTokens');
      try {
        expect(parseMeasurement(raw, options)).toBeNull();
        expect(open).not.toHaveBeenCalled();
      } finally {
        open.mockRestore();
      }
    }
  );
});

describe('lazy scanning bounds token reads on valid-prefix invalid inputs', () => {
  it.each([
    ['kg-1;'.repeat(120_000), {}],
    ['kg-1;'.repeat(120_000), { fuzzy: true }],
    ['1’'.repeat(100_000), {}],
    [`I'm sorry ${'word '.repeat(20_000)}`, {}],
    [`a quick brown fox ${'word '.repeat(20_000)}`, {}],
    [`in the middle ${'word '.repeat(20_000)}`, {}],
    [`(hello ${'word '.repeat(20_000)})`, {}],
    [`12 stone ${'word '.repeat(20_000)}`, {}],
  ] as [string, ParseOptions][])(
    'scans only a small prefix of tokens for case %#',
    (raw, options) => {
      const adv = vi.spyOn(tokenizeModule, 'advance');
      const peek = vi.spyOn(tokenizeModule, 'peekKind');
      const close = vi.spyOn(tokenizeModule, 'closeTokens');
      try {
        expect(parseMeasurement(raw, { ...options, maxLength: Infinity })).toBeNull();
        expect(adv.mock.calls.length + peek.mock.calls.length).toBeGreaterThan(0);
        expect(adv.mock.calls.length + peek.mock.calls.length).toBeLessThan(20);
        expect(close).toHaveBeenCalledTimes(1);
      } finally {
        adv.mockRestore();
        peek.mockRestore();
        close.mockRestore();
      }
    }
  );
});

describe('early admission preserves legacy quirky prefixes', () => {
  it.each([
    ['↉-5', { type: 'height' }],
    ['ft.5', {}],
    ['inch5 5', { fuzzy: true }],
    ['kilo5.5', { fuzzy: true }],
    ['kil5.5', { fuzzy: true }],
    ['poun..5', { fuzzy: true }],
  ] as [string, ParseOptions][])('admits %j to the tokenizer', (raw, options) => {
    const open = vi.spyOn(tokenizeModule, 'openTokens');
    try {
      expect(parseMeasurement(raw, options)).not.toBeNull();
      expect(open).toHaveBeenCalledTimes(1);
    } finally {
      open.mockRestore();
    }
  });
});

describe('lazy chunking bounds characters scanned on valid-prefix invalid inputs', () => {
  it.each([
    ['kg-1;'.repeat(120_000), {}, 0],
    [`kg-1;${'a'.repeat(10_000)}`, {}, 0],
    ['1’'.repeat(100_000), {}, 0],
    [`ｋg-1;${'a'.repeat(10_000)}`, {}, 64],
    ['kg-1;'.repeat(120_000), { fuzzy: true }, 0],
    [`kg-1;${'a'.repeat(10_000)}`, { fuzzy: true }, 0],
    [`70 kg ;${'1'.repeat(10_000)}`, { fuzzy: true }, 0],
  ] as [string, ParseOptions, number][])(
    'scans bounded chunks and characters for case %#',
    (raw, options, expectedMaxEnd) => {
      let maxEnd = 0;
      let maxReadIdx = -1;
      const originalSlice = String.prototype.slice;
      const originalCharCodeAt = String.prototype.charCodeAt;
      const sliceSpy = vi.spyOn(String.prototype, 'slice').mockImplementation(function (
        this: string,
        start?: number,
        end?: number
      ) {
        if (this === raw) {
          maxEnd = Math.max(maxEnd, end ?? this.length);
        }
        return originalSlice.call(this, start, end);
      });
      const charSpy = vi.spyOn(String.prototype, 'charCodeAt').mockImplementation(function (
        this: string,
        index: number
      ) {
        if (this === raw && index > maxReadIdx) maxReadIdx = index;
        return originalCharCodeAt.call(this, index);
      });
      try {
        expect(parseMeasurement(raw, { ...options, maxLength: Infinity })).toBeNull();
        expect(maxEnd).toBe(expectedMaxEnd);
        expect(maxReadIdx).toBeGreaterThanOrEqual(0);
        expect(maxReadIdx).toBeLessThan(64);
      } finally {
        sliceSpy.mockRestore();
        charSpy.mockRestore();
      }
    }
  );

  it.each([
    [`5 ft (${'é'.repeat(2000)}`, { type: 'weight', maxLength: Infinity }],
    [`70 kg (${'é'.repeat(2000)}`, { type: 'height', maxLength: Infinity }],
  ] as [string, ParseOptions][])(
    'scans an unclosed trailing bracket run only once for case %#',
    (raw, options) => {
      let reads = 0;
      const originalCharCodeAt = String.prototype.charCodeAt;
      const charSpy = vi.spyOn(String.prototype, 'charCodeAt').mockImplementation(function (
        this: string,
        index: number
      ) {
        if (this === raw) reads++;
        return originalCharCodeAt.call(this, index);
      });
      try {
        expect(parseMeasurement(raw, options)).toBeNull();
        expect(reads).toBeLessThan(3000);
      } finally {
        charSpy.mockRestore();
      }
    }
  );
});

describe('tokenizer cleanup on normalization error', () => {
  it('closes module state when chunk normalization throws in parseMeasurement', () => {
    const close = vi.spyOn(tokenizeModule, 'closeTokens');
    const fromCharCode = vi.spyOn(String, 'fromCharCode').mockImplementationOnce(() => {
      throw new Error('boom');
    });
    try {
      expect(() => parseMeasurement('５ kg')).toThrow('boom');
      expect(close).toHaveBeenCalledTimes(1);
      expect(parseMeasurement('5 ft')).toMatchObject({ value: 5, unit: 'ft' });
    } finally {
      fromCharCode.mockRestore();
      close.mockRestore();
    }
  });

  it('releases module buffers after tokenize returns or throws', () => {
    const fromCharCode = vi.spyOn(String, 'fromCharCode').mockImplementationOnce(() => {
      throw new Error('boom');
    });
    try {
      expect(() => tokenizeModule.tokenize('５ kg')).toThrow('boom');
      expect(tokenizeModule.curKind()).toBe(tokenizeModule.T_EOF);
      expect(tokenizeModule.tokenize('5 ft')).toEqual([
        { kind: tokenizeModule.T_INT, value: 5, meta: 1 << 4 },
        { kind: tokenizeModule.T_UNIT, value: tokenizeModule.U_FT, meta: 0 },
      ]);
      expect(tokenizeModule.curKind()).toBe(tokenizeModule.T_EOF);
    } finally {
      fromCharCode.mockRestore();
    }
  });
});
