import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, matchesGlob } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import config from '../vitest.config';
import {
  filterOverlaps,
  findChildProcessTests,
  testGroups,
} from '../.github/scripts/test-groups.mjs';
import { withoutGitRepository } from './gitEnvironment';

const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
const job = (name: string): string => {
  const start = ci.indexOf(`\n  ${name}:\n`);
  if (start < 0) throw new Error(`No job ${name}`);
  const next = /\n {2}(?!#)\S/.exec(ci.slice(start + 1));
  return next ? ci.slice(start, start + 1 + next.index) : ci.slice(start);
};

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function scratch(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'fluent-measures-test-groups-'));
  directories.push(root);
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(join(root, file, '..'), { recursive: true });
    writeFileSync(join(root, file), content);
  }
  return root;
}

const scratchTests = {
  'tests/gitEnvironment.test.ts': "import { spawnSync } from 'node:child_process';\n",
  'tests/plain.test.ts': "import { expect } from 'vitest';\n",
  'tests/spawns.test.mjs': "import { execFile } from 'node:child_process';\n",
  'tests/nested/helperOnly.spec.ts': "import { git } from '../gitEnvironment';\n",
  'tests/nested/plain.spec.cjs': "const { expect } = require('vitest');\n",
  'tests/nested/helper.ts': "import { spawn } from 'node:child_process';\n",
  'tests/fixtures/worker.test.ts.txt': "import { spawn } from 'node:child_process';\n",
};

describe('the test groups', () => {
  const groups = testGroups();
  const include = config.test?.include ?? [];
  const all = readdirSync('tests', { recursive: true, encoding: 'utf8' })
    .map(file => `tests/${file.split('\\').join('/')}`)
    .filter(file => include.some(pattern => matchesGlob(file, pattern)))
    .sort();

  it('reads the test files that Vitest runs', () => {
    expect(include).toEqual(['tests/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}']);
    expect(all).toEqual(
      expect.arrayContaining([
        'tests/gitEnvironment.test.ts',
        'tests/mutationShards.test.mjs',
        'tests/parseMeasurement.test.ts',
      ])
    );
  });

  it('puts each test file that Vitest runs in exactly one group', () => {
    expect(Object.keys(groups)).toEqual(['unit', 'subprocess', 'git-isolation']);
    expect(Object.values(groups).flat().sort()).toEqual(all);
  });

  it('runs the Git isolation test alone, because it runs the subprocess group again', () => {
    expect(groups['git-isolation']).toEqual(['tests/gitEnvironment.test.ts']);
    expect(groups.subprocess).toEqual(findChildProcessTests());
    expect(groups.subprocess).toEqual(
      expect.arrayContaining([
        'tests/coverageConfig.test.ts',
        'tests/regressionCheck.test.ts',
        'tests/testGroups.test.ts',
        'tests/vitestScheduling.test.ts',
      ])
    );
  });

  it('keeps each file that imports child_process out of the unit group', () => {
    const starters = groups.unit.filter(file =>
      /child_process|gitEnvironment/.test(readFileSync(file, 'utf8'))
    );
    expect(starters).toEqual([]);
    expect(groups.unit).toEqual(
      expect.arrayContaining(['tests/parseMeasurement.test.ts', 'tests/tokenize.test.ts'])
    );
  });

  it('groups the files of another folder by the same rules', () => {
    const root = scratch(scratchTests);
    expect(testGroups(join(root, 'tests'))).toEqual({
      unit: ['tests/nested/plain.spec.cjs', 'tests/plain.test.ts'],
      subprocess: ['tests/nested/helperOnly.spec.ts', 'tests/spawns.test.mjs'],
      'git-isolation': ['tests/gitEnvironment.test.ts'],
    });
  });
});

describe('the file names that Vitest takes as filters', () => {
  it('finds a name whose filter also runs a file of another group', () => {
    expect(
      filterOverlaps({
        unit: ['tests/height.test.ts', 'tests/weight.test.ts'],
        subprocess: [
          'tests/height.test.tsx',
          'tests/Weight.Test.ts',
          'tests/nested/tests/height.test.ts',
          'tests/other.test.ts',
        ],
        'git-isolation': ['tests/gitEnvironment.test.ts'],
      })
    ).toEqual([
      ['unit', 'tests/height.test.ts', 'tests/height.test.tsx'],
      ['unit', 'tests/height.test.ts', 'tests/nested/tests/height.test.ts'],
      ['unit', 'tests/weight.test.ts', 'tests/Weight.Test.ts'],
      ['subprocess', 'tests/Weight.Test.ts', 'tests/weight.test.ts'],
    ]);
  });

  it('allows a name whose filter runs another file of the same group', () => {
    expect(
      filterOverlaps({
        unit: ['tests/height.test.ts', 'tests/height.test.tsx'],
        subprocess: ['tests/other.test.ts'],
      })
    ).toEqual([]);
  });

  it('finds no such name in this repository', () => {
    expect(filterOverlaps(testGroups())).toEqual([]);
  });
});

describe('the test group runner', () => {
  function run(
    args: string[],
    files: Record<string, string> = scratchTests,
    status = 0
  ): { status: number | null; stderr: string; vitest: string[] | undefined } {
    const root = scratch({
      ...files,
      'node_modules/vitest/vitest.mjs': [
        "import { writeFileSync } from 'node:fs';",
        "writeFileSync('vitest-arguments.json', JSON.stringify(process.argv.slice(2)));",
        `process.exitCode = ${status};`,
        '',
      ].join('\n'),
    });
    mkdirSync(join(root, '.github/scripts'), { recursive: true });
    copyFileSync('.github/scripts/test-groups.mjs', join(root, '.github/scripts/test-groups.mjs'));
    const result = spawnSync(process.execPath, ['.github/scripts/test-groups.mjs', ...args], {
      cwd: root,
      encoding: 'utf8',
      env: withoutGitRepository(),
      timeout: 10_000,
    });
    const recorded = join(root, 'vitest-arguments.json');
    let vitest: string[] | undefined;
    try {
      vitest = JSON.parse(readFileSync(recorded, 'utf8')) as string[];
    } catch {
      vitest = undefined;
    }
    return { status: result.status, stderr: result.stderr, vitest };
  }

  it.each([
    ['unit', ['tests/nested/plain.spec.cjs', 'tests/plain.test.ts']],
    ['subprocess', ['tests/nested/helperOnly.spec.ts', 'tests/spawns.test.mjs']],
    ['git-isolation', ['tests/gitEnvironment.test.ts']],
  ])('runs Vitest one time with the files of the %s group', (group, files) => {
    expect(run([group])).toEqual({ status: 0, stderr: '', vitest: ['run', ...files] });
  });

  it('passes options to Vitest before the files', () => {
    expect(run(['unit', '--coverage', '--reporter=dot']).vitest).toEqual([
      'run',
      '--coverage',
      '--reporter=dot',
      'tests/nested/plain.spec.cjs',
      'tests/plain.test.ts',
    ]);
  });

  it.each([1, 3])('exits with the status %i of Vitest', status => {
    expect(run(['subprocess'], scratchTests, status).status).toBe(status);
  });

  it.each([
    ['no group', []],
    ['an unknown group', ['tooling']],
    ['an inherited property name', ['constructor']],
    ['a file filter, which would run less than the group', ['unit', 'tests/plain.test.ts']],
  ])('starts no test and exits with 2 for %s', (_name, args) => {
    const result = run(args);
    expect(result.status).toBe(2);
    expect(result.vitest).toBeUndefined();
    expect(result.stderr).toContain(
      'Usage: node .github/scripts/test-groups.mjs <unit | subprocess | git-isolation> [Vitest options]'
    );
  });

  it.each(['unit', 'subprocess', 'git-isolation'])(
    'starts no test of the %s group when a file name would also run a file of another group',
    group => {
      const result = run([group], {
        ...scratchTests,
        'tests/plain.test.tsx': "import { spawn } from 'node:child_process';\n",
      });
      expect(result.status).toBe(1);
      expect(result.vitest).toBeUndefined();
      expect(result.stderr).toBe(
        'Vitest would also run tests/plain.test.tsx with the unit group, because its path ' +
          'contains tests/plain.test.ts. Rename one of the two files.\n'
      );
    }
  );

  it('fails when a group has no test file', () => {
    const result = run(['subprocess'], { 'tests/plain.test.ts': '' });
    expect(result.status).toBe(1);
    expect(result.vitest).toBeUndefined();
    expect(result.stderr).toContain('The subprocess group has no test files.');
  });
});

describe('the test groups in CI', () => {
  const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as {
    scripts: Record<string, string>;
  };

  it('runs every group through the same script', () => {
    expect(manifest.scripts['test:group']).toBe('node .github/scripts/test-groups.mjs');
    expect(job('test')).toContain('\n        run: pnpm test:group unit --coverage\n');
    expect(job('tooling')).toContain('\n        group: [subprocess, git-isolation]\n');
    expect(job('tooling')).toContain('\n        run: pnpm test:group ${{ matrix.group }}\n');
    expect([...ci.matchAll(/pnpm test:group (.*)$/gm)].map(([, group]) => group)).toEqual([
      'unit --coverage',
      '${{ matrix.group }}',
    ]);
  });

  it('records each group that passed, for ci-ok to read', () => {
    const tooling = job('tooling');
    const groups = Object.keys(testGroups()).filter(group => group !== 'unit');
    expect(groups).toEqual(['subprocess', 'git-isolation']);
    expect(tooling).toContain(`\n        group: [${groups.join(', ')}]\n`);
    expect(tooling).toContain(
      [
        '    outputs:',
        ...groups.map(group => `      ${group}: \${{ steps.passed.outputs.${group} }}`),
        '    strategy:',
        '',
      ].join('\n')
    );
    expect(tooling.slice(tooling.indexOf('pnpm test:group'))).toBe(
      [
        'pnpm test:group ${{ matrix.group }}',
        '',
        '      - name: Record that the group passed',
        '        id: passed',
        '        env:',
        '          GROUP: ${{ matrix.group }}',
        '        run: echo "$GROUP=passed" >> "$GITHUB_OUTPUT"',
        '',
      ].join('\n')
    );
    expect(job('ci-ok')).toContain(
      `for (const group of [${groups.map(group => `'${group}'`).join(', ')}]) {`
    );
  });

  it('keeps the other group running when one group fails', () => {
    expect(job('tooling')).toContain('\n      fail-fast: false\n');
    expect(job('tooling')).not.toContain('continue-on-error');
    expect(job('test')).not.toContain('continue-on-error');
  });

  it('keeps the local scripts on every test file', () => {
    expect(manifest.scripts['test:unit']).toBe('vitest run --fileParallelism --maxWorkers=50%');
    expect(manifest.scripts['test:unit:coverage']).toBe(
      'vitest run --coverage --fileParallelism --maxWorkers=50%'
    );
    expect(manifest.scripts.check).toContain('pnpm test:unit:coverage');
  });

  it('leaves the mutation tests out of check and keeps them in ci', () => {
    expect(manifest.scripts.check).not.toContain('test:mutation');
    expect(manifest.scripts.ci).toBe(
      'pnpm clean && pnpm install && pnpm check && pnpm test:mutation'
    );
  });
});
