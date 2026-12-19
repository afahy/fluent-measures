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
      const read = vi.spyOn(tokenizeModule, 'tokenAt');
      const close = vi.spyOn(tokenizeModule, 'closeTokens');
      try {
        expect(parseMeasurement(raw, { ...options, maxLength: Infinity })).toBeNull();
        expect(read.mock.calls.length).toBeGreaterThan(0);
        expect(read.mock.calls.length).toBeLessThan(20);
        expect(close).toHaveBeenCalledTimes(1);
      } finally {
        read.mockRestore();
        close.mockRestore();
      }
    }
  );
});
