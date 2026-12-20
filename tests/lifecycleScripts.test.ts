import { execFileSync, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { git, withoutGitRepository } from './gitEnvironment';

const packageJson = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as Record<
  string,
  unknown
> & { scripts: Record<string, string> };
const directories: string[] = [];
const env = withoutGitRepository();

function createDirectory(prefix: string): string {
  const directory = mkdtempSync(resolve(tmpdir(), prefix));
  directories.push(directory);
  return directory;
}

function createRepository({ withDependencies }: { withDependencies: boolean }): string {
  const repository = createDirectory('fluent-measures-lifecycle-');

  git(repository, 'init', '--initial-branch', 'main');
  copyFileSync(resolve('package.json'), resolve(repository, 'package.json'));
  if (withDependencies) {
    symlinkSync(resolve('node_modules'), resolve(repository, 'node_modules'), 'dir');
  }

  return repository;
}

function createPackage(): string {
  const directory = createDirectory('fluent-measures-pack-');

  for (const file of ['package.json', 'tsconfig.json', 'tsup.config.ts', 'LICENSE', 'README.md']) {
    copyFileSync(resolve(file), resolve(directory, file));
  }
  cpSync(resolve('src'), resolve(directory, 'src'), { recursive: true });
  symlinkSync(resolve('node_modules'), resolve(directory, 'node_modules'), 'dir');

  return directory;
}

function runPrepare(
  repository: string,
  packageManager: 'npm' | 'pnpm',
  path = env.PATH
): SpawnSyncReturns<string> {
  const prepareEnv: typeof env = { ...env, PATH: path };
  delete prepareEnv.HUSKY;

  return spawnSync(packageManager, ['run', 'prepare'], {
    cwd: repository,
    encoding: 'utf8',
    env: prepareEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function hooksPath(repository: string): string {
  return spawnSync('git', ['config', 'core.hooksPath'], {
    cwd: repository,
    encoding: 'utf8',
    env,
  }).stdout.trim();
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

describe('package lifecycle scripts', () => {
  it.each(['prepare', 'prepack', 'prepublishOnly'])('declares %s under scripts', hook => {
    expect(packageJson.scripts).toHaveProperty(hook);
    expect(packageJson).not.toHaveProperty(hook);
  });

  it('installs the Husky git hooks when pnpm runs prepare', { timeout: 20_000 }, () => {
    const repository = createRepository({ withDependencies: true });

    const result = runPrepare(repository, 'pnpm');

    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(hooksPath(repository)).toBe('.husky/_');
  });

  it('skips the Husky install when husky is not installed', { timeout: 20_000 }, () => {
    const repository = createRepository({ withDependencies: false });

    const result = runPrepare(repository, 'pnpm');

    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(hooksPath(repository)).toBe('');
  });

  it('runs prepare with npm when pnpm is not available', { timeout: 20_000 }, () => {
    const repository = createRepository({ withDependencies: true });
    const bin = createDirectory('fluent-measures-no-pnpm-');
    writeFileSync(resolve(bin, 'pnpm'), '#!/bin/sh\nexit 127\n', { mode: 0o755 });

    const result = runPrepare(repository, 'npm', `${bin}${delimiter}${env.PATH ?? ''}`);

    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(hooksPath(repository)).toBe('.husky/_');
  });

  it('builds dist/ when pnpm packs a checkout without it', { timeout: 60_000 }, () => {
    const directory = createPackage();
    const destination = createDirectory('fluent-measures-tarball-');

    const result = spawnSync('pnpm', ['pack', '--pack-destination', destination], {
      cwd: directory,
      encoding: 'utf8',
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    expect(result.status, result.stdout + result.stderr).toBe(0);
    const [tarball] = readdirSync(destination);
    const files = execFileSync('tar', ['-tzf', resolve(destination, tarball)], {
      encoding: 'utf8',
    }).split('\n');
    expect(files).toContain('package/dist/index.js');
    expect(files).toContain('package/dist/index.cjs');
  });
});
