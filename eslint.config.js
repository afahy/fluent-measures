import eslint from '@eslint/js';
import tseslint from '@typescript-eslint/eslint-plugin';
import tsParser from '@typescript-eslint/parser';
import vitest from '@vitest/eslint-plugin';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import vitestChains from './eslint-rules/vitest-chains.js';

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
const UNUSED = { argsIgnorePattern: '^_', varsIgnorePattern: '^_' };
const CONSOLE = ['warn', { allow: ['warn', 'error'] }];
export default [
  eslint.configs.recommended,
  {
    ignores: ['**/node_modules/**', '**/dist/**'],
    files: ['src/**/*.ts', TS_TESTS],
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
    files: [TS_TESTS],
    rules: { 'no-undef': 'off' },
  },
  {
    files: ['src/**/*.ts'],
    rules: { 'no-undef': 'error' },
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
    plugins: { vitest, local: { rules: { 'vitest-chains': vitestChains } } },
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
