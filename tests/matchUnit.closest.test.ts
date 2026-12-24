import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/units', async importActual => {
  return {
    ...(await importActual<typeof import('../src/units')>()),
    ALL_NAMES: 'ft measurxx|in measures|cm measurex|m measuxex',
  };
});

import { matchUnit } from './matchUnit';

describe('closest fuzzy unit', () => {
  it('prefers an exact alias over earlier fuzzy candidates', () => {
    expect(matchUnit('measurex', 'height', true)).toBe('cm');
  });

  it('takes the first unit in tie order among aliases one edit away', () => {
    expect(matchUnit('measured', 'height', true)).toBe('in');
  });
});
