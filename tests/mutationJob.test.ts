import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, matchesGlob, relative, resolve } from 'node:path';
import { env } from 'node:process';
import { afterEach, describe, expect, it } from 'vitest';

const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
const job = ci.slice(ci.indexOf('\n  mutation-inventory:\n'), ci.indexOf('\n  ci-ok:'));
const hashed = (/hashFiles\(([^)]*)\)/.exec(job)?.[1] ?? '')
  .split(',')
  .map(pattern => pattern.trim().replace(/^'|'$/g, ''));

const isHashed = (file: string): boolean =>
  hashed.some(pattern => !pattern.startsWith('!') && matchesGlob(file, pattern)) &&
  !hashed.some(pattern => pattern.startsWith('!') && matchesGlob(file, pattern.slice(1)));

const tools = ([...job.matchAll(/hashFiles\(([^)]*)\)/g)][1]?.[1] ?? '')
  .split(',')
  .map(pattern => pattern.trim().replace(/^'|'$/g, ''));

const steps = job.split(/\n(?= {6}- )/).slice(1);
const cacheSteps = (action: 'restore' | 'save', prefix: string): string[] =>
  steps.filter(
    step => step.includes(`uses: actions/cache/${action}@`) && step.includes(`key: ${prefix}-`)
  );
const field = (step: string | undefined, name: string): string | undefined =>
  new RegExp(`^ +(?:- )?${name}: (.*)$`, 'm').exec(step ?? '')?.[1];

const [restore] = cacheSteps('restore', 'stryker-incremental');
const [restoreMain] = cacheSteps('restore', 'stryker-main');
const [save] = cacheSteps('save', 'stryker-incremental');
const [saveMain] = cacheSteps('save', 'stryker-main');
const mutation = steps.find(step => field(step, 'id') === 'mutation');
const startOver = steps.find(step => step.includes('run: rm -f reports/stryker-incremental.json'));

interface Run {
  sha: string;
  stopped?: boolean;
}

function keyOf(key: string | undefined, run: Run): string {
  if (key === undefined) throw new Error('The step has no key');
  const values: Record<string, string> = {
    'steps.inputs.outputs.hash': 'inputs',
    'steps.inputs.outputs.tools': 'tools',
    'needs.mutation-inventory.outputs.hash': 'inputs',
    'needs.mutation-inventory.outputs.tools': 'tools',
    'github.sha': run.sha,
    'github.run_id': '7',
    'github.run_attempt': '1',
    "steps.aggregate.outputs.stopped == 'true' && 'stopped' || 'ended'": run.stopped
      ? 'stopped'
      : 'ended',
  };
  return key.replace(
    /\$\{\{ (.+?) \}\}/g,
    (expression, name: string) => values[name] ?? expression
  );
}

function finds(step: string | undefined, run: Run, saved: string): boolean {
  const prefix = field(step, 'restore-keys');
  return (
    keyOf(field(step, 'key'), run) === saved ||
    (prefix !== undefined && saved.startsWith(keyOf(prefix, run)))
  );
}

describe('the mutation job in CI', () => {
  it('runs Stryker in incremental mode, under a time limit', () => {
    expect(mutation).toMatch(
      /^ +timeout --signal=INT 27m pnpm test:mutation \.github\/scripts\/stryker-shard\.config\.mjs --incremental --mutate "\$MUTATE" \|\| status=\$\?$/m
    );
  });

  it('restores and saves the incremental file under keys that change with the inputs', () => {
    expect.assertions(9);
    const actions = [...job.matchAll(/uses: (actions\/cache\/\w+)@/g)].map(([, action]) => action);
    expect(actions).toEqual([
      'actions/cache/restore',
      'actions/cache/restore',
      'actions/cache/save',
      'actions/cache/save',
    ]);
    expect(job.match(/path: reports\/stryker-incremental\.json/g)).toHaveLength(4);
    expect(field(restore, 'key')).toMatch(
      /^stryker-incremental-\$\{\{ steps\.inputs\.outputs\.hash \}\}-\$\{\{ github\.sha \}\}/
    );
    expect(field(save, 'key')).toMatch(
      /^stryker-incremental-\$\{\{ needs\.mutation-inventory\.outputs\.hash \}\}-\$\{\{ github\.sha \}\}/
    );
    expect(field(restoreMain, 'key')).toMatch(
      /^stryker-main-\$\{\{ steps\.inputs\.outputs\.tools \}\}-\$\{\{ github\.sha \}\}/
    );
    expect(field(saveMain, 'key')).toMatch(
      /^stryker-main-\$\{\{ needs\.mutation-inventory\.outputs\.tools \}\}-\$\{\{ github\.sha \}\}/
    );
    for (const step of [save, saveMain]) {
      expect(field(step, 'key')).toMatch(
        /-\$\{\{ github\.sha \}\}-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}/
      );
    }
    expect(hashed).toEqual(
      expect.arrayContaining([
        'reports/mutation-cache/package.json',
        'pnpm-lock.yaml',
        'tests/**',
        '!tests/**/*.test.ts',
      ])
    );
  });

  it("restores a pull request's own results or main's, on the first attempt only", () => {
    expect(field(restore, 'if')).toBe(
      "github.event_name == 'pull_request' && github.run_attempt == 1"
    );
    const run = { sha: 'merge' };
    expect(finds(restore, run, keyOf(field(save, 'key'), { sha: 'main' }))).toBe(true);
  });

  it("never restores main's own results for a pull request", () => {
    const run = { sha: 'merge' };
    expect(finds(restore, run, keyOf(field(saveMain, 'key'), { sha: 'main', stopped: true }))).toBe(
      false
    );
  });

  it('restores the results of any earlier run on main, on the first attempt only', () => {
    expect(field(restoreMain, 'if')).toBe(
      "github.event_name != 'pull_request' && github.run_attempt == 1"
    );
    const next = { sha: 'third' };
    expect(finds(restoreMain, next, keyOf(field(saveMain, 'key'), { sha: 'first' }))).toBe(true);
    expect(finds(restoreMain, next, keyOf(field(save, 'key'), { sha: 'first' }))).toBe(false);
  });

  it('saves the results of each run on main, with whether timeout stopped it', () => {
    expect(field(saveMain, 'if')).toBe(
      "${{ !cancelled() && steps.aggregate.outputs.valid == 'true' && github.event_name != 'pull_request' }}"
    );
    expect(keyOf(field(saveMain, 'key'), { sha: 'first', stopped: true })).toBe(
      'stryker-main-tools-first-7-1-stopped'
    );
    expect(keyOf(field(saveMain, 'key'), { sha: 'first', stopped: false })).toBe(
      'stryker-main-tools-first-7-1-ended'
    );
  });

  it("goes on only from a stopped run's results", () => {
    expect(field(restoreMain, 'id')).toBe('main');
    expect(field(startOver, 'if')).toBe(
      "steps.main.outputs.cache-matched-key && !endsWith(steps.main.outputs.cache-matched-key, '-stopped')"
    );
    expect(steps.indexOf(startOver ?? '')).toBeGreaterThan(steps.indexOf(restoreMain));
    expect(steps.indexOf(startOver ?? '')).toBeLessThan(steps.indexOf(mutation ?? ''));
  });

  it('keeps the results of a run that went on from a stopped run away from pull requests', () => {
    expect(field(save, 'if')).toBe(
      "${{ !cancelled() && steps.aggregate.outputs.valid == 'true' && needs.mutation-inventory.outputs.resumed != 'true' }}"
    );
  });

  it.each([
    ['reports/mutation-cache/package.json', true],
    ['pnpm-lock.yaml', true],
    ['stryker.config.json', true],
    ['vitest.config.ts', true],
    ['tests/corpus/measurements.jsonl', false],
    ['README.md', false],
  ])("main's own results change with %s: %s", (file, expected) => {
    expect(tools.some(pattern => matchesGlob(file, pattern))).toBe(expected);
  });

  const directories: string[] = [];
  afterEach(() => {
    for (const directory of directories.splice(0)) rmSync(directory, { recursive: true });
  });

  it.each([
    [0, 0, ''],
    [1, 1, ''],
    [124, 124, 'stopped=true\n'],
  ])('records a stop when timeout exits with %i', (timeoutStatus, stepStatus, output) => {
    const script = (/^ +run: \|\n((?: {10}.*\n)+)/m.exec(mutation ?? '')?.[1] ?? '').replace(
      /^ {10}/gm,
      ''
    );
    const bin = mkdtempSync(join(tmpdir(), 'fluent-measures-timeout-'));
    directories.push(bin);
    writeFileSync(
      join(bin, 'timeout'),
      `#!/bin/sh\necho "$*" > '${join(bin, 'args')}'\nexit ${timeoutStatus}\n`,
      { mode: 0o755 }
    );
    writeFileSync(
      join(bin, 'pgrep'),
      `#!/bin/sh\necho "$*" >> '${join(bin, 'pgrep.log')}'\nexit 1\n`,
      {
        mode: 0o755,
      }
    );
    writeFileSync(join(bin, 'node'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    writeFileSync(join(bin, 'output'), '');
    writeFileSync(join(bin, 'pgrep.log'), '');
    mkdirSync(join(bin, 'reports/mutation'), { recursive: true });
    writeFileSync(join(bin, 'reports/mutation/mutation.json'), 'stale report');

    const result = spawnSync('bash', ['-e', '-c', script], {
      cwd: bin,
      env: {
        ...env,
        PATH: `${bin}${delimiter}${env.PATH ?? ''}`,
        GITHUB_OUTPUT: join(bin, 'output'),
        MUTATE: 'src/tokenize.ts',
        MUTATION_SHARD: '1',
      },
    });

    expect(result.status).toBe(stepStatus);
    expect(existsSync(join(bin, 'reports/mutation/mutation.json'))).toBe(false);
    expect(readFileSync(join(bin, 'args'), 'utf8')).toBe(
      '--signal=INT 27m pnpm test:mutation .github/scripts/stryker-shard.config.mjs --incremental --mutate src/tokenize.ts\n'
    );
    expect(readFileSync(join(bin, 'output'), 'utf8')).toBe(output);
    expect(readFileSync(join(bin, 'pgrep.log'), 'utf8')).toBe(output ? '-f stryker\n' : '');
  });

  const parserTests = readdirSync('tests')
    .filter(name => name.endsWith('.test.ts'))
    .map(name => [name, readFileSync(join('tests', name), 'utf8')] as const)
    .filter(([, source]) => /from '\.\.\/src[/']/.test(source));
  const read = parserTests.flatMap(([name, source]) => [
    ...[...source.matchAll(/new URL\('([^']+)', import\.meta\.url\)/g)].map(([, url]) =>
      relative('.', join('tests', url))
    ),
    ...(source.includes('toMatchSnapshot(') ? [`tests/__snapshots__/${name}.snap`] : []),
    ...[...source.matchAll(/readFileSync\('([^']+)'/g)].map(([, file]) => file),
  ]);

  it('finds the files that the parser tests read', () => {
    expect(read).toEqual(
      expect.arrayContaining([
        'README.md',
        'PARSING.md',
        'tests/corpus/measurements.jsonl',
        'tests/__snapshots__/corpus.test.ts.snap',
      ])
    );
  });

  it.each([
    ['README.md', true],
    ['PARSING.md', true],
    ['tests/corpus/measurements.jsonl', true],
    ['tests/__snapshots__/corpus.test.ts.snap', true],
    ['tests/corpus.test.ts', false],
    ['src/tokenize.ts', false],
  ])('hashes %s: %s', (file, expected) => {
    expect(isHashed(file)).toBe(expected);
  });

  it.each(read)('hashes %s, which a parser test reads', file => {
    expect(isHashed(file)).toBe(true);
  });

  it('uses one mutation run and keeps it required through ci-ok', () => {
    expect([...ci.matchAll(/pnpm test:mutation/g)]).toHaveLength(1);
    expect(ci).not.toMatch(/^ {2}mutation-changed-lines:/m);
    expect(ci).toContain(
      'needs: [changes, test, tooling, package, mutation-inventory, mutation, mutation-report, docs]'
    );
    expect(mutation).not.toContain('continue-on-error');
    expect(job).not.toContain('continue-on-error');
  });

  it('writes a report without changing the score threshold', () => {
    const config = JSON.parse(readFileSync('stryker.config.json', 'utf8')) as {
      reporters: string[];
      plugins: string[];
      jsonReporter: { fileName: string };
      thresholds: { break: number };
    };
    expect(config.reporters).toContain('mutation-json');
    expect(config.plugins).toContain('./.github/scripts/mutation-report.mjs');
    expect(config.jsonReporter.fileName).toBe('reports/mutation/mutation.json');
    expect(config.thresholds.break).toBe(98);
    expect(mutation).toContain('rm -f reports/mutation/mutation.json reports/mutation-shard.json');
  });

  const filter = steps.find(step => field(step, 'name') === 'Mutants on changed lines are killed');
  const refresh = steps.find(
    step => field(step, 'name') === 'Refresh mutation results for changed source files'
  );

  it('filters the report after a successful or failing mutation run, except when cancelled', () => {
    expect(field(filter, 'if')).toBe(
      "${{ !cancelled() && github.event_name == 'pull_request' && steps.aggregate.outputs.valid == 'true' && steps.aggregate.outputs.stopped == 'false' }}"
    );
    expect(field(filter, 'run')).toBe(
      'node .github/scripts/mutation-check.mjs --report reports/mutation/mutation.json'
    );
    expect(steps.indexOf(filter ?? '')).toBeGreaterThan(steps.indexOf(mutation ?? ''));
    expect(steps.indexOf(filter ?? '')).toBeLessThan(steps.indexOf(save));
  });

  it('fetches the merge parents and refreshes changed files after restoring the cache', () => {
    expect(job).toMatch(
      /uses: actions\/checkout@[0-9a-f]{40} # v\d+\.\d+\.\d+\n +with:\n(?: +#.*\n)* +fetch-depth: 2/
    );
    expect(field(refresh, 'if')).toBe("github.event_name == 'pull_request'");
    expect(field(refresh, 'run')).toBe(
      'node .github/scripts/mutation-check.mjs --prepare reports/stryker-incremental.json'
    );
    expect(steps.indexOf(refresh ?? '')).toBeGreaterThan(steps.indexOf(restore));
    expect(steps.indexOf(refresh ?? '')).toBeLessThan(steps.indexOf(mutation ?? ''));
  });
});

const cacheDirectories: string[] = [];
afterEach(() => {
  for (const directory of cacheDirectories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});
const cacheFiles = [
  'package.json',
  'pnpm-lock.yaml',
  'tsconfig.json',
  'stryker.config.json',
  'vitest.config.ts',
  '.github/workflows/ci.yml',
  '.github/actions/setup/action.yml',
  'README.md',
  'PARSING.md',
  'docs/index.html',
  ...['tests', '.github/scripts'].flatMap(directory =>
    readdirSync(directory, { recursive: true, encoding: 'utf8' })
      .map(file => join(directory, file))
      .filter(file => statSync(file).isFile())
  ),
];

function cacheFixture(
  files = ['package.json', '.github/workflows/ci.yml', '.github/scripts/mutation-cache-inputs.mjs']
): string {
  const directory = mkdtempSync(join(tmpdir(), 'fluent-measures-cache-'));
  cacheDirectories.push(directory);
  for (const file of files) {
    mkdirSync(join(directory, file, '..'), { recursive: true });
    copyFileSync(file, join(directory, file));
  }
  return directory;
}

function cacheKeys(directory: string): { hash: string; tools: string } {
  const select = steps.find(
    step => field(step, 'name') === 'Select the inputs that can change mutation results'
  );
  const selected = spawnSync('bash', ['-e', '-c', field(select, 'run') ?? ':'], {
    cwd: directory,
    encoding: 'utf8',
  });
  if (selected.status !== 0) throw new Error(selected.stderr);
  const input = steps.find(step => field(step, 'id') === 'inputs');
  const script = (/^ +run: \|\n((?: {10}.*\n)+)/m.exec(input ?? '')?.[1] ?? '')
    .replace(/^ {10}/gm, '')
    .replace(/\$\{\{ hashFiles\(([^)]*)\) \}\}/g, (_, patterns: string) => {
      const globs = patterns.split(',').map(pattern => pattern.trim().replace(/^'|'$/g, ''));
      const files = readdirSync(directory, { recursive: true, encoding: 'utf8' })
        .filter(file => statSync(join(directory, file)).isFile())
        .filter(
          file =>
            globs.some(pattern => !pattern.startsWith('!') && matchesGlob(file, pattern)) &&
            !globs.some(pattern => pattern.startsWith('!') && matchesGlob(file, pattern.slice(1)))
        )
        .sort();
      const hash = createHash('sha256');
      for (const file of files)
        hash.update(
          createHash('sha256')
            .update(readFileSync(join(directory, file)))
            .digest()
        );
      return files.length ? hash.digest('hex') : '';
    });
  const output = join(directory, 'github-output');
  writeFileSync(output, '');
  const result = spawnSync('bash', ['-e', '-c', script], {
    cwd: directory,
    env: { ...env, GITHUB_OUTPUT: output },
    encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error(result.stderr);
  const values = Object.fromEntries(
    readFileSync(output, 'utf8')
      .trim()
      .split('\n')
      .map(line => line.split('=') as [string, string])
  );
  if (!/^[a-f0-9]{64}$/.test(values.hash) || !/^[a-f0-9]{64}$/.test(values.tools))
    throw new Error('Missing mutation cache keys');
  return { hash: values.hash, tools: values.tools };
}

type Manifest = Record<string, unknown> & { scripts: Record<string, string> };

function editManifest(directory: string, edit: (manifest: Manifest) => void): void {
  const file = join(directory, 'package.json');
  const manifest = JSON.parse(readFileSync(file, 'utf8')) as Manifest;
  edit(manifest);
  writeFileSync(file, JSON.stringify(manifest));
}

function editWorkflow(directory: string, edit: (source: string) => string): void {
  const file = join(directory, '.github/workflows/ci.yml');
  writeFileSync(file, edit(readFileSync(file, 'utf8')));
}

describe('mutation cache key behavior', () => {
  it('projects inputs before GitHub evaluates the hashes in the following step', () => {
    const select = steps.findIndex(step =>
      step.includes('run: node .github/scripts/mutation-cache-inputs.mjs')
    );
    const hash = steps.findIndex(step => field(step, 'id') === 'inputs');
    expect(select).toBeGreaterThanOrEqual(0);
    expect(select).toBeLessThan(hash);
  });

  it('checks a module-field edit without copying unrelated test fixtures', () => {
    const directory = cacheFixture();
    const before = cacheKeys(directory);
    editManifest(directory, manifest => {
      manifest.module = './different-entry.js';
    });
    const after = cacheKeys(directory);
    expect(after.hash).not.toBe(before.hash);
    expect(after.tools).not.toBe(before.tools);
    expect(existsSync(join(directory, 'tests'))).toBe(false);
  });

  it.each([
    'release',
    'release:changeset',
    'release:fetch',
    'release:resume',
    'release:publish',
    'release:validate',
    'release:version',
  ])('keeps both keys for the standalone %s script', name => {
    const directory = cacheFixture();
    const before = cacheKeys(directory);
    editManifest(directory, manifest => {
      manifest.scripts[name] += ' --release-only-change';
    });
    expect(cacheKeys(directory)).toEqual(before);
  });

  it.each(['description', 'keywords', 'author'])(
    'keeps both keys for package %s metadata',
    field => {
      const directory = cacheFixture();
      const before = cacheKeys(directory);
      editManifest(directory, manifest => {
        manifest[field] = ['changed metadata'];
      });
      expect(cacheKeys(directory)).toEqual(before);
    }
  );

  it.each([
    'dependencies',
    'devDependencies',
    'peerDependencies',
    'optionalDependencies',
    'type',
    'exports',
    'pnpm',
    'packageManager',
    'engines',
    'main',
    'module',
    'types',
    'unknownField',
  ])('changes both keys for package execution or uncertain field %s', field => {
    const directory = cacheFixture();
    const before = cacheKeys(directory);
    editManifest(directory, manifest => {
      manifest[field] = { changed: 'input' };
    });
    const after = cacheKeys(directory);
    expect(after.hash).not.toBe(before.hash);
    expect(after.tools).not.toBe(before.tools);
  });

  it.each([
    'test:mutation',
    'test:unit',
    'test:unit:coverage',
    'test:types',
    'test',
    'build',
    'prepare',
    'prepack',
    'prepublishOnly',
    'release:lifecycle:prepack',
    'release:lifecycle:prepublish',
    'unknown:runner',
  ])('changes both keys for relevant or uncertain script %s', name => {
    const directory = cacheFixture();
    const before = cacheKeys(directory);
    editManifest(directory, manifest => {
      manifest.scripts[name] = `${manifest.scripts[name] ?? 'runner'} --changed`;
    });
    const after = cacheKeys(directory);
    expect(after.hash).not.toBe(before.hash);
    expect(after.tools).not.toBe(before.tools);
  });

  it.each(['direct', 'transitive', 'dynamic'])(
    'keeps %s release script references hashed',
    mode => {
      const directory = cacheFixture();
      const commands = {
        direct: 'pnpm release:publish',
        transitive: 'pnpm release:validate',
        dynamic: 'pnpm "$RUNNER"',
      };
      editManifest(directory, manifest => {
        manifest.scripts['test:mutation'] = commands[mode as keyof typeof commands];
        manifest.scripts['release:validate'] = 'pnpm release:publish';
      });
      const before = cacheKeys(directory);
      editManifest(directory, manifest => {
        manifest.scripts['release:publish'] += ' --changed';
      });
      const after = cacheKeys(directory);
      expect(after.hash).not.toBe(before.hash);
      expect(after.tools).not.toBe(before.tools);
    }
  );

  it.each(['changes', 'test', 'tooling', 'package', 'ci-ok'])(
    'keeps the key for unrelated CI job %s',
    name => {
      const directory = cacheFixture();
      const before = cacheKeys(directory);
      editWorkflow(directory, source =>
        source.replace(`\n  ${name}:\n`, `\n  ${name}:\n    env: { UNRELATED: changed }\n`)
      );
      expect(cacheKeys(directory)).toEqual(before);
    }
  );

  it.each(['mutation-inventory', 'mutation', 'mutation-report'])(
    'changes the key for CI job %s',
    name => {
      const directory = cacheFixture();
      const before = cacheKeys(directory);
      editWorkflow(directory, source =>
        source.replace(`\n  ${name}:\n`, `\n  ${name}:\n    env: { MUTANT_INPUT: changed }\n`)
      );
      const after = cacheKeys(directory);
      expect(after.hash).not.toBe(before.hash);
      expect(after.tools).toBe(before.tools);
    }
  );

  it.each([
    'env: { NODE_OPTIONS: --no-warnings }\n',
    'defaults: { run: { shell: sh } }\n',
    'concurrency: mutation\n',
  ])('changes the key for shared workflow settings: %s', settings => {
    const directory = cacheFixture();
    const before = cacheKeys(directory);
    editWorkflow(directory, source => `${settings}${source}`);
    expect(cacheKeys(directory).hash).not.toBe(before.hash);
  });

  it.each([
    [
      'anchor shared with mutation',
      (source: string): string =>
        source
          .replace('\n  test:\n', '\n  test:\n    env: &runner { NODE_OPTIONS: --no-warnings }\n')
          .replace('\n  mutation-inventory:\n', '\n  mutation-inventory:\n    env: *runner\n'),
    ],
    ['quoted job', (source: string): string => source.replace('\n  test:\n', '\n  "test":\n')],
    [
      'quoted dependency key',
      (source: string): string =>
        source.replace('\n  mutation-inventory:\n', '\n  mutation-inventory:\n    "needs": test\n'),
    ],
    [
      'unfamiliar indentation',
      (source: string): string =>
        source.replace('\n  mutation-inventory:\n', '\n  mutation-inventory:\n   needs: test\n'),
    ],
    [
      'external dependency',
      (source: string): string =>
        source.replace('\n  mutation-inventory:\n', '\n  mutation-inventory:\n    needs: test\n'),
    ],
    [
      'multiline dependency',
      (source: string): string =>
        source.replace(
          '\n  mutation-inventory:\n',
          '\n  mutation-inventory:\n    needs:\n      - test\n'
        ),
    ],
  ] as const)('keeps the whole workflow for an uncertain %s', (_name, edit) => {
    const directory = cacheFixture();
    editWorkflow(directory, edit);
    const before = cacheKeys(directory);
    editWorkflow(directory, source => source.replace('run: pnpm lint', 'run: pnpm lint --changed'));
    expect(cacheKeys(directory).hash).not.toBe(before.hash);
  });

  it('keeps a new job hashed until it is audited', () => {
    const directory = cacheFixture();
    const before = cacheKeys(directory);
    editWorkflow(directory, source => `${source}\n  new-job:\n    runs-on: ubuntu-latest\n`);
    expect(cacheKeys(directory).hash).not.toBe(before.hash);
  });

  it.each([
    ...readdirSync('tests/fixtures/pr-status').map(file => `tests/fixtures/pr-status/${file}`),
    'tests/fixtures/late-bot-findings/comments.json',
    ...readdirSync('tests/fixtures/mutation', { recursive: true, encoding: 'utf8' })
      .map(file => `tests/fixtures/mutation/${file}`)
      .filter(file => statSync(file).isFile()),
  ])('keeps both keys for the known tooling fixture %s', file => {
    const directory = cacheFixture(cacheFiles);
    const before = cacheKeys(directory);
    writeFileSync(join(directory, file), 'changed tooling fixture');
    expect(cacheKeys(directory)).toEqual(before);
  });

  it.each([
    'README.md',
    'PARSING.md',
    'docs/index.html',
    'tests/corpus/measurements.jsonl',
    'tests/__snapshots__/corpus.test.ts.snap',
    'tests/__snapshots__/resultSnapshot.txt',
    'tests/timing.ts',
    'tests/measurementModel.ts',
    'tests/fixtures/coverage-config/value.test.ts.txt',
    'tests/fixtures/unknown-input.json',
    'tests/future-source-test-input.txt',
    '.github/actions/setup/action.yml',
    '.github/scripts/mutation-cache-inputs.mjs',
    '.github/scripts/mutation-inventory.mjs',
    '.github/scripts/mutation-shards.mjs',
    '.github/scripts/mutation-report.mjs',
    '.github/scripts/mutation-check.mjs',
    '.github/scripts/stryker-shard.config.mjs',
    '.github/scripts/changed-lines.mjs',
    '.github/scripts/workflow-commands.mjs',
  ])('changes the PR key for source-test or execution input %s', file => {
    const directory = cacheFixture(cacheFiles);
    const before = cacheKeys(directory);
    const content = existsSync(join(directory, file))
      ? readFileSync(join(directory, file), 'utf8')
      : '';
    writeFileSync(join(directory, file), `${content}\n// changed cache input\n`);
    const after = cacheKeys(directory);
    expect(after.hash).not.toBe(before.hash);
    expect(after.tools).toBe(before.tools);
  });

  it.each(['pnpm-lock.yaml', 'tsconfig.json', 'stryker.config.json', 'vitest.config.ts'])(
    'changes both keys for tool input %s',
    file => {
      const directory = cacheFixture(cacheFiles);
      const before = cacheKeys(directory);
      writeFileSync(join(directory, file), 'changed tool input');
      const after = cacheKeys(directory);
      expect(after.hash).not.toBe(before.hash);
      expect(after.tools).not.toBe(before.tools);
    }
  );
});

const shardNames = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];

describe('parallel mutation workflow', () => {
  it('runs twelve shards in parallel without cancelling the others on failure', () => {
    expect(shardNames).toHaveLength(12);
    expect(ci).toContain(`shard: [${shardNames.join(', ')}]`);
    expect(ci).toContain(`for shard in ${shardNames.join(' ')}; do`);
    expect(ci).toMatch(/mutation:\n +needs: mutation-inventory[\s\S]*?fail-fast: false/);
    expect(ci).toContain('name: mutation-inputs');
    expect(ci).toContain('name: mutation-shard-${{ matrix.shard }}');
  });

  it('requires aggregation even after a failed shard and rejects missing uploads', () => {
    expect(ci).toContain("if: ${{ !cancelled() && needs.mutation-inventory.result == 'success' }}");
    expect(ci).toContain('needs: [mutation-inventory, mutation]');
    expect(ci.match(/if-no-files-found: error/g)).toHaveLength(4);
    expect(ci).toContain('node .github/scripts/mutation-shards.mjs merge');
    expect(ci).toContain(
      'needs: [changes, test, tooling, package, mutation-inventory, mutation, mutation-report, docs]'
    );
  });

  it('disables only the shard break check and retains the configured aggregate threshold', () => {
    const loaded = spawnSync(
      'node',
      [
        '--input-type=module',
        '-e',
        "import config from './.github/scripts/stryker-shard.config.mjs'; console.log(JSON.stringify(config));",
      ],
      { encoding: 'utf8' }
    );
    expect(loaded.status).toBe(0);
    const config = JSON.parse(loaded.stdout) as { thresholds: unknown };
    expect(config.thresholds).toEqual({ high: 99, low: 98, break: null });
    const main = JSON.parse(readFileSync('stryker.config.json', 'utf8')) as { thresholds: unknown };
    expect(main.thresholds).toEqual({
      high: 99,
      low: 98,
      break: 98,
    });
  });

  it('hashes shard orchestration that can change cached results', () => {
    expect(isHashed('.github/scripts/mutation-shards.mjs')).toBe(true);
    expect(isHashed('.github/scripts/mutation-inventory.mjs')).toBe(true);
    expect(isHashed('.github/scripts/stryker-shard.config.mjs')).toBe(true);
  });
});

interface Mutant {
  id: string;
  status: string;
  killedBy?: string[];
  coveredBy?: string[];
}
interface Report {
  files: Record<string, { source: string; mutants: Mutant[] }>;
  testFiles: Record<string, { source: string; tests: Array<{ id: string; name: string }> }>;
  filesRead?: Record<string, unknown>;
}
interface Bundle {
  run: string;
  attempt: number;
  inventory: string;
  shard: string;
  state: string;
  report: Report;
}
const fixturePath = 'tests/fixtures/mutation/shards/';
const inventoryFixture = JSON.parse(readFileSync(`${fixturePath}inventory.json`, 'utf8')) as {
  run: string;
  attempt: number;
  files: Record<string, { source: string }>;
  filesRead?: Record<string, unknown>;
  mutants: string[];
};
const bundleFixtures = shardNames.map(
  shard => JSON.parse(readFileSync(`${fixturePath}${shard}.json`, 'utf8')) as Bundle
);
const shard = (bundles: Bundle[], name: string): Bundle => {
  const found = bundles.find(bundle => bundle.shard === name);
  if (!found) throw new Error(`No fixture for shard ${name}`);
  return found;
};
const shardScript = resolve('.github/scripts/mutation-shards.mjs');
const mergeDirectories: string[] = [];
afterEach(() => {
  for (const directory of mergeDirectories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

function shardEnv(overrides: Record<string, string>): NodeJS.ProcessEnv {
  const next: NodeJS.ProcessEnv = { ...env };
  delete next.MUTATION_SHA;
  return { ...next, ...overrides };
}

function mergeFixture(
  bundles = structuredClone(bundleFixtures),
  inventory = structuredClone(inventoryFixture),
  attempt = 1,
  extraEnv: Record<string, string> = {}
): { directory: string; status: number | null; output: string } {
  const directory = mkdtempSync(join(tmpdir(), 'fluent-measures-shards-'));
  mergeDirectories.push(directory);
  mkdirSync(join(directory, 'reports/mutation-inputs'), { recursive: true });
  writeFileSync(
    join(directory, 'reports/mutation-inputs/inventory.json'),
    JSON.stringify(inventory)
  );
  writeFileSync(join(directory, 'stryker.config.json'), readFileSync('stryker.config.json'));
  for (const [file, result] of Object.entries(bundleFixtures[0].report.testFiles)) {
    mkdirSync(join(directory, file, '..'), { recursive: true });
    writeFileSync(join(directory, file), result.source);
  }
  for (const bundle of bundles) {
    const path = join(directory, 'reports/shards', bundle.shard);
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, 'mutation-shard.json'), JSON.stringify(bundle));
  }
  const result = spawnSync('node', [shardScript, 'merge'], {
    cwd: directory,
    env: shardEnv({
      GITHUB_RUN_ID: 'fixture',
      GITHUB_RUN_ATTEMPT: String(attempt),
      GITHUB_SHA: 'head',
      GITHUB_OUTPUT: join(directory, 'output'),
      ...extraEnv,
    }),
    encoding: 'utf8',
  });
  return { directory, status: result.status, output: result.stdout + result.stderr };
}

function allKilled(): Bundle[] {
  const bundles = structuredClone(bundleFixtures);
  for (const bundle of bundles)
    for (const result of Object.values(bundle.report.files))
      for (const mutant of result.mutants) {
        if (mutant.status !== 'Ignored') mutant.status = 'Killed';
      }
  return bundles;
}

describe('merged mutation reports', () => {
  it('merges the current complete inventory and checks one aggregate score', () => {
    const result = mergeFixture();
    expect(result.output).toContain('34/34 mutants, complete');
    expect(result.output).toContain('Aggregate mutation score 84.85; break 98');
    expect(result.status).toBe(1);
    const merged = JSON.parse(
      readFileSync(join(result.directory, 'reports/mutation/mutation.json'), 'utf8')
    ) as Report;
    expect(merged.files['src/parseMeasurement.ts'].mutants).toHaveLength(12);
    expect(merged.files['src/tokenize.ts'].mutants).toHaveLength(6);
    expect(merged.files['src/expression.ts'].mutants).toHaveLength(8);
    expect(merged.files['src/units.ts'].mutants).toHaveLength(2);
    expect(merged.files['src/words.ts'].mutants).toHaveLength(2);
    expect(merged.filesRead?.['src/parseMeasurement.ts']).toBe(true);
    expect(merged.filesRead?.['src/types.ts']).toBe(true);
    expect(merged.files['src/new.ts'].mutants).toHaveLength(1);
    expect(readFileSync(join(result.directory, 'output'), 'utf8')).toBe(
      'valid=true\nstopped=false\n'
    );
  });

  it('passes when the full score reaches break and remaps shard-local mutant and test ids', () => {
    const bundles = allKilled();
    const renamed = shard(bundles, '11').report;
    for (const result of Object.values(renamed.testFiles))
      for (const test of result.tests) test.id = `other-${test.id}`;
    for (const result of Object.values(renamed.files))
      for (const mutant of result.mutants) {
        mutant.coveredBy = mutant.coveredBy?.map(id => `other-${id}`);
        mutant.killedBy = mutant.killedBy?.map(id => `other-${id}`);
      }
    const result = mergeFixture(bundles);
    expect(result.status).toBe(0);
    expect(result.output).toContain('Aggregate mutation score 100.00; break 98');
    const merged = JSON.parse(
      readFileSync(join(result.directory, 'reports/stryker-incremental.json'), 'utf8')
    ) as Report;
    const mutants = Object.values(merged.files).flatMap(file => file.mutants);
    expect(new Set(mutants.map(mutant => mutant.id)).size).toBe(34);
    expect(merged.testFiles['tests/units.test.ts'].tests).toHaveLength(16);
    const tests = new Map(
      merged.testFiles['tests/units.test.ts'].tests.map(test => [test.id, test.name])
    );
    expect(
      merged.files['src/parseMeasurement.ts'].mutants
        .flatMap(mutant => mutant.killedBy ?? [])
        .map(id => tests.get(id))
    ).toEqual([
      'negates',
      'negates',
      'edge',
      'prepares',
      'prepares',
      'picks',
      'creates',
      'creates',
    ]);
  });

  it('binds shard run identity to MUTATION_SHA when provided instead of GITHUB_SHA', () => {
    const matching = mergeFixture(allKilled(), structuredClone(inventoryFixture), 1, {
      GITHUB_SHA: 'newer-main-head',
      MUTATION_SHA: 'head',
    });
    expect(matching.status).toBe(0);
    const mismatched = mergeFixture(allKilled(), structuredClone(inventoryFixture), 1, {
      GITHUB_SHA: 'head',
      MUTATION_SHA: 'different-release-sha',
    });
    expect(mismatched.status).toBe(1);
    expect(mismatched.output).toContain('Stale mutation inventory');
    const empty = mergeFixture(allKilled(), structuredClone(inventoryFixture), 1, {
      GITHUB_SHA: 'head',
      MUTATION_SHA: '',
    });
    expect(empty.status).toBe(1);
    expect(empty.output).toContain('Missing CI run identity');
  });

  it.each([
    [
      'missing artifact',
      (bundles: Bundle[]): void => {
        bundles.pop();
      },
      /ENOENT/,
    ],
    [
      'missing mutant',
      (bundles: Bundle[]): void => {
        shard(bundles, '4').report.files['src/parseMeasurement.ts'].mutants.pop();
      },
      /Missing mutants/,
    ],
    [
      'duplicate mutant',
      (bundles: Bundle[]): void => {
        const mutants = shard(bundles, '4').report.files['src/parseMeasurement.ts'].mutants;
        mutants.push(mutants[0]);
      },
      /Duplicate mutant/,
    ],
    [
      'same-count replacement',
      (bundles: Bundle[]): void => {
        const mutants = shard(bundles, '4').report.files['src/parseMeasurement.ts'].mutants;
        mutants[1] = mutants[0];
      },
      /Duplicate mutant/,
    ],
    [
      'stale artifact',
      (bundles: Bundle[]): void => {
        shard(bundles, '4').run = 'earlier-run';
      },
      /Stale artifact/,
    ],
    [
      'future attempt artifact',
      (bundles: Bundle[]): void => {
        shard(bundles, '4').attempt = 2;
      },
      /Stale artifact/,
    ],
    [
      'stale inventory digest',
      (bundles: Bundle[]): void => {
        shard(bundles, '4').inventory = 'earlier-inventory';
      },
      /Stale artifact/,
    ],
    [
      'stale source',
      (bundles: Bundle[]): void => {
        shard(bundles, '4').report.files['src/parseMeasurement.ts'].source += '// old\n';
      },
      /Stale or unexpected source/,
    ],
    [
      'stale tests',
      (bundles: Bundle[]): void => {
        shard(bundles, '4').report.testFiles['tests/units.test.ts'].source += '// old\n';
      },
      /Stale test source/,
    ],
    [
      'incomplete mutant',
      (bundles: Bundle[]): void => {
        shard(bundles, '4').report.files['src/parseMeasurement.ts'].mutants[0].status = 'Pending';
      },
      /Incomplete mutant/,
    ],
    [
      'incomplete file selection',
      (bundles: Bundle[]): void => {
        delete shard(bundles, '4').report.filesRead?.['src/parseMeasurement.ts'];
      },
      /Incomplete selection/,
    ],
    [
      'range claimed as whole',
      (bundles: Bundle[]): void => {
        shard(bundles, '4').report.filesRead!['src/parseMeasurement.ts'] = true;
      },
      /Incomplete selection/,
    ],
    [
      'missing type-only selection',
      (bundles: Bundle[]): void => {
        shard(bundles, '5').report.filesRead!['src/types.ts'] = false;
      },
      /Incomplete selection/,
    ],
    [
      'unknown test reference',
      (bundles: Bundle[]): void => {
        shard(bundles, '4').report.files['src/parseMeasurement.ts'].mutants[0].coveredBy = [
          'unknown',
        ];
      },
      /Unknown test id/,
    ],
    [
      'failed shard',
      (bundles: Bundle[]): void => {
        shard(bundles, '4').state = 'failed';
      },
      /Failed mutation shard/,
    ],
  ])('fails closed for %s', (_name, edit, message) => {
    const bundles = allKilled();
    edit(bundles);
    const result = mergeFixture(bundles);
    expect(result.status).toBe(1);
    expect(result.output).toMatch(message);
    expect(existsSync(join(result.directory, 'reports/mutation/mutation.json'))).toBe(false);
    expect(existsSync(join(result.directory, 'reports/stryker-incremental.json'))).toBe(false);
    expect(existsSync(join(result.directory, 'output'))).toBe(false);
  });

  it('preserves distinct tests that share a title and have no reported location', () => {
    const bundles = allKilled();
    for (const bundle of bundles) {
      const tests = bundle.report.testFiles['tests/units.test.ts'].tests;
      tests[0].name = 'same title';
      tests[1].name = 'same title';
    }
    const result = mergeFixture(bundles);
    expect(result.status).toBe(0);
    const merged = JSON.parse(
      readFileSync(join(result.directory, 'reports/stryker-incremental.json'), 'utf8')
    ) as Report;
    expect(merged.testFiles['tests/units.test.ts'].tests).toHaveLength(16);
    expect(merged.files['src/parseMeasurement.ts'].mutants[0].killedBy).not.toEqual(
      merged.files['src/parseMeasurement.ts'].mutants[2].killedBy
    );
  });

  it('accepts successful same-run artifacts when GitHub re-runs only failed jobs', () => {
    const result = mergeFixture(allKilled(), structuredClone(inventoryFixture), 2);
    expect(result.status).toBe(0);
    expect(result.output).toContain('34/34 mutants, complete');
  });

  it('fails closed when the independent full inventory loses its actual file selection', () => {
    const inventory = structuredClone(inventoryFixture);
    delete inventory.filesRead;
    const result = mergeFixture(allKilled(), inventory);
    expect(result.status).toBe(1);
    expect(result.output).toContain('Incomplete full mutant inventory');
    expect(existsSync(join(result.directory, 'reports/stryker-incremental.json'))).toBe(false);
  });

  it('rejects results from an earlier prepared input after the prepare job re-runs', () => {
    const inventory = structuredClone(inventoryFixture);
    inventory.attempt = 2;
    const bundles = allKilled();
    const digest = createHash('sha256').update(JSON.stringify(inventory)).digest('hex');
    for (const bundle of bundles) bundle.inventory = digest;
    const result = mergeFixture(bundles, inventory, 2);
    expect(result.status).toBe(1);
    expect(result.output).toContain('Stale artifact');
  });

  it('rejects a stale full inventory', () => {
    const inventory = structuredClone(inventoryFixture);
    inventory.run = 'old-run';
    const result = mergeFixture(allKilled(), inventory);
    expect(result.status).toBe(1);
    expect(result.output).toContain('Stale mutation inventory');
  });

  it('saves a stopped partial cache but fails the job and never marks it complete', () => {
    const bundles = allKilled();
    const stopped = shard(bundles, '11');
    stopped.state = 'stopped';
    stopped.report.files['src/parseMeasurement.ts'].mutants.pop();
    delete stopped.report.filesRead;
    const result = mergeFixture(bundles);
    expect(result.status).toBe(1);
    expect(result.output).toContain('33/34 mutants, stopped');
    expect(existsSync(join(result.directory, 'reports/mutation/mutation.json'))).toBe(false);
    const cached = JSON.parse(
      readFileSync(join(result.directory, 'reports/stryker-incremental.json'), 'utf8')
    ) as Report;
    expect(cached.filesRead).toBeUndefined();
    expect(Object.values(cached.files).flatMap(file => file.mutants)).toHaveLength(33);
    expect(readFileSync(join(result.directory, 'output'), 'utf8')).toBe(
      'valid=true\nstopped=true\n'
    );
  });

  it('checks inventory identities rather than only its total count', () => {
    const inventory = structuredClone(inventoryFixture);
    inventory.mutants[0] = 'a different mutant';
    const bundles = allKilled();
    const digest = createHash('sha256').update(JSON.stringify(inventory)).digest('hex');
    for (const bundle of bundles) bundle.inventory = digest;
    const result = mergeFixture(bundles, inventory);
    expect(result.status).toBe(1);
    expect(result.output).toContain('Unexpected mutant');
  });
});

describe('the mutant inventory', () => {
  it('lists the mutants of every source file without running a test', { timeout: 60_000 }, () => {
    const directory = realpathSync(mkdtempSync(join(tmpdir(), 'fluent-measures-inventory-')));
    mergeDirectories.push(directory);
    for (const path of ['src', '.github/scripts', 'stryker.config.json', 'vitest.config.ts'])
      cpSync(path, join(directory, path), { recursive: true });
    symlinkSync(resolve('node_modules'), join(directory, 'node_modules'), 'junction');
    writeFileSync(join(directory, 'package.json'), '{"type":"module"}');
    mkdirSync(join(directory, 'tests'));
    writeFileSync(
      join(directory, 'tests/fails.test.ts'),
      "import '../src';\nit('fails', () => expect(1).toBe(2));\n"
    );
    const result = spawnSync(
      'node',
      [join(directory, '.github/scripts/mutation-shards.mjs'), 'inventory'],
      {
        cwd: directory,
        env: shardEnv({ GITHUB_RUN_ID: 'run', GITHUB_RUN_ATTEMPT: '1', GITHUB_SHA: 'head' }),
        encoding: 'utf8',
        timeout: 50_000,
      }
    );
    expect(result.status, result.stdout + result.stderr).toBe(0);
    const inventory = JSON.parse(
      readFileSync(join(directory, 'reports/mutation-inputs/inventory.json'), 'utf8')
    ) as typeof inventoryFixture;
    const sources = readdirSync('src', { recursive: true, encoding: 'utf8' })
      .filter(file => /(?<!\.spec|\.test)\.ts$/.test(file))
      .map(file => `src/${file.split('\\').join('/')}`);
    expect(Object.keys(inventory.files).sort()).toEqual(sources.sort());
    const mutated = new Set(inventory.mutants.map(key => (JSON.parse(key) as [string])[0]));
    expect([...mutated]).toEqual(
      expect.arrayContaining(['src/expression.ts', 'src/parseMeasurement.ts', 'src/tokenize.ts'])
    );
  });
});

describe('mutation shard selection', () => {
  it.each([
    ['1', 'src/tokenize.ts:1-1', 2],
    ['2', 'src/tokenize.ts:2-2', 2],
    ['3', 'src/tokenize.ts:3-5', 2],
    ['4', 'src/parseMeasurement.ts:1-341', 3],
    [
      '5',
      'src/**/!(*.spec|*.test).ts,!src/tokenize.ts,!src/parseMeasurement.ts,!src/expression.ts,!src/units.ts,!src/words.ts,src/expression.ts:4-6',
      6,
    ],
    ['6', 'src/units.ts', 2],
    ['7', 'src/expression.ts:1-1', 2],
    ['8', 'src/expression.ts:3-3', 2],
    ['9', 'src/words.ts', 2],
    ['10', 'src/parseMeasurement.ts:342-342', 2],
    ['11', 'src/parseMeasurement.ts:343-346', 7],
    ['12', 'src/expression.ts:2-2', 2],
  ])('selects shard %s and trims its restored cache', (name, patterns, count) => {
    const merged = mergeFixture(allKilled());
    const directory = merged.directory;
    const cached = readFileSync(join(directory, 'reports/stryker-incremental.json'));
    writeFileSync(join(directory, 'reports/mutation-inputs/incremental.json'), cached);
    const output = join(directory, 'prepare-output');
    const prepared = spawnSync('node', [shardScript, 'prepare', name], {
      cwd: directory,
      env: shardEnv({
        GITHUB_RUN_ID: 'fixture',
        GITHUB_RUN_ATTEMPT: '1',
        GITHUB_SHA: 'head',
        GITHUB_OUTPUT: output,
      }),
      encoding: 'utf8',
    });
    expect(prepared.status).toBe(0);
    expect(readFileSync(output, 'utf8')).toBe(`mutate=${patterns}\n`);
    const report = JSON.parse(
      readFileSync(join(directory, 'reports/stryker-incremental.json'), 'utf8')
    ) as Report;
    expect(Object.values(report.files).flatMap(file => file.mutants)).toHaveLength(count);
    expect(report.testFiles).toEqual((JSON.parse(cached.toString()) as Report).testFiles);
  });

  it('discards a leftover cache when the shared input has none', () => {
    const merged = mergeFixture(allKilled());
    const prepared = spawnSync('node', [shardScript, 'prepare', '5'], {
      cwd: merged.directory,
      env: shardEnv({
        GITHUB_RUN_ID: 'fixture',
        GITHUB_RUN_ATTEMPT: '1',
        GITHUB_SHA: 'head',
        GITHUB_OUTPUT: join(merged.directory, 'prepare-output'),
      }),
      encoding: 'utf8',
    });
    expect(prepared.status).toBe(0);
    expect(existsSync(join(merged.directory, 'reports/stryker-incremental.json'))).toBe(false);
  });
});

describe('repeated mutation attempts', () => {
  it('ignores the shared incremental input on a repeated attempt', () => {
    const merged = mergeFixture(allKilled());
    writeFileSync(
      join(merged.directory, 'reports/mutation-inputs/incremental.json'),
      readFileSync(join(merged.directory, 'reports/stryker-incremental.json'))
    );
    const prepared = spawnSync('node', [shardScript, 'prepare', '5'], {
      cwd: merged.directory,
      env: shardEnv({
        GITHUB_RUN_ID: 'fixture',
        GITHUB_RUN_ATTEMPT: '2',
        GITHUB_SHA: 'head',
        GITHUB_OUTPUT: join(merged.directory, 'prepare-output'),
      }),
      encoding: 'utf8',
    });
    expect(prepared.status).toBe(0);
    expect(existsSync(join(merged.directory, 'reports/stryker-incremental.json'))).toBe(false);
    expect(ci.match(/overwrite: true/g)).toHaveLength(3);
  });
});
