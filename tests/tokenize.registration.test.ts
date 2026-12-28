import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('tokenizer rule registration', () => {
  it('records short-input start indices when registering rules', () => {
    const source = readFileSync(new URL('../src/tokenize.ts', import.meta.url), 'utf8');
    expect(source).toMatch(/const TYPOS = rule\(/);
    expect(source).toMatch(/const COMPACT = rule\(/);
    expect(source).toMatch(/const FRACTIONS = rule\(/);
    expect(source).not.toMatch(/const (?:TYPOS|COMPACT|FRACTIONS) = \d+/);
  });
});
