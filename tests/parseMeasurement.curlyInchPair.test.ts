import { describe, expect, it } from 'vitest';
import { parseMeasurement, type ParseOptions, type ParsedValue } from '../src';

const cases: [string, ParseOptions, ParsedValue | null][] = [
  ["‘11kg'’", {}, null],
  ['‘11’x’', {}, null],
  ['‘5 ft 11’’’', {}, null],
  ['‘5 foot 11’’’', {}, null],
  ['‘5’11 ’’’', {}, null],
  ['“5 ””', {}, null],
  ['“5’11 ””', {}, null],
  ['‘6 ’’ tall', {}, null],
  ['“5’11” ”', {}, null],
  ['‚5 ft 11’’’', {}, null],
  ["‘5 ft 11’'’", {}, null],
  ['‘5 ft 11 ’’’', {}, null],
  ['‘5 ft eleven’’’', {}, null],
  ['‘5 ft 12’’’', {}, null],
  ['‘5 ft -11’’’', {}, null],
  ['‘5 ft 11’’’ extra', {}, null],
  ['‘5 ft 11’’', {}, null],
  ['‘5 ft 11’’”', {}, null],
  ['‘5 ft 11’ ’’,', {}, null],
];

describe('paired curly inch suffix within its entry bound', () => {
  it.each(cases)('reads %s with %j', (raw, options, expected) => {
    expect(parseMeasurement(raw, options)).toEqual(expected);
  });
});
