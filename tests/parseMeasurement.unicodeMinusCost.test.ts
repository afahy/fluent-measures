import { describe, expect, it } from 'vitest';
import { parseMeasurement } from '../src';
import { parseWithin, underStryker } from './timing';

describe.each(['−', '﹣'])('Unicode minus %s after long punctuation', sign => {
  it.each(['.', '/'])('rejects a short %s prefix without a unit', mark => {
    expect(parseMeasurement(`${mark.repeat(3)}5, ${sign}11 in`)).toBeNull();
  });

  it.skipIf(underStryker).each(['.', '/'])(
    'bounds a 16,000-character %s prefix without a unit',
    mark => {
      expect(
        parseWithin(`${mark.repeat(16_000)}5, ${sign}11 in`, 500, { maxLength: Infinity })
      ).toBeNull();
    }
  );
});
