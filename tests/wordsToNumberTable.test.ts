import { expect, it } from 'vitest';

it('loads the table of number words', async () => {
  const { wordsToNumber } = await import('../src/wordsToNumber');
  expect(wordsToNumber('twenty')).toBe(20);
});
