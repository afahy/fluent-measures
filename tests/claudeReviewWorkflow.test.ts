import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseWorkflow } from './workflowSteps';

const workflow = readFileSync('.github/workflows/claude-review.yml', 'utf8');

function rules(flag: string): string[] {
  const list = new RegExp(`^ +--${flag} "([^"]*)"$`, 'm').exec(workflow);
  return list ? list[1].split(',') : [];
}

describe('Claude review workflow', () => {
  it('only reviews non-draft PRs targeting main when opened or marked ready', () => {
    const { on, jobs } = parseWorkflow(workflow);
    expect(on).toEqual({
      pull_request: { branches: ['main'], types: ['opened', 'ready_for_review'] },
    });
    expect(jobs?.review).toMatchObject({ if: '${{ !github.event.pull_request.draft }}' });
  });

  it('lets Claude post inline comments and nothing else without asking', () => {
    expect(rules('allowedTools')).toEqual(['mcp__github_inline_comment__create_inline_comment']);
  });

  it("denies the shell, Grep, Glob, and reads of .git, /proc and the runner's temporary folder", () => {
    expect(rules('disallowedTools')).toEqual(
      expect.arrayContaining([
        'Bash',
        'Grep',
        'Glob',
        'Read(./.git/**)',
        'Read(//proc/**)',
        'Read(/${{ runner.temp }}/**)',
      ])
    );
  });

  it('denies each call that needs an approval, such as a read outside the workspace', () => {
    expect(workflow).toMatch(/^ +--permission-mode dontAsk$/m);
  });

  it("ignores the repository's Claude settings, which could allow more", () => {
    expect(workflow).toMatch(/^ +--setting-sources user$/m);
  });

  it('checks out the base commit without a stored token', () => {
    expect(workflow).toContain('ref: ${{ github.event.pull_request.base.sha }}');
    expect(workflow).toContain('persist-credentials: false');
  });

  it('pins each action to a commit', () => {
    expect.assertions(3);
    const actions = [...workflow.matchAll(/^ +- uses: (\S+)/gm)].map(([, action]) => action);
    expect(actions).toContain(
      'anthropics/claude-code-action@6fed3ca145920b639991cb756090506e1bcaf515'
    );
    for (const action of actions) expect(action).toMatch(/@[0-9a-f]{40}$/);
  });
});
