import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROUNDS = 5;
const MIN_CHANGE = 0.05;

export function medians(report) {
  /** @type {import('./bench-compare.d.mts').Medians} */
  const times = new Map();
  for (const { groups } of report.files) {
    for (const { fullName, benchmarks } of groups) {
      const group = fullName.slice(fullName.indexOf(' > ') + 3);
      for (const { name, median } of benchmarks) {
        if (Number.isFinite(median)) times.set(JSON.stringify([group, name]), median);
      }
    }
  }
  return times;
}

function middle(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

function verdict(base, head, change) {
  if (change <= -MIN_CHANGE && Math.max(...head) < Math.min(...base)) return 'faster';
  if (change >= MIN_CHANGE && Math.min(...head) > Math.max(...base)) return 'slower';
  return '';
}

export function compare(baseRuns, headRuns) {
  const keys = [...new Set([...headRuns, ...baseRuns].flatMap(run => [...run.keys()]))];
  return keys.map(key => {
    const [group, name] = JSON.parse(key);
    const [base, head] = [baseRuns, headRuns].map(runs => {
      const times = runs.map(run => run.get(key));
      return times.length > 0 && times.every(time => time !== undefined) ? times : null;
    });
    const before = base && middle(base);
    const after = head && middle(head);
    const change = before && after !== null ? after / before - 1 : null;
    return {
      group,
      name,
      before,
      after,
      change,
      verdict: change === null ? '' : verdict(base, head, change),
    };
  });
}

function code(text) {
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\|/g, '&#124;');
  return `<code>${escaped}</code>`;
}

function duration(milliseconds) {
  if (milliseconds === null) return 'no result';
  return milliseconds < 1
    ? `${(milliseconds * 1000).toPrecision(3)} µs`
    : `${milliseconds.toPrecision(3)} ms`;
}

function percent(change) {
  return change === null ? '' : `${change < 0 ? '' : '+'}${(change * 100).toFixed(1)}%`;
}

export function summary(rows, rounds) {
  const count = (/** @type {string} */ word) => rows.filter(row => row.verdict === word).length;
  const lines = [
    '## Parser benchmarks',
    '',
    `${count('faster')} faster, ${count('slower')} slower, ${rows.length} measured.`,
    '',
    `Each time is the middle of ${rounds} alternating runs of main and this PR on one runner. ` +
      `"Faster" and "slower" mark a change of at least ${MIN_CHANGE * 100}% where every run of one ` +
      'side beat every run of the other. Read any other change as noise. No change here fails the PR.',
  ];
  for (const group of new Set(rows.map(row => row.group))) {
    lines.push('', `### ${group}`, '');
    lines.push('| Benchmark | main | This PR | Change | |', '| --- | --: | --: | --: | --- |');
    for (const row of rows.filter(entry => entry.group === group)) {
      const times = `${duration(row.before)} | ${duration(row.after)}`;
      lines.push(`| ${code(row.name)} | ${times} | ${percent(row.change)} | ${row.verdict} |`);
    }
  }
  return `${lines.join('\n')}\n`;
}

function measure(parser, reportPath) {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const vitest = join(root, 'node_modules/vitest/vitest.mjs');
  const args = ['bench', '--run', '--config', 'vitest.bench.config.ts', '--outputJson', reportPath];
  const run = spawnSync(process.execPath, [vitest, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, BENCH_PARSER: parser },
  });
  if (run.error || run.status !== 0 || !existsSync(reportPath)) {
    console.error(run.stdout, run.stderr);
    throw new Error(`The benchmarks of ${parser} failed: ${run.error ?? `exit ${run.status}`}`);
  }
  return medians(JSON.parse(readFileSync(reportPath, 'utf8')));
}

function main() {
  const parsers = process.argv.slice(2).map(path => resolve(path));
  if (parsers.length !== 2 || !parsers.every(existsSync)) {
    console.error('Usage: node .github/scripts/bench-compare.mjs <base build> <head build>');
    process.exit(2);
  }
  const directory = mkdtempSync(join(tmpdir(), 'fluent-measures-bench-'));
  /** @type {import('./bench-compare.d.mts').Medians[][]} */
  const runs = [[], []];
  try {
    for (let round = 0; round < ROUNDS; round++) {
      for (const side of round % 2 === 0 ? [0, 1] : [1, 0]) {
        runs[side].push(measure(parsers[side], join(directory, `${side}-${round}.json`)));
      }
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  const rows = compare(runs[0], runs[1]);
  const text = summary(rows, ROUNDS);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  const missing = rows.filter(row => row.after === null);
  if (rows.length === 0 || missing.length > 0) {
    console.error(`The head build has no result for: ${missing.map(row => row.name).join(', ')}`);
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
