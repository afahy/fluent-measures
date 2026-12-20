import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { env } from 'node:process';
import { describe, expect, it } from 'vitest';

const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
const nightly = readFileSync('.github/workflows/nightly.yml', 'utf8');

function job(name: string): string {
  const start = ci.indexOf(`\n  ${name}:\n`);
  if (start < 0) throw new Error(`No job ${name}`);
  const next = /\n {2}(?!#)\S/.exec(ci.slice(start + 1));
  return next ? ci.slice(start, start + 1 + next.index) : ci.slice(start);
}
const jobIf = (name: string): string | undefined => /^ {4}if: (.*)$/m.exec(job(name))?.[1];

const okStep = job('ci-ok');
const script = (/^ {8}run: \|\n((?: {10}.*\n?)+)/m.exec(okStep)?.[1] ?? '').replace(/^ {10}/gm, '');

const passed = { subprocess: 'passed', 'git-isolation': 'passed' };
const ciOkOnPush = (
  test: string,
  pkg: string,
  tooling = 'success',
  groups: Record<string, string> = passed
): number | null => {
  const needs = {
    changes: { result: 'success', outputs: { mutation: 'false', docs: 'false' } },
    test: { result: test, outputs: {} },
    tooling: { result: tooling, outputs: groups },
    package: { result: pkg, outputs: {} },
    'mutation-inventory': { result: 'skipped', outputs: {} },
    mutation: { result: 'skipped', outputs: {} },
    'mutation-report': { result: 'skipped', outputs: {} },
    docs: { result: 'skipped', outputs: {} },
  };
  return spawnSync('bash', ['-e', '-c', script], {
    env: { ...env, NEEDS: JSON.stringify(needs) },
  }).status;
};

describe('CI on a push to main', () => {
  it('runs on pushes to main, on pull requests to main and from nightly.yml', () => {
    expect(ci).toMatch(
      /^on:\n {2}push:\n {4}branches: \[main\]\n {2}pull_request:\n {4}branches: \[main\]\n(?: {2}#.*\n)* {2}workflow_call:\n/m
    );
  });

  it.each([
    ['mutation-inventory', 'mutation'],
    ['docs', 'docs'],
  ])('runs %s only when the changes job says so', (name, output) => {
    expect(job(name)).toMatch(/^ {4}needs: changes$/m);
    expect(jobIf(name)).toBe(`needs.changes.outputs.${output} == 'true'`);
  });

  it('skips the shards and the report with the inventory', () => {
    expect(job('mutation')).toMatch(/^ {4}needs: mutation-inventory$/m);
    expect(jobIf('mutation')).toBeUndefined();
    expect(jobIf('mutation-report')).toBe(
      "${{ !cancelled() && needs.mutation-inventory.result == 'success' }}"
    );
  });

  it.each(['test', 'tooling', 'package'])('runs %s on every event', name => {
    expect(jobIf(name)).toBeUndefined();
    expect(job(name)).not.toMatch(/^ {4}needs:/m);
  });

  it('runs full tests on Node 24, adds Node 22 in Nightly and always checks both packages', () => {
    const versions =
      "node-version: ${{ fromJSON((github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') && '[22,24]' || '[24]') }}";
    expect(job('test')).toContain(versions);
    expect(job('tooling')).toContain(versions);
    expect(job('package')).toContain('node-version: [22, 24]');
  });

  it('requires every job through ci-ok, which reads each result', () => {
    expect(jobIf('ci-ok')).toBe('always()');
    expect(okStep).toContain(
      'needs: [changes, test, tooling, package, mutation-inventory, mutation, mutation-report, docs]'
    );
    expect(okStep).toContain('NEEDS: ${{ toJSON(needs) }}');
    expect(okStep).not.toContain('RESULTS:');
  });

  it.each([
    ['test and package pass', 'success', 'success', 0],
    ['package fails', 'success', 'failure', 1],
    ['test is cancelled', 'cancelled', 'success', 1],
  ])('on a push where %s, ci-ok exits with %i', (_name, test, pkg, status) => {
    expect(ciOkOnPush(test, pkg)).toBe(status);
  });

  it.each(['failure', 'cancelled', 'skipped'])(
    'on a push where the tests that start child processes end as %s, ci-ok exits with 1',
    result => {
      expect(ciOkOnPush('success', 'success', result)).toBe(1);
    }
  );

  it.each([
    ['the Git isolation group', { subprocess: 'passed' }],
    ['the subprocess group', { 'git-isolation': 'passed' }],
    ['the subprocess group, with an empty output', { subprocess: '', 'git-isolation': 'passed' }],
    ['both groups', {}],
  ])(
    'on a push where the matrix result is success with no record of %s, ci-ok exits with 1',
    (_name, groups) => {
      expect(ciOkOnPush('success', 'success', 'success', groups)).toBe(1);
    }
  );
});

describe('the nightly workflow', () => {
  it('runs every night and by hand', () => {
    expect(nightly).toMatch(
      /^on:\n {2}schedule:\n {4}- cron: '\d+ \d+ \* \* \*'\n {2}workflow_dispatch:\n\n/m
    );
  });

  it('runs all of CI on main only, with read-only contents', () => {
    expect(nightly).toMatch(
      /^jobs:\n {2}ci:\n(?: {4}#.*\n)* {4}if: github\.ref == 'refs\/heads\/main'\n {4}uses: \.\/\.github\/workflows\/ci\.yml\n$/m
    );
    expect(nightly).toMatch(/^permissions:\n {2}contents: read\n\n/m);
  });

  it('runs the Unicode fuzz test on main only, with more runs and a new seed each night', () => {
    const fuzz = nightly.slice(nightly.indexOf('\n  fuzz:\n'));
    expect(fuzz).toMatch(/^ {4}if: github\.ref == 'refs\/heads\/main'$/m);
    expect(Number(/^ {10}FUZZ_RUNS: (\d+)$/m.exec(fuzz)?.[1])).toBeGreaterThan(2000);
    expect(fuzz).toMatch(/^ {10}FUZZ_SEED: \$\{\{ github\.run_number \}\}$/m);
    expect(fuzz).toMatch(/^ {8}run: pnpm test:unit tests\/unicodeFuzz\.test\.ts$/m);
  });
});
