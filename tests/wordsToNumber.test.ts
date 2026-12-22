import { describe, it, expect } from 'vitest';
import { WORDS } from '../src/words';
import { wordsToNumber } from './wordsToNumber';

describe('wordsToNumber', () => {
  it.each(['one point oh five', 'one point five oh', 'one point five point two'])(
    'rejects the complete malformed decimal %s',
    input => {
      expect(wordsToNumber(input)).toBeNull();
    }
  );

  it('converts basic number words to numbers', () => {
    expect(wordsToNumber('zero')).toEqual(0);
    expect(wordsToNumber('one')).toEqual(1);
    expect(wordsToNumber('five')).toEqual(5);
    expect(wordsToNumber('ten')).toEqual(10);
    expect(wordsToNumber('fifteen')).toEqual(15);
    expect(wordsToNumber('nineteen')).toEqual(19);
  });

  it('converts tens-based number words to numbers', () => {
    expect(wordsToNumber('twenty')).toEqual(20);
    expect(wordsToNumber('thirty')).toEqual(30);
    expect(wordsToNumber('forty')).toEqual(40);
    expect(wordsToNumber('ninety')).toEqual(90);
  });

  it('converts compound number words to numbers', () => {
    expect(wordsToNumber('twenty one')).toEqual(21);
    expect(wordsToNumber('forty five')).toEqual(45);
    expect(wordsToNumber('seventy six')).toEqual(76);
    expect(wordsToNumber('ninety nine')).toEqual(99);
  });

  it('reads spoken hundreds', () => {
    expect(wordsToNumber('one eighty')).toEqual(180);
    expect(wordsToNumber('two twenty five')).toEqual(225);
    expect(wordsToNumber('nine ninety nine')).toEqual(999);
  });

  it('reads only a ones word and a tens word as spoken hundreds', () => {
    expect(wordsToNumber('one two')).toBeNull();
    expect(wordsToNumber('one ten')).toBeNull();
    expect(wordsToNumber('ten eighty')).toBeNull();
    expect(wordsToNumber('zero eighty')).toBeNull();
    expect(wordsToNumber('one hundred one eighty')).toBeNull();
    expect(wordsToNumber('one 80')).toBeNull();
  });

  it('rejects a hundred after spoken hundreds', () => {
    expect(wordsToNumber('one eighty hundred')).toBeNull();
    expect(wordsToNumber('two twenty hundred')).toBeNull();
  });

  it('returns null for a phrase with no number in it', () => {
    expect(wordsToNumber('and')).toBeNull();
    expect(wordsToNumber('and and')).toBeNull();
  });

  it('rejects a number after a multiplier that is as large as the multiplier', () => {
    expect(wordsToNumber('one hundred 100')).toBeNull();
    expect(wordsToNumber('one thousand 1000')).toBeNull();
  });

  it('handles hundreds correctly', () => {
    expect(wordsToNumber('hundred')).toEqual(100);
    expect(wordsToNumber('one hundred')).toEqual(100);
    expect(wordsToNumber('two hundred')).toEqual(200);
    expect(wordsToNumber('five hundred')).toEqual(500);
  });

  it('handles hundreds with additional units correctly', () => {
    expect(wordsToNumber('one hundred and one')).toEqual(101);
    expect(wordsToNumber('one hundred one')).toEqual(101);
    expect(wordsToNumber('two hundred fifty')).toEqual(250);
    expect(wordsToNumber('five hundred sixty seven')).toEqual(567);
  });

  it('handles thousands correctly', () => {
    expect(wordsToNumber('thousand')).toEqual(1000);
    expect(wordsToNumber('one thousand')).toEqual(1000);
    expect(wordsToNumber('five thousand')).toEqual(5000);
  });

  it('handles complex thousands numbers correctly', () => {
    expect(wordsToNumber('one thousand two hundred')).toEqual(1200);
    expect(wordsToNumber('one thousand two hundred and fifty')).toEqual(1250);
    expect(wordsToNumber('five thousand six hundred and seventy eight')).toEqual(5678);
    expect(wordsToNumber('twenty five thousand')).toEqual(25000);
    expect(wordsToNumber('ninety nine thousand nine hundred and ninety nine')).toEqual(99999);
  });

  it.each([
    'constructor',
    '__proto__',
    'one constructor',
    'one __proto__',
    'constructor hundred',
    '__proto__ thousand',
  ])('rejects inherited object keys in %s', input => {
    expect(wordsToNumber(input)).toBeNull();
  });

  it('combines numeric tokens with number words', () => {
    expect(wordsToNumber('one hundred and 50')).toBe(150);
    expect(wordsToNumber('1 hundred fifty')).toBe(150);
    expect(wordsToNumber('one hundred and 0')).toBe(100);
    expect(wordsToNumber('one hundred and 50.5')).toBe(150.5);
    expect(wordsToNumber('one hundred 50garbage')).toBeNull();
    expect(wordsToNumber('one hundred -50')).toBeNull();
  });

  it.each(['140 and 150', '5 11', '20 and 5', 'one and two', 'one hundred and 150'])(
    'rejects independent values in %s',
    input => {
      expect(wordsToNumber(input)).toBeNull();
    }
  );

  it('handles leading-dot decimals in mixed phrases', () => {
    expect(wordsToNumber('one hundred and .5')).toBe(100.5);
    expect(wordsToNumber('.5 hundred')).toBe(50);
    expect(wordsToNumber('one hundred and .25')).toBe(100.25);
  });

  it.each(['one hundred and two hundred', '5 hundred and 6 hundred', 'one thousand two thousand'])(
    'rejects repeated multiplier groups in %s',
    input => {
      expect(wordsToNumber(input)).toBeNull();
    }
  );

  it('allows hundreds in separate groups around a thousand', () => {
    expect(wordsToNumber('one hundred thousand two hundred fifty')).toBe(100250);
    expect(wordsToNumber('five hundred thousand')).toBe(500000);
  });

  it('returns null for invalid input', () => {
    expect(wordsToNumber('not a number')).toBeNull();
    expect(wordsToNumber('twenty banana')).toBeNull();
    expect(wordsToNumber('five thousands')).toBeNull();
    expect(wordsToNumber('')).toBeNull();
  });

  it('ignores "and" in the input', () => {
    expect(wordsToNumber('ten and one')).toEqual(11);
    expect(wordsToNumber('twenty and five')).toEqual(25);
    expect(wordsToNumber('one hundred and one')).toEqual(101);
    expect(wordsToNumber('one thousand and one')).toEqual(1001);
  });

  it('handles multiple spaces between words', () => {
    expect(wordsToNumber('twenty  one')).toEqual(21);
    expect(wordsToNumber('one   hundred   twenty')).toEqual(120);
  });

  it('rejects non-tens compound pairs, ten after tens, and parses digit 9', () => {
    expect(WORDS.get('hundred')?.value).toBe(100);
    expect(WORDS.get('thousand')?.value).toBe(1000);
    expect(wordsToNumber('9')).toBe(9);
    expect(wordsToNumber('eleven five')).toBeNull();
    expect(wordsToNumber('twenty ten')).toBeNull();
  });
});
