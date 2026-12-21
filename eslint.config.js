import eslint from '@eslint/js';
import tseslint from '@typescript-eslint/eslint-plugin';
import tsParser from '@typescript-eslint/parser';
import vitest from '@vitest/eslint-plugin';
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import ts from 'typescript';
import noCodeComments from './eslint-rules/no-code-comments.js';
import vitestChains from './eslint-rules/vitest-chains.js';

const root = fileURLToPath(new URL('.', import.meta.url));
const readJson = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const { compilerOptions } = readJson('tsconfig.json');
const strict = tseslint.configs['strict-type-checked'].rules;
const compilerChecks = Object.fromEntries(
  Object.entries(tseslint.configs['flat/eslint-recommended'].rules).filter(
    ([, rule]) => rule === 'off'
  )
);

const TS_TESTS = 'tests/**/*.{ts,mts,cts,tsx}';
const JS_TESTS = 'tests/**/*.{js,mjs,cjs,jsx}';
const ROOT_TS_CONFIGS = '*.ts';
const BENCHMARKS = 'bench/**/*.ts';
const SCRIPT_TYPES = '.github/scripts/**/*.d.mts';
// The parser can't give type information for a path that isn't in a TypeScript project, such as the
// virtual paths in tests/lintFormats.test.ts. Those paths get only the rules without types.
const projectFiles = project =>
  ts
    .parseJsonConfigFileContent(readJson(project), ts.sys, root)
    .fileNames.map(file => relative(root, file).replaceAll('\\', '/'));
const TYPE_CHECKED = projectFiles('tsconfig.json');
// Only ESLint uses this project. It has the root configs, the scripts and the .mjs tests.
const SCRIPTS_PROJECT = 'tsconfig.scripts.json';
const SCRIPT_FILES = projectFiles(SCRIPTS_PROJECT);
const TYPE_CHECKED_CONFIGS = SCRIPT_FILES.filter(file => file.endsWith('.ts'));
const TYPE_CHECKED_SCRIPTS = SCRIPT_FILES.filter(file => !file.endsWith('.ts'));
const EXAMPLE_TESTS = ['tests/{docsExamples,docsPage,readme}.test.ts'];
const EXEC_SPY_TESTS = ['tests/{leadingRejectWork,tokenize.scan}.test.ts'];
const NODE_SCRIPTS = [
  'eslint.config.js',
  'commitlint*.js',
  'eslint-rules/**/*.js',
  '.github/scripts/**/*.mjs',
  '.claude/skills/**/*.mjs',
];
const CDP_BROWSER_SCRIPTS = [
  '.github/scripts/docs-{controls,focus,menu-focus,no-script-navigation,palettes,sweep}.mjs',
];
const CJS_CONFIGS = ['.size-limit.cjs', 'docs/**/*.cjs'];
const UNUSED = { argsIgnorePattern: '^_', varsIgnorePattern: '^_' };
const CONSOLE = ['warn', { allow: ['warn', 'error'] }];
const NODE_GLOBALS = {
  AbortController: 'readonly',
  AbortSignal: 'readonly',
  Buffer: 'readonly',
  clearInterval: 'readonly',
  clearTimeout: 'readonly',
  console: 'readonly',
  fetch: 'readonly',
  performance: 'readonly',
  process: 'readonly',
  setInterval: 'readonly',
  setTimeout: 'readonly',
  structuredClone: 'readonly',
  TextDecoder: 'readonly',
  TextEncoder: 'readonly',
  URL: 'readonly',
  URLSearchParams: 'readonly',
  WebSocket: 'readonly',
};
const CJS_GLOBALS = {
  __dirname: 'readonly',
  __filename: 'readonly',
  console: 'readonly',
  exports: 'writable',
  module: 'readonly',
  process: 'readonly',
  require: 'readonly',
};
const BROWSER_GLOBALS = {
  document: 'readonly',
  getComputedStyle: 'readonly',
  getSelection: 'readonly',
  innerHeight: 'readonly',
  innerWidth: 'readonly',
  location: 'readonly',
  NodeFilter: 'readonly',
  requestAnimationFrame: 'readonly',
  scrollTo: 'readonly',
  scrollY: 'readonly',
  window: 'readonly',
};
// .github/scripts/docs-preview.mjs puts switcher.js in a function that defines `common` and
// `palettes`. tests/lintFormats.test.ts fails for a name here that switcher.js does not use.
const PREVIEW_GLOBALS = {
  common: 'readonly',
  document: 'readonly',
  history: 'readonly',
  localStorage: 'readonly',
  location: 'readonly',
  MutationObserver: 'readonly',
  navigator: 'readonly',
  palettes: 'readonly',
  URL: 'readonly',
  window: 'readonly',
};
export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      'reports/**',
      '.stryker-tmp/**',
      'docs-shots/**',
      '.docs-preview/**',
      '.claude/worktrees/**',
    ],
  },
  eslint.configs.recommended,
  {
    // Only this file configures ESLint. A comment such as `eslint-disable` or `global` in a linted
    // file has no effect, and ESLint reports it as a warning. To turn a rule off for a file, add a
    // block here with the reason.
    linterOptions: { noInlineConfig: true },
  },
  {
    plugins: {
      local: { rules: { 'no-code-comments': noCodeComments, 'vitest-chains': vitestChains } },
    },
  },
  {
    // Skill scripts include instructions for the agents that run them.
    ignores: ['.claude/skills/**'],
    rules: { 'local/no-code-comments': 'error' },
  },
  {
    files: ['src/**/*.ts', TS_TESTS, ROOT_TS_CONFIGS, BENCHMARKS, SCRIPT_TYPES],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        lib: compilerOptions.lib,
      },
    },
    plugins: {
      '@typescript-eslint': tseslint,
    },
    rules: {
      ...compilerChecks,
      ...tseslint.configs.recommended.rules,
      'no-unreachable': 'error',
      '@typescript-eslint/explicit-function-return-type': 'warn',
      '@typescript-eslint/no-unused-vars': ['error', UNUSED],
      '@typescript-eslint/no-explicit-any': 'error',
      'no-console': CONSOLE,
      '@typescript-eslint/no-redeclare': 'error',
    },
  },
  {
    files: [...TYPE_CHECKED, ...SCRIPT_FILES],
    languageOptions: { parser: tsParser, parserOptions: { tsconfigRootDir: root } },
    plugins: { '@typescript-eslint': tseslint },
  },
  {
    files: TYPE_CHECKED,
    languageOptions: { parserOptions: { projectService: true } },
  },
  {
    files: SCRIPT_FILES,
    languageOptions: { parserOptions: { project: SCRIPTS_PROJECT } },
  },
  {
    files: TYPE_CHECKED_SCRIPTS,
    // The scripts have few type annotations, so the other rules that need types report each `any`.
    rules: {
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
    },
  },
  {
    files: [...TYPE_CHECKED, ...TYPE_CHECKED_CONFIGS],
    rules: {
      ...strict,
      '@typescript-eslint/no-unused-vars': ['error', UNUSED],
      // `() => rmSync(dir)` is the usual form of a hook and of a function that must throw.
      '@typescript-eslint/no-confusing-void-expression': ['error', { ignoreArrowShorthand: true }],
      // A template writes a number as String() does.
      '@typescript-eslint/restrict-template-expressions': [
        'error',
        { ...strict['@typescript-eslint/restrict-template-expressions'][1], allowNumber: true },
      ],
    },
  },
  {
    files: ['src/**/*.ts', TS_TESTS],
    rules: {
      // `!` adds no code. In src/, a check in its place adds bundle size and a branch that no input
      // reaches, which fails the 100% coverage limit. In a test, a wrong `!` fails the test.
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
  {
    files: ['src/parseMeasurement.ts'],
    rules: {
      // `options = undefined` keeps `parseMeasurement.length` at 1.
      '@typescript-eslint/no-useless-default-assignment': 'off',
    },
  },
  {
    files: [TS_TESTS],
    rules: {
      // Tests remove names from environment and attribute records.
      '@typescript-eslint/no-dynamic-delete': 'off',
      // A fake of an async function is async, so that a throw in it rejects as in the real one.
      '@typescript-eslint/require-await': 'off',
    },
  },
  {
    // These tests evaluate the code examples of the README and the docs page.
    files: EXAMPLE_TESTS,
    rules: { '@typescript-eslint/no-implied-eval': 'off' },
  },
  {
    // The spies on `RegExp.prototype.exec` call the original with `.call(this, value)`.
    files: EXEC_SPY_TESTS,
    rules: { '@typescript-eslint/unbound-method': 'off' },
  },
  {
    // The regex test needs a RegExp call that never runs, so a condition here is always true.
    files: ['tests/fixtures/regexes/superLinear.ts'],
    rules: { '@typescript-eslint/no-unnecessary-condition': 'off' },
  },
  {
    files: [TS_TESTS, ROOT_TS_CONFIGS, BENCHMARKS, SCRIPT_TYPES],
    rules: { 'no-undef': 'off' },
  },
  {
    files: ['src/**/*.ts'],
    rules: { 'no-undef': 'error' },
  },
  {
    files: NODE_SCRIPTS,
    languageOptions: { globals: NODE_GLOBALS },
    rules: { 'no-unused-vars': ['error', UNUSED] },
  },
  {
    files: CDP_BROWSER_SCRIPTS,
    languageOptions: { globals: BROWSER_GLOBALS },
  },
  {
    files: ['.github/docs-preview/**/*.js'],
    rules: { 'no-unused-vars': ['error', UNUSED] },
  },
  {
    files: ['.github/docs-preview/switcher.js'],
    languageOptions: { globals: PREVIEW_GLOBALS },
  },
  {
    files: CJS_CONFIGS,
    languageOptions: { sourceType: 'commonjs', globals: CJS_GLOBALS },
    rules: { 'no-unused-vars': ['error', UNUSED] },
  },
  {
    files: [JS_TESTS],
    rules: {
      'no-unused-vars': ['error', UNUSED],
      'no-console': CONSOLE,
    },
  },
  {
    files: ['src/**/*.ts', JS_TESTS],
    languageOptions: { globals: { console: 'readonly' } },
  },
  {
    files: ['tests/**/*.jsx'],
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
  },
  {
    files: ['tests/**/*.cts'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    files: ['tests/**/*.cjs'],
    languageOptions: {
      globals: {
        ...vitest.environments.env.globals,
        __filename: 'readonly',
        __dirname: 'readonly',
      },
    },
  },
  {
    files: [TS_TESTS, JS_TESTS],
    plugins: { vitest },
    rules: {
      ...vitest.configs.recommended.rules,
      'vitest/expect-expect': ['error', { assertFunctionNames: ['expect'] }],
      'vitest/no-conditional-expect': 'error',
      'vitest/no-conditional-in-test': 'error',
      'vitest/prefer-expect-assertions': [
        'error',
        { onlyFunctionsWithExpectInLoop: true, onlyFunctionsWithExpectInCallback: true },
      ],
      'vitest/no-disabled-tests': 'error',
      'local/vitest-chains': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.object.name='expect'][callee.property.name='assertions'][arguments.0.value=0]",
          message: 'A test must reach an expect (rule 10 in .claude/skills/pull-request/SKILL.md).',
        },
      ],
      'vitest/valid-expect': ['error', { maxArgs: 2 }],
    },
  },
];
