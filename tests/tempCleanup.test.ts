import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { findChildProcessTests } from './gitEnvironment';

const root = fileURLToPath(new URL('..', import.meta.url));
const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function walkCodeFiles(directory: string): string[] {
  const full = join(root, directory);
  return readdirSync(full, { withFileTypes: true }).flatMap(entry => {
    const relativePath = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return walkCodeFiles(relativePath);
    return /\.(?:[cm]?[jt]s|[jt]sx)$/.test(entry.name) ? [relativePath] : [];
  });
}

describe('temporary directory cleanup', () => {
  const files = [
    ...walkCodeFiles('tests'),
    ...walkCodeFiles('.github/scripts'),
    ...walkCodeFiles('.claude/skills'),
  ].filter(file => file !== 'tests/tempCleanup.test.ts');

  it('removes temporary directories in every test and script that calls mkdtempSync or mkdtemp', () => {
    const leaking = files.filter(file => {
      const source = readFileSync(join(root, file), 'utf8');
      return /\bmkdtemp(?:Sync)?\s*\(/.test(source) && !/\brm(?:Sync)?\s*\(/.test(source);
    });
    expect(leaking).toEqual([]);
  });
});

describe('findChildProcessTests', () => {
  it('discovers child-process and gitEnvironment tests across nested folders and all Vitest formats', () => {
    const scratch = mkdtempSync(join(tmpdir(), 'fluent-measures-cp-discovery-'));
    directories.push(scratch);
    mkdirSync(join(scratch, 'nested'), { recursive: true });

    writeFileSync(
      join(scratch, 'gitEnvironment.test.ts'),
      "import { spawnSync } from 'node:child_process';\n"
    );
    writeFileSync(join(scratch, 'plain.test.ts'), "import { expect } from 'vitest';\n");
    writeFileSync(
      join(scratch, 'esm.test.mjs'),
      "import { execFile } from 'node:child_process';\n"
    );
    writeFileSync(
      join(scratch, 'cjs.spec.cjs'),
      'const { spawnSync } = require("child_process");\n'
    );
    writeFileSync(
      join(scratch, 'nested', 'bare.spec.mts'),
      'import { execFileSync } from "child_process";\n'
    );
    writeFileSync(
      join(scratch, 'nested', 'helperOnly.test.ts'),
      "import { git } from '../gitEnvironment';\n"
    );
    writeFileSync(
      join(scratch, 'nested', 'helper.ts'),
      "import { spawn } from 'node:child_process';\n"
    );

    expect(findChildProcessTests(scratch)).toEqual([
      'tests/cjs.spec.cjs',
      'tests/esm.test.mjs',
      'tests/nested/bare.spec.mts',
      'tests/nested/helperOnly.test.ts',
    ]);
  });
});
