import { describe, expect, it } from 'vitest';
import { parseMeasurement } from '../src';

describe('semicolon boundaries after spoken decimals', () => {
  it.each([
    ['age twenty point five; 80 kg'],
    ['age twenty point five; 1.8 m'],
    ['age twenty point 5; 80 kg'],
    ['age twenty point five;80 kg'],
    ['age twenty point five; eighty kg'],
    ['age twenty point five; point five kg'],
    ['age twenty point five; .5 kg'],
    ['age twenty point five; 80;kg'],
    ['age twenty point five; kg=80'],
    ['age twenty point five; kg: 80'],
    ['age twenty point five; 70 kg (154 lbs)'],
  ] as const)('rejects %s under AFA-250: prose', input => {
    expect(parseMeasurement(input)).toBeNull();
  });

  it.each([['kg seventy point five; 70.5 kg']] as const)(
    'rejects %s under AFA-250: duplicate',
    input => {
      expect(parseMeasurement(input)).toBeNull();
    }
  );

  it.each([
    ['80;kg'],
    ['70.5;kg'],
    ['seventy point five;kg'],
    ['seventy point five; kg'],
    ['kg seventy point five;'],
    ['5 ft eleven point five;in'],
  ] as const)('rejects %s under AFA-250: semicolon', input => {
    expect(parseMeasurement(input)).toBeNull();
  });

  it.each([
    'age twenty point five; -80 kg',
    'age twenty point five; −80 kg',
    'age twenty point five; -point five kg',
    'kg seventy point five; 72 kg',
  ])('rejects signed or disagreeing measurements in %s', input => {
    expect(parseMeasurement(input)).toBeNull();
  });
});
