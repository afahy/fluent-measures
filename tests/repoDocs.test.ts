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
import { dirname, join, matchesGlob, posix, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { git, withoutGitRepository } from './gitEnvironment';
import { parseWorkflow, shellCommands, workflowFiles, workflowSteps } from './workflowSteps';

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

  it('spellchecks GitHub templates and excludes local notes', () => {
    expect(isSpellchecked('.github/pull_request_template.md')).toBe(true);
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
    const generated = new Set(['coverage', 'dist', 'build', 'reports', '.claude/worktrees']);
    const missingTs = tsconfig.include
      .map(glob => glob.split('/')[0])
      .filter(dir => !existsSync(join(root, dir)));
    const missingCspell = cspell.ignorePaths
      .map(glob => glob.replace(/\/\*\*$/, ''))
      .filter(dir => !generated.has(dir) && !existsSync(join(root, dir)));
    expect(missingTs).toEqual([]);
    expect(missingCspell).toEqual([]);
  });
});

describe('repository references in docs and tooling', () => {
  const docs = markdownFiles.filter(file => file !== 'CHANGELOG.md' && !file.startsWith('tests/'));
  const workflows = workflowFiles().filter(file => repoFiles.includes(file));
  const tooling = repoFiles.filter(file =>
    ['.github/scripts/**/*.{mjs,sh}', '.husky/**', 'eslint-rules/**/*.js', 'eslint.config.js'].some(
      glob => matchesGlob(file, glob)
    )
  );
  const pkg = readJson('package.json') as { scripts: Record<string, string> };
  const scripts = new Set(Object.keys(pkg.scripts));
  const otherCommands = new Set(
    'add audit changeset dlx exec i install list ls pack remove run store test update'.split(' ')
  );

  function missingPaths(text: string, files: string[], file = ''): string[] {
    const refs: string[] = [];
    function resolveLocal(_: string, target: string): string {
      const [path] = target.split(/[?#]/);
      if (/^[\w.-][\w./-]*$/.test(path)) refs.push(posix.join(posix.dirname(file), path));
      return ' ';
    }
    if (file.endsWith('.md')) {
      text = text.replace(/\]\(<?([^\s)>]+)>?(?:\s+["'][^)]*["'])?\)/g, resolveLocal);
    } else if (file.endsWith('.js') || file.endsWith('.mjs')) {
      text = text.replace(
        /\b(?:from\s+|import\s*(?:\(\s*)?|require\s*\(\s*)["'](\.\.?\/[^"'\n]+)["']/g,
        resolveLocal
      );
    }
    const rootPath =
      /(?:^|[[\s`"'(=,:])(?:@|:\(exclude\))?(?:\.\/)?((?:src|tests|bench|\.github|\.claude|docs|features|eslint-rules|\.husky)\/[\w./-]*)(?=$|[\s`"'),;:\]])/g;
    const local = text.replace(/https?:\/\/[^\s`"')]+/g, ' ');
    for (const [, ref] of local.matchAll(rootPath)) refs.push(ref.replace(/\.$/, ''));
    return refs
      .map(ref => ref.replace(/\/$/, ''))
      .filter(
        ref =>
          ref !== '.' &&
          !IGNORED_DIRS.has(ref.split('/')[0]) &&
          !/^\.claude\/worktrees(?:\/|$)/.test(ref) &&
          !files.some(file => file === ref || file.startsWith(`${ref}/`))
      );
  }

  function unknownPnpm(script: string, scriptNames: Set<string>): string[] {
    const unquoted = script.replace(/"(\$\(pnpm [^()"\n]*\))"/g, '$1');
    return shellCommands(unquoted).flatMap(([tool, ...args]) => {
      if (tool === 'timeout') {
        const duration = args.findIndex(arg => /^\d+[smhd]?$/.test(arg));
        if (duration < 0) return [];
        [tool, ...args] = args.slice(duration + 1);
      }
      if (tool !== 'pnpm') return [];
      let run = false;
      for (let i = 0; i < args.length; i++) {
        const name = args[i];
        if (/^(?:--filter(?:-prod)?(?:=|$)|-F)/.test(name)) return [];
        if (/^(?:--dir(?:=|$)|-C)/.test(name)) {
          const dir = name.replace(/^(?:--dir|-C)=?/, '') || args[++i];
          if (dir !== '.' && dir !== './') return [];
          continue;
        }
        if (['--reporter', '--loglevel'].includes(name)) {
          i++;
          continue;
        }
        if (name.startsWith('-')) continue;
        if (!run && name === 'run') {
          run = true;
          continue;
        }
        if (!/^[\w: .-]+$/.test(name) || name.includes('EXPRESSION')) return [];
        if (scriptNames.has(name) || (!run && otherCommands.has(name))) return [];
        return [run ? `pnpm run ${name}` : `pnpm ${name}`];
      }
      return [];
    });
  }

  function unknownCommands(markdown: string, scriptNames: Set<string>): string[] {
    const code = /(?<!`)(`+|~{3,})(?!`)([\s\S]*?)(?<!`)\1(?!`)/g;
    return [...markdown.matchAll(code)].flatMap(([, marker, body]) => {
      if (marker.length < 3) return unknownPnpm(body, scriptNames);
      const [language, ...lines] = body.split('\n');
      if (!/^(?:(?:bash|sh|shell|zsh|console)\b.*)?$/i.test(language.trim())) return [];
      return unknownPnpm(lines.join('\n').replace(/^\s*\$ +/gm, ''), scriptNames);
    });
  }

  function workflowProblems(text: string, files: string[], scriptNames: Set<string>): string[] {
    const problems: string[] = [];
    for (const step of workflowSteps(parseWorkflow(text))) {
      const { uses, run, 'working-directory': directory } = step;
      if (
        uses &&
        /^\.\/[\w./-]+$/.test(uses) &&
        !['action.yml', 'action.yaml'].some(name => files.includes(posix.join(uses, name)))
      ) {
        problems.push(uses);
      }
      if (run && (!directory || ['.', './', '${{ github.workspace }}'].includes(directory)))
        problems.push(...unknownPnpm(run, scriptNames));
    }
    return problems;
  }

  it.each([...docs, ...tooling, ...workflows])(
    'references only tracked repository paths in %s',
    file => {
      expect(missingPaths(readText(file), repoFiles, file)).toEqual([]);
    }
  );

  it('uses tracked scripts in package.json', () => {
    expect.hasAssertions();
    for (const [name, script] of Object.entries(pkg.scripts)) {
      expect(missingPaths(script, repoFiles), name).toEqual([]);
    }
  });

  it.each(workflows)('uses local action manifests and valid root pnpm commands in %s', file => {
    expect(workflowProblems(readText(file), repoFiles, scripts)).toEqual([]);
  });

  it('requires a manifest in each local action directory, including composite steps', () => {
    const files = [
      '.github/actions/setup/README.md',
      '.github/actions/setup/nested/action.yml',
      '.github/workflows/ci.yml',
    ];
    const workflow = `jobs:
  reuse: {uses: ./.github/workflows/ci.yml}
  test:
    steps:
      - uses: ./.github/actions/setup
      - run: ls .github/actions/setup`;
    const action = 'runs: {using: composite, steps: [{uses: "./.github/actions/setup"}]}';
    expect(workflowProblems(workflow, files, scripts)).toEqual(['./.github/actions/setup']);
    expect(workflowProblems(action, files, scripts)).toEqual(['./.github/actions/setup']);
    expect(
      workflowProblems(workflow, [...files, '.github/actions/setup/action.yml'], scripts)
    ).toEqual([]);
    expect(
      workflowProblems(action, [...files, '.github/actions/setup/action.yaml'], scripts)
    ).toEqual([]);
  });

  it('checks literal root commands in workflow and composite action steps', () => {
    const workflow = `jobs:
  test:
    defaults: {run: {working-directory: other}}
    steps:
      - run: pnpm run elsewhere
      - working-directory: .
        run: |
          pnpm docs:audit --directory build/site
          timeout --signal=INT 27m pnpm run check
          pnpm run "$SCRIPT" && pnpm run \${{ matrix.task }}
          pnpm -C other run child && pnpm --dir=other child && pnpm --filter pkg child
          pnpm audit && pnpm pack && pnpm list && pnpm store path`;
    const action = 'runs: {using: composite, steps: [{run: pnpm -s run removed}]}';
    expect(workflowProblems(workflow, [], new Set())).toEqual([
      'pnpm docs:audit',
      'pnpm run check',
    ]);
    expect(workflowProblems(action, [], new Set())).toEqual(['pnpm run removed']);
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

  it.each([
    ['ci', 'ci-ok'],
    ['commitlint', 'conventional-commits'],
    ['regression-test', 'regression-test'],
    ['evidence', 'evidence'],
  ])(
    'requires the %s check on the current head against main even with a ready status',
    (file, id) => {
      const { jobs } = parseWorkflow(readText(`.github/workflows/${file}.yml`));
      const job = jobs?.[id];
      expect(job).toBeDefined();
      const name = job && 'name' in job ? String(job.name) : id;
      const rule =
        readText('AGENTS.md')
          .split(/^- /m)
          .find(item => item.includes('`' + name + '`')) ?? '';
      expect(rule.replace(/\s+/g, ' ')).toMatch(/targets `main`.*current head.*even if .*`ready`/);
    }
  );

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

  it('resolves local links and module specifiers from the referencing file', () => {
    const files = ['skills/council/ledger.md', 'tools/helper.mjs', 'docs/page.md'];
    const doc = [
      '[ledger](../council/ledger.md) [old](../council/old.md)',
      '[missing](docs/page.md#setup) [remote](https://example.org/docs/remote.md)',
      '[section](#setup) [generated](../../reports/coverage.html)',
    ].join('\n');
    expect(missingPaths(doc, files, 'skills/team/SKILL.md')).toEqual([
      'skills/council/old.md',
      'skills/team/docs/page.md',
    ]);
    const module = 'import "./helper.mjs"; import x from "./removed.mjs"; import("./docs/old.js")';
    expect(missingPaths(module, files, 'tools/run.mjs')).toEqual([
      'tools/removed.mjs',
      'tools/docs/old.js',
    ]);
  });

  it('checks literal Git exclusions, skill arguments and YAML lists without matching glob prefixes', () => {
    const text = [
      ':(exclude)tests/fixtures/old',
      'RUBRIC=@.claude/skills/example/rubric.md',
      'paths: [docs/old.md, src/old.ts]',
      'tests/fixtures/** docs/{one,two}.md src/file?.ts .claude/worktrees/run/notes.md',
      'https://example.org/show?file=docs/not-local.md',
    ].join('\n');
    expect(missingPaths(text, [])).toEqual([
      'tests/fixtures/old',
      '.claude/skills/example/rubric.md',
      'docs/old.md',
      'src/old.ts',
    ]);
  });

  it('checks quoted names, flags and subshells only at command positions', () => {
    const text = [
      'Use `pnpm run "missing"` and `pnpm run \'also-missing\'`.',
      '~~~sh',
      'pnpm -s lint && pnpm run --silent old',
      'pnpm run --if-present install; (pnpm gone) && echo $(pnpm removed)',
      'out="$(pnpm -s quoted)" && pnpm --dir . --reporter append-only run lost',
      'pnpm run "missing task" && pnpm run "lint"',
      'pnpm run -s lint && pnpm run --if-present lint',
      'echo pnpm example # pnpm ignored',
      "echo '$(pnpm example)'",
      '# pnpm example',
      '~~~',
    ].join('\n');
    expect(unknownCommands(text, new Set(['lint']))).toEqual([
      'pnpm run missing',
      'pnpm run also-missing',
      'pnpm run old',
      'pnpm run install',
      'pnpm gone',
      'pnpm removed',
      'pnpm quoted',
      'pnpm run lost',
      'pnpm run missing task',
    ]);
  });

  it('keeps matching code after quoted backticks and nested fences', () => {
    const text = [
      'Quote `` ` `` and use `pnpm first`.',
      '````markdown',
      '```sh',
      'pnpm nested',
      '```',
      '````',
      '```text',
      'pnpm prose',
      '```',
      '```output',
      'pnpm output',
      '```',
      '```',
      'pnpm second',
      '```',
      'Finally `pnpm third`.',
    ].join('\n');
    expect(unknownCommands(text, new Set())).toEqual(['pnpm first', 'pnpm second', 'pnpm third']);
  });
});
