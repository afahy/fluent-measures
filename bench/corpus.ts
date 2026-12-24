import type { ParseOptions } from '../src';

interface Entry {
  input: string;
  options?: ParseOptions;
  expected: unknown;
  category: string;
}

export function groupEntries(text: string): Map<string, Entry[]> {
  const corpus = new Map<string, Entry[]>();
  for (const line of text.split('\n')) {
    if (!line) continue;
    const entry = JSON.parse(line) as Entry;
    const entries = corpus.get(entry.category);
    if (entries) entries.push(entry);
    else corpus.set(entry.category, [entry]);
  }
  return corpus;
}

export function selectedPairs(corpus: Map<string, Entry[]>): Entry[] {
  return (corpus.get('multiple-measurements') ?? []).filter(({ options, expected }) => {
    const outcomes: unknown[] = Array.isArray(expected) ? expected : [expected];
    return (
      !!(options?.type || options?.normalizedUnit) &&
      outcomes.length > 0 &&
      !outcomes.includes(null)
    );
  });
}
