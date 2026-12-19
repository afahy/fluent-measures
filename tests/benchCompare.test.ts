import { describe, expect, it } from 'vitest';
import { compare, medians, summary } from '../.github/scripts/bench-compare.mjs';
import type { Medians, Row } from '../.github/scripts/bench-compare.d.mts';

const key = (name: string): string => JSON.stringify(['examples', name]);
const runs = (...times: number[]): Medians[] => times.map(time => new Map([[key('6 ft'), time]]));

describe('medians', () => {
  it('names each benchmark by its group and leaves out one that threw', () => {
    const report = {
      files: [
        {
          groups: [
            {
              fullName: 'bench/typical.bench.ts > corpus > words',
              benchmarks: [{ name: 'a > b', median: 2 }, { name: 'threw' }],
            },
          ],
        },
        {
          groups: [
            { fullName: 'bench/worstCase.bench.ts > runs', benchmarks: [{ name: 'a', median: 3 }] },
          ],
        },
      ],
    };
    expect([...medians(report)]).toEqual([
      ['["corpus > words","a > b"]', 2],
      ['["runs","a"]', 3],
    ]);
  });
});

describe('compare', () => {
  it('gives the middle run of each side and the change between them', () => {
    expect(compare(runs(4, 2, 9), runs(6, 5, 1))).toEqual([
      { group: 'examples', name: '6 ft', before: 4, after: 5, change: 0.25, verdict: '' },
    ]);
  });

  it('takes the mean of the two middle runs of an even count', () => {
    expect(compare(runs(1, 8, 2, 4), runs(6, 6))[0]).toMatchObject({ before: 3, after: 6 });
  });

  it.each([
    ['slower', [100, 101, 102], [110, 111, 103]],
    ['faster', [100, 101, 102], [90, 91, 99]],
    ['', [100, 101, 110], [110, 111, 112]],
    ['', [90, 101, 102], [90, 89, 88]],
    ['', [100, 100, 100], [104, 104, 104]],
    ['', [100, 100, 100], [96, 96, 96]],
  ])('gives the verdict "%s" for %j and then %j', (verdict, base, head) => {
    expect(compare(runs(...base), runs(...head))[0].verdict).toBe(verdict);
  });

  it('gives no time to a side where a run has no result', () => {
    const none: Medians = new Map();
    const empty = { change: null, verdict: '' };
    expect(compare([...runs(4), none], runs(5, 5))).toMatchObject([
      { before: null, after: 5, ...empty },
    ]);
    expect(compare(runs(4, 4), [none, ...runs(5)])).toMatchObject([
      { before: 4, after: null, ...empty },
    ]);
  });
});

describe('summary', () => {
  const row = (change: Partial<Row>): Row => ({
    group: 'examples',
    name: '6 ft',
    before: 0.0012,
    after: 0.0018,
    change: 0.5,
    verdict: 'slower',
    ...change,
  });

  it('puts main and the PR side by side in a table for each group', () => {
    const text = summary(
      [
        row({}),
        row({ name: 'a|<b', before: 20, after: 15, change: -0.25, verdict: 'faster' }),
        row({ group: 'new', name: 'added', before: null, change: null, verdict: '' }),
      ],
      5
    );
    expect(text).toContain('1 faster, 1 slower, 3 measured.');
    expect(text).toContain('the middle of 5 alternating runs');
    expect(text.slice(text.indexOf('### examples'))).toBe(
      [
        '### examples',
        '',
        '| Benchmark | main | This PR | Change | |',
        '| --- | --: | --: | --: | --- |',
        '| <code>6 ft</code> | 1.20 µs | 1.80 µs | +50.0% | slower |',
        '| <code>a&#124;&lt;b</code> | 20.0 ms | 15.0 ms | -25.0% | faster |',
        '',
        '### new',
        '',
        '| Benchmark | main | This PR | Change | |',
        '| --- | --: | --: | --: | --- |',
        '| <code>added</code> | no result | 1.80 µs |  |  |',
        '',
      ].join('\n')
    );
  });
});
