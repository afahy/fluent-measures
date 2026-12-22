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
    const [tokens, texts, pull] = tokenize(input, fuzzy);
    const counted = new Proxy(tokens, {
      get(target, key): unknown {
        if (typeof key !== 'string' || !/^\d+$/.test(key)) return Reflect.get(target, key);
        work.reads++;
        const { kind, value, unit } = target[+key];
        return {
          kind,
          unit,
          get value(): number {
            work.values++;
            return value;
          },
        } satisfies Known;
      },
    });
    return [
      counted,
      texts,
      (): void => {
        const before = tokens.length;
        pull();
        work.tokens += tokens.length - before;
      },
    ];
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
