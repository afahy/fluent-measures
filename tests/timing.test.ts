import { afterEach, describe, expect, it, vi } from 'vitest';
import { cpuTimeNote, parseWithin } from './timing';

vi.mock('node:process', async importOriginal => {
  const actual = await importOriginal<typeof import('node:process')>();
  return {
    ...actual,
    cpuUsage: (start?: { user: number; system: number }): { user: number; system: number } =>
      start ? { user: 1_000_400, system: 234_000 } : { user: 0, system: 0 },
  };
});

describe('cpuTimeNote', () => {
  it.each([
    [4.6, 500, 'parseWithin: 5 ms of CPU time, limit 500 ms'],
    [1234.4, 12_000, 'parseWithin: 1234 ms of CPU time, limit 12000 ms'],
  ])('gives the note for %s ms with a limit of %s ms', (time, limit, note) => {
    expect(cpuTimeNote(time, limit)).toBe(note);
  });
});

describe('parseWithin', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('prints the CPU time of the parse', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(parseWithin('5 ft', 12_000)).toMatchObject({ value: 5, unit: 'ft' });
    expect(warn.mock.calls).toEqual([['parseWithin: 1234 ms of CPU time, limit 12000 ms']]);
  });

  it('passes options to the parser', () => {
    expect(parseWithin('5 ft', 12_000, { maxLength: 3 })).toBeNull();
  });
});
