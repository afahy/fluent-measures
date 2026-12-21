import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { fullInventory, mutantKey } from './mutation-inventory.mjs';

const parser = 'src/parseMeasurement.ts';
const tokenizer = 'src/tokenize.ts';
const vocab = 'src/vocab.ts';
const units = 'src/units.ts';
const numberSpan = 'src/numberSpan.ts';
const wordsToNumber = 'src/wordsToNumber.ts';
// The shards that share each large file, in source order. A shard's range starts at the first
// line that begins with the given text, and ends before the next shard's range. The first range
// starts at line 1. Each start is a top-level declaration, so that no mutant spans two ranges.
// The starts give each shard about the same run time, not the same number of mutants.
const splits = {
  [tokenizer]: [
    ['1'],
    ['2', 'function checkUnitPreceding('],
    ['4', 'function scanOther('],
    ['3', 'function scanPiece('],
    ['5', 'export function openTokens('],
  ],
  [parser]: [
    ['4'],
    ['10', 'function canStart('],
    ['11', 'function writeExp('],
    ['12', 'function readNumber('],
  ],
  [vocab]: [['7'], ['8', 'export const isHotMark =']],
};
// Files with enough static or total mutation cost to own a dedicated shard without line splits.
const wholeFiles = {
  [units]: '6',
  [numberSpan]: '9',
  [wordsToNumber]: '9',
};
// The shard that also takes each other file, whole.
const others = '5';
export const shards = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
const inputsPath = 'reports/mutation-inputs/inventory.json';
const reportPath = 'reports/mutation/mutation.json';
const cachePath = 'reports/stryker-incremental.json';
const config = () => JSON.parse(readFileSync('stryker.config.json', 'utf8'));
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const write = (file, value) => writeFileSync(file, JSON.stringify(value));
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const run = () => {
  const sha = process.env.MUTATION_SHA || process.env.GITHUB_SHA;
  const values = [process.env.GITHUB_RUN_ID, sha];
  if (values.some(value => !value)) throw new Error('Missing CI run identity');
  return values.join('-');
};

export function selection(shard, file, source) {
  if (!shards.includes(shard)) throw new Error(`Unknown mutation shard ${shard}`);
  if (Object.hasOwn(wholeFiles, file)) return shard === wholeFiles[file];
  const split = Object.hasOwn(splits, file) ? splits[file] : undefined;
  if (!split) return shard === others;
  const lines = source.split('\n');
  const starts = split.map(([, text], part) => {
    if (part === 0) return 0;
    // The first match is the first overload of a function that has overloads.
    const found = lines.findIndex(line => line.startsWith(text));
    if (found < 0) {
      throw new Error(
        `Cannot find the shard boundary in ${file}: no line starts with "${text}". ` +
          'Update the boundaries in .github/scripts/mutation-shards.mjs.'
      );
    }
    return found;
  });
  if (starts.some((start, part) => part > 0 && start <= starts[part - 1])) {
    throw new Error(
      `The shard boundaries of ${file} are out of order. ` +
        'Update the boundaries in .github/scripts/mutation-shards.mjs.'
    );
  }
  const part = split.findIndex(([name]) => name === shard);
  if (part < 0) return false;
  return [
    {
      start: { line: starts[part], column: 0 },
      end: {
        line: (starts[part + 1] ?? lines.length) - 1,
        column: Number.MAX_SAFE_INTEGER,
      },
    },
  ];
}

const position = (a, b) => a.line - b.line || a.column - b.column;
export const inSelection = (selected, mutant) =>
  selected === true ||
  (Array.isArray(selected) &&
    selected.some(
      range =>
        position(
          { line: mutant.location.start.line - 1, column: mutant.location.start.column - 1 },
          range.start
        ) >= 0 &&
        position(range.end, {
          line: mutant.location.end.line - 1,
          column: mutant.location.end.column - 1,
        }) >= 0
    ));

export function coversFile(selections, source) {
  if (selections.includes(true)) return true;
  const lines = source.split('\n');
  const offset = point =>
    lines.slice(0, point.line).reduce((sum, line) => sum + line.length + 1, 0) +
    Math.min(point.column, lines[point.line]?.length ?? 0);
  const ranges = selections
    .filter(Array.isArray)
    .flat()
    .map(range => [offset(range.start), offset(range.end)]);
  ranges.sort((a, b) => a[0] - b[0]);
  let end = 0;
  for (const [from, to] of ranges) {
    if (from > end && source.slice(end, from) !== '\n') return false;
    end = Math.max(end, to);
  }
  return end >= source.length || source.slice(end) === '\n';
}

export function trimCache(report, shard, inventory) {
  return {
    ...report,
    files: Object.fromEntries(
      Object.entries(report.files).flatMap(([file, result]) => {
        const source = inventory.files[file]?.source;
        if (source === undefined) return [];
        const selected = selection(shard, file, source);
        if (selected === false) return [];
        return [
          [
            file,
            { ...result, mutants: result.mutants.filter(mutant => inSelection(selected, mutant)) },
          ],
        ];
      })
    ),
  };
}

const completed = new Set([
  'Killed',
  'Timeout',
  'Survived',
  'NoCoverage',
  'Ignored',
  'CompileError',
  'RuntimeError',
]);

export function mergeReports(
  inventory,
  bundles,
  expectedRun,
  expectedAttempt = 1,
  readSource = file => readFileSync(file, 'utf8')
) {
  if (!inventory.filesRead || !inventory.files || !Array.isArray(inventory.mutants))
    throw new Error('Incomplete full mutant inventory');
  if (
    Object.entries(inventory.files).some(
      ([file, result]) =>
        inventory.filesRead[file] !== true ||
        typeof result.source !== 'string' ||
        !Array.isArray(result.mutants) ||
        result.mutants.length !== 0
    )
  )
    throw new Error('Incomplete full source selection');
  if (
    inventory.run !== expectedRun ||
    !Number.isInteger(inventory.attempt) ||
    inventory.attempt < 1 ||
    inventory.attempt > expectedAttempt
  )
    throw new Error('Stale mutation inventory');
  if (!inventory.mutants.length) throw new Error('Empty full mutant inventory');
  const expected = new Set(inventory.mutants);
  if (expected.size !== inventory.mutants.length)
    throw new Error('Duplicate full-inventory mutant');
  const seen = new Set();
  const files = structuredClone(inventory.files);
  const testFiles = {};
  const tests = new Map();
  const selections = new Map(Object.keys(files).map(file => [file, []]));
  let stopped = false;
  if (bundles.length !== shards.length) throw new Error('Missing mutation shard artifact');
  for (const shard of shards) {
    const matches = bundles.filter(bundle => bundle.shard === shard);
    if (matches.length !== 1) throw new Error(`Missing or duplicate shard ${shard}`);
    const bundle = matches[0];
    if (
      bundle.run !== expectedRun ||
      bundle.inventory !== digest(inventory) ||
      !Number.isInteger(bundle.attempt) ||
      bundle.attempt < inventory.attempt ||
      bundle.attempt > expectedAttempt
    )
      throw new Error(`Stale artifact for ${shard}`);
    if (!['complete', 'stopped'].includes(bundle.state))
      throw new Error(`Failed mutation shard ${shard}`);
    stopped ||= bundle.state === 'stopped';
    const report = bundle.report;
    if (!report?.files || !report.testFiles) throw new Error(`Incomplete report for ${shard}`);
    if (bundle.state === 'complete') {
      if (!report.filesRead) throw new Error(`Missing selection for ${shard}`);
      for (const [file, result] of Object.entries(files)) {
        const selected = selection(shard, file, result.source);
        if (!isDeepStrictEqual(report.filesRead[file], selected))
          throw new Error(`Incomplete selection of ${file} in ${shard}`);
        selections.get(file).push(report.filesRead[file]);
      }
      for (const [file, selected] of Object.entries(report.filesRead)) {
        if (selected !== false && !Object.hasOwn(files, file))
          throw new Error(`Unexpected selected file ${file}`);
      }
    }
    const ids = new Map();
    for (const [file, result] of Object.entries(report.testFiles)) {
      if (result.source !== readSource(file)) throw new Error(`Stale test source ${file}`);
      const target = (testFiles[file] ??= { ...result, tests: [] });
      const occurrences = new Map();
      for (const test of result.tests) {
        const { id, ...definition } = test;
        const definitionKey = JSON.stringify(definition);
        const occurrence = occurrences.get(definitionKey) ?? 0;
        occurrences.set(definitionKey, occurrence + 1);
        const key = JSON.stringify([file, definition, occurrence]);
        if (!tests.has(key)) {
          const mergedId = String(tests.size);
          tests.set(key, mergedId);
          target.tests.push({ ...definition, id: mergedId });
        }
        if (ids.has(id)) throw new Error(`Duplicate test id in ${shard}`);
        ids.set(id, tests.get(key));
      }
    }
    for (const [file, result] of Object.entries(report.files)) {
      if (result.source !== files[file]?.source)
        throw new Error(`Stale or unexpected source ${file}`);
      files[file].language ??= result.language;
      for (const mutant of result.mutants) {
        const key = mutantKey(file, mutant);
        if (!expected.has(key)) throw new Error(`Unexpected mutant ${key}`);
        if (seen.has(key)) throw new Error(`Duplicate mutant ${key}`);
        if (!inSelection(selection(shard, file, result.source), mutant))
          throw new Error(`Mutant in wrong shard ${key}`);
        if (!completed.has(mutant.status)) throw new Error(`Incomplete mutant ${key}`);
        seen.add(key);
        const remap = references =>
          references?.map(id => {
            if (!ids.has(id)) throw new Error(`Unknown test id ${id} in ${shard}`);
            return ids.get(id);
          });
        files[file].mutants.push({
          ...mutant,
          id: String(seen.size - 1),
          coveredBy: remap(mutant.coveredBy),
          killedBy: remap(mutant.killedBy),
        });
      }
    }
  }
  if (!stopped && seen.size !== expected.size)
    throw new Error(`Missing mutants: received ${seen.size} of ${expected.size}`);
  if (
    !stopped &&
    [...selections].some(([file, selected]) => !coversFile(selected, files[file].source))
  ) {
    throw new Error('Shard selections do not cover whole source files');
  }
  const report = { schemaVersion: '1.0', thresholds: config().thresholds, files, testFiles };
  if (!stopped) report.filesRead = inventory.filesRead;
  return { report, stopped, count: seen.size, total: expected.size };
}

async function main() {
  const [command, shard, status] = process.argv.slice(2);
  if (command === 'inventory') {
    const { Stryker } = await import('@stryker-mutator/core');
    await new Stryker({
      dryRunOnly: true,
      incremental: false,
      ignorePatterns: [...(config().ignorePatterns ?? []), 'reports/**'],
      appendPlugins: [fileURLToPath(new URL('./mutation-inventory.mjs', import.meta.url))],
      reporters: ['mutation-inventory'],
    }).runMutationTest();
    const inventory = {
      run: run(),
      attempt: Number(process.env.GITHUB_RUN_ATTEMPT),
      ...(await fullInventory()),
    };
    for (const file of [...Object.keys(splits), ...Object.keys(wholeFiles)]) {
      if (!inventory.files[file]) throw new Error(`Missing ${file} in inventory`);
    }
    for (const [file, result] of Object.entries(inventory.files)) {
      const selections = shards.map(name => selection(name, file, result.source));
      if (!coversFile(selections, result.source))
        throw new Error(`Shard selections do not cover the whole of ${file}`);
    }
    mkdirSync('reports/mutation-inputs', { recursive: true });
    write(inputsPath, inventory);
    if (existsSync(cachePath)) write('reports/mutation-inputs/incremental.json', read(cachePath));
  } else if (command === 'prepare') {
    const inventory = read(inputsPath);
    if (inventory.run !== run()) throw new Error('Stale mutation inputs');
    const ranges = Object.entries(inventory.files).flatMap(([file, result]) => {
      const selected = selection(shard, file, result.source);
      if (!Array.isArray(selected)) return [];
      return selected.map(range => `${file}:${range.start.line + 1}-${range.end.line + 1}`);
    });
    const dedicated = Object.entries(wholeFiles)
      .filter(([, owner]) => owner === shard)
      .map(([file]) => file);
    const excluded = [...Object.keys(splits), ...Object.keys(wholeFiles)].map(file => `!${file}`);
    const mutate = (
      shard === others ? [...config().mutate, ...excluded, ...ranges] : [...dedicated, ...ranges]
    ).join(',');
    if (!mutate) throw new Error(`Mutation shard ${shard} selects no file`);
    rmSync(cachePath, { force: true });
    if (
      process.env.GITHUB_RUN_ATTEMPT === '1' &&
      existsSync('reports/mutation-inputs/incremental.json')
    ) {
      write(
        cachePath,
        trimCache(read('reports/mutation-inputs/incremental.json'), shard, inventory)
      );
    }
    writeFileSync(process.env.GITHUB_OUTPUT, `mutate=${mutate}\n`, { flag: 'a' });
  } else if (command === 'pack') {
    const inventory = read(inputsPath);
    const state = status === '0' ? 'complete' : status === '124' ? 'stopped' : 'failed';
    const path = state === 'complete' ? reportPath : cachePath;
    const report = existsSync(path) ? trimCache(read(path), shard, inventory) : undefined;
    write('reports/mutation-shard.json', {
      run: run(),
      attempt: Number(process.env.GITHUB_RUN_ATTEMPT),
      inventory: digest(inventory),
      shard,
      state,
      report,
    });
  } else if (command === 'merge') {
    rmSync(reportPath, { force: true });
    rmSync(cachePath, { force: true });
    const inventory = read(inputsPath);
    const bundles = shards.map(name => read(`reports/shards/${name}/mutation-shard.json`));
    const { report, stopped, count, total } = mergeReports(
      inventory,
      bundles,
      run(),
      Number(process.env.GITHUB_RUN_ATTEMPT)
    );
    mkdirSync('reports/mutation', { recursive: true });
    write(cachePath, report);
    if (!stopped) write(reportPath, report);
    if (process.env.GITHUB_OUTPUT)
      writeFileSync(process.env.GITHUB_OUTPUT, `valid=true\nstopped=${stopped}\n`, { flag: 'a' });
    console.log(
      `Mutation inventory: ${count}/${total} mutants, ${stopped ? 'stopped' : 'complete'}.`
    );
    const require = createRequire(createRequire(import.meta.url).resolve('@stryker-mutator/core'));
    const { calculateMutationTestMetrics } = await import(
      pathToFileURL(require.resolve('mutation-testing-metrics'))
    );
    const { mutationScore } = calculateMutationTestMetrics(report).systemUnderTestMetrics.metrics;
    console.log(
      `Aggregate mutation score ${mutationScore.toFixed(2)}; break ${report.thresholds.break}.`
    );
    if (stopped || mutationScore < report.thresholds.break) process.exitCode = 1;
  } else {
    throw new Error(
      'Usage: mutation-shards.mjs inventory | prepare <shard> | pack <shard> <exit-status> | merge'
    );
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
