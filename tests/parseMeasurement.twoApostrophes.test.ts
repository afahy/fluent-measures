import { describe, expect, it } from 'vitest';
import { parseMeasurement } from '../src';

describe('two apostrophes as an inch mark', () => {
  it.each([
    [`72''`, 72, 'in'],
    ['72´´', 72, 'in'],
    ['72’’', 72, 'in'],
    [`5'' tall`, 5, 'in'],
    [`height 72''`, 72, 'in'],
  ] as const)('reads %s as %s %s', (raw, value, unit) => {
    expect(parseMeasurement(raw)).toMatchObject({ value, unit });
  });

  it('rejects a second equal compound after two apostrophes', () => {
    expect(parseMeasurement('5´11´´-5 ft 11 in')).toBeNull();
  });

  it(`returns null for 180 cm, 72''`, () => {
    expect(parseMeasurement(`180 cm, 72''`)).toBeNull();
  });

  it.each(["it''s 5 ft"])('rejects the complete entry %s (AFA-250)', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });
  it.each([
    [`5'11''`, 71, 'in'],
    ['5’11’’', 71, 'in'],
    ['5´11´´', 71, 'in'],
    [`5 ft 11''`, 71, 'in'],
  ] as const)('keeps reading %s as %s %s', (raw, value, unit) => {
    expect(parseMeasurement(raw)).toMatchObject({ value, unit });
  });

  it.each([`72''-74''`, `5'11''-6'1''`, `72 ''`, `five''`])('returns null for %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each([
    `weight ''180'' lbs`,
    `the ''5'' kg bag`,
    '´´5´´ kg',
    '’’5’’ kg',
    `''5''`,
    `72'''`,
    `72''''`,
    '72’’’',
    '72’’’’',
    '72´´´',
    '5’’’ tall',
  ])('keeps returning null for %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });
});
