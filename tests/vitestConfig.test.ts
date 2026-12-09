import { describe, expect, it } from 'vitest';
import config from '../vitest.config';

describe('vitest.config.ts', () => {
  it('fails a test that runs no expect', () => {
    expect(config.test?.expect?.requireAssertions).toBe(true);
  });
});
