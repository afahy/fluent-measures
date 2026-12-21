import tsParser from '@typescript-eslint/parser';
import { ESLint } from 'eslint';
import { execFileSync, spawnSync } from 'node:child_process';
import {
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
import { describe, expect, it, vi } from 'vitest';
import vitestConfig from '../vitest.config';
import { git, withoutGitRepository } from './gitEnvironment';

vi.mock('node:child_process', { spy: true });

type ConfigObject = { files?: string[]; plugins?: Record<string, unknown> };

const root = fileURLToPath(new URL('..', import.meta.url));
const readJson = (file: string): unknown =>
  JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));

const formats = (vitestConfig.test?.include ?? []).flatMap(
  pattern => /\.\{([^}]*)\}$/.exec(pattern)?.[1].split(',') ?? []
);
const tsFormats = formats.filter(format => format.includes('ts'));
const jsFormats = formats.filter(format => !format.includes('ts'));

it('lints every test format that Vitest runs with the Vitest rules', async () => {
  const path = '../eslint.config.js';
  const { default: eslintConfig } = (await import(path)) as { default: ConfigObject[] };
  const vitestFiles = eslintConfig.find(block => block.plugins?.vitest)?.files ?? [];
  expect(formats).toEqual(['js', 'mjs', 'cjs', 'ts', 'mts', 'cts', 'jsx', 'tsx']);
  const unlinted = formats.filter(
    format => !vitestFiles.some(glob => matchesGlob(`tests/a/x.test.${format}`, glob))
  );
  expect(unlinted).toEqual([]);
});

it('lints src/, tests/, tooling scripts, and root configs with zero allowed warnings', () => {
  const { scripts } = readJson('package.json') as { scripts: Record<string, string> };
  expect(scripts['lint:eslint'].split(' ')).toEqual([
    'eslint',
    '--max-warnings',
    '0',
    '.',
    '.github',
    '.size-limit.cjs',
  ]);
  expect(scripts['lint:eslint:fix'].split(' ')).toEqual([
    'eslint',
    '--max-warnings',
    '0',
    '.',
    '.github',
    '.size-limit.cjs',
    '--fix',
  ]);
});

it('exits non-zero when lint:eslint encounters an ESLint warning', { timeout: 30_000 }, () => {
  const { scripts } = readJson('package.json') as { scripts: Record<string, string> };
  const args = scripts['lint:eslint'].split(' ').slice(1, 3);
  const eslintBin = join(
    dirname(createRequire(import.meta.url).resolve('eslint/package.json')),
    'bin/eslint.js'
  );
  const result = spawnSync(
    process.execPath,
    [eslintBin, ...args, '--stdin', '--stdin-filename', 'tests/warning.test.ts'],
    {
      cwd: root,
      input: 'export const warn = () => 1;\n',
      encoding: 'utf8',
      timeout: 20_000,
    }
  );
  expect(result.status).toBe(1);
  expect(result.stdout).toContain('@typescript-eslint/explicit-function-return-type');
  expect(result.stderr).toContain('ESLint found too many warnings (maximum: 0)');
});

it(
  'accepts a staged file that no ESLint config block covers in the pre-commit hook',
  { timeout: 30_000 },
  () => {
    const tasks = readJson('.lintstagedrc') as Record<string, string[]>;
    const commands = [
      ...new Set(
        Object.values(tasks)
          .flat()
          .filter(task => task.startsWith('eslint '))
      ),
    ];
    expect(commands).toEqual(['eslint --fix --max-warnings 0 --no-warn-ignored']);
    const args = commands[0].split(' ').filter(arg => arg !== 'eslint' && arg !== '--fix');
    const eslintBin = join(
      dirname(createRequire(import.meta.url).resolve('eslint/package.json')),
      'bin/eslint.js'
    );
    const result = spawnSync(
      process.execPath,
      [eslintBin, ...args, '--stdin', '--stdin-filename', 'docs/uncovered.ts'],
      {
        cwd: root,
        input: 'export const value = 1;\n',
        encoding: 'utf8',
        timeout: 20_000,
      }
    );
    expect(result.stdout).toBe('');
    expect(result.status).toBe(0);
  }
);

it('runs ESLint on every test format in the pre-commit hook', { timeout: 30_000 }, () => {
  const execute = vi.mocked(execFileSync);
  const tasks = readJson('.lintstagedrc') as Record<string, string[]>;
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'fluent-measures-lint-staged-')));
  try {
    const repository = join(scratch, 'repository');
    const log = join(scratch, 'eslint-files');
    const recorder = join(scratch, 'record.cjs');
    writeFileSync(
      recorder,
      `require('node:fs').appendFileSync(${JSON.stringify(log)}, process.argv.slice(2).join('\\n') + '\\n');\n`
    );
    writeFileSync(log, '');
    const config = join(scratch, 'lint-staged.json');
    const eslintGlobs = Object.keys(tasks).filter(glob =>
      tasks[glob].includes('eslint --fix --max-warnings 0 --no-warn-ignored')
    );
    writeFileSync(
      config,
      JSON.stringify(
        Object.fromEntries(eslintGlobs.map(glob => [glob, `"${process.execPath}" "${recorder}"`]))
      )
    );

    mkdirSync(join(repository, 'tests', 'a'), { recursive: true });
    mkdirSync(join(repository, '.github', 'scripts'), { recursive: true });
    mkdirSync(join(repository, '.github', 'docs-preview'), { recursive: true });
    mkdirSync(join(repository, '.github', 'scripts', 'usability'), { recursive: true });
    mkdirSync(join(repository, 'eslint-rules'), { recursive: true });
    mkdirSync(join(repository, 'docs'), { recursive: true });
    git(repository, 'init', '--quiet', '--initial-branch', 'main');
    git(repository, 'config', 'user.name', 'Lint Test');
    git(repository, 'config', 'user.email', 'lint-test@example.invalid');
    git(repository, 'config', 'commit.gpgsign', 'false');
    git(repository, 'commit', '--quiet', '--allow-empty', '-m', 'chore: start');
    const files = [
      ...formats.flatMap(format => [`tests/x.test.${format}`, `tests/a/x.test.${format}`]),
      '.github/scripts/check.mjs',
      '.github/docs-preview/switcher.js',
      '.github/scripts/usability/grade.mjs',
      'eslint-rules/rule.js',
      'docs/tailwind.config.cjs',
      '.size-limit.cjs',
      'vitest.config.ts',
    ];
    for (const file of files) writeFileSync(join(repository, file), '');
    git(repository, 'add', '.');

    const lintStaged = dirname(createRequire(import.meta.url).resolve('lint-staged/package.json'));
    execFileSync(
      process.execPath,
      [join(lintStaged, 'bin/lint-staged.js'), '--config', config, '--no-stash', '--quiet'],
      { cwd: repository, env: withoutGitRepository(), stdio: 'pipe', timeout: 20_000 }
    );
    const options = execute.mock.lastCall?.[2];
    expect(options?.timeout).toBeGreaterThan(0);
    expect(options?.timeout).toBeLessThanOrEqual(20_000);
    const linted = readFileSync(log, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map(file => relative(repository, file).replace(/\\/g, '/'));
    expect(files.filter(file => !linted.includes(file))).toEqual([]);
    expect(linted.filter((file, index) => linted.indexOf(file) !== index)).toEqual([]);
  } finally {
    execute.mockClear();
    rmSync(scratch, { recursive: true, force: true });
  }
});

it('skips build output at each depth and nested worktrees in the lint scripts', async () => {
  const eslint = new ESLint({ cwd: root });
  const skipped = [
    'dist/index.js',
    'examples/app/dist/assets/index.js',
    'examples/app/build/index.js',
    'examples/app/coverage/sorter.js',
    '.claude/worktrees/a/eslint.config.js',
    '.claude/worktrees/a/.github/scripts/check.mjs',
  ];
  const linted = [
    'eslint.config.js',
    '.github/scripts/check.mjs',
    '.github/scripts/usability/grade.mjs',
  ];
  const ignored = await Promise.all(
    [...skipped, ...linted].map(file => eslint.isPathIgnored(file))
  );
  expect(ignored).toEqual([...skipped.map(() => true), ...linted.map(() => false)]);
});

describe('the lint config for each test format', () => {
  const eslint = new ESLint({ cwd: root });
  // In CI the parser can read project files from disk instead of linting the supplied snippet.
  const textLinter = new ESLint({
    cwd: root,
    overrideConfig: {
      languageOptions: { parserOptions: { disallowAutomaticSingleRunInference: true } },
    },
  });
  const imports = (format: string, vitestNames: string): string =>
    format === 'cjs'
      ? "const { env } = require('node:process');"
      : `import { env } from 'node:process';\nimport { ${vitestNames} } from 'vitest';`;

  it.each(jsFormats)('lints a .%s test that runs', async format => {
    const code = `${imports(format, 'expect, it')}\nit('reads X', () => {\n  expect(env.X ?? 'x').toBe('x');\n});\n`;
    const [result] = await eslint.lintText(code, { filePath: `tests/a/x.test.${format}` });
    expect(result.messages).toEqual([]);
  });

  it.each(jsFormats)('finds a .%s test with no expect', async format => {
    const code = `${imports(format, 'it')}\nit('does nothing', () => {\n  void env;\n});\n`;
    const [result] = await eslint.lintText(code, { filePath: `tests/a/x.test.${format}` });
    expect(result.messages.map(message => message.ruleId)).toEqual(['vitest/expect-expect']);
  });

  it.each(jsFormats)('rejects an undefined name in a .%s test', async format => {
    const code = `${imports(format, 'expect, it')}\nit('reads X', () => {\n  expect(forgottenName).toBe(env.X);\n});\n`;
    const [result] = await eslint.lintText(code, { filePath: `tests/a/x.test.${format}` });
    expect(result.messages.map(message => message.ruleId)).toEqual(['no-undef']);
  });

  it.each(jsFormats)('warns only about console.log in a .%s test', async format => {
    const code = `${imports(format, 'expect, it')}\nit('warns', () => {\n  console.warn('w');\n  console.log('l');\n  expect(env.X ?? 'x').toBe('x');\n});\n`;
    const [result] = await eslint.lintText(code, { filePath: `tests/a/x.test.${format}` });
    expect(result.messages.map(({ ruleId, severity }) => [ruleId, severity])).toEqual([
      ['no-console', 1],
    ]);
  });

  it.each(tsFormats)('lints a .%s test that runs', async format => {
    const code = `import { expect, it } from 'vitest';\nit('reads X', () => {\n  expect(process.env.X ?? 'x').toBe('x');\n});\n`;
    const [result] = await eslint.lintText(code, { filePath: `tests/a/x.test.${format}` });
    expect(result.messages).toEqual([]);
  });

  it.each(tsFormats)('finds a .%s test with no expect', async format => {
    const code = `import { it } from 'vitest';\nit('does nothing', () => {\n  void process;\n});\n`;
    const [result] = await eslint.lintText(code, { filePath: `tests/a/x.test.${format}` });
    expect(result.messages.map(message => message.ruleId)).toEqual(['vitest/expect-expect']);
  });

  it.each(tsFormats)('warns only about console.log in a .%s test', async format => {
    const code = `import { expect, it } from 'vitest';\nit('warns', () => {\n  console.warn('w');\n  console.log('l');\n  expect(1).toBe(1);\n});\n`;
    const [result] = await eslint.lintText(code, { filePath: `tests/a/x.test.${format}` });
    expect(result.messages.map(({ ruleId, severity }) => [ruleId, severity])).toEqual([
      ['no-console', 1],
    ]);
  });

  it('rejects a Node global in src/', async () => {
    const code = `export const debug = (): boolean => process.env.DEBUG === '1';\n`;
    const [result] = await eslint.lintText(code, { filePath: 'src/x.ts' });
    expect(result.messages.map(message => message.ruleId)).toEqual(['no-undef']);
  });

  it.each(['Buffer', 'global', 'require', 'module', 'exports', '__filename', '__dirname'])(
    'rejects the Node global %s in src/',
    async name => {
      const [result] = await eslint.lintText(`export const node = (): unknown => ${name};\n`, {
        filePath: 'src/x.ts',
      });
      expect(result.messages.map(message => message.ruleId)).toEqual(['no-undef']);
    }
  );

  it('uses the configured source libraries without building a TypeScript program for a path outside the project', async () => {
    const { compilerOptions } = readJson('tsconfig.json') as {
      compilerOptions: { lib: string[] };
    };
    const config = (await eslint.calculateConfigForFile('src/x.ts')) as {
      languageOptions: { parserOptions: Record<string, unknown> };
    };
    expect(config.languageOptions.parserOptions.lib).toEqual(compilerOptions.lib);
    expect(config.languageOptions.parserOptions.project).toBeUndefined();
    expect(config.languageOptions.parserOptions.projectService).toBeUndefined();
  });

  it('finds promises with type information in each TypeScript file and script', async () => {
    const nested = ['src', 'tests', 'bench', '.github'].flatMap(directory =>
      readdirSync(join(root, directory), { encoding: 'utf8', recursive: true }).map(
        file => `${directory}/${file.replace(/\\/g, '/')}`
      )
    );
    const files = [
      ...readdirSync(root).filter(file => file.endsWith('.config.ts')),
      ...nested,
    ].filter(file => /\.[cm]?tsx?$/.test(file) || file.endsWith('.mjs'));
    expect(files).toEqual(
      expect.arrayContaining([
        'src/index.ts',
        'tests/timing.ts',
        'bench/typical.bench.ts',
        'tsup.config.ts',
        '.github/scripts/pr-state.d.mts',
        '.github/scripts/pr-state.mjs',
        '.github/scripts/usability/grade.mjs',
        'tests/mutationShards.test.mjs',
      ])
    );
    const configs = await Promise.all(
      files.map(async file => {
        const config = (await eslint.calculateConfigForFile(file)) as {
          languageOptions: { parserOptions: Record<string, unknown> };
          rules: Partial<Record<string, [number, ...unknown[]]>>;
        };
        const { project, projectService } = config.languageOptions.parserOptions;
        return {
          file,
          projects: [project, projectService].filter(Boolean).length,
          severity: config.rules['@typescript-eslint/no-floating-promises']?.[0],
        };
      })
    );
    expect(configs.filter(({ projects, severity }) => projects !== 1 || severity !== 2)).toEqual(
      []
    );
  });

  it.each([
    'src/units.ts',
    'tests/timing.ts',
    'vitest.config.ts',
    'tsup.config.ts',
    '.github/scripts/pr-state.mjs',
    '.github/scripts/usability/grade.mjs',
  ])('finds a promise that nothing handles in %s', { timeout: 30_000 }, async filePath => {
    const code = 'export function start() {\n  Promise.resolve();\n}\n';
    const [result] = await textLinter.lintText(code, { filePath });
    expect(result.messages.map(message => message.ruleId)).toContain(
      '@typescript-eslint/no-floating-promises'
    );
  });

  it.each([
    "export const u = (): URL => new URL('http://a');",
    'export const f = (s: AbortSignal): boolean => s.aborted;',
    'export const entries = (data: FormData): FormDataIterator<[string, FormDataEntryValue]> => data.entries();',
  ])('accepts a DOM source declaration: %s', async code => {
    const [result] = await eslint.lintText(code, { filePath: 'src/x.ts' });
    expect(result.messages).toEqual([]);
  });

  it.each(['src/x.ts', ...tsFormats.map(format => `tests/a/x.test.${format}`)])(
    'leaves compiler checks to TypeScript but keeps unreachable code errors in %s',
    async filePath => {
      const config = (await eslint.calculateConfigForFile(filePath)) as {
        rules: Record<string, [number, ...unknown[]]>;
      };
      const severities = Object.fromEntries(
        Object.entries(config.rules).map(([rule, [severity]]) => [rule, severity])
      );
      expect(severities).toMatchObject({
        'constructor-super': 0,
        'getter-return': 0,
        'no-class-assign': 0,
        'no-const-assign': 0,
        'no-dupe-args': 0,
        'no-dupe-class-members': 0,
        'no-dupe-keys': 0,
        'no-func-assign': 0,
        'no-import-assign': 0,
        'no-new-native-nonconstructor': 0,
        'no-new-symbol': 0,
        'no-obj-calls': 0,
        'no-redeclare': 0,
        'no-setter-return': 0,
        'no-this-before-super': 0,
        'no-unreachable': 2,
        'no-unsafe-negation': 0,
        'no-with': 0,
      });
      const [result] = await eslint.lintText(
        'export function f(): number { return 1; return 2; }',
        { filePath }
      );
      expect(result.messages.map(message => message.ruleId)).toEqual(['no-unreachable']);
    }
  );

  it.each(['src/x.ts', ...tsFormats.map(format => `tests/a/x.test.${format}`)])(
    'reads class overloads in %s',
    async filePath => {
      const code = `export class Value {\n  read(a: string): string;\n  read(a: number): number;\n  read(a: string | number): string | number {\n    return a;\n  }\n}\n`;
      const [result] = await eslint.lintText(code, { filePath });
      expect(result.messages).toEqual([]);
    }
  );

  it('finds a repeated var in src/', async () => {
    const code = `export function f(a: number): number {\n  var x: number = a;\n  var x: number;\n  return x;\n}\n`;
    const [result] = await eslint.lintText(code, { filePath: 'src/x.ts' });
    expect(result.messages.map(message => message.ruleId)).toEqual([
      '@typescript-eslint/no-redeclare',
    ]);
  });

  it('reads overloads in src/', async () => {
    const code = `export function h(a: string): string;\nexport function h(a: number): number;\nexport function h(a: string | number): string | number {\n  return a;\n}\n`;
    const [result] = await eslint.lintText(code, { filePath: 'src/x.ts' });
    expect(result.messages).toEqual([]);
  });

  it('warns only about console.log in src/', async () => {
    const code = `export const report = (): void => {\n  console.warn('w');\n  console.log('l');\n};\n`;
    const [result] = await eslint.lintText(code, { filePath: 'src/x.ts' });
    expect(result.messages.map(({ ruleId, severity }) => [ruleId, severity])).toEqual([
      ['no-console', 1],
    ]);
  });

  it('reads require in a .cts test', async () => {
    const code = `import { expect, it } from 'vitest';\nconst { existsSync } = require('node:fs');\nit('finds the file', () => {\n  expect(existsSync(__filename)).toBe(true);\n});\n`;
    const [result] = await eslint.lintText(code, { filePath: 'tests/a/x.test.cts' });
    expect(result.messages).toEqual([]);
  });

  it('reads __filename and __dirname in a .cjs test', async () => {
    const code = `${imports('cjs', '')}\nit('names the file', () => {\n  expect(__filename.startsWith(__dirname)).toBe(env.X === undefined);\n});\n`;
    const [result] = await eslint.lintText(code, { filePath: 'tests/a/x.test.cjs' });
    expect(result.messages).toEqual([]);
  });

  it.each(formats.filter(format => !format.endsWith('x')))(
    'rejects JSX in a .%s test',
    async format => {
      const code = `${imports(format, 'expect, it')}\nit('renders', () => {\n  expect(<div id={env.X} />).toBeTruthy();\n});\n`;
      const [result] = await eslint.lintText(code, { filePath: `tests/a/x.test.${format}` });
      expect(result.fatalErrorCount).toBe(1);
    }
  );

  it.each(formats.filter(format => format.endsWith('x')))(
    'reads JSX in a .%s test',
    async format => {
      const code = `${imports(format, 'expect, it')}\nit('renders', () => {\n  expect(<div id={env.X} />).toBeTruthy();\n});\n`;
      const [result] = await eslint.lintText(code, { filePath: `tests/a/x.test.${format}` });
      expect(result.messages).toEqual([]);
    }
  );

  it.each(tsFormats)('parses a .%s test as TypeScript', async format => {
    const config = (await eslint.calculateConfigForFile(`tests/a/x.test.${format}`)) as {
      languageOptions: { parser: unknown };
    };
    expect(config.languageOptions.parser).toBe(tsParser);
  });

  it.each([
    '.github/scripts/example.mjs',
    '.github/scripts/usability/grade.mjs',
    'eslint-rules/example.js',
    'docs/tailwind.config.cjs',
    '.size-limit.cjs',
  ])(
    'catches undefined globals, unused variables, and useless assignments in %s',
    async filePath => {
      const undefCode = filePath.endsWith('.cjs')
        ? 'module.exports = forgottenName;\n'
        : 'export const x = forgottenName;\n';
      const [undef] = await textLinter.lintText(undefCode, { filePath });
      expect(undef.messages.map(message => message.ruleId)).toEqual(['no-undef']);
      const unusedCode = filePath.endsWith('.cjs')
        ? 'const unused = 1;\nmodule.exports = {};\n'
        : 'const unused = 1;\nexport const ok = 2;\n';
      const [unused] = await textLinter.lintText(unusedCode, { filePath });
      expect(unused.messages.map(message => message.ruleId)).toEqual(['no-unused-vars']);
      const uselessCode = filePath.endsWith('.cjs')
        ? 'module.exports = function f() {\n  let v = false;\n  v = true;\n  return v;\n};\n'
        : 'export function f() {\n  let v = false;\n  v = true;\n  return v;\n}\n';
      const [useless] = await textLinter.lintText(uselessCode, { filePath });
      expect(useless.messages.map(message => message.ruleId)).toEqual(['no-useless-assignment']);
    }
  );
});

describe('ESLint configuration comments', () => {
  const eslint = new ESLint({ cwd: root });
  const use = 'export const x = forgottenName;';

  it('sets the linter options in one block, which has no file pattern', async () => {
    const path = '../eslint.config.js';
    const { default: eslintConfig } = (await import(path)) as { default: ConfigObject[] };
    expect(eslintConfig.filter(block => 'linterOptions' in block)).toEqual([
      { linterOptions: { noInlineConfig: true } },
    ]);
  });

  it.each([
    'src/x.ts',
    'tests/a/x.test.ts',
    'tests/a/x.test.mjs',
    'bench/x.bench.ts',
    'vitest.config.ts',
    'eslint.config.js',
    'eslint-rules/example.js',
    '.github/scripts/example.mjs',
    '.github/docs-preview/switcher.js',
    '.github/scripts/usability/grade.mjs',
    'docs/tailwind.config.cjs',
    '.size-limit.cjs',
  ])('turns off configuration comments in %s', async filePath => {
    const config = (await eslint.calculateConfigForFile(filePath)) as {
      linterOptions: { noInlineConfig: boolean };
    };
    expect(config.linterOptions.noInlineConfig).toBe(true);
  });

  it.each([
    ['a disable comment for the file', `/* eslint-disable */\n${use}\n`],
    ['a disable comment for one rule', `/* eslint-disable no-undef */\n${use}\n`],
    ['a disable comment for the next line', `// eslint-disable-next-line no-undef\n${use}\n`],
    ['a disable comment for its line', `${use} // eslint-disable-line no-undef\n`],
    ['a rule setting', `/* eslint no-undef: "off" */\n${use}\n`],
    ['a global declaration', `/* global forgottenName */\n${use}\n`],
  ])('ignores %s and warns about it', async (_kind, code) => {
    const [result] = await eslint.lintText(code, { filePath: '.github/scripts/example.mjs' });
    const found = result.messages.map(({ ruleId, severity, message }) => [
      ruleId,
      severity,
      message.includes('noInlineConfig'),
    ]);
    expect(found).toHaveLength(2);
    expect(found).toEqual(
      expect.arrayContaining([
        [null, 1, true],
        ['no-undef', 2, false],
      ])
    );
  });

  it('gives the docs preview script its names without a global comment', async () => {
    const filePath = '.github/docs-preview/switcher.js';
    const names =
      'common, palettes, URL, location, document, localStorage, MutationObserver, history, window, navigator';
    const [known] = await eslint.lintText(`export const names = [${names}];\n`, { filePath });
    expect(known.messages).toEqual([]);
    const [unknown] = await eslint.lintText(`${use}\n`, { filePath });
    expect(unknown.messages.map(message => message.ruleId)).toEqual(['no-undef']);
  });

  it.each(['.github/docs-preview/other.js', '.github/scripts/example.mjs'])(
    'gives the names of the docs preview script to no other file: %s',
    async filePath => {
      const [result] = await eslint.lintText('export const x = palettes;\n', { filePath });
      expect(result.messages.map(message => message.ruleId)).toEqual(['no-undef']);
    }
  );

  it('uses each name that the config gives to the docs preview script', async () => {
    const filePath = '.github/docs-preview/switcher.js';
    const config = (await eslint.calculateConfigForFile(filePath)) as {
      languageOptions: { globals: Record<string, unknown> };
    };
    const names = Object.keys(config.languageOptions.globals);
    const words = new Set(readFileSync(join(root, filePath), 'utf8').split(/\W+/));
    expect(names).toHaveLength(10);
    expect(names.filter(name => !words.has(name))).toEqual([]);
  });
});
