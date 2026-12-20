import { readFileSync } from 'node:fs';
import { findPackageJSON } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { env } from 'node:process';
import { defineConfig } from 'vitest/config';

const NAME = '@afahy/fluent-measures';
const project = resolve(env.FLUENT_MEASURES_PACKAGE_DIR ?? import.meta.dirname);
const from = join(project, 'package.json');
const manifest = findPackageJSON(NAME, from);
if (!manifest) throw new Error(`Cannot find ${NAME} from ${from}`);
const { exports } = JSON.parse(readFileSync(manifest, 'utf8')) as {
  exports: {
    '.': { import: string | { default: string } };
    './wasm'?: { import: string | { default: string } };
  };
};
const entry = exports['.'].import;
const esmEntry = join(dirname(manifest), typeof entry === 'string' ? entry : entry.default);
const wasmExport = exports['./wasm']?.import;
const wasmEsmEntry = wasmExport
  ? join(dirname(manifest), typeof wasmExport === 'string' ? wasmExport : wasmExport.default)
  : undefined;

const include = [
  'tests/corpus.test.ts',
  'tests/docsExamples.test.ts',
  'tests/invariants.test.ts',
  'tests/parseMeasurement*.test.ts',
  'tests/properties.test.ts',
  'tests/readme.test.ts',
  'tests/resultSnapshot.test.ts',
  ...(wasmEsmEntry ? ['tests/wasmParity.test.ts'] : []),
];
const exclude = ['tests/parseMeasurement.numberWords.test.ts'];

const SOURCE = /^\.\.\/src$/;
const WASM_SOURCE = /^\.\.\/src\/wasm$/;

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    expect: { requireAssertions: true },
    update: 'none',
    projects: [
      {
        extends: true,
        resolve: {
          alias: [
            { find: SOURCE, replacement: esmEntry },
            ...(wasmEsmEntry ? [{ find: WASM_SOURCE, replacement: wasmEsmEntry }] : []),
          ],
        },
        test: { name: 'esm', include, exclude },
      },
      {
        extends: true,
        resolve: {
          alias: [
            { find: SOURCE, replacement: resolve(import.meta.dirname, 'tests/package/cjs.ts') },
            ...(wasmEsmEntry
              ? [
                  {
                    find: WASM_SOURCE,
                    replacement: resolve(import.meta.dirname, 'tests/package/cjsWasm.ts'),
                  },
                ]
              : []),
          ],
        },
        test: { name: 'cjs', include, exclude, env: { FLUENT_MEASURES_FROM: from } },
      },
    ],
  },
});
