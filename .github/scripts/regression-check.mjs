import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { decodeNames } from './changed-lines.mjs';
import { normalizeSource } from './normalize-source.mjs';
import { isTypeAssertionError } from './type-assertion.mjs';
import { escapeData, logText } from './workflow-commands.mjs';

const BASE = 'HEAD^1';
const PACKAGE_PATHS = ['src/', 'package.json', 'tsup.config.ts'];
const IMPORT_ERRORS = new Set(['TS2305', 'TS2307', 'TS2459', 'TS2460', 'TS2614', 'TS2724']);

function git(...args) {
  const { names, invalid } = decodeNames(execFileSync('git', args));
  if (invalid.length > 0) {
    throw new Error(
      `Rename these paths: their names aren't valid UTF-8: ${logText(invalid.join(', '))}`
    );
  }
  return names;
}

function fileAt(rev, path) {
  const show = spawnSync('git', ['show', `${rev}:${path}`], { encoding: 'utf8' });
  return show.status === 0 ? show.stdout : null;
}

function run(script, args, options) {
  const token = options.stdio === 'inherit' ? randomUUID() : undefined;
  if (token !== undefined) console.log(`::stop-commands::${token}`);
  try {
    const result = spawnSync(process.execPath, [script, ...args], options);
    if (result.error) throw result.error;
    return result;
  } finally {
    if (token !== undefined) console.log(`\n::${token}::`);
  }
}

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

const added = packageFiles.filter(path => fileAt(BASE, path) === null);
const inBase = packageFiles.filter(path => !added.includes(path));
if (inBase.length > 0) execFileSync('git', ['checkout', BASE, '--', ...inBase]);
if (added.length > 0) execFileSync('git', ['rm', '-q', '-f', '--ignore-unmatch', '--', ...added]);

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
const ignoredTypeErrors = new Map();
for (const file of results) {
  const path = relative(process.cwd(), file.name);
  if (file.status === 'failed' && file.assertionResults.length === 0) {
    unloadable.add(path);
    continue;
  }
  ran.add(path);
  const failed = file.assertionResults.filter(test => test.status === 'failed');
  for (const test of failed) caught.push(`${path} > ${test.fullName}`);
  if (file.status === 'failed' && failed.length === 0) {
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
      `::notice::${escapeData(path)} fails the type check against the base branch (${code} on line ${line}), but that doesn't count because it isn't in a type assertion. For a type-level regression test, use expectTypeOf, assertType or @ts-expect-error. The test also needs an expect (rule 10 in .claude/skills/pull-request/SKILL.md).`
    );
  }
  setResult(ran.size > 0 ? 'not-caught' : 'no-tests');
}
