import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { git } from './gitEnvironment';

const root = fileURLToPath(new URL('..', import.meta.url));
const readText = (relativePath: string): string => readFileSync(join(root, relativePath), 'utf8');
const readJson = <T>(relativePath: string): T => JSON.parse(readText(relativePath)) as T;

const IGNORED_DIRS = new Set([
  '.changeset',
  '.docs-preview',
  '.git',
  '.stryker-tmp',
  'build',
  'coverage',
  'dist',
  'docs-shots',
  'node_modules',
  'reports',
]);

const RUNTIME_ONLY_PATHS = new Set(['.claude/worktrees']);

const PNPM_BUILTINS = new Set([
  'add',
  'audit',
  'dlx',
  'exec',
  'install',
  'list',
  'ls',
  'remove',
  'test',
  'update',
  'why',
]);

const REPO_PATH_PATTERN =
  /(?:^|[\s`"']|[(=,:])(?:\.\/)?((?:src|tests|\.github|\.claude|docs|features|eslint-rules|\.husky)\/[A-Za-z0-9._/{}$<>*-]+)/g;
const INLINE_REPO_PATH_PATTERN =
  /`(?:\.\/)?((?:src|tests|\.github|\.claude|docs|features|eslint-rules|\.husky)\/[A-Za-z0-9._/-]+)`/g;
const FENCED_BLOCK_PATTERN = /(?:^|\r?\n)(`{3,}|~{3,})[^\r\n]*\r?\n([\s\S]*?)\r?\n\1(?=\r?\n|$)/g;
const INLINE_PNPM_PATTERN = /`pnpm\s+(run\s+)?([a-z][a-z0-9:_-]*)(?:\s|`)/g;
const FENCED_PNPM_PATTERN = /(?:^|[\s;&|`(])pnpm\s+(run\s+)?([a-z][a-z0-9:_-]*)/gm;
const ROOT_FILE_PATTERN = /`([A-Za-z0-9._-]+\.(?:md|json|cjs|mjs|js|ts|yml|yaml|d\.ts))`/g;

type TrackedInventory = {
  files: Set<string>;
  dirs: Set<string>;
};

function walkFiles(base: string, directory = '.'): string[] {
  const full = directory === '.' ? base : join(base, directory);
  return readdirSync(full, { withFileTypes: true }).flatMap(entry => {
    const relativePath = directory === '.' ? entry.name : `${directory}/${entry.name}`;
    if (entry.isDirectory()) {
      return IGNORED_DIRS.has(entry.name) ? [] : walkFiles(base, relativePath);
    }
    return entry.isFile() ? [relativePath] : [];
  });
}

function listTrackedFiles(base: string): string[] {
  try {
    const tracked = git(base, 'ls-files', '-z')
      .split('\0')
      .filter(
        file =>
          file !== '' &&
          !file
            .split('/')
            .slice(0, -1)
            .some(folder => IGNORED_DIRS.has(folder)) &&
          existsSync(join(base, file))
      );
    return tracked.length > 0 ? tracked : walkFiles(base);
  } catch {
    return walkFiles(base);
  }
}

function buildInventory(files: Iterable<string>): TrackedInventory {
  const fileSet = new Set<string>();
  const dirSet = new Set<string>();
  for (const file of files) {
    fileSet.add(file);
    const parts = file.split('/');
    for (let i = 1; i < parts.length; i += 1) {
      dirSet.add(parts.slice(0, i).join('/'));
    }
  }
  return { files: fileSet, dirs: dirSet };
}

function isTrackedPath(ref: string, inventory: TrackedInventory): boolean {
  return inventory.files.has(ref) || inventory.dirs.has(ref);
}

function cleanPathRef(raw: string): string {
  return raw.replace(/[.,;:)"'`]+$/, '').replace(/\/$/, '');
}

function isConcreteRepoPath(ref: string): boolean {
  return ref !== '' && !/[*{}<>?$]/.test(ref) && !RUNTIME_ONLY_PATHS.has(ref);
}

function findMissingToolingPaths(text: string, inventory: TrackedInventory): string[] {
  const missing: string[] = [];
  for (const match of text.matchAll(REPO_PATH_PATTERN)) {
    const ref = cleanPathRef(match[1]);
    if (!isConcreteRepoPath(ref)) continue;
    if (!isTrackedPath(ref, inventory)) {
      missing.push(ref);
    }
  }
  return missing;
}

function extractFencedBlocks(markdown: string): string[] {
  return [...markdown.matchAll(FENCED_BLOCK_PATTERN)].map(match => match[2]);
}

function findMissingDocPaths(markdown: string, inventory: TrackedInventory): string[] {
  const missing: string[] = [];
  for (const match of markdown.matchAll(INLINE_REPO_PATH_PATTERN)) {
    const ref = cleanPathRef(match[1]);
    if (!isConcreteRepoPath(ref)) continue;
    if (!isTrackedPath(ref, inventory)) {
      missing.push(ref);
    }
  }
  for (const block of extractFencedBlocks(markdown)) {
    missing.push(...findMissingToolingPaths(block, inventory));
  }
  return missing;
}

function findUnknownPnpmCommands(
  markdown: string,
  scripts: Set<string>,
  bins: Set<string>
): string[] {
  const unknown: string[] = [];
  const check = (isRun: boolean, command: string): void => {
    if (isRun) {
      if (!scripts.has(command)) {
        unknown.push(`pnpm run ${command}`);
      }
      return;
    }
    if (!scripts.has(command) && !bins.has(command) && !PNPM_BUILTINS.has(command)) {
      unknown.push(`pnpm ${command}`);
    }
  };

  for (const match of markdown.matchAll(INLINE_PNPM_PATTERN)) {
    check(Boolean(match[1]), match[2]);
  }
  for (const block of extractFencedBlocks(markdown)) {
    for (const match of block.matchAll(FENCED_PNPM_PATTERN)) {
      check(Boolean(match[1]), match[2]);
    }
  }
  return unknown;
}

function findMissingRootFiles(markdown: string, inventory: TrackedInventory): string[] {
  const missing: string[] = [];
  for (const match of markdown.matchAll(ROOT_FILE_PATTERN)) {
    const ref = match[1];
    if (!inventory.files.has(ref)) {
      missing.push(ref);
    }
  }
  return missing;
}

const repoFiles = listTrackedFiles(root);
const inventory = buildInventory(repoFiles);
const pkg = readJson<{ scripts: Record<string, string> }>('package.json');
const scriptNames = new Set(Object.keys(pkg.scripts));
const binDir = join(root, 'node_modules', '.bin');
const installedBins = new Set(existsSync(binDir) ? readdirSync(binDir) : []);

const toolingFiles = repoFiles.filter(
  file =>
    (file.startsWith('.github/workflows/') && file.endsWith('.yml')) ||
    (file.startsWith('.github/actions/') && file.endsWith('.yml')) ||
    (file.startsWith('.github/scripts/') && file.endsWith('.mjs')) ||
    (file.startsWith('eslint-rules/') && file.endsWith('.js')) ||
    file === 'eslint.config.js'
);

const docFiles = repoFiles.filter(
  file =>
    file === 'AGENTS.md' ||
    file === 'CONTRIBUTING.md' ||
    file === 'RELEASING.md' ||
    file === 'README.md' ||
    file === 'PARSING.md' ||
    (file.startsWith('.github/') && file.endsWith('.md')) ||
    (file.startsWith('docs/') && file.endsWith('.md')) ||
    (file.startsWith('features/') && file.endsWith('.md')) ||
    (file.startsWith('.claude/skills/') && file.endsWith('.md'))
);

const rootFileRefDocs = ['AGENTS.md', 'CONTRIBUTING.md', 'features/README.md'].filter(file =>
  inventory.files.has(file)
);

describe('tracked path references in tooling files', () => {
  it('covers workflows, actions, scripts, and ESLint files', () => {
    expect(toolingFiles).toContain('.github/workflows/claude-review.yml');
    expect(toolingFiles).toContain('.github/scripts/regression-check.mjs');
    expect(toolingFiles).toContain('eslint-rules/vitest-chains.js');
    expect(toolingFiles).toContain('eslint.config.js');
  });

  it.each(toolingFiles)('references only tracked repository paths in %s', file => {
    const missing = findMissingToolingPaths(readText(file), inventory);
    expect(
      missing,
      `Update or remove stale repository path(s) in ${file}: ${missing.join(', ')}`
    ).toEqual([]);
  });
});

describe('tracked paths and pnpm commands in docs (inline and fenced)', () => {
  it.each(docFiles)('references only tracked repository paths in %s', file => {
    const missing = findMissingDocPaths(readText(file), inventory);
    expect(
      missing,
      `Update or remove stale repository path(s) in ${file}: ${missing.join(', ')}`
    ).toEqual([]);
  });

  it.each(docFiles)('references only valid pnpm commands in %s', file => {
    const unknown = findUnknownPnpmCommands(readText(file), scriptNames, installedBins);
    expect(
      unknown,
      `Replace unknown pnpm command(s) in ${file} with a package.json script or builtin: ${unknown.join(', ')}`
    ).toEqual([]);
  });

  it.each(rootFileRefDocs)('references only tracked root-level files in %s', file => {
    const missing = findMissingRootFiles(readText(file), inventory);
    expect(
      missing,
      `Update or remove stale root filename(s) in ${file}: ${missing.join(', ')}`
    ).toEqual([]);
  });
});

describe('reference drift detectors catch blind spots', () => {
  const sampleInventory = buildInventory([
    'AGENTS.md',
    'README.md',
    'package.json',
    '.github/actions/setup/action.yml',
    '.github/scripts/mutation-check.mjs',
    'src/index.ts',
  ]);
  const sampleScripts = new Set(['test', 'lint', 'check']);
  const sampleBins = new Set(['changeset']);

  it('catches stale skill paths in workflow, script, and ESLint messages', () => {
    const workflow = 'Read `.claude/skills/pull-request/SKILL.md` and run ./.github/actions/setup';
    const eslintRule = "message: 'Rule 3 in .claude/skills/pull-request/SKILL.md.'";
    expect(findMissingToolingPaths(workflow, sampleInventory)).toEqual([
      '.claude/skills/pull-request/SKILL.md',
    ]);
    expect(findMissingToolingPaths(eslintRule, sampleInventory)).toEqual([
      '.claude/skills/pull-request/SKILL.md',
    ]);
  });

  it('ignores glob patterns, template variables, and .claude/worktrees in tooling', () => {
    const config = [
      "ignores: ['.claude/worktrees/**', '.github/scripts/*.mjs']",
      'const p = `.github/scripts/${name}.mjs`;',
      'uses: ./.github/actions/setup',
    ].join('\n');
    expect(findMissingToolingPaths(config, sampleInventory)).toEqual([]);
  });

  it('catches missing script paths inside fenced code blocks', () => {
    const md = [
      'Run the check:',
      '```bash',
      'node .github/scripts/mutation-check.mjs',
      'node .github/scripts/removed-check.mjs',
      '```',
    ].join('\n');
    expect(findMissingDocPaths(md, sampleInventory)).toEqual(['.github/scripts/removed-check.mjs']);
  });

  it('catches unknown pnpm commands and pnpm run targets in fenced blocks and inline code', () => {
    const md = [
      'Use `pnpm test`, `pnpm changeset`, `pnpm run missing-inline`, or:',
      '```bash',
      'pnpm lint && pnpm nonexistent',
      'pnpm run test',
      'pnpm run removed-script',
      '```',
    ].join('\n');
    expect(findUnknownPnpmCommands(md, sampleScripts, sampleBins)).toEqual([
      'pnpm run missing-inline',
      'pnpm nonexistent',
      'pnpm run removed-script',
    ]);
  });

  it('catches deleted root-level filenames such as STATE-MACHINES.md', () => {
    const md = 'See `README.md`, `STATE-MACHINES.md`, and `package.json`.';
    expect(findMissingRootFiles(md, sampleInventory)).toEqual(['STATE-MACHINES.md']);
  });

  it('rejects untracked paths that are not in the tracked inventory', () => {
    expect(findMissingDocPaths('Read `docs/untracked-draft.md`.', sampleInventory)).toEqual([
      'docs/untracked-draft.md',
    ]);
  });
});
