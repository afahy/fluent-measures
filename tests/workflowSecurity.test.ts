import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const WORKFLOW_DIR = '.github/workflows';
const SETUP_ACTION = '.github/actions/setup/action.yml';
const DEPENDABOT = '.github/dependabot.yml';

const EXTRA_TOP_LEVEL: Record<string, string[]> = {
  'release-candidate.yml': ['actions: read'],
  'release-docs.yml': ['actions: write'],
};

function workflowFiles(): string[] {
  return readdirSync(WORKFLOW_DIR)
    .filter(name => /\.ya?ml$/.test(name))
    .map(name => `${WORKFLOW_DIR}/${name}`);
}

function topLevelPermissions(text: string): string[] | undefined {
  const match = /^permissions:\n((?: {2}\S.*\n)+)/m.exec(text);
  if (!match) return undefined;
  return match[1]
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
}

function missingDefaultPermissions(file: string, text: string): string[] {
  const name = file.slice(Math.max(file.lastIndexOf('/') + 1, 0));
  const expected = ['contents: read', ...(EXTRA_TOP_LEVEL[name] ?? [])];
  const actual = topLevelPermissions(text);
  if (actual === undefined) return [`${file}: missing top-level permissions`];
  if (actual.join('\n') === expected.join('\n')) return [];
  return [`${file}: expected ${expected.join(', ')}; got ${actual.join(', ')}`];
}

function pullRequestTargetTriggers(text: string): string[] {
  return [...text.matchAll(/^\s*pull_request_target\s*:/gm)].map(([match]) => match.trim());
}

function unlockedPnpmInstalls(text: string): string[] {
  return [...text.matchAll(/^\s*.*\bpnpm\s+install\b.*$/gm)]
    .map(([line]) => line.trim())
    .filter(line => !line.includes('--frozen-lockfile'));
}

function dependabotProblems(text: string): string[] {
  const problems: string[] = [];
  if (!/^version:\s*2\s*$/m.test(text)) problems.push('missing version: 2');

  const npm = /package-ecosystem:\s*npm\b[\s\S]*?(?=\n {2}- package-ecosystem:|\n*$)/.exec(
    text
  )?.[0];
  if (!npm) problems.push('missing npm ecosystem');
  else if (!/open-pull-requests-limit:\s*0\b/.test(npm)) {
    problems.push('npm open-pull-requests-limit is not 0');
  }

  const actions =
    /package-ecosystem:\s*github-actions\b[\s\S]*?(?=\n {2}- package-ecosystem:|\n*$)/.exec(
      text
    )?.[0];
  if (!actions) {
    problems.push('missing github-actions ecosystem');
    return problems;
  }
  if (!/cooldown:\n {6}default-days:\s*7\b/.test(actions)) {
    problems.push('github-actions cooldown default-days is not 7');
  }
  if (!/dependency-name:\s*anthropics\/claude-code-action\b/.test(actions)) {
    problems.push('github-actions ignore is missing anthropics/claude-code-action');
  }
  return problems;
}

describe('workflow security and Dependabot invariants', () => {
  it('keeps each workflow on contents: read, with no pull_request_target', () => {
    expect(workflowFiles()).toContain('.github/workflows/ci.yml');
    expect(
      workflowFiles().flatMap(file => missingDefaultPermissions(file, readFileSync(file, 'utf8')))
    ).toEqual([]);
    expect(
      workflowFiles().flatMap(file =>
        pullRequestTargetTriggers(readFileSync(file, 'utf8')).map(trigger => `${file}: ${trigger}`)
      )
    ).toEqual([]);
  });

  it('installs with --frozen-lockfile in setup and every workflow install', () => {
    const files = [SETUP_ACTION, ...workflowFiles()];
    expect(readFileSync(SETUP_ACTION, 'utf8')).toContain('pnpm install --frozen-lockfile');
    expect(
      files.flatMap(file =>
        unlockedPnpmInstalls(readFileSync(file, 'utf8')).map(line => `${file}: ${line}`)
      )
    ).toEqual([]);
  });

  it('keeps Dependabot npm closed and actions on a 7-day wait with the Claude ignore', () => {
    expect(dependabotProblems(readFileSync(DEPENDABOT, 'utf8'))).toEqual([]);
  });

  it('reports a missing permissions block, a write default and pull_request_target', () => {
    expect(missingDefaultPermissions('ci.yml', 'on:\n  push:\n')).toEqual([
      'ci.yml: missing top-level permissions',
    ]);
    expect(
      missingDefaultPermissions(
        '.github/workflows/ci.yml',
        'permissions:\n  contents: write\n\njobs:\n'
      )
    ).toEqual(['.github/workflows/ci.yml: expected contents: read; got contents: write']);
    expect(
      missingDefaultPermissions(
        '.github/workflows/release-candidate.yml',
        'permissions:\n  contents: read\n\njobs:\n'
      )
    ).toEqual([
      '.github/workflows/release-candidate.yml: expected contents: read, actions: read; got contents: read',
    ]);
    expect(pullRequestTargetTriggers('on:\n  pull_request_target:\n    types: [opened]\n')).toEqual(
      ['pull_request_target:']
    );
  });

  it('reports a pnpm install without --frozen-lockfile', () => {
    expect(
      unlockedPnpmInstalls('run: pnpm install\nrun: pnpm install --frozen-lockfile\n')
    ).toEqual(['run: pnpm install']);
  });

  it('reports the pre-#315 Dependabot config without a cooldown', () => {
    const past = [
      'version: 2',
      'updates:',
      '  - package-ecosystem: npm',
      '    directory: /',
      '    schedule:',
      '      interval: weekly',
      '    open-pull-requests-limit: 0',
      '  - package-ecosystem: github-actions',
      '    directories:',
      '      - /',
      '    schedule:',
      '      interval: monthly',
      '    ignore:',
      '      - dependency-name: anthropics/claude-code-action',
    ].join('\n');
    expect(dependabotProblems(past)).toEqual(['github-actions cooldown default-days is not 7']);
  });
});
