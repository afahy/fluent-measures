import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { git, withoutGitRepository } from './gitEnvironment';

const root = fileURLToPath(new URL('..', import.meta.url));
const readText = (relativePath: string): string => readFileSync(join(root, relativePath), 'utf8');
const readJson = (relativePath: string): unknown => JSON.parse(readText(relativePath));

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

function trackedFiles(base: string): string[] {
  try {
    return git(base, 'ls-files', '-z')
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
  } catch {
    return [];
  }
}

function listRepositoryFiles(base: string): string[] {
  const tracked = trackedFiles(base);
  return tracked.length > 0 ? tracked : walkFiles(base);
}

const repoFiles = listRepositoryFiles(root);
const markdownFiles = repoFiles.filter(file => file.endsWith('.md'));

describe('the repository file list', () => {
  it('lists tracked files only in a git repository', () => {
    const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'fluent-measures-repo-files-')));
    try {
      git(scratch, 'init', '--quiet', '--initial-branch', 'main');
      mkdirSync(join(scratch, '.github'));
      mkdirSync(join(scratch, '.changeset'));
      for (const file of ['README.md', '.github/a.md', '.changeset/a.md', 'removed.md']) {
        writeFileSync(join(scratch, file), '');
      }
      git(scratch, 'add', '.');
      rmSync(join(scratch, 'removed.md'));
      mkdirSync(join(scratch, '.cursor', 'commands'), { recursive: true });
      writeFileSync(join(scratch, '.cursor', 'commands', 'a.md'), '');
      writeFileSync(join(scratch, 'untracked.md'), '');

      expect(listRepositoryFiles(scratch).sort()).toEqual(['.github/a.md', 'README.md']);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('reads the folder when git tracks no file in it', () => {
    const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'fluent-measures-repo-files-')));
    try {
      git(scratch, 'init', '--quiet', '--initial-branch', 'main');
      mkdirSync(join(scratch, 'docs'));
      mkdirSync(join(scratch, 'node_modules'));
      for (const file of ['README.md', 'docs/a.md', 'node_modules/a.md']) {
        writeFileSync(join(scratch, file), '');
      }

      expect(listRepositoryFiles(scratch).sort()).toEqual(['README.md', 'docs/a.md']);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});

describe('spellcheck and config coverage', () => {
  const cspell = readJson('cspell.json') as {
    files: string[];
    ignorePaths: string[];
    words: string[];
  };
  const lintStaged = readJson('.lintstagedrc') as Record<string, string[]>;

  const NOT_SPELLCHECKED = ['tests/fixtures/mutation/README.md'];
  const isSpellchecked = (file: string): boolean =>
    cspell.files.some(glob => matchesGlob(file, glob)) &&
    !cspell.ignorePaths.some(glob => matchesGlob(file, glob));

  it('spellchecks every repository Markdown file but the listed ones in cspell.json', () => {
    expect(markdownFiles.filter(file => !isSpellchecked(file))).toEqual(NOT_SPELLCHECKED);
  });

  it('spellchecks the skills and no other folder below .claude', () => {
    expect(isSpellchecked('.claude/skills/a/SKILL.md')).toBe(true);
    expect(isSpellchecked('.claude/notes/a.md')).toBe(false);
  });

  it('keeps nested worktrees out of the spellcheck', () => {
    expect(cspell.ignorePaths).toContain('.claude/worktrees/**');
  });

  it(
    'runs cspell one time for each repository Markdown file in the pre-commit hook',
    { timeout: 30_000 },
    () => {
      const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'fluent-measures-repo-docs-')));
      try {
        const repository = join(scratch, 'repository');
        const log = join(scratch, 'cspell-files');
        const recorder = join(scratch, 'record.cjs');
        writeFileSync(
          recorder,
          `require('node:fs').appendFileSync(${JSON.stringify(log)}, process.argv.slice(2).join('\\n') + '\\n');\n`
        );
        writeFileSync(log, '');
        const config = join(scratch, 'lint-staged.json');
        const cspellGlobs = Object.keys(lintStaged).filter(glob =>
          lintStaged[glob].some(task => task.startsWith('cspell'))
        );
        writeFileSync(
          config,
          JSON.stringify(
            Object.fromEntries(
              cspellGlobs.map(glob => [glob, `"${process.execPath}" "${recorder}"`])
            )
          )
        );

        mkdirSync(repository);
        git(repository, 'init', '--quiet', '--initial-branch', 'main');
        git(repository, 'config', 'user.name', 'Docs Test');
        git(repository, 'config', 'user.email', 'docs-test@example.invalid');
        git(repository, 'config', 'commit.gpgsign', 'false');
        git(repository, 'commit', '--quiet', '--allow-empty', '-m', 'chore: start');
        for (const file of markdownFiles) {
          mkdirSync(dirname(join(repository, file)), { recursive: true });
          writeFileSync(join(repository, file), '');
        }
        git(repository, 'add', '.');

        const lintStagedPackage = dirname(
          createRequire(import.meta.url).resolve('lint-staged/package.json')
        );
        execFileSync(
          process.execPath,
          [
            join(lintStagedPackage, 'bin/lint-staged.js'),
            '--config',
            config,
            '--no-stash',
            '--quiet',
          ],
          { cwd: repository, env: withoutGitRepository(), stdio: 'pipe', timeout: 20_000 }
        );
        const checked = readFileSync(log, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map(file => relative(repository, file).replace(/\\/g, '/'));
        expect(checked.sort()).toEqual([...markdownFiles].sort());
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    }
  );

  it('keeps only custom cspell words that appear in spellchecked files', () => {
    const checked = repoFiles.filter(file => cspell.files.some(glob => matchesGlob(file, glob)));
    const corpus = checked.map(readText).join('\n');
    const unused = cspell.words.filter(word => !new RegExp(`\\b${word}\\b`, 'i').test(corpus));
    expect(unused).toEqual([]);
  });

  it('references only existing directories in tsconfig.json include and cspell.json ignorePaths', () => {
    const tsconfig = readJson('tsconfig.json') as { include: string[] };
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

describe('repository references in docs and tooling', () => {
  // Historical entries and test fixtures can deliberately refer to files that no longer exist.
  const docs = markdownFiles.filter(file => file !== 'CHANGELOG.md' && !file.startsWith('tests/'));
  const tooling = repoFiles.filter(file =>
    [
      '.github/workflows/*.{yml,yaml}',
      '.github/actions/**/action.{yml,yaml}',
      '.github/scripts/**/*.mjs',
      'eslint-rules/**/*.js',
      'eslint.config.js',
    ].some(glob => matchesGlob(file, glob))
  );
  const pkg = readJson('package.json') as { scripts: Record<string, string> };
  const scripts = new Set(Object.keys(pkg.scripts));
  const otherCommands = new Set([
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

  function missingPaths(text: string, files: string[]): string[] {
    // Match whole literal paths, leaving globs and interpolated names alone.
    const path =
      /(?:^|[\s`"'(=,:])(?:\.\/)?((?:src|tests|bench|\.github|\.claude|docs|features|eslint-rules|\.husky)\/[\w./-]*)(?=$|[\s`"'),;:])/g;
    return [...text.matchAll(path)]
      .map(([, ref]) => ref.replace(/\.$/, '').replace(/\/$/, ''))
      .filter(ref => !files.some(file => file === ref || file.startsWith(`${ref}/`)));
  }

  function unknownCommands(markdown: string, scriptNames: Set<string>): string[] {
    // Look inside inline code and fenced examples, including indented shell commands.
    const code = [...markdown.matchAll(/(```|~~~|`)([\s\S]*?)\1/g)].map(([, , block]) => block);
    const command = /(?:^|[\s;&|])(pnpm[ \t]+(run[ \t]+)?(\w[\w:.-]*))(?=$|[\s;&|])/g;
    return code.flatMap(block =>
      [...block.matchAll(command)]
        .filter(([, , run, name]) => !scriptNames.has(name) && (run || !otherCommands.has(name)))
        .map(([, invocation]) => invocation)
    );
  }

  it.each([...docs, ...tooling])('references only tracked repository paths in %s', file => {
    expect(missingPaths(readText(file), repoFiles)).toEqual([]);
  });

  it('checks paths in tooling even when the referenced directory is gone', () => {
    const text = [
      'uses: ./.github/actions/setup',
      'uses: ./.github/actions/old-setup',
      'See .claude/skills/old-request/SKILL.md.',
      'node .github/scripts/old.mjs',
      'Open `docs/index.html`.',
      "ignores: ['.github/scripts/*.mjs', '.claude/worktrees/**']",
      'const path = `.github/scripts/${name}.mjs`;',
    ].join('\n');
    expect(missingPaths(text, ['.github/actions/setup/action.yml'])).toEqual([
      '.github/actions/old-setup',
      '.claude/skills/old-request/SKILL.md',
      '.github/scripts/old.mjs',
      'docs/index.html',
    ]);
  });

  const rootFile = /`([\w.-]+\.(?:json|md|[cm]?js|ts|ya?ml))`/g;
  it.each(['AGENTS.md', 'features/README.md'])('names only tracked root files in %s', file => {
    const names = [...readText(file).matchAll(rootFile)].map(([, name]) => name);
    expect(names.filter(name => !repoFiles.includes(name))).toEqual([]);
  });

  it('names only existing root and workflow files in SECURITY.md', () => {
    const names = [...readText('SECURITY.md').matchAll(rootFile)].map(([, name]) => name);
    expect(names).toContain('package.json');
    expect(
      names.filter(
        name => !repoFiles.includes(name) && !repoFiles.includes(`.github/workflows/${name}`)
      )
    ).toEqual([]);
  });

  it.each(docs)('references only valid pnpm scripts in %s', file => {
    expect(unknownCommands(readText(file), scripts)).toEqual([]);
  });

  it('checks chained commands and requires a package script after pnpm run', () => {
    const text = [
      'Use `pnpm install` and `pnpm run install`.',
      '   ```bash',
      '   pnpm run lint && pnpm removed',
      '   pnpm run release:removed --flag',
      '   ```',
    ].join('\n');
    expect(unknownCommands(text, new Set(['lint']))).toEqual([
      'pnpm run install',
      'pnpm removed',
      'pnpm run release:removed',
    ]);
  });
});
