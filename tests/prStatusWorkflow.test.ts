import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const workflow = readFileSync('.github/workflows/pr-status.yml', 'utf8');

function types(event: string): string[] {
  const list = new RegExp(`^ {2}${event}:\\n {4}types: \\[([^\\]]*)\\]`, 'm').exec(workflow);
  return list ? list[1].split(',').map(type => type.trim()) : [];
}

describe('pr-status workflow', () => {
  it('runs when a comment or a review comment is deleted', () => {
    expect(types('issue_comment')).toEqual(['created', 'edited', 'deleted']);
    expect(types('pull_request_review_comment')).toEqual(['created', 'deleted']);
  });

  it('groups a workflow run that lists no PRs by its head repository and branch', () => {
    const group = /^ {2}group: (.*)$/m.exec(workflow)?.[1];
    expect(group).toBe(
      "pr-status-${{ github.event.pull_request.number || github.event.issue.number || github.event.workflow_run.pull_requests[0].number || (github.event.workflow_run && format('{0}:{1}', github.event.workflow_run.head_repository.full_name, github.event.workflow_run.head_branch)) || github.event_name }}"
    );
  });

  it('runs on no status event', () => {
    const triggers = /^on:\n((?: {2}.*\n|\n)*)/m.exec(workflow)?.[1] ?? '';
    expect(triggers).toMatch(/^ {2}pull_request:$/m);
    expect(triggers).not.toMatch(/^ {2}status:/m);
    expect(workflow).not.toContain("github.event_name != 'status'");
  });

  it('keeps the triggers for pushes, reviews, comments and CI runs', () => {
    expect(types('pull_request')).toEqual([
      'opened',
      'synchronize',
      'reopened',
      'ready_for_review',
      'converted_to_draft',
    ]);
    expect(types('pull_request_review')).toEqual(['submitted', 'dismissed']);
    expect(workflow).toMatch(
      /^ {2}workflow_run:\n {4}workflows: \[CI, Commitlint, Regression test, Evidence, Benchmark\]\n {4}types: \[in_progress, completed\]$/m
    );
  });
});
