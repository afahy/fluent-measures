import { ESLint } from 'eslint';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
const eslint = new ESLint({
  cwd: root,
  overrideConfig: {
    languageOptions: { parserOptions: { disallowAutomaticSingleRunInference: true } },
  },
});

async function commentProblems(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages
    .filter(message => message.ruleId === 'local/no-code-comments')
    .map(message => message.message);
}

const DISALLOWED_MESSAGE =
  'Remove this comment so the code speaks for itself. Allowed: public API JSDoc in src/, Stryker disable pragmas in src/, rule reason comments in eslint.config.js, pure /** @type {...} */ annotations in JS scripts, @ts-expect-error in tests, and shebangs.';

function findDisallowedDotfileComments(content: string): number[] {
  const lines = content.split(/\r?\n/);
  const bad: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trimStart();
    if (i === 0 && trimmed.startsWith('#!')) continue;
    if (trimmed.startsWith('#')) bad.push(i + 1);
  }
  return bad;
}

const SHA_PINNED_USES_COMMENT = /^\s*(?:-\s+)?uses:\s+\S+@[0-9a-f]{40}\s+#\s+v\d+(?:\.\d+)*\s*$/;

function findDisallowedWorkflowComments(content: string): number[] {
  const lines = content.split(/\r?\n/);
  const bad: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (SHA_PINNED_USES_COMMENT.test(line)) continue;
    if (/^\s*#/.test(line) || /\s+#(?:\s|$)/.test(line) || /^\s*\/\//.test(line)) {
      bad.push(i + 1);
    }
  }
  return bad;
}

function findDisallowedCssComments(content: string, allowFontLicense: boolean): string[] {
  const comments = [...content.matchAll(/\/\*[\s\S]*?\*\//g)].map(match => match[0]);
  return comments.filter((comment, index) => {
    if (
      allowFontLicense &&
      index === 0 &&
      content.startsWith(comment) &&
      /SIL Open Font License/.test(comment)
    ) {
      return false;
    }
    return true;
  });
}

function findDisallowedHtmlComments(content: string): string[] {
  return [...content.matchAll(/<!--[\s\S]*?-->/g)]
    .map(match => match[0])
    .filter(
      comment =>
        !/^<!--\s*cspell:[\s\S]*-->$/.test(comment) &&
        !/^<!--\s*\/?docs-source\s*-->$/.test(comment)
    );
}

function walkFiles(directory: string): string[] {
  const full = join(root, directory);
  if (!existsSync(full)) return [];
  return readdirSync(full, { withFileTypes: true }).flatMap(entry => {
    if (directory === '.husky' && entry.name === '_') return [];
    const relativePath = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return walkFiles(relativePath);
    return entry.isFile() ? [relativePath] : [];
  });
}

describe('local/no-code-comments ESLint rule', () => {
  it.each([
    ['line comment in src/', 'src/tokenize.ts', '// explain\nexport const x = 1;\n'],
    ['block comment in src/', 'src/tokenize.ts', '/* explain */\nexport const x = 1;\n'],
    [
      'JSDoc on internal src/ export',
      'src/tokenize.ts',
      '/** Internal helper. */\nexport function tokenize(): void {}\n',
    ],
    [
      'JSDoc on non-exported src/parseMeasurement helper',
      'src/parseMeasurement.ts',
      '/** Internal helper. */\nfunction helper(): number {\n  return 1;\n}\nexport { helper };\n',
    ],
    [
      'JSDoc on exported test helper',
      'tests/helper.ts',
      '/** Finds tests. */\nexport function findHelperTests(): string[] {\n  return [];\n}\n',
    ],
    [
      'inline comment in .github/scripts/usability/grade.mjs',
      '.github/scripts/usability/grade.mjs',
      'export const ACCEPT = { min: 0.9 }; // of all attempts\n',
    ],
    ['line comment in eslint-rules/', 'eslint-rules/example.js', '// note\nexport default {};\n'],
    [
      'eslint-disable line comment in eslint.config.js',
      'eslint.config.js',
      '// eslint-disable no-unused-vars\nexport default [];\n',
    ],
    ['block comment in eslint.config.js', 'eslint.config.js', '/* note */\nexport default [];\n'],
    [
      'explanatory line comment in tests/lintFormats.test.ts',
      'tests/lintFormats.test.ts',
      "import { expect, it } from 'vitest';\nit('x', () => {\n  // With CI=true, the parser reads from disk.\n  expect(1).toBe(1);\n});\n",
    ],
    ['line comment in CJS config', '.size-limit.cjs', '// budget\nmodule.exports = [];\n'],
    [
      'pure @type comment in a TypeScript file',
      'src/tokenize.ts',
      '/** @type {number} */\nexport const x = 1;\n',
    ],
    [
      '@type comment with extra prose in an MJS script',
      '.github/scripts/example.mjs',
      '/** @type {number} explanation */\nexport const x = 1;\n',
    ],
    [
      '@type comment with leading prose in an MJS script',
      '.github/scripts/example.mjs',
      '/** explanation @type {number} */\nexport const x = 1;\n',
    ],
    [
      'Stryker pragma outside src/',
      'tests/example.test.ts',
      "import { expect, it } from 'vitest';\n// Stryker disable next-line StringLiteral: reason\nit('x', () => {\n  expect(1).toBe(1);\n});\n",
    ],
    ['@ts-expect-error in src/', 'src/tokenize.ts', '// @ts-expect-error\nexport const x = 1;\n'],
    [
      'stacked JSDoc before public type',
      'src/types.ts',
      '/** First. */\n/** Second. */\nexport type Unit = string;\n',
    ],
    [
      'detached JSDoc inside src/types.ts',
      'src/types.ts',
      '/** Private type. */\ntype Internal = string;\nexport type Unit = Internal;\n',
    ],
  ])('rejects %s', { timeout: 30_000 }, async (_label, filePath, code) => {
    expect(await commentProblems(code, filePath)).toEqual([DISALLOWED_MESSAGE]);
  });

  it.each([
    [
      'public API JSDoc on parseMeasurement',
      'src/parseMeasurement.ts',
      '/** Reads one measurement. */\nexport function parseMeasurement(): null {\n  return null;\n}\n',
    ],
    [
      'public API JSDoc on exported types and properties in src/types.ts',
      'src/types.ts',
      '/** Supported unit. */\nexport type Unit = string;\n/** Options. */\nexport interface ParseOptions {\n  /** Limit. */\n  maxLength?: number;\n}\n',
    ],
    [
      'public API JSDoc in src/index.ts',
      'src/index.ts',
      "/** Entry point. */\nexport { parseMeasurement } from './parseMeasurement';\n",
    ],
    [
      'Stryker disable pragma in src/',
      'src/tokenize.ts',
      '// Stryker disable next-line StringLiteral: reason\nexport const x = 1;\n',
    ],
    [
      'pure @type annotation with nested braces in .github/scripts/',
      '.github/scripts/example.mjs',
      '/** @type {Array<{ a: number, b?: { c: string } }>} */\nexport const items = [];\n',
    ],
    [
      '@ts-expect-error in a test file',
      'tests/a/x.test.ts',
      "import { expect, it } from 'vitest';\nit('x', () => {\n  // @ts-expect-error invalid call\n  expect(1).toBe(1);\n});\n",
    ],
    [
      'shebang in an MJS script',
      '.github/scripts/example.mjs',
      '#!/usr/bin/env node\nexport const ok = true;\n',
    ],
    [
      'rule reason comments in eslint.config.js',
      'eslint.config.js',
      [
        '// Only ESLint uses this project.',
        'export default [',
        '  {',
        '    // These tests evaluate README code examples.',
        "    files: ['tests/readme.test.ts'],",
        '    rules: {',
        '      // `options = undefined` keeps `parseMeasurement.length` at 1.',
        "      '@typescript-eslint/no-useless-default-assignment': 'off',",
        '      // A template writes a number as String() does.',
        "      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],",
        '    },',
        '  },',
        '];',
        '',
      ].join('\n'),
    ],
    [
      'skill scripts excluded from the rule',
      '.claude/skills/example/grade.mjs',
      '// skill note\nexport const ok = true;\n',
    ],
  ])('allows %s', { timeout: 30_000 }, async (_label, filePath, code) => {
    expect(await commentProblems(code, filePath)).toEqual([]);
  });

  it.each([
    [
      'eslint-disable-next-line in eslint.config.js',
      'eslint.config.js',
      '// eslint-disable-next-line no-unused-vars\nexport default [];\n',
    ],
    [
      'global directive in JS script',
      '.github/docs-preview/switcher.js',
      '/* global document, window */\nexport const ok = Boolean(document && window);\n',
    ],
  ])(
    'defers %s to ESLint noInlineConfig without double-reporting',
    { timeout: 30_000 },
    async (_label, filePath, code) => {
      const [result] = await eslint.lintText(code, { filePath });
      expect(
        result.messages.filter(message => message.ruleId === 'local/no-code-comments')
      ).toEqual([]);
      expect(
        result.messages.some(
          message => message.ruleId === null && message.message.includes('noInlineConfig')
        )
      ).toBe(true);
    }
  );
});

describe('non-JS comment policy', () => {
  it('flags explanatory comments in dotfiles such as .npmrc and allows shebangs', () => {
    expect(
      findDisallowedDotfileComments(
        '# Write exact versions to package.json, not ranges. pnpm-lock.yaml holds the hashes.\nsave-exact=true\n'
      )
    ).toEqual([1]);
    expect(findDisallowedDotfileComments('save-exact=true\n')).toEqual([]);
    expect(findDisallowedDotfileComments('#!/bin/sh\nset -e\n')).toEqual([]);
    expect(findDisallowedDotfileComments('#!/bin/sh\n# note\nset -e\n')).toEqual([2]);
  });

  it('flags workflow comments other than SHA-pinned action version tags', () => {
    expect(
      findDisallowedWorkflowComments(
        [
          '# explain workflow',
          '      - uses: pnpm/action-setup@b906affcce14559ad1aafd4ab0e942779e9f58b1 # v4.3.0',
          '      - uses: actions/checkout@v4 # tag note',
          '          // Bundlers that ignore exports read module',
        ].join('\n')
      )
    ).toEqual([1, 3, 4]);
  });

  it('flags CSS comments other than the SIL OFL font header', () => {
    expect(
      findDisallowedCssComments(
        '/* IBM Plex Sans & Mono (SIL Open Font License, see fonts/OFL.txt) */\n/* extra */\nbody {}\n',
        true
      )
    ).toEqual(['/* extra */']);
    expect(findDisallowedCssComments('/* note */\nbody {}\n', false)).toEqual(['/* note */']);
  });

  it('flags HTML comments other than cspell and docs-source markers', () => {
    expect(
      findDisallowedHtmlComments(
        '<!-- cspell:ignore fourty --><!-- docs-source --><!-- explain --><!-- /docs-source -->'
      )
    ).toEqual(['<!-- explain -->']);
  });

  it('keeps dotfiles and husky hooks free of comments', () => {
    const files = [
      ...['.gitignore', '.prettierignore', '.npmrc'].filter(file => existsSync(join(root, file))),
      ...walkFiles('.husky'),
    ];
    const violations = files.flatMap(file =>
      findDisallowedDotfileComments(readFileSync(join(root, file), 'utf8')).map(
        line => `${file}:${line}`
      )
    );
    expect(violations).toEqual([]);
  });

  it('keeps GitHub workflow and action YAML files free of non-Dependabot comments', () => {
    const files = [
      ...walkFiles('.github/workflows'),
      ...walkFiles('.github/actions'),
      '.github/dependabot.yml',
    ].filter(file => /\.(?:ya?ml)$/.test(file) && existsSync(join(root, file)));
    const violations = files.flatMap(file =>
      findDisallowedWorkflowComments(readFileSync(join(root, file), 'utf8')).map(
        line => `${file}:${line}`
      )
    );
    expect(violations).toEqual([]);
  });

  it('keeps CSS files free of comments except the SIL OFL font header', () => {
    const files: [string, boolean][] = [
      ['docs/site.css', true],
      ['docs/tailwind.css', true],
      ['.github/docs-preview/switcher.css', false],
    ];
    const violations = files.flatMap(([file, allowFontLicense]) =>
      findDisallowedCssComments(readFileSync(join(root, file), 'utf8'), allowFontLicense).map(
        comment => `${file}: ${comment}`
      )
    );
    expect(violations).toEqual([]);
  });

  it('keeps docs/index.html free of explanatory HTML comments', () => {
    expect(findDisallowedHtmlComments(readFileSync(join(root, 'docs/index.html'), 'utf8'))).toEqual(
      []
    );
  });
});
