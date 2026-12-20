import eslint from '@eslint/js';
import tseslint from '@typescript-eslint/eslint-plugin';
import tsParser from '@typescript-eslint/parser';
import vitest from '@vitest/eslint-plugin';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import vitestChains from './eslint-rules/vitest-chains.js';
import noCodeComments from './eslint-rules/no-code-comments.js';

const local = {
  rules: {
    'vitest-chains': vitestChains,
    'no-code-comments': noCodeComments,
  },
};

const { compilerOptions } = JSON.parse(
  readFileSync(new URL('./tsconfig.json', import.meta.url), 'utf8')
);
const compilerChecks = Object.fromEntries(
  Object.entries(tseslint.configs['flat/eslint-recommended'].rules).filter(
    ([, rule]) => rule === 'off'
  )
);

const TS_TESTS = 'tests/**/*.{ts,mts,cts,tsx}';
const JS_TESTS = 'tests/**/*.{js,mjs,cjs,jsx}';
const ROOT_TS_CONFIGS = '*.ts';
const BENCHMARKS = 'bench/**/*.ts';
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
    ignores: ['.claude/skills/**'],
    plugins: { local },
    rules: {
      'local/no-code-comments': 'error',
    },
  },
  {
    files: ['src/**/*.ts', TS_TESTS, ROOT_TS_CONFIGS, BENCHMARKS],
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
    files: [TS_TESTS, ROOT_TS_CONFIGS, BENCHMARKS],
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
    plugins: { vitest, local },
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
