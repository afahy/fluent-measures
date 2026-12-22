import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/units', async importActual => {
  const names = { measurxx: 'ft', measures: 'in', measurex: 'cm', measuxex: 'm' } as const;
  return {
    ...(await importActual<typeof import('../src/units')>()),
    NAMES: names,
    FUZZY_NAMES: Object.keys(names),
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
