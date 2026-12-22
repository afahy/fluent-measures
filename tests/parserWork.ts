import { vi } from 'vitest';
import * as tokenizer from '../src/tokenize';
import { type Known, WORDS } from '../src/words';

export interface ParserWork {
  scans: number;
  tokens: number;
  reads: number;
  values: number;
  lookups: number;
}

const { tokenize } = tokenizer;

export function countWork<T>(run: () => T): [T, ParserWork] {
  const work = { scans: 0, tokens: 0, reads: 0, values: 0, lookups: 0 };
  const lookups = vi.spyOn(WORDS, 'get');
  const scans = vi.spyOn(tokenizer, 'tokenize').mockImplementation((input, fuzzy) => {
    work.scans++;
    const pull = tokenize(input, fuzzy);
    return (): tokenizer.Token => {
      const pulled = pull();
      for (let token: tokenizer.Token | undefined = pulled; token; token = token.next) {
        const { kind, value, unit } = token.known;
        let known: Known = {
          kind,
          unit,
          get value(): number {
            work.values++;
            return value;
          },
        };
        work.tokens++;
        Object.defineProperty(token, 'known', {
          get(): Known {
            work.reads++;
            return known;
          },
          set(replacement: Known): void {
            known = replacement;
          },
        });
      }
      return pulled;
    };
  });
  try {
    const result = run();
    work.lookups = lookups.mock.calls.length;
    return [result, work];
  } finally {
    scans.mockRestore();
    lookups.mockRestore();
  }
}
