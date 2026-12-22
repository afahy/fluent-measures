import { vi } from 'vitest';
import * as tokenizer from '../src/tokenize';
import { WORDS } from '../src/words';

export interface ParserWork {
  scans: number;
  tokens: number;
  reads: number;
  lookups: number;
}

const { tokenize } = tokenizer;

export function countWork<T>(run: () => T): [T, ParserWork] {
  const work = { scans: 0, tokens: 0, reads: 0, lookups: 0 };
  const lookups = vi.spyOn(WORDS, 'get');
  const scans = vi.spyOn(tokenizer, 'tokenize').mockImplementation((input, fuzzy) => {
    work.scans++;
    const before = lookups.mock.calls.length;
    const found = tokenize(input, fuzzy);
    work.lookups += lookups.mock.calls.length - before;
    if (!found) return found;
    work.tokens += found[1].length;
    const known = new Proxy(found[0], {
      get(target, key): unknown {
        if (typeof key === 'string' && /^\d+$/.test(key)) work.reads++;
        return Reflect.get(target, key);
      },
    });
    return [known, found[1]];
  });
  try {
    return [run(), work];
  } finally {
    scans.mockRestore();
    lookups.mockRestore();
  }
}
