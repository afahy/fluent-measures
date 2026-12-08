import tsParser from '@typescript-eslint/parser';
import { ESLint } from 'eslint';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import vitestConfig from '../vitest.config';
import { git, withoutGitRepository } from './gitEnvironment';

// Keep real subprocess behavior while recording the execution budget passed to Node.
vi.mock('node:child_process', { spy: true });

type ConfigObject = { files?: string[]; plugins?: Record<string, unknown> };

// The repository's own files, wherever Vitest runs from.
const root = fileURLToPath(new URL('..', import.meta.url));
const readJson = (file: string): unknown =>
  JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));

// The test formats that Vitest runs, from its include pattern. A TypeScript format has "ts" in its
// name, and the others are JavaScript. A format whose name ends in "x" can hold JSX.
const formats = (vitestConfig.test?.include ?? []).flatMap(
  pattern => /\.\{([^}]*)\}$/.exec(pattern)?.[1].split(',') ?? []
);
const tsFormats = formats.filter(format => format.includes('ts'));
const jsFormats = formats.filter(format => !format.includes('ts'));

// AFA-68: lint read only .ts tests, so a test in another format that Vitest runs could skip the
// rule-11 checks. Each format in Vitest's include must match the files of the block that holds
// the Vitest lint rules.
it('lints every test format that Vitest runs with the rule-11 checks', async () => {
  // A file name in a variable keeps TypeScript from looking for types of the plain JS config.
  const path = '../eslint.config.js';
  const { default: eslintConfig } = (await import(path)) as { default: ConfigObject[] };
  const vitestFiles = eslintConfig.find(block => block.plugins?.vitest)?.files ?? [];
  expect(formats).toEqual(['js', 'mjs', 'cjs', 'ts', 'mts', 'cts', 'jsx', 'tsx']);
  const unlinted = formats.filter(
    format => !vitestFiles.some(glob => matchesGlob(`tests/a/x.test.${format}`, glob))
  );
  expect(unlinted).toEqual([]);
});

// The lint scripts must read the whole repository, including dot-folders and dot-configs that
// ESLint skips when given only `.`. Another flag, such as `--ignore-pattern '**/*.mjs'`, could
// silently leave out a test format or tooling script.
it('lints src/, tests/, tooling scripts, and root configs in the lint scripts', () => {
  const { scripts } = readJson('package.json') as { scripts: Record<string, string> };
  expect(scripts['lint:eslint'].split(' ')).toEqual([
    'eslint',
    '.',
    '.github',
    '.claude',
    '.size-limit.cjs',
  ]);
  expect(scripts['lint:eslint:fix'].split(' ')).toEqual([
    'eslint',
    '.',
    '.github',
    '.claude',
    '.size-limit.cjs',
    '--fix',
  ]);
});

// The pre-commit hook must run ESLint on each test format too, so a test with no expect fails
// before CI. lint-staged itself reads the patterns, in a scratch repository with a file of each
// format staged (AFA-127). The ESLint task records the files that it gets, and runs nothing else.
it('runs ESLint on every test format in the pre-commit hook', { timeout: 30_000 }, () => {
  const execute = vi.mocked(execFileSync);
  const tasks = readJson('.lintstagedrc') as Record<string, string[]>;
  // lint-staged gives each path under git's top folder, with symbolic links resolved, as on
  // macOS, where /var links to /private/var.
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
    const eslintGlobs = Object.keys(tasks).filter(glob => tasks[glob].includes('eslint --fix'));
    writeFileSync(
      config,
      JSON.stringify(
        Object.fromEntries(eslintGlobs.map(glob => [glob, `"${process.execPath}" "${recorder}"`]))
      )
    );

    mkdirSync(join(repository, 'tests', 'a'), { recursive: true });
    mkdirSync(join(repository, '.github', 'scripts'), { recursive: true });
    mkdirSync(join(repository, '.github', 'docs-preview'), { recursive: true });
    mkdirSync(join(repository, '.claude', 'skills', 's'), { recursive: true });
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
      '.claude/skills/s/grade.mjs',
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
    // A synchronous subprocess must stop before Vitest's 30-second test budget expires.
    const options = execute.mock.lastCall?.[2];
    expect(options?.timeout).toBeGreaterThan(0);
    expect(options?.timeout).toBeLessThanOrEqual(20_000);
    const linted = new Set(
      readFileSync(log, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map(file => relative(repository, file).replace(/\\/g, '/'))
    );
    expect(files.filter(file => !linted.has(file))).toEqual([]);
  } finally {
    execute.mockClear();
    rmSync(scratch, { recursive: true, force: true });
  }
});

// The final review of #91: each format gets the rule-11 checks, and each TypeScript format gets
// TypeScript's parser. A JavaScript test imports its globals, so `no-undef` stays on there. In
// TypeScript, tsc checks each name, so `no-undef` is off (AFA-127).
describe('the lint config for each test format', () => {
  const eslint = new ESLint({ cwd: root });
  /**
   * The test's imports in each format. A .cjs file is CommonJS, so it uses require, and it can't
   * load Vitest, which is ESM only, so it uses Vitest's globals.
   */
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

  // `console` is a global, so `no-undef` mustn't reject it. Then `no-console` allows warn and
  // error, and warns about log.
  it.each(jsFormats)('warns only about console.log in a .%s test', async format => {
    const code = `${imports(format, 'expect, it')}\nit('warns', () => {\n  console.warn('w');\n  console.log('l');\n  expect(env.X ?? 'x').toBe('x');\n});\n`;
    const [result] = await eslint.lintText(code, { filePath: `tests/a/x.test.${format}` });
    expect(result.messages.map(({ ruleId, severity }) => [ruleId, severity])).toEqual([
      ['no-console', 1],
    ]);
  });

  // The config doesn't build TypeScript's program, so lint reads TypeScript text as `pnpm lint`
  // reads a file (AFA-127). A Node global such as process needs no import.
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

  // The package also runs in a browser, so src/ mustn't use Node's globals, although tsc reads
  // Node's types for it (AFA-127).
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

  it('uses the configured source libraries without building a TypeScript program', async () => {
    const { compilerOptions } = readJson('tsconfig.json') as {
      compilerOptions: { lib: string[] };
    };
    const config = await eslint.calculateConfigForFile('src/x.ts');
    expect(config.languageOptions.parserOptions.lib).toEqual(compilerOptions.lib);
    expect(config.languageOptions.parserOptions.project).toBeUndefined();
    expect(config.languageOptions.parserOptions.projectService).toBeUndefined();
  });

  // The ticket's URL and AbortSignal examples are accepted by tsc's DOM library. The iterator
  // type is declared by DOM.Iterable, so it also needs the explicit parser libraries.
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

  // TypeScript allows overloads. A repeated var is still an error, because tsc accepts it.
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

  // A .cts test is CommonJS, so it loads a module with require.
  it('reads require in a .cts test', async () => {
    const code = `import { expect, it } from 'vitest';\nconst { existsSync } = require('node:fs');\nit('finds the file', () => {\n  expect(existsSync(__filename)).toBe(true);\n});\n`;
    const [result] = await eslint.lintText(code, { filePath: 'tests/a/x.test.cts' });
    expect(result.messages).toEqual([]);
  });

  // Node gives a CommonJS module its file and folder names.
  it('reads __filename and __dirname in a .cjs test', async () => {
    const code = `${imports('cjs', '')}\nit('names the file', () => {\n  expect(__filename.startsWith(__dirname)).toBe(env.X === undefined);\n});\n`;
    const [result] = await eslint.lintText(code, { filePath: 'tests/a/x.test.cjs' });
    expect(result.messages).toEqual([]);
  });

  // Vite reads JSX only in a .jsx or .tsx file, so lint must reject JSX in the other formats.
  it.each(formats.filter(format => !format.endsWith('x')))(
    'rejects JSX in a .%s test',
    async format => {
      const code = `${imports(format, 'expect, it')}\nit('renders', () => {\n  expect(<div id={env.X} />).toBeTruthy();\n});\n`;
      const [result] = await eslint.lintText(code, { filePath: `tests/a/x.test.${format}` });
      expect(result.fatalErrorCount).toBe(1);
    }
  );

  // Lint reads JSX in a .jsx or .tsx test (AFA-127). To run, such a test also needs React, which
  // this project doesn't install, because Vite compiles JSX to React.createElement. tsc also needs
  // the jsx option in tsconfig.json for a .tsx test.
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
    '.claude/skills/example/grade.mjs',
    'eslint-rules/example.js',
    'docs/tailwind.config.cjs',
    '.size-limit.cjs',
  ])(
    'catches undefined globals, unused variables, and useless assignments in %s',
    async filePath => {
      const undefCode = filePath.endsWith('.cjs')
        ? 'module.exports = forgottenName;\n'
        : 'export const x = forgottenName;\n';
      const [undef] = await eslint.lintText(undefCode, { filePath });
      expect(undef.messages.map(message => message.ruleId)).toEqual(['no-undef']);
      const unusedCode = filePath.endsWith('.cjs')
        ? 'const unused = 1;\nmodule.exports = {};\n'
        : 'const unused = 1;\nexport const ok = 2;\n';
      const [unused] = await eslint.lintText(unusedCode, { filePath });
      expect(unused.messages.map(message => message.ruleId)).toEqual(['no-unused-vars']);
      const uselessCode = filePath.endsWith('.cjs')
        ? 'module.exports = function f() {\n  let v = false;\n  v = true;\n  return v;\n};\n'
        : 'export function f() {\n  let v = false;\n  v = true;\n  return v;\n}\n';
      const [useless] = await eslint.lintText(uselessCode, { filePath });
      expect(useless.messages.map(message => message.ruleId)).toEqual(['no-useless-assignment']);
    }
  );
});
