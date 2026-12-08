import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, matchesGlob } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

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

function walkFiles(directory = '.'): string[] {
  const full = directory === '.' ? root : join(root, directory);
  return readdirSync(full, { withFileTypes: true }).flatMap(entry => {
    const relativePath = directory === '.' ? entry.name : `${directory}/${entry.name}`;
    if (entry.isDirectory()) {
      return IGNORED_DIRS.has(entry.name) ? [] : walkFiles(relativePath);
    }
    return entry.isFile() ? [relativePath] : [];
  });
}

const repoFiles = walkFiles();
const markdownFiles = repoFiles.filter(file => file.endsWith('.md'));
const agentDocFiles = markdownFiles.filter(
  file =>
    file === 'AGENTS.md' ||
    file === 'CONTRIBUTING.md' ||
    file === 'RELEASING.md' ||
    file.startsWith('.claude/skills/')
);

describe('spellcheck and config coverage', () => {
  const cspell = readJson<{
    files: string[];
    ignorePaths: string[];
    words: string[];
  }>('cspell.json');
  const lintStaged = readJson<Record<string, string[]>>('.lintstagedrc');

  it('spellchecks every repository Markdown file in cspell.json', () => {
    const unchecked = markdownFiles.filter(
      file => !cspell.files.some(glob => matchesGlob(file, glob))
    );
    expect(unchecked).toEqual([]);
  });

  it('runs cspell in lint-staged for every dot-folder with Markdown files', () => {
    const dotFolders = [
      ...new Set(
        markdownFiles
          .filter(file => file.startsWith('.') && file.includes('/'))
          .map(file => file.split('/')[0])
      ),
    ];
    const cspellGlobs = Object.entries(lintStaged)
      .filter(([, tasks]) => tasks.some(task => task.startsWith('cspell')))
      .map(([glob]) => glob);
    const missing = dotFolders.filter(
      folder => !cspellGlobs.some(glob => matchesGlob(`${folder}/a/b.md`, glob))
    );
    expect(missing).toEqual([]);
  });

  it('keeps only custom cspell words that appear in spellchecked files', () => {
    const checked = repoFiles.filter(file => cspell.files.some(glob => matchesGlob(file, glob)));
    const corpus = checked.map(readText).join('\n');
    const unused = cspell.words.filter(word => !new RegExp(`\\b${word}\\b`, 'i').test(corpus));
    expect(unused).toEqual([]);
  });

  it('references only existing directories in tsconfig.json include and cspell.json ignorePaths', () => {
    const tsconfig = readJson<{ include: string[] }>('tsconfig.json');
    const generated = new Set(['coverage', 'dist', 'build', 'reports']);
    const missingTs = tsconfig.include
      .map(glob => glob.split('/')[0])
      .filter(dir => !existsSync(join(root, dir)));
    const missingCspell = cspell.ignorePaths
      .map(glob => glob.split('/')[0])
      .filter(dir => !generated.has(dir) && !existsSync(join(root, dir)));
    expect(missingTs).toEqual([]);
    expect(missingCspell).toEqual([]);
  });
});

describe('CONTRIBUTING.md budgets and thresholds', () => {
  const contributing = readText('CONTRIBUTING.md');

  it('matches the ESM and CJS size budgets in .size-limit.cjs', () => {
    const limits = createRequire(import.meta.url)('../.size-limit.cjs') as {
      path: string;
      limit: string;
    }[];
    const esm = limits.find(entry => entry.path === 'dist/index.js')?.limit;
    const cjs = limits.find(entry => entry.path === 'dist/index.cjs')?.limit;
    const match =
      /budgets are (\d+(?:\.\d+)? kB) for ESM \(`dist\/index\.js`\) and (\d+(?:\.\d+)? kB) for CommonJS\s+\(`dist\/index\.cjs`\)/.exec(
        contributing
      );
    expect(match?.[1]).toBe(esm);
    expect(match?.[2]).toBe(cjs);
  });

  it('matches the Stryker break threshold in stryker.config.json', () => {
    const stryker = readJson<{ thresholds: { break: number } }>('stryker.config.json');
    const match = /`stryker\.config\.json` \(currently (\d+)\)/.exec(contributing);
    expect(Number(match?.[1])).toBe(stryker.thresholds.break);
  });
});

describe('agent-facing and contributor doc references', () => {
  const pkg = readJson<{ scripts: Record<string, string> }>('package.json');
  const validCommands = new Set([
    ...Object.keys(pkg.scripts),
    'add',
    'changeset',
    'dlx',
    'exec',
    'install',
    'remove',
    'run',
    'test',
    'update',
  ]);
  const repoPathPattern =
    /`((?:src|tests|\.github|\.claude|docs|features|eslint-rules|\.husky)\/[A-Za-z0-9._/-]+)`/g;
  const pnpmCommandPattern = /`pnpm ([a-z][a-z0-9:_-]*)(?:\s|`)/g;

  it.each(agentDocFiles)('references only existing repository paths in %s', file => {
    const text = readText(file);
    const missing = [...text.matchAll(repoPathPattern)]
      .map(match => match[1].replace(/\/$/, ''))
      .filter(ref => !existsSync(join(root, ref)));
    expect(missing).toEqual([]);
  });

  it.each(agentDocFiles)('references only valid pnpm scripts in %s', file => {
    const text = readText(file);
    const unknown = [...text.matchAll(pnpmCommandPattern)]
      .map(match => match[1])
      .filter(command => !validCommands.has(command));
    expect(unknown).toEqual([]);
  });
});
