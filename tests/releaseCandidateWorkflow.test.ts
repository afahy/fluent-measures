import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { testGroups } from '../.github/scripts/test-groups.mjs';
import { withoutGitRepository } from './gitEnvironment';

const workflow = readFileSync('.github/workflows/release-candidate.yml', 'utf8');
const shardNames = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
const tempDirectories: string[] = [];

afterEach(() => {
  for (const dir of tempDirectories.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function job(name: string): string {
  const start = workflow.indexOf(`\n  ${name}:\n`);
  if (start < 0) throw new Error(`No job ${name}`);
  const next = /\n {2}(?!#)\S/.exec(workflow.slice(start + 1));
  return next ? workflow.slice(start, start + 1 + next.index) : workflow.slice(start);
}

function stepScript(jobBlock: string, stepName: string): string {
  const idx = jobBlock.indexOf(`name: ${stepName}`);
  if (idx < 0) throw new Error(`No step ${stepName}`);
  return (/^ {8}run: \|\n((?: {10}.*\n)+)/m.exec(jobBlock.slice(idx))?.[1] ?? '').replace(
    /^ {10}/gm,
    ''
  );
}

const verifyScript = stepScript(job('stage'), 'Verify every parallel validation job passed');
const cleanCheckScript = stepScript(job('check'), 'Verify clean exact-SHA checkout');

function runStageGate(outputs: Record<string, string>): number | null {
  return spawnSync('bash', ['-e', '-c', verifyScript], {
    env: { ...withoutGitRepository(), ...outputs },
  }).status;
}

function runCleanCheck(fakeGitBody: string, releaseSha: string): number | null {
  const bin = mkdtempSync(join(tmpdir(), 'fluent-measures-rc-clean-'));
  tempDirectories.push(bin);
  writeFileSync(join(bin, 'git'), `#!/bin/sh\n${fakeGitBody}\n`, { mode: 0o755 });
  const baseEnv = withoutGitRepository();
  return spawnSync('bash', ['-e', '-c', cleanCheckScript], {
    env: {
      ...baseEnv,
      PATH: `${bin}${delimiter}${baseEnv.PATH ?? ''}`,
      RELEASE_SHA: releaseSha,
    },
  }).status;
}

describe('Prepare release candidate workflow', () => {
  it('triggers only on completed main CI runs with read-only permissions and never publishes', () => {
    expect(workflow).toMatch(
      /^on:\n {2}workflow_run:\n {4}workflows: \[CI\]\n {4}branches: \[main\]\n {4}types: \[completed\]\n/m
    );
    expect(workflow).toMatch(/^permissions:\n {2}contents: read\n {2}actions: read\n/m);
    expect(workflow).not.toMatch(/:\s*write\b|npm publish|changeset publish|release:publish/);
    expect(workflow).not.toContain('continue-on-error');
  });

  it('checks out exact RELEASE_SHA with persist-credentials disabled on Node 24 in every job', () => {
    expect.assertions(21);
    const names = [
      'detect',
      'check',
      'tooling',
      'mutation-inventory',
      'mutation',
      'mutation-report',
      'stage',
    ];
    const nodeJobs = names.slice(1);
    expect(
      [...workflow.slice(workflow.indexOf('\njobs:\n')).matchAll(/^ {2}([\w-]+):\n/gm)].map(
        ([, name]) => name
      )
    ).toEqual(names);

    for (const name of names) {
      const block = job(name);
      expect(block).toContain('ref: ${{ env.RELEASE_SHA }}');
      expect(block).toContain('persist-credentials: false');
    }
    for (const name of nodeJobs) {
      expect(job(name)).toContain('node-version: 24');
    }
  });

  it('keeps detect gated on successful push CI from this repository and gates all downstream jobs', () => {
    expect.assertions(13);
    const detect = job('detect');
    expect(detect).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(detect).toContain("github.event.workflow_run.event == 'push'");
    expect(detect).toContain(
      'github.event.workflow_run.head_repository.full_name == github.repository'
    );
    expect(detect).toContain('RELEASE_SHA: ${{ github.event.workflow_run.head_sha }}');
    expect(detect).toContain('fetch-depth: 2');
    expect(detect).toContain('head=$(git rev-parse HEAD)');
    expect(detect).toContain('test "$head" = "$RELEASE_SHA"');

    const downstream = [
      'check',
      'tooling',
      'mutation-inventory',
      'mutation',
      'mutation-report',
      'stage',
    ];
    for (const name of downstream) {
      expect(job(name)).toContain("if: success() && needs.detect.outputs.version != ''");
    }
  });

  it('verifies clean exact-SHA checkouts before and after every parallel validation job', () => {
    expect.assertions(11);
    expect(workflow).not.toMatch(/test -z "\$\(git status/);
    const validationJobs = [
      'check',
      'tooling',
      'mutation-inventory',
      'mutation',
      'mutation-report',
    ];
    const expectedCheck = [
      'head=$(git rev-parse HEAD)',
      'test "$head" = "$RELEASE_SHA"',
      'status=$(git status --porcelain --untracked-files=all)',
      'test -z "$status"',
    ].join('\n          ');
    for (const name of validationJobs) {
      const block = job(name);
      const matches = block.split(expectedCheck).length - 1;
      expect(matches).toBe(2);
      expect(block).toContain('name: Verify clean exact-SHA checkout');
    }
  });

  it('fails closed in clean exact-SHA check when git exits non-zero or state mismatches', () => {
    const sha = 'a'.repeat(40);
    expect(runCleanCheck(`if [ "$1" = rev-parse ]; then echo "${sha}"; fi`, sha)).toBe(0);
    expect(
      runCleanCheck(`if [ "$1" = rev-parse ]; then echo "${'b'.repeat(40)}"; fi`, sha)
    ).not.toBe(0);
    expect(
      runCleanCheck(
        `if [ "$1" = rev-parse ]; then echo "${sha}"; else echo "?? untracked"; fi`,
        sha
      )
    ).not.toBe(0);
    expect(
      runCleanCheck(`if [ "$1" = rev-parse ]; then echo "${sha}"; else exit 128; fi`, sha)
    ).not.toBe(0);
    expect(runCleanCheck(`if [ "$1" = rev-parse ]; then exit 128; fi`, sha)).not.toBe(0);
  });

  it('runs lint, unit coverage, type check and every child-process test group in parallel', () => {
    const check = job('check');
    expect(check).toContain('run: pnpm lint');
    expect(check).toContain('run: pnpm test:group unit --coverage');
    expect(check).toContain('run: pnpm test:types');

    const tooling = job('tooling');
    const groups = Object.keys(testGroups()).filter(group => group !== 'unit');
    expect(groups).toEqual(['subprocess', 'git-isolation']);
    expect(tooling).toContain('fail-fast: false');
    expect(tooling).toContain(`group: [${groups.join(', ')}]`);
    expect(tooling).toContain('run: pnpm test:group ${{ matrix.group }}');
    expect(tooling).toContain('subprocess: ${{ steps.passed.outputs.subprocess }}');
    expect(tooling).toContain('git-isolation: ${{ steps.passed.outputs.git-isolation }}');
  });

  it('runs cold sharded mutation testing bound to RELEASE_SHA with zero incremental cache reuse', () => {
    expect.assertions(14);
    expect(workflow).not.toContain('actions/cache/');
    expect(workflow).not.toContain('--incremental');

    for (const name of ['mutation-inventory', 'mutation', 'mutation-report']) {
      expect(job(name)).toContain('MUTATION_SHA: ${{ needs.detect.outputs.sha }}');
    }

    expect(job('mutation-inventory')).toContain('retention-days: 7');

    const mutation = job('mutation');
    expect(mutation).toContain('fail-fast: false');
    expect(mutation).toContain(`shard: [${shardNames.join(', ')}]`);
    expect(mutation).toContain(
      'pnpm test:mutation .github/scripts/stryker-shard.config.mjs --mutate "$MUTATE"'
    );
    expect(mutation).toContain('retention-days: 7');

    const report = job('mutation-report');
    expect(report).toContain(`for shard in ${shardNames.join(' ')}; do`);
    expect(report).toContain('run: node .github/scripts/mutation-shards.mjs merge');
    expect(report).toContain('valid: ${{ steps.aggregate.outputs.valid }}');
    expect(report).toContain('stopped: ${{ steps.aggregate.outputs.stopped }}');
  });

  it('stages, verifies and uploads release-<sha> in one clean checkout only after all validations pass', () => {
    const stage = job('stage');
    expect(stage).toContain(
      'needs: [detect, check, tooling, mutation-inventory, mutation, mutation-report]'
    );
    expect(stage).toContain('SUBPROCESS: ${{ needs.tooling.outputs.subprocess }}');
    expect(stage).toContain('GIT_ISOLATION: ${{ needs.tooling.outputs.git-isolation }}');
    expect(stage).toContain('MUTATION_VALID: ${{ needs.mutation-report.outputs.valid }}');
    expect(stage).toContain('MUTATION_STOPPED: ${{ needs.mutation-report.outputs.stopped }}');
    expect(stage).toContain('fetch-depth: 0');
    expect(stage).toContain(
      'node .github/scripts/release.mjs stage "$VERSION" "$RELEASE_SHA" "$RUNNER_TEMP/candidate"'
    );
    expect(stage).toContain('name: release-${{ env.RELEASE_SHA }}');
    expect(stage).toContain('retention-days: 14');
    expect(stage).toContain('if-no-files-found: error');
    expect(stage).toContain('overwrite: true');
    expect(stage).toContain('pnpm release:fetch $VERSION $RELEASE_SHA $GITHUB_RUN_ID $digest');
    expect(stage.indexOf('Verify every parallel validation job passed')).toBeLessThan(
      stage.indexOf('release.mjs stage')
    );
    expect(stage.indexOf('release.mjs stage')).toBeLessThan(
      stage.indexOf('name: release-${{ env.RELEASE_SHA }}')
    );
  });

  it('passes the stage gate only when every matrix and mutation output records success', () => {
    expect(
      runStageGate({
        SUBPROCESS: 'passed',
        GIT_ISOLATION: 'passed',
        MUTATION_VALID: 'true',
        MUTATION_STOPPED: 'false',
      })
    ).toBe(0);
  });

  it.each([
    [
      'missing subprocess output',
      {
        SUBPROCESS: '',
        GIT_ISOLATION: 'passed',
        MUTATION_VALID: 'true',
        MUTATION_STOPPED: 'false',
      },
    ],
    [
      'missing git-isolation output',
      {
        SUBPROCESS: 'passed',
        GIT_ISOLATION: '',
        MUTATION_VALID: 'true',
        MUTATION_STOPPED: 'false',
      },
    ],
    [
      'invalid mutation output',
      {
        SUBPROCESS: 'passed',
        GIT_ISOLATION: 'passed',
        MUTATION_VALID: 'false',
        MUTATION_STOPPED: 'false',
      },
    ],
    [
      'stopped mutation run',
      {
        SUBPROCESS: 'passed',
        GIT_ISOLATION: 'passed',
        MUTATION_VALID: 'true',
        MUTATION_STOPPED: 'true',
      },
    ],
  ])('fails closed in the stage gate for %s', (_label, outputs) => {
    expect(runStageGate(outputs)).toBe(1);
  });
});
