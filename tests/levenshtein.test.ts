import { describe, it, expect } from 'vitest';
import { oneEdit } from '../src/units';

function levenshtein(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++)
      next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + (a[i] === b[j] ? 0 : 1)));
    row = next;
  }
  return row[b.length];
}

describe('levenshtein', () => {
  describe('identical strings', () => {
    it('returns 0 for empty strings', () => {
      expect(levenshtein('', '')).toBe(0);
    });

    it('returns 0 for identical strings', () => {
      expect(levenshtein('hello', 'hello')).toBe(0);
      expect(levenshtein('test', 'test')).toBe(0);
      expect(levenshtein('12345', '12345')).toBe(0);
    });
  });

  describe('single character differences', () => {
    it('handles single character insertions', () => {
      expect(levenshtein('cat', 'cats')).toBe(1);
      expect(levenshtein('dog', 'dogs')).toBe(1);
      expect(levenshtein('', 'a')).toBe(1);
    });

    it('handles single character deletions', () => {
      expect(levenshtein('cats', 'cat')).toBe(1);
      expect(levenshtein('dogs', 'dog')).toBe(1);
      expect(levenshtein('a', '')).toBe(1);
    });

    it('handles single character substitutions', () => {
      expect(levenshtein('cat', 'cut')).toBe(1);
      expect(levenshtein('dog', 'dig')).toBe(1);
      expect(levenshtein('a', 'b')).toBe(1);
    });
  });

  describe('multiple character differences', () => {
    it('handles multiple character insertions', () => {
      expect(levenshtein('cat', 'catch')).toBe(2);
      expect(levenshtein('dog', 'doing')).toBe(2);
      expect(levenshtein('', 'ab')).toBe(2);
    });

    it('handles multiple character deletions', () => {
      expect(levenshtein('catch', 'cat')).toBe(2);
      expect(levenshtein('doing', 'dog')).toBe(2);
      expect(levenshtein('ab', '')).toBe(2);
    });

    it('handles multiple character substitutions', () => {
      expect(levenshtein('book', 'cook')).toBe(1);
      expect(levenshtein('test', 'tent')).toBe(1);
      expect(levenshtein('hello', 'hallo')).toBe(1);
    });

    it('handles mixed operations', () => {
      expect(levenshtein('kitten', 'sitting')).toBe(3);
      expect(levenshtein('saturday', 'sunday')).toBe(3);
      expect(levenshtein('feet', 'feetxx')).toBe(2);
    });
  });

  describe('edge cases', () => {
    it('handles completely different strings', () => {
      expect(levenshtein('abc', 'xyz')).toBe(3);
      expect(levenshtein('hello', 'world')).toBe(4);
    });

    it('handles strings of very different lengths', () => {
      expect(levenshtein('a', 'abcdef')).toBe(5);
      expect(levenshtein('abcdef', 'a')).toBe(5);
    });

    it('handles case sensitivity', () => {
      expect(levenshtein('hello', 'Hello')).toBe(1);
      expect(levenshtein('WORLD', 'world')).toBe(5);
    });
  });
});

describe('oneEdit', () => {
  it('returns true for identical strings', () => {
    expect(oneEdit('', '')).toBe(true);
    expect(oneEdit('a', 'a')).toBe(true);
    expect(oneEdit('feet', 'feet')).toBe(true);
  });

  it('returns true for single insertions and deletions at start, middle, and end', () => {
    expect(oneEdit('', 'a')).toBe(true);
    expect(oneEdit('a', '')).toBe(true);
    expect(oneEdit('cat', 'xcat')).toBe(true);
    expect(oneEdit('xcat', 'cat')).toBe(true);
    expect(oneEdit('cat', 'cxat')).toBe(true);
    expect(oneEdit('cxat', 'cat')).toBe(true);
    expect(oneEdit('cat', 'cats')).toBe(true);
    expect(oneEdit('cats', 'cat')).toBe(true);
  });

  it('returns true for single substitutions at start, middle, and end', () => {
    expect(oneEdit('a', 'b')).toBe(true);
    expect(oneEdit('cat', 'bat')).toBe(true);
    expect(oneEdit('cat', 'cut')).toBe(true);
    expect(oneEdit('cat', 'car')).toBe(true);
  });

  it('returns false for two or more edits', () => {
    expect(oneEdit('', 'ab')).toBe(false);
    expect(oneEdit('ab', '')).toBe(false);
    expect(oneEdit('cat', 'catch')).toBe(false);
    expect(oneEdit('catch', 'cat')).toBe(false);
    expect(oneEdit('cat', 'xcatx')).toBe(false);
    expect(oneEdit('xcatx', 'cat')).toBe(false);
    expect(oneEdit('cat', 'dog')).toBe(false);
    expect(oneEdit('ab', 'ba')).toBe(false);
    expect(oneEdit('cat', 'xats')).toBe(false);
    expect(oneEdit('xats', 'cat')).toBe(false);
    expect(oneEdit('cat', 'cutx')).toBe(false);
    expect(oneEdit('cutx', 'cat')).toBe(false);
    expect(oneEdit('feet', 'fxxt')).toBe(false);
    expect(oneEdit('😀', '')).toBe(false);
  });

  it('handles UTF-16 surrogate pairs consistently with levenshtein', () => {
    expect(oneEdit('😀', '😁')).toBe(true);
    expect(oneEdit('f😀et', 'f😁et')).toBe(true);
    expect(oneEdit('😀', '𝄞')).toBe(false);
  });

  it('agrees with levenshtein(a, b) <= 1 across pairs of short and Unicode strings', () => {
    const sample = [
      '',
      'a',
      'b',
      'ab',
      'ba',
      'aa',
      'abc',
      'axc',
      'abx',
      'xbc',
      'abcd',
      'xabc',
      'axbc',
      'abxc',
      'abcx',
      'feet',
      'fett',
      'foots',
      'fxxt',
      '′',
      '″',
      'a′',
      'é',
      'e',
      '😀',
      '😁',
      '𝄞',
    ];
    const mismatches = sample.flatMap(a =>
      sample
        .filter(b => oneEdit(a, b) !== levenshtein(a, b) <= 1)
        .map(b => `${JSON.stringify(a)} vs ${JSON.stringify(b)}`)
    );
    expect(mismatches).toEqual([]);
  });
});
