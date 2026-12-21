import { ESLint, type Linter } from 'eslint';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint({
  cwd: fileURLToPath(new URL('..', import.meta.url)),
  overrideConfig: {
    languageOptions: { parserOptions: { disallowAutomaticSingleRunInference: true } },
  },
});

async function lint(filePath: string, code: string): Promise<Linter.LintMessage[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages;
}

describe('local/no-code-comments', () => {
  it.each([
    ['src/x.ts', '// Explain this step.'],
    ['tests/helper.ts', '/** Internal helper. */\nexport const x = 1;'],
    ['tests/lintFormats.test.ts', '// With CI=true, read the file from disk.'],
    ['bench/x.ts', 'export const x = 1; /* note */'],
    ['.github/scripts/example.mjs', 'export const x = 1; // note'],
    ['eslint-rules/example.js', '/* note */'],
    ['.size-limit.cjs', '// budget'],
    ['eslint.config.js', '/* note */'],
    ['eslint.config.js', '// eslint-disable no-unused-vars'],
    ['src/units.ts', '/** Internal conversion. */\nexport const ftToIn = 12;'],
    [
      'src/parseMeasurement.ts',
      '/** Internal helper. */\nexport function parseAsciiFast(): null { return null; }',
    ],
    ['src/types.ts', '/** Private. */\ntype Internal = string;\nexport type Unit = Internal;'],
    ['src/types.ts', '/** Detached. */\n/** Unit. */\nexport type Unit = string;'],
    ['src/x.ts', '/** @type {number} */\nexport const x = 1;'],
    ['.github/scripts/example.mjs', '/** @type {number} or {string} */'],
    ['.github/scripts/example.mjs', '/** Explanation. @type {number} */'],
    ['tests/x.ts', '// Stryker disable next-line StringLiteral: reason'],
    ['src/x.ts', '// @ts-expect-error invalid call'],
  ])('rejects comments in %s (%s)', { timeout: 30_000 }, async (file, code) => {
    expect(await lint(file, code)).toMatchObject([
      { ruleId: 'local/no-code-comments', severity: 2 },
    ]);
  });

  it.each([
    [
      'eslint.config.js',
      "export default [{ rules: {\n// Tests remove record entries.\n'@typescript-eslint/no-dynamic-delete': 'off',\n} }];",
    ],
    [
      'src/index.ts',
      "/** Entry point. */\nexport { parseMeasurement } from './parseMeasurement';\nexport { UNIT_CODES } from './units';",
    ],
    [
      'src/parseMeasurement.ts',
      '/** Read a value. */\nexport function parseMeasurement(): null { return null; }',
    ],
    ['src/units.ts', '/** Unit codes. */\nexport const UNIT_CODES = {};'],
    [
      'src/types.ts',
      '/** Options. */\nexport interface ParseOptions {\n/** Limit. */\nmaxLength?: number;\n}',
    ],
    ['src/x.ts', '// Stryker disable next-line StringLiteral: reason\nexport const x = "a";'],
    ['tests/x.ts', '// @ts-expect-error: invalid assignment\nexport const x: number = "a";'],
    [
      '.github/scripts/example.mjs',
      '/** @type {Array<{ a: number, b?: { c: string } }>} */\nexport const items = [];',
    ],
    ['.github/scripts/example.mjs', '#!/usr/bin/env node\nexport const x = "/* text */";'],
    ['.claude/skills/example/grade.mjs', '// Skill instructions.'],
  ])('allows exceptions in %s (%s)', { timeout: 30_000 }, async (file, code) => {
    expect(await lint(file, code)).toEqual([]);
  });
});
