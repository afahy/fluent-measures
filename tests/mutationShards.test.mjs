import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { coversFile, inSelection, selection, shards } from '../.github/scripts/mutation-shards.mjs';

const range = (from, to) => ({
  start: { line: from, column: 0 },
  end: { line: to, column: Number.MAX_SAFE_INTEGER },
});
const parser = [
  'helper',
  'function canStart() {}',
  'helper',
  'export function parseMeasurement(input) { return input; }',
  'function readNumber() {}',
  'function expression() {}',
  '',
].join('\n');
const tokenizer = [
  'helper',
  'function checkUnitPreceding() {}',
  'function scanNumberRun() {}',
  'function scanOther() {}',
  'helper',
  'function scanPiece() {}',
  'export function openTokens() {}',
  '',
].join('\n');

describe('whole-file mutation coverage', () => {
  it('proves complementary ranges cover all source text', () => {
    expect(coversFile([[range(0, 0)], [range(1, 2)]], 'first\nsecond\n')).toBe(true);
  });
  it('does not turn an isolated partial range into true', () => {
    expect(coversFile([[range(0, 0)]], 'first\nsecond\n')).toBe(false);
  });
  it('rejects a hole between ranges and a missing end', () => {
    expect(coversFile([[range(0, 0)], [range(2, 2)]], 'first\nsecond\nthird\n')).toBe(false);
    expect(coversFile([[range(0, 1)]], 'first\nsecond\nthird')).toBe(false);
  });
  it('accepts a whole selection for files with no mutants', () => {
    expect(coversFile([false, true], 'export type Unit = string;\n')).toBe(true);
  });
  it('cannot select a mutant spanning the boundary in either half', () => {
    const mutant = { location: { start: { line: 1, column: 1 }, end: { line: 3, column: 2 } } };
    expect(inSelection([range(0, 1)], mutant)).toBe(false);
    expect(inSelection([range(2, 3)], mutant)).toBe(false);
  });
});

describe('mutation shard boundaries', () => {
  it('names the ten shards that the CI matrix runs and the report job collects', () => {
    const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
    expect(shards).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
    expect(ci).toContain(`shard: [${shards.join(', ')}]`);
    expect(ci).toContain(`for shard in ${shards.join(' ')}; do`);
  });

  it('follows the top-level parser boundaries after helpers move', () => {
    const selected = Object.fromEntries(
      shards.map(shard => [shard, selection(shard, 'src/parseMeasurement.ts', parser)])
    );
    expect(selected).toEqual({
      1: false,
      2: false,
      3: false,
      4: [range(0, 0)],
      5: false,
      6: false,
      7: [range(1, 2)],
      8: [range(3, 3)],
      9: [range(4, 4)],
      10: [range(5, 6)],
    });
  });

  it('starts a range at the first overload of its function', () => {
    const overloaded = parser.replace(
      'export function parseMeasurement(input) { return input; }',
      'export function parseMeasurement(input: string): string;\nexport function parseMeasurement(input) { return input; }'
    );
    expect(selection('7', 'src/parseMeasurement.ts', overloaded)).toEqual([range(1, 2)]);
    expect(selection('8', 'src/parseMeasurement.ts', overloaded)).toEqual([range(3, 4)]);
    expect(selection('9', 'src/parseMeasurement.ts', overloaded)).toEqual([range(5, 5)]);
  });

  it('follows the top-level tokenizer boundaries after helpers move', () => {
    const selected = Object.fromEntries(
      shards.map(shard => [shard, selection(shard, 'src/tokenize.ts', tokenizer)])
    );
    expect(selected).toEqual({
      1: [range(0, 0)],
      2: [range(1, 1)],
      3: [range(2, 2)],
      4: [range(3, 4)],
      5: [range(5, 5)],
      6: [range(6, 7)],
      7: false,
      8: false,
      9: false,
      10: false,
    });
  });

  it('gives each other file, whole, to one shard', () => {
    expect.assertions(8);
    // `constructor` and `toString` are inherited properties of the table of large files.
    for (const file of ['src/units.ts', 'src/new.ts', 'constructor', 'toString']) {
      expect(shards.filter(shard => selection(shard, file, 'export {};\n'))).toEqual(['6']);
      expect(selection('6', file, 'export {};\n')).toBe(true);
    }
  });

  it.each([
    [
      'a missing boundary',
      parser.replace('function readNumber() {}\n', ''),
      /no line starts with "function readNumber\("/,
    ],
    [
      'an indented boundary',
      parser.replace('function canStart', '  function canStart'),
      /no line starts with "function canStart\("/,
    ],
    [
      'a boundary on the first line',
      parser.replace('helper\nfunction canStart() {}', 'function canStart() {}\nhelper'),
      /out of order/,
    ],
    [
      'boundaries in another order',
      parser
        .replace('function readNumber() {}', 'function swap() {}')
        .replace('function expression() {}', 'function readNumber() {}')
        .replace('function swap() {}', 'function expression() {}'),
      /out of order/,
    ],
  ])('rejects %s in each shard', (_name, source, message) => {
    expect.assertions(10);
    for (const shard of shards) {
      expect(() => selection(shard, 'src/parseMeasurement.ts', source)).toThrow(message);
    }
  });

  it('rejects an unknown shard', () => {
    expect(() => selection('rest', 'src/units.ts', '')).toThrow('Unknown mutation shard rest');
    expect(() => selection(1, 'src/units.ts', '')).toThrow('Unknown mutation shard 1');
  });

  const sources = readdirSync('src', { recursive: true, encoding: 'utf8' })
    .filter(file => /(?<!\.spec|\.test)\.ts$/.test(file))
    .map(file => `src/${file.replaceAll('\\', '/')}`);

  it('reads the source files that Stryker mutates', () => {
    expect(sources).toEqual(
      expect.arrayContaining(['src/parseMeasurement.ts', 'src/tokenize.ts', 'src/units.ts'])
    );
  });

  it.each(sources)('covers the whole of %s, and no part of it twice', file => {
    const source = readFileSync(file, 'utf8');
    const selections = shards.map(shard => selection(shard, file, source));
    expect(coversFile(selections, source)).toBe(true);
    const ranges = selections.filter(Array.isArray).flat();
    const whole = selections.filter(selected => selected === true);
    expect([whole.length, ranges.length]).toContain(0);
    expect(whole.length).toBeLessThanOrEqual(1);
    ranges.sort((a, b) => a.start.line - b.start.line);
    expect(ranges.slice(1).map(next => next.start.line)).toEqual(
      ranges.slice(0, -1).map(previous => previous.end.line + 1)
    );
  });

  it('starts each range of the large files at a top-level declaration', () => {
    expect.assertions(10);
    const starts = ['src/parseMeasurement.ts', 'src/tokenize.ts'].flatMap(file => {
      const lines = readFileSync(file, 'utf8').split('\n');
      return shards
        .map(shard => selection(shard, file, lines.join('\n')))
        .filter(Array.isArray)
        .map(([selected]) => lines[selected.start.line])
        .slice(1);
    });
    expect(starts).toHaveLength(9);
    for (const line of starts) expect(line).toMatch(/^(?:export )?function \w+\(/);
  });
});
