// Checks that a fix PR adds a test that fails without the fix. It restores the base branch's
// package files, keeps the PR's tests, and runs the tests the PR adds or changes. Run it from
// the repository root on a pull request merge commit. Used by
// .github/workflows/regression-test.yml.
//
// Writes `result` to $GITHUB_OUTPUT:
//   unchanged   The PR changes only comments or formatting in the package files.
//   no-tests    The PR adds or changes no test that can run against the base branch.
//   caught      At least one of those tests, or a type assertion in them, fails against the
//               base branch.
//   not-caught  All of those tests pass against the base branch.

import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { decodeNames } from './changed-lines.mjs';
import { normalizeSource } from './normalize-source.mjs';
import { isTypeAssertionError } from './type-assertion.mjs';
import { escapeData, logText } from './workflow-commands.mjs';

// HEAD is the merge of the PR into the base branch, so its first parent is the base branch.
const BASE = 'HEAD^1';
// The files a fix to the published package changes.
const PACKAGE_PATHS = ['src/', 'package.json', 'tsup.config.ts'];
// tsc errors for an import that doesn't resolve. A test file with one of these needs a module
// or export that the PR adds, so it can't show how the base branch behaves.
const IMPORT_ERRORS = new Set(['TS2305', 'TS2307', 'TS2459', 'TS2460', 'TS2614', 'TS2724']);

/**
 * @param {...string} args
 * @returns {string[]}
 */
function git(...args) {
  const { names, invalid } = decodeNames(execFileSync('git', args));
  if (invalid.length > 0) {
    throw new Error(
      `Rename these paths: their names aren't valid UTF-8: ${logText(invalid.join(', '))}`
    );
  }
  return names;
}

/**
 * Returns a file's contents at a revision, or null if the file doesn't exist there.
 *
 * @param {string} rev
 * @param {string} path
 * @returns {string | null}
 */
function fileAt(rev, path) {
  const show = spawnSync('git', ['show', `${rev}:${path}`], { encoding: 'utf8' });
  return show.status === 0 ? show.stdout : null;
}

/**
 * Runs a Node script with this script's Node binary, not the node_modules/.bin shims, which
 * use whichever Node is on PATH.
 *
 * @param {string} script
 * @param {string[]} args
 * @param {import('node:child_process').SpawnSyncOptions} options
 */
function run(script, args, options) {
  // A test controls both streams. Keep live output, but stop GitHub from reading commands in
  // it. Each run needs a fresh token that a test name or printed message cannot predict.
  const token = options.stdio === 'inherit' ? randomUUID() : undefined;
  if (token !== undefined) console.log(`::stop-commands::${token}`);
  try {
    const result = spawnSync(process.execPath, [script, ...args], options);
    if (result.error) throw result.error;
    return result;
  } finally {
    // A child can exit without a trailing newline. Resume on a line of our own.
    if (token !== undefined) console.log(`\n::${token}::`);
  }
}

/**
 * @param {'unchanged' | 'no-tests' | 'caught' | 'not-caught'} result
 */
function setResult(result) {
  console.log(`Result: ${result}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `result=${result}\n`);
}

console.log(`Node ${process.version}`);

const packageFiles = git(
  'diff',
  '--name-only',
  '-z',
  '--no-renames',
  BASE,
  'HEAD',
  '--',
  ...PACKAGE_PATHS
);
const fixed = packageFiles.filter(path => {
  const before = fileAt(BASE, path);
  const after = fileAt('HEAD', path);
  return (
    before === null ||
    after === null ||
    normalizeSource(path, before) !== normalizeSource(path, after)
  );
});
if (fixed.length === 0) {
  console.log('This PR changes only comments or formatting in the package files.');
  setResult('unchanged');
  process.exit(0);
}
console.log(`This PR changes:\n${fixed.map(path => `  ${logText(path)}`).join('\n')}`);

const testPaths = git(
  'diff',
  '--name-only',
  '-z',
  '--no-renames',
  '--diff-filter=AM',
  BASE,
  'HEAD',
  '--',
  'tests/'
);
if (testPaths.length === 0) {
  console.log("This PR doesn't add or change anything under tests/.");
  setResult('no-tests');
  process.exit(0);
}

// Keep the PR's tests but restore the base branch's package files and delete the ones the PR
// adds. Both commands work when the files are already restored, because the workflow runs this
// script a second time on Node 24.
const added = packageFiles.filter(path => fileAt(BASE, path) === null);
const inBase = packageFiles.filter(path => !added.includes(path));
if (inBase.length > 0) execFileSync('git', ['checkout', BASE, '--', ...inBase]);
if (added.length > 0) execFileSync('git', ['rm', '-q', '-f', '--ignore-unmatch', '--', ...added]);

// tsconfig.json includes tests/, so a type-level regression test fails here, not in Vitest.
// Only type assertions count. Other type errors in a test, such as a call updated for a new
// signature, leave the Vitest result to decide.
const tsc = run('node_modules/typescript/bin/tsc', ['--noEmit', '--pretty', 'false'], {
  encoding: 'utf8',
});
if (tsc.status !== 0 && !/^\S+\(\d+,\d+\): error TS\d+/m.test(tsc.stdout)) {
  throw new Error(`tsc exited with status ${tsc.status}:\n${logText(tsc.stdout + tsc.stderr)}`);
}
const typeErrors = [
  ...tsc.stdout.matchAll(/^(tests\/.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/gm),
].map(([, file, line, column, code, message]) => ({
  file,
  line: Number(line),
  column: Number(column),
  code,
  message,
}));
const unloadable = new Set(typeErrors.filter(e => IMPORT_ERRORS.has(e.code)).map(e => e.file));

// `vitest related` runs the changed test files and the test files that import changed helpers.
// The default reporter replaces Vitest's GitHub Actions reporter, which would annotate the PR
// with the failures this check expects.
const loadablePaths = testPaths.filter(path => !unloadable.has(path));
const reportDir = mkdtempSync(join(tmpdir(), 'regression-check-'));
const report = join(reportDir, 'vitest.json');
let results = [];
try {
  if (loadablePaths.length > 0) {
    const vitest = run(
      'node_modules/vitest/vitest.mjs',
      [
        'related',
        '--run',
        '--passWithNoTests',
        '--reporter=default',
        '--reporter=json',
        `--outputFile.json=${report}`,
        ...[...unloadable].map(path => `--exclude=${path}`),
        ...loadablePaths,
      ],
      { stdio: 'inherit' }
    );
    if (![0, 1].includes(vitest.status) || !existsSync(report)) {
      throw new Error(`Vitest exited with status ${vitest.status} and no test report.`);
    }
  }
  results = existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')).testResults : [];
} finally {
  rmSync(reportDir, { recursive: true, force: true });
}

const ran = new Set();
const caught = [];
// The first type error in each test file that isn't a type assertion.
const ignoredTypeErrors = new Map();
for (const file of results) {
  const path = relative(process.cwd(), file.name);
  if (file.status === 'failed' && file.assertionResults.length === 0) {
    // The file failed to load, for example because it imports a file that the PR adds.
    unloadable.add(path);
    continue;
  }
  ran.add(path);
  const failed = file.assertionResults.filter(test => test.status === 'failed');
  for (const test of failed) caught.push(`${path} > ${test.fullName}`);
  if (file.status === 'failed' && failed.length === 0) {
    // A beforeAll or afterAll hook failed. That fails the file but not any of its tests.
    caught.push(`${path} (in a hook): ${file.message.split('\n')[0]}`);
  }
}
for (const error of typeErrors) {
  const { file, line, code, message } = error;
  if (IMPORT_ERRORS.has(code) || unloadable.has(file)) continue;
  if (!ran.has(file) && !testPaths.includes(file)) continue;
  if (isTypeAssertionError(file, readFileSync(file, 'utf8'), error)) {
    caught.push(`${file}:${line} ${code} ${message}`);
  } else if (!ignoredTypeErrors.has(file)) {
    ignoredTypeErrors.set(file, error);
  }
}

if (caught.length > 0) {
  console.log(
    `These fail against the base branch:\n${caught.map(item => `  ${logText(item)}`).join('\n')}`
  );
  setResult('caught');
} else {
  for (const path of unloadable) {
    console.log(
      `::notice::${escapeData(path)} doesn't load against the base branch because it imports a module or export that this PR adds, so its tests don't count. Put the regression test in a file that loads on the base branch.`
    );
  }
  for (const [path, { line, code }] of ignoredTypeErrors) {
    console.log(
      `::notice::${escapeData(path)} fails the type check against the base branch (${code} on line ${line}), but that doesn't count because it isn't in a type assertion. For a type-level regression test, use expectTypeOf, assertType or @ts-expect-error. The test also needs an expect (AGENTS.md rule 10).`
    );
  }
  setResult(ran.size > 0 ? 'not-caught' : 'no-tests');
}
