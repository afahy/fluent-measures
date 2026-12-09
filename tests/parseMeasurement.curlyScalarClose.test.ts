import { describe, expect, it } from 'vitest';
import { parseMeasurement, type ParseOptions, type ParsedValue } from '../src';

const cases: [string, ParseOptions, ParsedValue | null][] = [
  ['‘6’’', {}, null],
  ['‘5.5’’', {}, null],
  ['‘5½’’', {}, null],
  ['‘5 1/2’’', {}, null],
  ['‘5,5’’', {}, null],
  ['‘6’ ’', {}, null],
  [
    '‘6’’',
    {
      normalizedUnit: 'cm',
    },
    null,
  ],
  ['‚6’’', {}, null],
  ['‚5.5’’', {}, null],
  ['‚5½’’', {}, null],
  ['‚5 1/2’’', {}, null],
  ['‚5,5’’', {}, null],
  ['‚6’ ’', {}, null],
  [
    '‚6’’',
    {
      normalizedUnit: 'cm',
    },
    null,
  ],
  [
    '‘6’’',
    {
      type: 'height',
      defaultUnit: 'cm',
    },
    null,
  ],
  ['‘6’ ’', {}, null],
  [
    '‘70 kg; 6’’',
    {
      type: 'height',
    },
    null,
  ],
  [
    '‘70 kg; 6’’',
    {
      type: 'weight',
    },
    null,
  ],
  ['‘6’’’ extra', {}, null],
  ['‚6’’ kg', {}, null],
  ['‘6’ ’ kg', {}, null],
  ['‘6’’’”', {}, null],
  ['‘6’', {}, null],
  ['‚6’', {}, null],
];
describe('numeric feet before a matching single-curly close', () => {
  it.each(cases)('reads %s with %j', (raw, options, expected) => {
    expect(parseMeasurement(raw, options)).toEqual(expected);
  });
});
