import { ESLint, type Linter } from 'eslint';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
const entry = [
  "export { parseMeasurement } from './parseMeasurement';",
  "export { UNIT_CODES } from './units';",
  "export type { Unit, ParseOptions } from './types';",
].join('\n');

function createLinter(cwd: string): ESLint {
  return new ESLint({
    cwd,
    overrideConfig: {
      languageOptions: { parserOptions: { disallowAutomaticSingleRunInference: true } },
    },
  });
}

const eslint = createLinter(root);

async function lint(
  filePath: string,
  code: string,
  linter = eslint
): Promise<Linter.LintMessage[]> {
  const [result] = await linter.lintText(code, { filePath });
  return result.messages;
}

describe('local/no-code-comments', () => {
  it(
    'keeps the same exceptions through a symlink and from a subdirectory',
    { timeout: 30_000 },
    async () => {
      const scratch = mkdtempSync(join(tmpdir(), 'eslint-workspace-'));
      const cwd = join(scratch, 'repo');
      try {
        symlinkSync(root, cwd, 'junction');
        const linked = createLinter(cwd);
        expect(
          await lint('eslint.config.js', '// Rule reason.\nexport default [];', linked)
        ).toEqual([]);
        expect(
          await lint('src/units.ts', '/** Codes. */\nexport const UNIT_CODES = {};', linked)
        ).toEqual([]);
        const subdir = createLinter(join(cwd, 'src'));
        expect(
          await lint(
            'virtual.ts',
            '// Stryker disable next-line StringLiteral: reason\nexport const x = "a";',
            subdir
          )
        ).toEqual([]);
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    }
  );

  it('leaves inline configuration to the single noInlineConfig warning', async () => {
    const messages = await lint(
      'eslint.config.js',
      '// eslint-disable-next-line no-console\nexport default [];'
    );
    expect(messages).toMatchObject([{ ruleId: null, severity: 1 }]);
    expect(messages[0].message).toContain('noInlineConfig');
  });

  it('keeps both checks against disabling TypeScript for a file', async () => {
    const messages = await lint('src/x.ts', '// @ts-nocheck');
    expect(messages.map(message => message.ruleId).sort()).toEqual([
      '@typescript-eslint/ban-ts-comment',
      'local/no-code-comments',
    ]);
    expect(messages.map(message => message.severity)).toEqual([2, 2]);
  });

  it.each([
    ['src/x.ts', '// Explain this step.'],
    ['tests/helper.ts', '/** Internal helper. */\nexport const x = 1;'],
    ['tests/lintFormats.test.ts', '// With CI=true, read the file from disk.'],
    ['bench/x.ts', 'export const x = 1; /* note */'],
    ['.github/scripts/example.mjs', 'export const x = 1; // note'],
    ['.github/scripts/usability/grade.mjs', '// Grade answers.json against a private answer key.'],
    ['eslint-rules/example.js', '/* note */'],
    ['.size-limit.cjs', '// budget'],
    ['eslint.config.js', '/* note */'],
    ['eslint.config.js', '// eslint-disable no-unused-vars'],
    ['src/units.ts', '/** Internal conversion. */\nexport const ftToIn = 12;'],
    ['src/units.ts', '/** Internal. */\nconst ftToIn = 12;\nexport { ftToIn };'],
    ['src/index.ts', '/** Internal. */\nconst local = 1;\nexport const x = local;\n' + entry],
    [
      'src/parseMeasurement.ts',
      '/** Internal helper. */\nexport function parseAsciiFast(): null { return null; }',
    ],
    ['src/types.ts', '/** Private. */\ntype Internal = string;\nexport type Unit = Internal;'],
    ['src/types.ts', '/** Internal. */\nexport interface Internal { value: number; }'],
    ['src/types.ts', '/** Detached. */\n/** Unit. */\nexport type Unit = string;'],
    ['src/units.ts', 'export const UNIT_CODES = {};\n/** Detached. */'],
    ['src/x.ts', '/** @type {number} */\nexport const x = 1;'],
    ['.github/scripts/example.mjs', '/** @type {number} or {string} */'],
    ['.github/scripts/example.mjs', '/** Explanation. @type {number} */'],
    ['.github/scripts/example.mjs', '/** @type { } */'],
    ['.github/scripts/example.mjs', '/** @type number */'],
    ['.github/scripts/example.mjs', '/** @type {number |} */'],
    ['.github/scripts/example.mjs', '/**\n * @type {number}\n * More words.\n */'],
    ['.github/scripts/example.mjs', '/**\n * @type {number}\n * @deprecated\n */'],
    ['.github/scripts/example.mjs', '/** @type {\n // prose\n number\n } */'],
    ['tests/x.ts', '// Stryker disable next-line StringLiteral: reason'],
    ['tests/x.ts', '// Stryker restore StringLiteral'],
    ['src/x.ts', '// Stryker disable next-line StringLiteral'],
    ['src/x.ts', '// Stryker disable StringLiteral:   '],
    ['src/x.ts', '// Stryker disable    : reason'],
    ['src/x.ts', '// Stryker disable ,,: reason'],
    ['src/x.ts', '// Stryker disable StringLiteral, ,BooleanLiteral: reason'],
    ['src/x.ts', '// Stryker disable foo bar baz: text'],
    ['src/x.ts', '// Stryker restore foo bar'],
    ['src/x.ts', '// Stryker restore StringLiteral: extra prose'],
    ['src/x.ts', '// @ts-expect-error invalid call'],
    ['tests/x.js', '// @ts-expect-error invalid call'],
    ['tests/x.ts', '// @ts-expect-errorish invalid call'],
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
    ['src/index.ts', '/** Entry point. */\n' + entry],
    [
      'src/index.ts',
      '/** Options. */\ninterface Options {\n/** Limit. */\nmax?: number;\n}\nexport type { Options };\n' +
        entry,
    ],
    [
      'src/index.ts',
      '/** Options. */\ntype Settings = {\n/** Limit. */\nmax?: number;\n};\nexport type { Settings as Options };\n' +
        entry,
    ],
    [
      'src/parseMeasurement.ts',
      '/** Read a value. */\nexport function parseMeasurement(): null { return null; }',
    ],
    ['src/units.ts', '/** Unit codes. */\nexport const UNIT_CODES = {};'],
    ['src/units.ts', '/** Unit codes. */\nconst UNIT_CODES = {};\nexport { UNIT_CODES };'],
    ['src/units.ts', '/** Unit codes. */\nconst codes = {};\nexport { codes as UNIT_CODES };'],
    [
      'src/units.ts',
      '/** Unit codes. */\n// Stryker disable next-line ObjectLiteral: no entries\nexport const UNIT_CODES = {};',
    ],
    ['src/types.ts', '/** A part. */\nexport interface Match {\n/** Value. */\nvalue: number;\n}'],
    [
      'src/types.ts',
      '/** Options. */\nexport interface ParseOptions {\n/** Limit. */\nmaxLength?: number;\n}',
    ],
    ['src/x.ts', '// Stryker disable next-line StringLiteral: reason\nexport const x = "a";'],
    [
      'src/x.ts',
      '// Stryker disable StringLiteral, BooleanLiteral: reason\nexport const x = "a";\n// Stryker restore StringLiteral, BooleanLiteral\nexport const y = true;',
    ],
    ['tests/x.ts', '// @ts-expect-error: invalid assignment\nexport const x: number = "a";'],
    ['tests/nested/x.mts', '// @ts-expect-error invalid assignment\nexport const x: number = "a";'],
    ['.github/scripts/example.mjs', '/**\n * @type {number}\n */\nexport const x = 1;'],
    ['.github/scripts/example.mjs', '/** @type {"https://example.com"} */'],
    [
      '.github/scripts/example.mjs',
      '/** @type {Array<{ a: number, b?: { c: string } }>} */\nexport const items = [];',
    ],
    ['.github/scripts/example.mjs', '#!/usr/bin/env node\nexport const x = "/* text */";'],
    ['.github/scripts/usability/grade.mjs', '/** @type {number} */\nexport const limit = 1;'],
  ])('allows exceptions in %s (%s)', { timeout: 30_000 }, async (file, code) => {
    expect(await lint(file, code)).toEqual([]);
  });
});
