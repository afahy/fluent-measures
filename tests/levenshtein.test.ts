import { describe, it, expect } from 'vitest';
import { isOneEdit, levenshtein } from '../src/levenshtein';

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

describe('isOneEdit', () => {
  it('returns false for identical strings', () => {
    expect(isOneEdit('', '')).toBe(false);
    expect(isOneEdit('a', 'a')).toBe(false);
    expect(isOneEdit('feet', 'feet')).toBe(false);
  });

  it('returns true for single insertions and deletions at start, middle, and end', () => {
    expect(isOneEdit('', 'a')).toBe(true);
    expect(isOneEdit('a', '')).toBe(true);
    expect(isOneEdit('cat', 'xcat')).toBe(true);
    expect(isOneEdit('xcat', 'cat')).toBe(true);
    expect(isOneEdit('cat', 'cxat')).toBe(true);
    expect(isOneEdit('cxat', 'cat')).toBe(true);
    expect(isOneEdit('cat', 'cats')).toBe(true);
    expect(isOneEdit('cats', 'cat')).toBe(true);
  });

  it('returns true for single substitutions at start, middle, and end', () => {
    expect(isOneEdit('a', 'b')).toBe(true);
    expect(isOneEdit('cat', 'bat')).toBe(true);
    expect(isOneEdit('cat', 'cut')).toBe(true);
    expect(isOneEdit('cat', 'car')).toBe(true);
  });

  it('returns false for two or more edits', () => {
    expect(isOneEdit('', 'ab')).toBe(false);
    expect(isOneEdit('ab', '')).toBe(false);
    expect(isOneEdit('cat', 'catch')).toBe(false);
    expect(isOneEdit('catch', 'cat')).toBe(false);
    expect(isOneEdit('cat', 'xcatx')).toBe(false);
    expect(isOneEdit('xcatx', 'cat')).toBe(false);
    expect(isOneEdit('cat', 'dog')).toBe(false);
    expect(isOneEdit('ab', 'ba')).toBe(false);
    expect(isOneEdit('cat', 'xats')).toBe(false);
    expect(isOneEdit('xats', 'cat')).toBe(false);
    expect(isOneEdit('cat', 'cutx')).toBe(false);
    expect(isOneEdit('cutx', 'cat')).toBe(false);
    expect(isOneEdit('feet', 'fxxt')).toBe(false);
    expect(isOneEdit('😀', '')).toBe(false);
  });

  it('handles UTF-16 surrogate pairs consistently with levenshtein', () => {
    expect(isOneEdit('😀', '😁')).toBe(true);
    expect(isOneEdit('f😀et', 'f😁et')).toBe(true);
    expect(isOneEdit('😀', '𝄞')).toBe(false);
  });

  it('agrees with levenshtein(a, b) === 1 across pairs of short and Unicode strings', () => {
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
        .filter(b => isOneEdit(a, b) !== (levenshtein(a, b) === 1))
        .map(b => `${JSON.stringify(a)} vs ${JSON.stringify(b)}`)
    );
    expect(mismatches).toEqual([]);
  });
});
