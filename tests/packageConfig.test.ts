import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const directories: string[] = [];
const config = new URL('../vitest.package.config.ts', import.meta.url).href;

afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

describe('package test configuration', () => {
  it.each([
    {
      label: '0.1.1',
      entry: './dist/index.mjs',
      wasmEntry: undefined,
      exports: { '.': { import: './dist/index.mjs' } },
    },
    {
      label: 'root-only build',
      entry: './dist/index.js',
      wasmEntry: undefined,
      exports: {
        '.': { import: { types: './dist/index.d.ts', default: './dist/index.js' } },
        './package.json': './package.json',
      },
    },
    {
      label: 'current build with wasm subpath',
      entry: './dist/index.js',
      wasmEntry: './dist/wasm.js',
      exports: {
        '.': { import: { types: './dist/index.d.ts', default: './dist/index.js' } },
        './wasm': { import: { types: './dist/wasm.d.ts', default: './dist/wasm.js' } },
        './package.json': './package.json',
      },
    },
  ])('reads the $label ESM entry without requiring an exported manifest', fixture => {
    const project = realpathSync(mkdtempSync(join(tmpdir(), 'fluent-measures-package-config-')));
    directories.push(project);
    writeFileSync(join(project, 'package.json'), '{}');
    const packageRoot = join(project, 'node_modules/@afahy/fluent-measures');
    mkdirSync(join(packageRoot, 'dist'), { recursive: true });
    writeFileSync(
      join(packageRoot, 'package.json'),
      JSON.stringify({ name: '@afahy/fluent-measures', exports: fixture.exports })
    );
    writeFileSync(join(packageRoot, fixture.entry), 'export {};');
    const result = spawnSync(
      process.execPath,
      [
        '--experimental-strip-types',
        '--input-type=module',
        '-e',
        `const { default: config } = await import(${JSON.stringify(config)});
         process.stdout.write(JSON.stringify(config.test.projects));`,
      ],
      {
        encoding: 'utf8',
        timeout: 10_000,
        env: { ...process.env, FLUENT_MEASURES_PACKAGE_DIR: project },
      }
    );
    expect(result.status, result.stderr).toBe(0);
    const projects = JSON.parse(result.stdout) as {
      resolve: { alias: { replacement: string }[] };
      test: { env: Record<string, string>; include: string[] };
    }[];
    expect(projects[0].resolve.alias[0].replacement).toBe(join(packageRoot, fixture.entry));
    expect(projects[1].test.env.FLUENT_MEASURES_FROM).toBe(join(project, 'package.json'));
    expect(projects[0].resolve.alias[1]?.replacement).toBe(
      fixture.wasmEntry ? join(packageRoot, fixture.wasmEntry) : undefined
    );
    expect(projects[0].test.include.includes('tests/wasmParity.test.ts')).toBe(
      Boolean(fixture.wasmEntry)
    );
  });

  it('declares both ESM and CJS exports for the ./wasm subpath in package.json', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      exports: Record<string, unknown>;
    };
    expect(pkg.exports['./wasm']).toEqual({
      import: { types: './dist/wasm.d.ts', default: './dist/wasm.js' },
      require: { types: './dist/wasm.d.cts', default: './dist/wasm.cjs' },
    });
  });
});
