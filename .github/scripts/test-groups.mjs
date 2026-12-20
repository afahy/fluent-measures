import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TEST_FILE = /\.(?:test|spec)\.(?:[cm]?[jt]s|[jt]sx)$/;
const CHILD_PROCESS_REFERENCE =
  /(?:from\s+['"](?:node:)?child_process['"]|require\(\s*['"](?:node:)?child_process['"]\s*\)|from\s+['"](?:\.\.?\/)+gitEnvironment['"])/;
const GIT_ISOLATION = 'tests/gitEnvironment.test.ts';

function testFiles(testsDir) {
  function walk(directory, prefix) {
    return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
      const full = join(directory, entry.name);
      const relativePath = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) return walk(full, relativePath);
      return entry.isFile() && TEST_FILE.test(entry.name) ? [[relativePath, full]] : [];
    });
  }
  return walk(testsDir, 'tests').sort(([a], [b]) => (a < b ? -1 : 1));
}

/**
 * Finds every test file under `testsDir` (other than `gitEnvironment.test.ts`) that starts a child
 * process directly or through `./gitEnvironment`, across all Vitest file formats.
 */
export function findChildProcessTests(testsDir = 'tests') {
  return testFiles(testsDir)
    .filter(
      ([name, full]) =>
        name !== GIT_ISOLATION && CHILD_PROCESS_REFERENCE.test(readFileSync(full, 'utf8'))
    )
    .map(([name]) => name);
}

/**
 * Puts each test file under `testsDir` in exactly one group. CI runs each group in its own job.
 * - `git-isolation`: `gitEnvironment.test.ts`, which runs the `subprocess` files again in a
 *   nested Vitest run.
 * - `subprocess`: the files that `findChildProcessTests` returns.
 * - `unit`: each other file. These files reach 100% coverage of `src/` without the others.
 */
export function testGroups(testsDir = 'tests') {
  const subprocess = findChildProcessTests(testsDir);
  const others = new Set([...subprocess, GIT_ISOLATION]);
  const names = testFiles(testsDir).map(([name]) => name);
  return {
    unit: names.filter(name => !others.has(name)),
    subprocess,
    'git-isolation': names.filter(name => name === GIT_ISOLATION),
  };
}

/**
 * Vitest takes each file name on its command line as a filter. It runs each test file whose path
 * contains the name, and it ignores case (`filterFiles` in Vitest). Returns `[group, name, other]`
 * for each `name` of a `group` that would also run the file `other` of another group.
 */
export function filterOverlaps(groups) {
  const entries = Object.entries(groups);
  return entries.flatMap(([group, names]) =>
    entries.flatMap(([otherGroup, others]) =>
      otherGroup === group
        ? []
        : names.flatMap(name =>
            others
              .filter(other => other.toLocaleLowerCase().includes(name.toLocaleLowerCase()))
              .map(other => [group, name, other])
          )
    )
  );
}

function main() {
  const [group, ...options] = process.argv.slice(2);
  const groups = testGroups();
  if (!Object.hasOwn(groups, group) || options.some(option => !option.startsWith('-'))) {
    console.error(
      `Usage: node .github/scripts/test-groups.mjs <${Object.keys(groups).join(' | ')}> [Vitest options]`
    );
    return 2;
  }
  const overlaps = filterOverlaps(groups);
  for (const [name, filter, other] of overlaps) {
    console.error(
      `Vitest would also run ${other} with the ${name} group, because its path contains ` +
        `${filter}. Rename one of the two files.`
    );
  }
  if (overlaps.length) return 1;
  const files = groups[group];
  if (!files.length) {
    console.error(`The ${group} group has no test files.`);
    return 1;
  }
  const vitest = fileURLToPath(new URL('../../node_modules/vitest/vitest.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [vitest, 'run', ...options, ...files], {
    stdio: 'inherit',
  });
  if (result.error) console.error(result.error);
  return result.status ?? 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
