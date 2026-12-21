import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { parseWorkflow, runScripts, shellCommands, workflowFiles } from './workflowSteps';

const SETUP = '.github/actions/setup/action.yml';
const EXTRA_PERMISSIONS: Record<string, string> = {
  'release-candidate.yml': 'read',
  'release-docs.yml': 'write',
};

function workflowProblems(file: string, text: string): string[] {
  const { on, permissions } = parseWorkflow(text);
  const actions = EXTRA_PERMISSIONS[basename(file)];
  const expected = actions ? { contents: 'read', actions } : { contents: 'read' };
  const problems: string[] = [];
  if (!isDeepStrictEqual(permissions, expected)) {
    problems.push(
      `${file}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(permissions)}`
    );
  }
  const events = typeof on === 'string' ? [on] : Array.isArray(on) ? on : Object.keys(on ?? {});
  if (events.includes('pull_request_target')) problems.push(file + ': pull_request_target');
  return problems;
}

function pnpmInstalls(script: string): string[][] {
  return shellCommands(script).filter(([tool, ...args]) => {
    if (tool !== 'pnpm') return false;
    for (let i = 0; i < args.length; i++) {
      if (['--dir', '-C', '--filter', '-F'].includes(args[i])) i++;
      else if (!args[i].startsWith('-')) return ['install', 'i', 'add'].includes(args[i]);
    }
    return false;
  });
}

function frozen(command: string[]): boolean {
  const end = command.indexOf('--');
  const args = end === -1 ? command : command.slice(0, end);
  return (
    !args.includes('add') &&
    args.some(arg => /^--frozen-lockfile(?:=true)?$/.test(arg)) &&
    !args.some(
      (arg, i) =>
        /^--(?:no-(?:frozen-)?lockfile|(?:frozen-)?lockfile=false)$/.test(arg) ||
        (arg === '--frozen-lockfile' && args[i + 1] === 'false')
    )
  );
}

type Update = {
  'package-ecosystem': string;
  'open-pull-requests-limit'?: number;
  cooldown?: Record<string, unknown>;
  ignore?: Record<string, unknown>[];
};

function dependabotProblems(text: string): string[] {
  const { version, updates } = parse(text) as { version: number; updates: Update[] };
  const problems: string[] = [];
  if (version !== 2) problems.push('missing version: 2');
  const npm = updates.filter(entry => entry['package-ecosystem'] === 'npm');
  const actions = updates.filter(entry => entry['package-ecosystem'] === 'github-actions');
  if (!npm.length) problems.push('missing npm ecosystem');
  if (!actions.length) problems.push('missing github-actions ecosystem');
  for (const entry of npm) {
    if (entry['open-pull-requests-limit'] !== 0)
      problems.push('npm open-pull-requests-limit is not 0');
  }
  for (const { cooldown, ignore } of actions) {
    if (
      cooldown?.['default-days'] !== 7 ||
      Object.entries(cooldown).some(
        ([key, days]) =>
          key !== 'default-days' &&
          (!/^semver-(major|minor|patch)-days$/.test(key) || typeof days !== 'number' || days < 7)
      )
    ) {
      problems.push('github-actions needs a 7-day cooldown without exceptions');
    }
    if (
      !ignore?.some(rule =>
        isDeepStrictEqual(rule, { 'dependency-name': 'anthropics/claude-code-action' })
      )
    ) {
      problems.push('github-actions must ignore all versions of anthropics/claude-code-action');
    }
  }
  return problems;
}

describe('workflow security and Dependabot invariants', () => {
  const files = workflowFiles();

  it('keeps the documented default token permissions and triggers', () => {
    const workflows = files.filter(file => file.startsWith('.github/workflows/'));
    expect(workflows).toContain('.github/workflows/ci.yml');
    expect(workflows.flatMap(file => workflowProblems(file, readFileSync(file, 'utf8')))).toEqual(
      []
    );
  });

  it('requires a frozen setup install and checks installs in every workflow and action', () => {
    const installs = files.flatMap(file =>
      runScripts(file)
        .flatMap(pnpmInstalls)
        .map(command => ({ file, command }))
    );
    expect(installs.map(({ file }) => file)).toContain(SETUP);
    expect(installs.filter(({ command }) => !frozen(command))).toEqual([]);
  });

  it('checks the repository Dependabot settings', () => {
    expect(dependabotProblems(readFileSync('.github/dependabot.yml', 'utf8'))).toEqual([]);
  });

  it('compares the entire permissions mapping regardless of order or layout', () => {
    expect(workflowProblems('ci.yml', 'on: push')).toHaveLength(1);
    expect(workflowProblems('ci.yml', 'permissions: {contents: write}')).toHaveLength(1);
    expect(
      workflowProblems('ci.yml', 'permissions:\n  contents: read\n\n  issues: write')
    ).toHaveLength(1);
    expect(workflowProblems('release-candidate.yml', 'permissions: {contents: read}')).toHaveLength(
      1
    );
    expect(
      workflowProblems(
        'release-docs.yml',
        'permissions:\r\n  actions: write\r\n  contents: read # default'
      )
    ).toEqual([]);
  });

  it.each([
    'pull_request_target',
    '[push, pull_request_target]',
    '\n  - pull_request_target',
    '\n  pull_request_target:\n    types: [opened]',
    '{"pull_request_target": {}}',
  ])('rejects the privileged event in on: %s', trigger => {
    expect(workflowProblems('ci.yml', 'permissions: {contents: read}\non: ' + trigger)).toEqual([
      'ci.yml: pull_request_target',
    ]);
  });

  it.each([
    ['# pnpm install', []],
    ['echo "pnpm install"', []],
    ['pnpm --dir docs install # --frozen-lockfile', [false]],
    ['pnpm i --frozen-lockfile=false', [false]],
    ['pnpm add -D example', [false]],
    ['pnpm install --frozen-lockfile --no-frozen-lockfile', [false]],
    ['pnpm install --frozen-lockfile && pnpm install', [true, false]],
    ['pnpm install --ignore-scripts \\\n  --frozen-lockfile=true', [true]],
  ] as const)('checks each install in %s', (script, expected) => {
    expect(pnpmInstalls(script).map(frozen)).toEqual(expected);
  });

  const npm = '  - package-ecosystem: "npm"\n    open-pull-requests-limit: 0';
  const actions = [
    '  - package-ecosystem: github-actions',
    '    cooldown:',
    '      default-days: 7',
    '    ignore:',
    '      - dependency-name: "anthropics/claude-code-action"',
  ].join('\n');
  const config = ['version: 2', 'updates:', npm, actions].join('\n');

  it('reports a missing cooldown as before #315 and weaker settings on any entry', () => {
    expect(dependabotProblems(config)).toEqual([]);
    expect(
      dependabotProblems(config.replace('    cooldown:\n      default-days: 7\n', ''))
    ).toEqual(['github-actions needs a 7-day cooldown without exceptions']);
    expect(dependabotProblems(config.replace('open-pull', '# open-pull'))).toHaveLength(1);
    expect(dependabotProblems(config.replace('ignore:', 'allow:'))).toHaveLength(1);
    expect(dependabotProblems(config + '\n        versions: ["1.0.0"]')).toHaveLength(1);
    expect(dependabotProblems(config + '\n' + npm.replace('limit: 0', 'limit: 1'))).toHaveLength(1);
    expect(
      dependabotProblems(
        config + '\n' + actions.replace('days: 7', 'days: 7\n      exclude: ["*"]')
      )
    ).toHaveLength(1);
    expect(
      dependabotProblems(
        config.replace('default-days:', 'semver-minor-days: 1\n      default-days:')
      )
    ).toHaveLength(1);
  });
});
