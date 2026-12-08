import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { devNull } from 'node:os';
import { join } from 'node:path';
import { env } from 'node:process';

// The variables that tell git which repository to use, as `git rev-parse --local-env-vars` lists
// them. Git sets some of them when it runs a hook: in a linked worktree, the pre-push hook gets
// GIT_DIR. A `git` that a test starts would inherit them and change this repository instead of the
// test's own, so a test must leave them out.
const REPOSITORY_VARIABLES = new Set([
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_COMMON_DIR',
  'GIT_CONFIG',
  'GIT_CONFIG_COUNT',
  'GIT_CONFIG_PARAMETERS',
  'GIT_DIR',
  'GIT_GRAFT_FILE',
  'GIT_IMPLICIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_NO_REPLACE_OBJECTS',
  'GIT_OBJECT_DIRECTORY',
  'GIT_PREFIX',
  'GIT_REPLACE_REF_BASE',
  'GIT_SHALLOW_FILE',
  'GIT_WORK_TREE',
]);

/**
 * Returns `base` without the variables that tell git which repository to use, and isolates it
 * from developer global and system config. Repository-local config and hooks still apply. Use
 * it for each child process that runs git, a git hook or a package manager.
 */
export function withoutGitRepository(base: typeof env = env): typeof env {
  return {
    ...Object.fromEntries(
      Object.entries(base).filter(
        // GIT_CONFIG_KEY_n and GIT_CONFIG_VALUE_n go with GIT_CONFIG_COUNT.
        ([name]) => !REPOSITORY_VARIABLES.has(name) && !/^GIT_CONFIG_(?:KEY|VALUE)_\d+$/.test(name)
      )
    ),
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: '1',
  };
}

/** Runs git in `cwd` without the repository variables, and returns what it prints. */
export function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: withoutGitRepository(),
    timeout: 10_000,
  });
}

const TEST_FILE = /\.(?:test|spec)\.(?:[cm]?[jt]s|[jt]sx)$/;
const CHILD_PROCESS_REFERENCE =
  /(?:from\s+['"](?:node:)?child_process['"]|require\(\s*['"](?:node:)?child_process['"]\s*\)|from\s+['"](?:\.\.?\/)+gitEnvironment['"])/;

/**
 * Finds every test file under `testsDir` (other than `gitEnvironment.test.ts`) that starts a child
 * process directly or through `./gitEnvironment`, across all Vitest file formats.
 */
export function findChildProcessTests(testsDir = 'tests'): string[] {
  function walk(directory: string, prefix: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
      const full = join(directory, entry.name);
      const relativePath = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) return walk(full, relativePath);
      if (!entry.isFile() || !TEST_FILE.test(entry.name)) return [];
      if (relativePath === 'tests/gitEnvironment.test.ts') return [];
      return CHILD_PROCESS_REFERENCE.test(readFileSync(full, 'utf8')) ? [relativePath] : [];
    });
  }
  return walk(testsDir, 'tests').sort();
}
