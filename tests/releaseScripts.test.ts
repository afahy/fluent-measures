import { execFileSync, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { withoutGitRepository } from './gitEnvironment';

const { scripts } = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as {
  scripts: Record<string, string>;
};
const directories: string[] = [];
const shared: string[] = [];
const env = withoutGitRepository();

function directory(owner = directories): string {
  const path = mkdtempSync(resolve(tmpdir(), 'fluent-measures-release-'));
  owner.push(path);
  return path;
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

interface Options {
  merged?: boolean;
  ci?: Partial<Record<string, string>> | null;
  fail?: string;
  tag?: 'missing' | 'wrong';
  mergeDuringPublish?: boolean;
  changeDuringCheck?: 'dirty' | 'head';
  publishedVersions?: string[];
  publishedVersion?: string;
  publishedIntegrity?: string;
  failFirstPublish?: boolean;
  redirected?: 'stdin' | 'stdout' | 'stderr';
  pendingReads?: number;
  candidateEvent?: string;
}

let stubFile: string | undefined;
function stub(): string {
  if (stubFile) return stubFile;
  stubFile = resolve(directory(shared), 'stub');
  writeFileSync(stubFile, STUB, { mode: 0o755 });
  return stubFile;
}
const STUB = `#!/usr/bin/env node
const { execFileSync } = require('node:child_process');
const { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { basename, join, dirname } = require('node:path');
const { createHash } = require('node:crypto');
const digest = bytes => 'sha512-' + createHash('sha512').update(bytes).digest('base64');
const [node, invoked, ...args] = process.argv;
const tool = basename(invoked);
const { options, log, revision, other } = JSON.parse(readFileSync(join(dirname(invoked), 'settings.json'), 'utf8'));
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const packageTarget =
  tool === 'pnpm' && args[0] === 'test:package'
    ? process.env.FLUENT_MEASURES_PACKAGE_DIR
      ? ' [consumer]'
      : ' [local]'
    : '';
appendFileSync(log, tool + ' ' + args.join(' ') + packageTarget + '\\n');
const publishing = tool === 'npm' && args[0] === 'publish';
if (options.fail === tool || (tool === 'pnpm' && options.fail === args[0]) || (publishing && options.fail === 'publish')) process.exit(37);
if (tool === 'gh' && args[0] === 'api') console.log(JSON.stringify({
  path: '.github/workflows/release-candidate.yml', event: options.candidateEvent ?? 'workflow_run', head_branch: 'main', status: 'completed', conclusion: 'success'
}));
if (tool === 'gh' && args[1] === 'download') {
  if (args[2] !== '123' || args[args.indexOf('--name') + 1] !== 'release-' + revision) process.exit(1);
  cpSync(log + '-candidate', args.at(-1), { recursive: true });
}
if (tool === 'gh' && args[1] === 'list') console.log(JSON.stringify(options.ci === null ? [] : [{ headSha: revision, headBranch: 'main', event: 'push', status: 'completed', conclusion: 'success', url: 'https://example.invalid/ci', ...options.ci }]));
if (tool === 'pnpm' && args.includes('pack')) {
  const files = ['package.json', 'README.md', 'LICENSE', 'dist/index.js'];
  const entries = files.map(file => [file, readFileSync(file, 'utf8')]);
  writeFileSync(args.at(-1), JSON.stringify(entries));
}
if (tool === 'npm' && args[0] === 'install') {
  writeFileSync(log + '-installed', '1');
  const bytes = readFileSync(args.at(-1));
  const name = 'node_modules/@afahy/fluent-measures';
  for (const [file, content] of JSON.parse(bytes)) {
    const destination = join(name, file);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, content);
  }
  const lock = { packages: { [name]: { integrity: digest(bytes) } } };
  writeFileSync('package-lock.json', JSON.stringify(lock));
}
if (tool === 'pnpm' && args[0] === 'test:package') {
  if (process.env.FLUENT_MEASURES_PACKAGE_DIR) {
    const target = join(process.env.FLUENT_MEASURES_PACKAGE_DIR, 'node_modules/@afahy/fluent-measures/dist/index.js');
    if (!existsSync(target)) process.exit(42);
  } else {
    if (existsSync(log + '-checked') || existsSync(log + '-installed')) process.exit(42);
    if (!existsSync('dist/index.js')) process.exit(42);
  }
}
if (tool === 'npm' && args[0] === 'view') {
  if (args[2] !== 'versions' && readFileSync(log, 'utf8').split('\\n').filter(line => line.startsWith('npm view @afahy/fluent-measures@')).length <= (options.pendingReads ?? 0)) {
    console.log(JSON.stringify({ error: { code: 'E404' } }));
    process.exit(1);
  }
  const metadata = args[2] === 'versions' ? (options.publishedVersions ?? ['0.2.0']) : {
    version: options.publishedVersion ?? '9.9.9',
    'dist.integrity': options.publishedIntegrity ?? readFileSync(log + '-uploaded', 'utf8')
  };
  console.log(JSON.stringify(metadata));
}
if (tool === 'pnpm' && (args[0] === 'check' || args[0] === 'build')) {
  if (args[0] === 'check') writeFileSync(log + '-checked', '1');
  if (options.changeDuringCheck === 'dirty') writeFileSync('unexpected', 'dirty');
  if (options.changeDuringCheck === 'head') git('commit', '--allow-empty', '-m', 'chore: changed');
}
if (tool === 'npm' && args[0] === 'pack') cpSync(log + '-bytes', join(args.at(-1), 'afahy-fluent-measures-9.9.9.tgz'));
if (publishing) {
  if (options.failFirstPublish && !existsSync(log + '-attempted')) {
    writeFileSync(log + '-attempted', 'EOTP');
    process.exit(37);
  }
  cpSync(args[1], log + '-bytes');
  writeFileSync(log + '-uploaded', digest(readFileSync(args[1])));
  if (options.mergeDuringPublish) {
    process.chdir(other);
    git('pull', '--quiet', 'origin', 'main');
    git('commit', '--allow-empty', '-m', 'chore: another merge');
    git('push', 'origin', 'main');
  }
}
`;

interface Template {
  remote: string;
  repository: string;
  initial: string;
  revision: string;
}
const templates = new Map<boolean, Template>();
function createTemplate(merged: boolean): Template {
  const remote = directory(shared);
  git(remote, 'init', '--bare', '--initial-branch', 'main');
  const repository = directory(shared);
  git(repository, 'init', '--initial-branch', 'main');
  for (const path of [remote, repository]) git(path, 'config', 'maintenance.auto', 'false');
  git(repository, 'config', 'user.name', 'Release Test');
  git(repository, 'config', 'user.email', 'release-test@example.invalid');
  git(repository, 'remote', 'add', 'origin', remote);
  git(repository, 'commit', '--allow-empty', '-m', 'chore: start');
  git(repository, 'push', '--set-upstream', 'origin', 'main');
  const initial = git(repository, 'rev-parse', 'HEAD');
  mkdirSync(resolve(repository, '.github/scripts'), { recursive: true });
  for (const script of ['release', 'docs-release', 'docs-build', 'docs-verify-public']) {
    const file = `.github/scripts/${script}.mjs`;
    writeFileSync(resolve(repository, file), readFileSync(file));
  }
  for (const file of [
    'README.md',
    'LICENSE',
    'PARSING.md',
    'docs/index.html',
    'tests/readme.test.ts',
    'tests/docsExamples.test.ts',
    'dist/index.js',
  ]) {
    mkdirSync(resolve(repository, file, '..'), { recursive: true });
    writeFileSync(resolve(repository, file), file);
  }
  writeFileSync(
    resolve(repository, 'package.json'),
    JSON.stringify({ name: '@afahy/fluent-measures', version: '9.9.9' })
  );
  git(repository, 'add', '.');
  git(repository, 'commit', '-m', 'chore: release');
  const revision = git(repository, 'rev-parse', 'HEAD');
  if (merged) git(repository, 'push', 'origin', 'main');
  if (merged) git(repository, 'checkout', '--detach', revision);
  return { remote, repository, initial, revision };
}

function fixture(options: Options = {}): {
  repository: string;
  remote: string;
  revision: string;
  initial: string;
  events: () => string[];
  validate: () => SpawnSyncReturns<string>;
  stage: (
    destination: string,
    extraEnv?: Record<string, string>,
    cwd?: string
  ) => SpawnSyncReturns<string>;
  artifact: string;
  hostedArtifact: string;
  run: (script?: string, args?: string[]) => SpawnSyncReturns<string>;
} {
  const template =
    templates.get(options.merged !== false) ?? createTemplate(options.merged !== false);
  templates.set(options.merged !== false, template);
  const { initial, revision } = template;
  const remote = directory();
  cpSync(template.remote, remote, { recursive: true });
  const repository = directory();
  cpSync(template.repository, repository, { recursive: true, preserveTimestamps: true });
  git(repository, 'remote', 'set-url', 'origin', remote);
  const other = directory();
  if (options.mergeDuringPublish) {
    git(other, 'clone', '--quiet', remote, '.');
    git(other, 'config', 'user.name', 'Other Test');
    git(other, 'config', 'user.email', 'other-test@example.invalid');
  }
  const bin = directory();
  const log = resolve(bin, 'events');
  const terminal = resolve(bin, 'terminal.mjs');
  writeFileSync(
    terminal,
    `for (const name of ['stdin', 'stdout', 'stderr']) {
      if (name !== ${JSON.stringify(options.redirected ?? '')}) Object.defineProperty(process[name], 'isTTY', { value: true });
    }`
  );
  if (options.tag) {
    const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
    writeFileSync(
      resolve(bin, 'git'),
      `#!/bin/sh
if [ "$1" = "tag" ] && [ "$2" = "-a" ]; then
  ${options.tag === 'missing' ? 'exit 0' : `exec "${realGit}" tag v9.9.9 ${initial}`}
fi
exec "${realGit}" "$@"
`,
      { mode: 0o755 }
    );
  }
  writeFileSync(resolve(bin, 'settings.json'), JSON.stringify({ options, log, revision, other }));
  for (const tool of ['pnpm', 'changeset', 'gh', 'npm']) symlinkSync(stub(), resolve(bin, tool));
  const run = (
    script = 'release:publish',
    args = ['9.9.9', revision, '--approved']
  ): SpawnSyncReturns<string> =>
    spawnSync('sh', ['-c', `${scripts[script]} "$@"`, 'release-test', ...args], {
      cwd: repository,
      encoding: 'utf8',
      env: {
        ...env,
        PATH: `${bin}${delimiter}${env.PATH ?? ''}`,
        NODE_OPTIONS: `--import=${pathToFileURL(terminal).href}`,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  const stage = (
    destination: string,
    extraEnv: Record<string, string> = { GITHUB_ACTIONS: 'true' },
    cwd = repository
  ): SpawnSyncReturns<string> =>
    spawnSync(
      process.execPath,
      ['.github/scripts/release.mjs', 'stage', '9.9.9', revision, destination],
      {
        cwd,
        encoding: 'utf8',
        env: {
          ...env,
          GITHUB_ACTIONS: '',
          ...extraEnv,
          PATH: `${bin}${delimiter}${env.PATH ?? ''}`,
          NODE_OPTIONS: `--import=${pathToFileURL(terminal).href}`,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
  return {
    repository,
    remote,
    revision,
    initial,
    run,
    validate: () => run('release:validate', ['9.9.9', revision]),
    stage,
    hostedArtifact: log + '-candidate',
    artifact: resolve(repository, '.git/release-artifacts', revision),
    events: () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []),
  };
}

function expectNoPublication(test: ReturnType<typeof fixture>): void {
  expect(test.events().join('\n')).not.toMatch(/changeset publish|npm publish/);
  expect(git(test.remote, 'tag', '--list')).toBe('');
}

function dirty(repository: string, kind: string): void {
  const file = kind === 'untracked' ? 'unexpected' : 'package.json';
  writeFileSync(resolve(repository, file), 'dirty');
  if (kind === 'staged') git(repository, 'add', file);
}

afterEach(() => {
  for (const path of directories.splice(0)) rmSync(path, { force: true, recursive: true });
});

afterAll(() => {
  for (const path of shared.splice(0)) rmSync(path, { force: true, recursive: true });
});

describe('guarded release commands', { timeout: 30_000 }, () => {
  it('refuses a release commit that exists only locally without publishing or pushing main', () => {
    const test = fixture({ merged: false });
    const result = test.run();
    expectNoPublication(test);
    expect(git(test.remote, 'rev-parse', 'main')).toBe(test.initial);
    expect(result.status).not.toBe(0);
  });

  it('validates the merged SHA before publishing and pushes its exact tag', () => {
    const test = fixture();
    const validation = test.validate();
    expect(validation.status, validation.stderr).toBe(0);
    const ticketIntegrity = validation.stdout.trim().split(' ').at(-1) ?? '';
    expect(ticketIntegrity).toMatch(/^sha512-/);
    const before = test.events().length;
    const result = test.run('release:publish', [
      '9.9.9',
      test.revision,
      '--approved',
      ticketIntegrity,
    ]);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(test.events().slice(before)).toEqual([
      `gh run list --repo afahy/fluent-measures --workflow ci.yml --branch main --event push --commit ${test.revision} --limit 1 --json headSha,headBranch,event,status,conclusion,url`,
      'npm view @afahy/fluent-measures versions --json --registry=https://registry.npmjs.org',
      expect.stringMatching(
        /^npm publish .+package\.tgz --ignore-scripts --access=public --tag=latest --registry=https:\/\/registry\.npmjs\.org$/
      ),
      'npm view @afahy/fluent-measures@9.9.9 version dist.integrity --json --prefer-online --registry=https://registry.npmjs.org',
    ]);
    expect(git(test.remote, 'tag', '--list')).toBe('v9.9.9');
    expect(git(test.remote, 'rev-parse', 'v9.9.9^{commit}')).toBe(test.revision);
    expect(git(test.remote, 'rev-parse', 'main')).toBe(test.revision);
  });

  it.each(['release', 'release:validate'])('%s only validates; it never publishes', script => {
    const test = fixture();
    const result = test.run(script, ['9.9.9', test.revision]);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(test.events()).toContain('pnpm check');
    expect(test.events()).toContain('pnpm test:mutation');
    expect(test.events()).toContain('pnpm test:package [consumer]');
    expectNoPublication(test);
  });

  it('requires a separate acknowledgement of maintainer approval', () => {
    const test = fixture();
    const result = test.run('release:publish', ['9.9.9', test.revision]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('maintainer approval');
    expectNoPublication(test);
  });

  it.each([
    ['missing inputs', []],
    ['range', ['^9.9.9', 'a'.repeat(40), '--approved']],
    ['prerelease', ['9.9.9-beta.1', 'a'.repeat(40), '--approved']],
    ['leading zero', ['09.9.9', 'a'.repeat(40), '--approved']],
    ['branch', ['9.9.9', 'main', '--approved']],
    ['short SHA', ['9.9.9', 'aaaaaaa', '--approved']],
    ['extra flag', ['9.9.9', 'a'.repeat(40), '--approved', '--force']],
  ])('rejects %s before running commands', (_name, args) => {
    const test = fixture();
    const result = test.run('release:publish', args);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Usage:');
    expect(test.events()).toEqual([]);
  });

  it.each(['untracked', 'tracked', 'staged'])('refuses a %s dirty checkout', kind => {
    const test = fixture();
    dirty(test.repository, kind);
    const result = test.run();
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('must be clean');
    expectNoPublication(test);
  });

  it('refuses the wrong recorded SHA', () => {
    const test = fixture();
    const result = test.run('release:publish', ['9.9.9', test.initial, '--approved']);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('HEAD must equal');
    expectNoPublication(test);
  });

  it('refuses the wrong recorded version', () => {
    const test = fixture();
    const result = test.run('release:publish', ['9.9.8', test.revision, '--approved']);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('must match the release version');
    expectNoPublication(test);
  });

  it.each([
    null,
    { headSha: 'a'.repeat(40) },
    { headBranch: 'feature' },
    { event: 'pull_request' },
    { status: 'in_progress' },
    { conclusion: 'failure' },
  ])('refuses absent or non-successful exact main CI: %j', ci => {
    const test = fixture({ ci });
    const result = test.run();
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('exact SHA on main');
    expectNoPublication(test);
  });

  it.each(['gh', 'npm', 'clean', 'install', 'check', 'test:mutation', 'test:package'])(
    'stops before publication if %s fails',
    fail => {
      const test = fixture({ fail });
      const result = test.validate();
      expect(result.status).not.toBe(0);
      expect(existsSync(test.artifact)).toBe(false);
      expectNoPublication(test);
    }
  );

  it.each(['dirty', 'head'] as const)(
    'rechecks the checkout after validation changes %s',
    changeDuringCheck => {
      const test = fixture({ changeDuringCheck });
      const result = test.validate();
      expect(result.status).not.toBe(0);
      expect(test.events()).toContain('pnpm check');
      expectNoPublication(test);
    }
  );

  it('requires a completed validation before publishing', () => {
    const test = fixture();
    const result = test.run();
    expect(result.status).not.toBe(0);
    expectNoPublication(test);
  });

  it.each(['package.tgz', 'validated.json'])('refuses a changed %s', file => {
    const test = fixture();
    expect(test.validate().status).toBe(0);
    writeFileSync(resolve(test.artifact, file), file === 'package.tgz' ? 'changed bytes' : '{}');
    expect(test.run().status).not.toBe(0);
    expectNoPublication(test);
  });

  it('refuses a tarball with a different digest on the release ticket', () => {
    const test = fixture();
    expect(test.validate().status).toBe(0);
    const differentIntegrity = `sha512-${'A'.repeat(86)}==`;
    const result = test.run('release:publish', [
      '9.9.9',
      test.revision,
      '--approved',
      differentIntegrity,
    ]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('differs from the digest on the release ticket');
    expectNoPublication(test);
  });

  it('reuses the validated archive after an authentication failure', () => {
    const test = fixture({ failFirstPublish: true });
    expect(test.validate().status).toBe(0);
    expect(test.run().status).not.toBe(0);
    expect(git(test.remote, 'tag', '--list')).toBe('');
    const result = test.run();
    expect(result.status, result.stderr).toBe(0);
    expect(test.events().filter(event => event === 'pnpm check')).toHaveLength(1);
    expect(test.events().filter(event => event.includes(' pack --out '))).toHaveLength(1);
    expect(test.events().filter(event => event.startsWith('npm publish '))).toHaveLength(2);
    expect(git(test.remote, 'rev-parse', 'v9.9.9^{commit}')).toBe(test.revision);
  });

  it.each(['stdin', 'stdout', 'stderr'] as const)(
    'refuses redirected npm %s before registry access',
    redirected => {
      const test = fixture({ redirected });
      expect(test.validate().status).toBe(0);
      const before = test.events().length;
      expect(test.run().status).not.toBe(0);
      expect(test.events().slice(before)).toEqual([]);
      expectNoPublication(test);
    }
  );

  it('waits for an initially missing version after a successful upload', () => {
    const test = fixture({ pendingReads: 1 });
    expect(test.validate().status).toBe(0);
    const result = test.run();
    expect(result.status, result.stderr).toBe(0);
    expect(test.events().filter(line => line.startsWith('npm publish '))).toHaveLength(1);
    expect(git(test.remote, 'rev-parse', 'v9.9.9^{commit}')).toBe(test.revision);
  });

  it('fetches the exact CI tarball into a clean checkout without rebuilding it', () => {
    const test = fixture();
    expect(test.validate().status).toBe(0);
    const record = JSON.parse(readFileSync(resolve(test.artifact, 'validated.json'), 'utf8')) as {
      integrity: string;
    };
    renameSync(test.artifact, test.hostedArtifact);
    const args = ['9.9.9', test.revision, '123', record.integrity];
    expect(
      test.run('release:fetch', [...args.slice(0, 3), `sha512-${'A'.repeat(86)}==`]).status
    ).not.toBe(0);
    expect(existsSync(test.artifact)).toBe(false);
    const before = test.events().length;
    const result = test.run('release:fetch', args);
    expect(result.status, result.stderr).toBe(0);
    expect(test.events().slice(before).join(' ')).not.toMatch(/pnpm check|npm publish/);
    expect(readFileSync(resolve(test.artifact, 'package.tgz'))).toEqual(
      readFileSync(resolve(test.hostedArtifact, 'package.tgz'))
    );
  });

  it('rejects a pull request run before downloading an artifact', () => {
    const test = fixture({ candidateEvent: 'pull_request' });
    const result = test.run('release:fetch', [
      '9.9.9',
      test.revision,
      '123',
      `sha512-${'A'.repeat(86)}==`,
    ]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('successful Prepare release candidate');
    expect(test.events().join(' ')).not.toContain('gh run download');
  });

  it('resumes a failed tag push after restoring the candidate without a second upload', () => {
    const test = fixture();
    const reject = resolve(test.remote, 'hooks/pre-receive');
    writeFileSync(reject, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    expect(test.validate().status).toBe(0);
    const { integrity } = JSON.parse(
      readFileSync(resolve(test.artifact, 'validated.json'), 'utf8')
    ) as { integrity: string };
    expect(test.run().status).not.toBe(0);
    rmSync(reject);
    renameSync(test.artifact, test.hostedArtifact);
    expect(test.run('release:fetch', ['9.9.9', test.revision, '123', integrity]).status).toBe(0);
    const args = ['9.9.9', test.revision, '--approved', integrity];
    const result = test.run('release:resume', args);
    expect(result.status, result.stderr).toBe(0);
    expect(git(test.remote, 'rev-parse', 'v9.9.9^{commit}')).toBe(test.revision);
    expect(test.run('release:resume', args).status).toBe(0);
    git(test.remote, 'tag', '-f', 'v9.9.9', test.initial);
    expect(test.run('release:resume', args).stderr).toContain('Remote tag mismatch');
    expect(git(test.remote, 'rev-parse', 'v9.9.9')).toBe(test.initial);
    expect(test.events().filter(line => line.startsWith('npm publish '))).toHaveLength(1);
  });

  it('stops before tagging when registry bytes differ', () => {
    const test = fixture({ publishedIntegrity: 'sha512-wrong' });
    expect(test.validate().status).toBe(0);
    expect(test.run().stderr).toContain('Published tarball integrity mismatch');
    expect(git(test.repository, 'tag', '--list')).toBe('');
    expect(git(test.remote, 'tag', '--list')).toBe('');
  });

  it('refuses an already published version without trying to publish again', () => {
    const test = fixture({ publishedVersions: ['0.2.0', '9.9.9'] });
    const result = test.run();
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('already published');
    expectNoPublication(test);
  });

  it.each(['correct', 'wrong'])('refuses a preexisting %s local release tag', target => {
    const test = fixture();
    git(test.repository, 'tag', 'v9.9.9', target === 'correct' ? test.revision : test.initial);
    const result = test.run();
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('already exists locally');
    expectNoPublication(test);
  });

  it('refuses a release tag that exists only on origin', () => {
    const test = fixture();
    git(test.remote, 'tag', 'v9.9.9', test.revision);
    const result = test.run();
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('already exists on origin');
    expect(test.events().join('\n')).not.toMatch(/changeset publish|npm publish/);
    expect(git(test.remote, 'rev-parse', 'v9.9.9')).toBe(test.revision);
  });

  it('leaves annotated and lightweight experiment tags local even with push.followTags enabled', () => {
    const test = fixture();
    git(test.repository, 'tag', '-a', 'annotated-experiment', '-m', 'experiment');
    git(test.repository, 'tag', 'lightweight-experiment');
    git(test.repository, 'config', 'push.followTags', 'true');
    expect(test.validate().status).toBe(0);
    const result = test.run();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(git(test.remote, 'tag', '--list')).toBe('v9.9.9');
  });

  it('pushes only the approved tag if main advances during publication', () => {
    const test = fixture({ mergeDuringPublish: true });
    expect(test.validate().status).toBe(0);
    const result = test.run();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(git(test.remote, 'tag', '--list')).toBe('v9.9.9');
    expect(git(test.remote, 'rev-parse', 'v9.9.9^{commit}')).toBe(test.revision);
    expect(git(test.remote, 'rev-parse', 'main')).not.toBe(test.revision);
    expect(git(test.remote, 'rev-parse', 'main^')).toBe(test.revision);
  });

  it('does not rerun the pre-push hook after explicit validation and publication', () => {
    const test = fixture();
    writeFileSync(resolve(test.repository, '.git/hooks/pre-push'), '#!/bin/sh\nexit 1\n', {
      mode: 0o755,
    });
    expect(test.validate().status).toBe(0);
    const result = test.run();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(test.events()).toContain('pnpm check');
    expect(git(test.remote, 'tag', '--list')).toBe('v9.9.9');
  });

  it.each(['missing', 'wrong'] as const)(
    'fails after publication for a %s tag without pushing it',
    tag => {
      const test = fixture({ tag });
      expect(test.validate().status).toBe(0);
      const result = test.run();
      expect(result.status).not.toBe(0);
      expect(test.events().filter(event => event.startsWith('npm publish '))).toHaveLength(1);
      expect(result.stderr).toContain('refs/tags/v9.9.9');
      expect(result.stderr).toContain('recovery in RELEASING.md');
      expect(git(test.remote, 'tag', '--list')).toBe('');
    }
  );

  it('propagates a failed publish without pushing a tag', () => {
    const test = fixture({ fail: 'publish' });
    expect(test.validate().status).toBe(0);
    const result = test.run();
    expect(result.status).not.toBe(0);
    expect(test.events().filter(event => event.startsWith('npm publish '))).toHaveLength(1);
    expect(result.stderr).toContain('npm may already contain');
    expect(git(test.remote, 'tag', '--list')).toBe('');
  });

  it('does not push when npm does not confirm the exact published version', () => {
    const test = fixture({ publishedVersion: '9.9.8' });
    expect(test.validate().status).toBe(0);
    const result = test.run();
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('exact version available');
    expect(git(test.remote, 'tag', '--list')).toBe('');
  });

  it('reports tag push failure without republishing', () => {
    const test = fixture();
    writeFileSync(resolve(test.remote, 'hooks/pre-receive'), '#!/bin/sh\nexit 1\n', {
      mode: 0o755,
    });
    expect(test.validate().status).toBe(0);
    const result = test.run();
    expect(result.status).not.toBe(0);
    expect(test.events().filter(event => event.startsWith('npm publish '))).toHaveLength(1);
    expect(result.stderr).toContain('recovery in RELEASING.md');
    expect(git(test.repository, 'rev-parse', 'v9.9.9^{commit}')).toBe(test.revision);
    expect(git(test.remote, 'tag', '--list')).toBe('');
  });

  it('refuses stage outside GitHub Actions before running checks or network calls', () => {
    const test = fixture();
    const destination = resolve(directory(), 'candidate');
    const result = test.stage(destination, { GITHUB_ACTIONS: '' });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Prepare release candidate');
    expect(test.events()).toEqual([]);
    expect(existsSync(destination)).toBe(false);
    expect(existsSync(test.artifact)).toBe(false);
  });

  it.each([
    ['inside the Git directory', (test: ReturnType<typeof fixture>): string => test.artifact],
    [
      'inside the release checkout',
      (test: ReturnType<typeof fixture>): string => resolve(test.repository, 'candidate'),
    ],
    [
      'inside the release checkout under a double-dot child name',
      (test: ReturnType<typeof fixture>): string => resolve(test.repository, '..candidate'),
    ],
    [
      'inside the Git directory under a double-dot child name',
      (test: ReturnType<typeof fixture>): string => resolve(test.repository, '.git/..candidate'),
    ],
    [
      'through a symlinked parent pointing into the release checkout',
      (test: ReturnType<typeof fixture>): string => {
        const alias = resolve(directory(), 'repo-link');
        symlinkSync(test.repository, alias);
        return resolve(alias, 'nested', 'candidate');
      },
    ],
    [
      'through a symlinked parent pointing into the Git directory',
      (test: ReturnType<typeof fixture>): string => {
        const alias = resolve(directory(), 'git-link');
        symlinkSync(resolve(test.repository, '.git'), alias);
        return resolve(alias, 'release-artifacts', test.revision);
      },
    ],
  ])('refuses stage when the destination lies %s', (_where, destinationOf) => {
    const test = fixture();
    const destination = destinationOf(test);
    const result = test.stage(destination);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('outside the repository and Git directory');
    expect(existsSync(destination)).toBe(false);
    expect(test.events().join('\n')).not.toMatch(/pnpm build|pnpm pack|npm publish/);
  });

  it('refuses stage into the shared Git common directory from a linked worktree', () => {
    const test = fixture();
    const worktree = resolve(directory(), 'linked-worktree');
    git(test.repository, 'worktree', 'add', '--detach', worktree, test.revision);
    const result = test.stage(test.artifact, { GITHUB_ACTIONS: 'true' }, worktree);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('outside the repository and Git directory');
    expect(existsSync(test.artifact)).toBe(false);
    expect(test.events().join('\n')).not.toMatch(/pnpm build|pnpm pack|npm publish/);
  });

  it('refuses stage when the destination exists or crosses a dangling symlink', () => {
    const test = fixture();
    const existing = directory();
    const result = test.stage(existing);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('already exists');

    const link = resolve(directory(), 'candidate-link');
    symlinkSync(test.artifact, link);
    const linked = test.stage(link);
    expect(linked.status).not.toBe(0);
    expect(linked.stderr).toContain('already exists');

    const danglingParent = resolve(directory(), 'dangling-parent');
    symlinkSync(resolve(test.repository, '.git/release-artifacts'), danglingParent);
    const nested = test.stage(resolve(danglingParent, 'candidate'));
    expect(nested.status).not.toBe(0);
    expect(nested.stderr).toContain('dangling symlink');
    expect(test.events().join('\n')).not.toMatch(/pnpm build|pnpm pack/);
  });

  it('stages a verified tarball outside Git for CI upload without populating local release artifacts', () => {
    const test = fixture();
    const destination = resolve(directory(), 'candidate');
    const result = test.stage(destination);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(test.events()).toEqual([
      `gh run list --repo afahy/fluent-measures --workflow ci.yml --branch main --event push --commit ${test.revision} --limit 1 --json headSha,headBranch,event,status,conclusion,url`,
      'npm view @afahy/fluent-measures versions --json --registry=https://registry.npmjs.org',
      'pnpm clean',
      'pnpm install --frozen-lockfile',
      'pnpm build',
      'pnpm check:size',
      'pnpm check:api',
      'pnpm test:package [local]',
      expect.stringMatching(/^pnpm --config\.ignore-scripts=true pack --out .+package\.tgz$/),
      expect.stringMatching(
        /^npm install --ignore-scripts --no-audit --no-fund --package-lock=true --registry=https:\/\/registry\.npmjs\.org .+package\.tgz$/
      ),
      'pnpm test:package [consumer]',
    ]);
    expect(existsSync(test.artifact)).toBe(false);
    expect(existsSync(resolve(test.repository, '.git/release-artifacts'))).toBe(false);
    const record = JSON.parse(readFileSync(resolve(destination, 'validated.json'), 'utf8')) as {
      name: string;
      version: string;
      revision: string;
      integrity: string;
    };
    expect({
      name: record.name,
      version: record.version,
      revision: record.revision,
    }).toEqual({
      name: '@afahy/fluent-measures',
      version: '9.9.9',
      revision: test.revision,
    });
    expect(record.integrity).toMatch(/^sha512-[A-Za-z0-9+/]{86}==$/);
    expectNoPublication(test);
    renameSync(destination, test.hostedArtifact);
    const fetched = test.run('release:fetch', ['9.9.9', test.revision, '123', record.integrity]);
    expect(fetched.status, fetched.stderr).toBe(0);
    expect(readFileSync(resolve(test.artifact, 'package.tgz'))).toEqual(
      readFileSync(resolve(test.hostedArtifact, 'package.tgz'))
    );
  });

  it.each(['build', 'check:size', 'check:api', 'test:package', 'gh', 'npm'])(
    'stops staging without creating an artifact when %s fails',
    fail => {
      const test = fixture({ fail });
      const destination = resolve(directory(), 'candidate');
      const result = test.stage(destination);
      expect(result.status).not.toBe(0);
      expect(existsSync(destination)).toBe(false);
      expectNoPublication(test);
    }
  );

  it.each(['dirty', 'head'] as const)(
    'rechecks the checkout during stage after build changes %s',
    changeDuringCheck => {
      const test = fixture({ changeDuringCheck });
      const destination = resolve(directory(), 'candidate');
      const result = test.stage(destination);
      expect(result.status).not.toBe(0);
      expect(existsSync(destination)).toBe(false);
      expectNoPublication(test);
    }
  );

  it('keeps release stage out of package.json scripts', () => {
    expect(Object.values(scripts).join('\n')).not.toContain('release.mjs stage');
  });
});
