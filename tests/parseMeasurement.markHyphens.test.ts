import { describe, expect, it } from 'vitest';
import { parseMeasurement } from '../src';

describe('a hyphen after a feet or inch mark', () => {
  it.each([
    ['6\'1"-seventy kg', { type: 'weight' }],
    ['5;"-5 in', {}],
    ['five;"-5 in', {}],
    ['5ft11"-185 lbs', {}],
    ['5 ft11"-185 lbs', {}],
    ['five ft11"-185 lbs', {}],
    ['5;ft11"-185 lbs', {}],
    ['1m80"-5 in', {}],
    ['5"-5 in', {}],
    ['6\'1"-185 lbs', { type: 'weight' }],
  ] as const)('rejects the complete entry %s (AFA-250)', (raw, options) => {
    expect(parseMeasurement(raw, options)).toBeNull();
  });
  it.each([
    [`5'-eleven`, {}, 71, 'in'],
    [`five'-eleven`, {}, 71, 'in'],
    [`5'-11"`, {}, 71, 'in'],
  ] as const)('reads %s with %j as %s %s', (raw, options, value, unit) => {
    expect(parseMeasurement(raw, options)).toMatchObject({ value, unit });
  });

  it.each([
    'x11"-5 in',
    '5"-5"-5"',
    'abc5"-5 in',
    'abc5ft11"-5 in',
    'x.5"-5 in',
    '"ten"-5 kg',
    '72"-74"',
    `5'11"-6'1"`,
  ])('returns null for %s', raw => {
    expect(parseMeasurement(raw)).toBeNull();
  });

  it.each(['5ft11"-185 lbs', '5 ft11"-185 lbs', 'five ft11"-185 lbs', '5;ft11"-185 lbs'])(
    'rejects the dash-separated pair with either selector: %s',
    raw => {
      expect(parseMeasurement(raw, { type: 'height' })).toBeNull();
      expect(parseMeasurement(raw, { type: 'weight' })).toBeNull();
    }
  );

  it.each(['5 ft 11"-185 lbs', 'five ft 11"-185 lbs', '5;ft 11"-185 lbs'])(
    'rejects the spaced dash-separated pair: %s',
    raw => {
      expect(parseMeasurement(raw)).toBeNull();
      expect(parseMeasurement(raw, { type: 'height' })).toBeNull();
      expect(parseMeasurement(raw, { type: 'weight' })).toBeNull();
    }
  );

  it('spaced counterpart exposes the conflicting metric and inch heights', () => {
    expect(parseMeasurement('1 m 80"-5 in')).toBeNull();
  });

  it('returns null for 5\'-11"-185 lbs with type weight', () => {
    expect(parseMeasurement(`5'-11"-185 lbs`, { type: 'weight' })).toBeNull();
  });
});
