import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  botFollowUps,
  ciSummary,
  classify,
  createClient,
  mostUrgent,
  unansweredBotThreads,
  type CheckRun,
  type IssueComment,
  type Review,
  type ReviewComment,
  type Snapshot,
} from '../.github/scripts/pr-state.mjs';

function fixture(name: string): Snapshot {
  return JSON.parse(readFileSync(`tests/fixtures/pr-status/${name}.json`, 'utf8')) as Snapshot;
}

const at = (time: string): number => Date.parse(time);
const pr43 = 'https://github.com/afahy/fluent-measures/pull/43';
const pr66 = 'https://github.com/afahy/fluent-measures/pull/66';
const pr67 = 'https://github.com/afahy/fluent-measures/pull/67';
const human = { login: 'afahy', type: 'User' };
const claude = { login: 'claude[bot]', type: 'Bot' };

const summary140: IssueComment = {
  id: 6244751877,
  user: { login: 'github-actions[bot]', type: 'Bot' },
  body: 'Review of PR 140 against the six checks. Items 1 and 6 have findings. Items 2 to 5 pass.',
  created_at: '2026-10-18T02:31:36Z',
  updated_at: '2026-10-18T02:31:36Z',
  html_url: 'https://github.com/afahy/fluent-measures/pull/140#issuecomment-6244751877',
};
const answer140: IssueComment = {
  id: 6244789733,
  user: { login: 'afahy', type: 'User' },
  body: 'Agent: Reply to the Claude review summary (https://github.com/afahy/fluent-measures/pull/140#issuecomment-6244751877).',
  created_at: '2026-10-18T02:36:17Z',
  updated_at: '2026-10-18T02:36:17Z',
  html_url: 'https://github.com/afahy/fluent-measures/pull/140#issuecomment-6244789733',
};
const summary141: IssueComment = {
  id: 6244919783,
  user: { login: 'github-actions[bot]', type: 'Bot' },
  body: 'Review of PR #141, based on the full diff and the PR body. It is a partial review: one check was not completed.',
  created_at: '2026-10-18T02:53:18Z',
  updated_at: '2026-10-18T02:53:18Z',
  html_url: 'https://github.com/afahy/fluent-measures/pull/141#issuecomment-6244919783',
};

function postedAt(comment: IssueComment, time: string): IssueComment {
  return { ...comment, created_at: time, updated_at: time };
}

function thread(
  pr: string,
  id: number,
  user: ReviewComment['user'],
  time: string,
  inReplyTo: number | null = null
): ReviewComment {
  return {
    id,
    user,
    in_reply_to_id: inReplyTo,
    created_at: time,
    html_url: `${pr}#discussion_r${id}`,
  };
}

describe('ciSummary', () => {
  const run = (id: number, name: string, status: string, conclusion: string | null): CheckRun => ({
    id,
    name,
    status,
    conclusion,
    started_at: '2026-10-07T10:00:00Z',
    app: { slug: 'github-actions' },
  });

  it('uses the latest run of a re-run check', () => {
    const summary = ciSummary(
      [run(2, 'test (22)', 'completed', 'success'), run(1, 'test (22)', 'completed', 'failure')],
      []
    );
    expect(summary).toEqual({ passed: ['test (22)'], pending: [], failed: [] });
  });

  it('counts failing conclusions as failed, and neutral or skipped ones as passed', () => {
    const summary = ciSummary(
      [
        run(1, 'a', 'completed', 'timed_out'),
        run(2, 'b', 'completed', 'cancelled'),
        run(3, 'c', 'completed', 'neutral'),
        run(4, 'd', 'completed', 'skipped'),
        run(5, 'e', 'in_progress', null),
        run(6, 'f', 'queued', null),
      ],
      []
    );
    expect(summary).toEqual({ passed: ['c', 'd'], pending: ['e', 'f'], failed: ['a', 'b'] });
  });

  it("uses each other status context's latest state", () => {
    const summary = ciSummary(
      [],
      [
        { context: 'deploy', state: 'pending', description: null, created_at: '2026-10-07T10:00Z' },
        { context: 'deploy', state: 'failure', description: null, created_at: '2026-10-07T10:05Z' },
      ]
    );
    expect(summary).toEqual({ passed: [], pending: [], failed: ['deploy'] });
  });
});

describe('unansweredBotThreads and botFollowUps', () => {
  it("lists the bot threads that a person hasn't replied to", () => {
    const threads = unansweredBotThreads(fixture('pr-43-at-1810').reviewComments);
    expect(threads.map(t => t.id)).toEqual([4187121862]);
  });

  it('lists a bot reply that came after the last reply from a person', () => {
    const comments = fixture('pr-66').reviewComments;
    comments.push(
      thread(pr66, 1, claude, '2026-10-07T15:02:00Z'),
      thread(pr66, 2, human, '2026-10-07T15:03:00Z', 1),
      thread(pr66, 3, claude, '2026-10-07T15:04:00Z', 1)
    );
    expect(unansweredBotThreads(comments)).toEqual([]);
    expect(botFollowUps(comments).map(c => c.id)).toEqual([3]);
  });
});

describe('classify', () => {
  it.each(['2026-10-07T15:20:00Z', '2026-10-07T15:31:00Z', '2026-10-07T17:01:00Z'])(
    'is ready with passing CI and no Codex review of the head at %s',
    time => {
      const status = classify(fixture('pr-66'), at(time));
      expect(status.state).toBe('ready');
      expect(status.reasons).toEqual([]);
      expect(status.waits).toEqual([]);
    }
  );

  it('needs the agent when bot threads have no reply (#43 at 18:10)', () => {
    const status = classify(fixture('pr-43-at-1810'), at('2026-10-05T18:10:00Z'));
    expect(status.state).toBe('needs-agent');
    expect(status.pushedAt).toBe('2026-10-05T17:51:02Z');
    expect(status.ci).toEqual(expect.objectContaining({ pending: [], failed: [] }));
    expect(status.ci.passed).toHaveLength(12);
    expect(status.reasons).toEqual([
      'chatgpt-codex-connector[bot] left a thread with no reply: https://github.com/afahy/fluent-measures/pull/43#discussion_r4187121862',
    ]);
  });

  it('reports a merged PR as merged, with any bot reply to read', () => {
    const snapshot = fixture('pr-43');
    snapshot.reviewComments.push(
      thread(pr43, 1, claude, '2026-10-05T18:10:00Z'),
      thread(pr43, 2, human, '2026-10-05T18:20:00Z', 1),
      thread(pr43, 3, claude, '2026-10-05T20:10:00Z', 1)
    );
    const status = classify(snapshot, at('2026-10-07T12:00:00Z'));
    expect(status.state).toBe('merged');
    expect(status.reasons).toEqual([]);
    expect(status.notes).toEqual([`claude[bot] replied after your reply: ${pr43}#discussion_r3`]);
  });

  it('is ready while a manually requested Codex review runs', () => {
    const snapshot = fixture('pr-66');
    const summary = snapshot.issueComments.find(c => c.user?.login.startsWith('chatgpt-codex'));
    expect(summary?.body).toContain('| `91a5d29` |');
    summary!.body = summary!
      .body!.replace(/✅ \*\*Completed\*\*/, '🔄 **Running**')
      .replace('`91a5d29`', '`c7ad2f4`');
    const status = classify(snapshot, at('2026-10-07T15:40:00Z'));
    expect(status.state).toBe('ready');
    expect(status.waits).toEqual([]);
  });

  it.each([
    ['in_progress', null],
    ['completed', 'failure'],
  ])('ignores a Claude review check with status %s and conclusion %s', (status, conclusion) => {
    const snapshot = fixture('pr-66');
    const reviewCheck = {
      id: 99,
      name: 'Claude review',
      status,
      conclusion,
      started_at: '2026-10-07T15:10:00Z',
      app: { slug: 'github-actions' },
    };
    snapshot.checkRuns.push(reviewCheck);
    const ready = classify(snapshot, at('2026-10-07T15:40:00Z'));
    expect(ready.state).toBe('ready');
    expect(ready.ci).toMatchObject({ pending: [], failed: [] });

    snapshot.checkRuns = [reviewCheck];
    snapshot.statuses = [];
    const missing = classify(snapshot, at('2026-10-07T15:40:00Z'));
    expect(missing.reasons).toEqual([
      'No CI ran on c7ad2f4 in the 30 minutes after it could start',
    ]);
  });

  it('is ready when CI passed and GitHub allows the merge', () => {
    const snapshot = fixture('pr-67');
    expect(classify(snapshot, at('2026-10-07T16:00:00Z')).state).toBe('ready');
    snapshot.pull.mergeable_state = 'blocked';
    const blocked = classify(snapshot, at('2026-10-07T16:00:00Z'));
    expect(blocked.state).toBe('waiting-human');
    expect(blocked.reasons).toEqual(['GitHub blocks the merge, usually until a required review']);
    snapshot.pull.mergeable_state = 'unknown';
    expect(classify(snapshot, at('2026-10-07T16:00:00Z')).state).toBe('waiting');
  });

  it('needs the agent for a merge conflict or failed CI, and waits for running CI', () => {
    const snapshot = fixture('pr-67');
    const mutation = snapshot.checkRuns.find(r => r.name === 'mutation')!;
    mutation.status = 'in_progress';
    mutation.conclusion = null;
    const running = classify(snapshot, at('2026-10-07T16:00:00Z'));
    expect(running.state).toBe('waiting');
    expect(running.waits).toEqual(['CI is running: mutation']);

    mutation.status = 'completed';
    mutation.conclusion = 'failure';
    const failed = classify(snapshot, at('2026-10-07T16:00:00Z'));
    expect(failed.state).toBe('needs-agent');
    expect(failed.reasons).toEqual(['CI failed: mutation']);

    mutation.conclusion = 'success';
    snapshot.pull.mergeable_state = 'dirty';
    const conflict = classify(snapshot, at('2026-10-07T16:00:00Z'));
    expect(conflict.reasons).toEqual(['The PR has a merge conflict with its base']);
  });

  it('waits 30 minutes for CI to start, then reports that none ran', () => {
    const snapshot = fixture('pr-67');
    snapshot.checkRuns = [];
    snapshot.statuses = [];
    const waiting = classify(snapshot, at('2026-10-07T15:21:33Z'));
    expect(waiting.state).toBe('waiting');
    expect(waiting.waits).toContain("CI hasn't started on 318c1b7");
    const missing = classify(snapshot, at('2026-10-07T15:21:34Z'));
    expect(missing.state).toBe('needs-agent');
    expect(missing.reasons).toContain(
      'No CI ran on 318c1b7 in the 30 minutes after it could start'
    );
  });

  it('puts a draft on hold for a person', () => {
    const snapshot = fixture('pr-66');
    snapshot.pull.draft = true;
    const status = classify(snapshot, at('2026-10-07T16:30:00Z'));
    expect(status.state).toBe('waiting-human');
    expect(status.reasons).toEqual(['The PR is a draft']);
  });

  it('keeps a draft on hold while its CI runs, and needs the agent when CI fails', () => {
    const snapshot = fixture('pr-66');
    snapshot.pull.draft = true;
    snapshot.pull.mergeable_state = 'unknown';
    const run = snapshot.checkRuns[0];
    run.status = 'in_progress';
    run.conclusion = null;
    const running = classify(snapshot, at('2026-10-07T16:30:00Z'));
    expect(running.state).toBe('waiting-human');
    expect(running.reasons).toEqual(['The PR is a draft']);

    run.status = 'completed';
    run.conclusion = 'failure';
    const failed = classify(snapshot, at('2026-10-07T16:30:00Z'));
    expect(failed.state).toBe('needs-agent');
    expect(failed.reasons).toEqual([`CI failed: ${run.name}`]);
  });

  it('needs the agent after Claude requests changes, until a person answers', () => {
    const snapshot = fixture('pr-67');
    snapshot.reviews.push({
      id: 2,
      user: claude,
      state: 'CHANGES_REQUESTED',
      body: 'Actionable comments posted: 0',
      commit_id: '318c1b7f27c418c6a53ecf1c3de26c32ea207cb0',
      submitted_at: '2026-10-07T15:56:00Z',
      html_url: 'https://github.com/afahy/fluent-measures/pull/67#pullrequestreview-2',
    });
    const status = classify(snapshot, at('2026-10-07T16:00:00Z'));
    expect(status.state).toBe('needs-agent');
    expect(status.reasons).toEqual([
      'claude[bot] requested changes: https://github.com/afahy/fluent-measures/pull/67#pullrequestreview-2. Answer in its threads or in a PR comment that links to it.',
    ]);
    snapshot.issueComments.push({
      id: 3,
      user: { login: 'afahy', type: 'User' },
      body: 'Agent: CI passed on the last push.',
      created_at: '2026-10-07T15:57:00Z',
      updated_at: '2026-10-07T15:57:00Z',
      html_url: 'https://github.com/afahy/fluent-measures/pull/67#issuecomment-3',
    });
    expect(classify(snapshot, at('2026-10-07T16:00:00Z')).state).toBe('needs-agent');
    snapshot.issueComments.push({
      id: 4,
      user: { login: 'afahy', type: 'User' },
      body: 'Agent: https://github.com/afahy/fluent-measures/pull/67#pullrequestreview-2 is not valid, because …',
      created_at: '2026-10-07T15:58:00Z',
      updated_at: '2026-10-07T15:58:00Z',
      html_url: 'https://github.com/afahy/fluent-measures/pull/67#issuecomment-4',
    });
    expect(classify(snapshot, at('2026-10-07T16:00:00Z')).state).toBe('ready');
  });

  it('takes a reply in one of its threads as an answer to a bot that requests changes', () => {
    const snapshot = fixture('pr-67');
    snapshot.reviews.push({
      id: 2,
      user: claude,
      state: 'CHANGES_REQUESTED',
      body: 'Actionable comments posted: 1',
      commit_id: '318c1b7f27c418c6a53ecf1c3de26c32ea207cb0',
      submitted_at: '2026-10-07T15:56:00Z',
      html_url: 'https://github.com/afahy/fluent-measures/pull/67#pullrequestreview-2',
    });
    snapshot.reviewComments.push({
      id: 10,
      user: claude,
      pull_request_review_id: 2,
      created_at: '2026-10-07T15:56:00Z',
      html_url: 'https://github.com/afahy/fluent-measures/pull/67#discussion_r10',
    });
    expect(classify(snapshot, at('2026-10-07T16:00:00Z')).reasons).toEqual([
      'claude[bot] left a thread with no reply: https://github.com/afahy/fluent-measures/pull/67#discussion_r10',
      'claude[bot] requested changes: https://github.com/afahy/fluent-measures/pull/67#pullrequestreview-2. Answer in its threads or in a PR comment that links to it.',
    ]);
    snapshot.reviewComments.push({
      id: 11,
      user: { login: 'afahy', type: 'User' },
      in_reply_to_id: 10,
      created_at: '2026-10-07T15:58:00Z',
      html_url: 'https://github.com/afahy/fluent-measures/pull/67#discussion_r11',
    });
    expect(classify(snapshot, at('2026-10-07T16:00:00Z')).state).toBe('ready');
  });

  it('needs the agent after a person requests changes, until that person approves', () => {
    const snapshot = fixture('pr-67');
    const review = (state: string, time: string): Review => ({
      id: 1,
      user: { login: 'afahy', type: 'User' },
      state,
      body: '',
      commit_id: '318c1b7f27c418c6a53ecf1c3de26c32ea207cb0',
      submitted_at: time,
      html_url: 'https://github.com/afahy/fluent-measures/pull/67#pullrequestreview-1',
    });
    snapshot.reviews.push(review('CHANGES_REQUESTED', '2026-10-07T15:56:00Z'));
    snapshot.reviews.push(review('COMMENTED', '2026-10-07T15:57:00Z'));
    expect(classify(snapshot, at('2026-10-07T16:00:00Z')).reasons).toEqual([
      'afahy requested changes: https://github.com/afahy/fluent-measures/pull/67#pullrequestreview-1',
    ]);
    snapshot.reviews.push(review('APPROVED', '2026-10-07T15:58:00Z'));
    expect(classify(snapshot, at('2026-10-07T16:00:00Z')).state).toBe('ready');
  });

  it('needs the agent for a Claude thread with no reply, until a person replies', () => {
    const snapshot = fixture('pr-67');
    snapshot.reviewComments.push(thread(pr67, 10, claude, '2026-10-07T15:56:00Z'));
    const status = classify(snapshot, at('2026-10-07T16:00:00Z'));
    expect(status.state).toBe('needs-agent');
    expect(status.reasons).toEqual([
      `claude[bot] left a thread with no reply: ${pr67}#discussion_r10`,
    ]);
    expect(status.waits).toEqual([]);
    snapshot.reviewComments.push(thread(pr67, 11, human, '2026-10-07T15:58:00Z', 10));
    const answered = classify(snapshot, at('2026-10-07T16:00:00Z'));
    expect(answered.state).toBe('ready');
    expect(answered.reasons).toEqual([]);
  });

  it('needs the agent for a Claude summary with no answer (#141)', () => {
    const snapshot = fixture('pr-67');
    snapshot.issueComments.push(postedAt(summary141, '2026-10-07T14:56:00Z'));
    const status = classify(snapshot, at('2026-10-07T16:00:00Z'));
    expect(status.state).toBe('needs-agent');
    expect(status.reasons).toEqual([
      'The Claude review posted a summary. Answer in a PR comment that links to it: https://github.com/afahy/fluent-measures/pull/141#issuecomment-6244919783',
    ]);
    expect(status.notes).toEqual([]);
  });

  it("needs an answer to a summary from before the push, and takes only a person's (#140)", () => {
    const snapshot = fixture('pr-66');
    snapshot.issueComments.push(postedAt(summary140, '2026-10-07T14:50:00Z'));
    const reason = [
      'The Claude review posted a summary. Answer in a PR comment that links to it: https://github.com/afahy/fluent-measures/pull/140#issuecomment-6244751877',
    ];
    const unanswered = classify(snapshot, at('2026-10-07T15:20:00Z'));
    expect(unanswered.state).toBe('needs-agent');
    expect(unanswered.reasons).toEqual(reason);
    snapshot.issueComments.push({
      ...postedAt(answer140, '2026-10-07T15:05:00Z'),
      user: { login: 'chatgpt-codex-connector[bot]', type: 'Bot' },
    });
    expect(classify(snapshot, at('2026-10-07T15:20:00Z')).reasons).toEqual(reason);
    snapshot.issueComments.push(postedAt(answer140, '2026-10-07T15:10:00Z'));
    const answered = classify(snapshot, at('2026-10-07T15:20:00Z'));
    expect(answered.state).toBe('ready');
    expect(answered.reasons).toEqual([]);
  });

  it('lists a Claude summary with no answer on a draft and on a merged PR', () => {
    const reason =
      'The Claude review posted a summary. Answer in a PR comment that links to it: https://github.com/afahy/fluent-measures/pull/140#issuecomment-6244751877';
    const draft = fixture('pr-66');
    draft.pull.draft = true;
    draft.issueComments.push(postedAt(summary140, '2026-10-07T14:50:00Z'));
    const draftStatus = classify(draft, at('2026-10-07T16:30:00Z'));
    expect(draftStatus.state).toBe('needs-agent');
    expect(draftStatus.reasons).toEqual([reason]);
    draft.issueComments.push(postedAt(answer140, '2026-10-07T15:10:00Z'));
    expect(classify(draft, at('2026-10-07T16:30:00Z')).state).toBe('waiting-human');

    const merged = fixture('pr-43');
    merged.issueComments.push(postedAt(summary140, '2026-10-05T17:30:00Z'));
    const mergedStatus = classify(merged, at('2026-10-07T12:00:00Z'));
    expect(mergedStatus.state).toBe('merged');
    expect(mergedStatus.reasons).toEqual([reason]);
    merged.issueComments.push(postedAt(answer140, '2026-10-05T18:00:00Z'));
    expect(classify(merged, at('2026-10-07T12:00:00Z')).reasons).toEqual([]);
  });
});

describe('mostUrgent', () => {
  it('orders needs-agent, ready, merged, closed, waiting-human, then waiting', () => {
    expect(mostUrgent(['waiting', 'merged', 'needs-agent'])).toBe('needs-agent');
    expect(mostUrgent(['waiting', 'waiting-human', 'ready'])).toBe('ready');
    expect(mostUrgent(['waiting', 'closed', 'merged'])).toBe('merged');
    expect(mostUrgent(['waiting', 'waiting-human'])).toBe('waiting-human');
    expect(mostUrgent(['waiting'])).toBe('waiting');
  });
});

describe('createClient', () => {
  type Answer = { status: number; body?: unknown; headers?: Record<string, string> };

  type Call = { url: string; headers: Record<string, string> };

  function fakeFetch(answers: Record<string, Answer[]>): {
    calls: Call[];
    fetch: typeof globalThis.fetch;
  } {
    const calls: Call[] = [];
    const fetch = async (url: string, init: Call): Promise<Response> => {
      calls.push({ url, headers: init.headers });
      const answer = answers[url].shift()!;
      return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), {
        status: answer.status,
        headers: answer.headers,
      });
    };
    return { calls, fetch: fetch as unknown as typeof globalThis.fetch };
  }

  it('reads every page of a list, and of a list inside an object', async () => {
    const first = 'https://api.test/items?per_page=100';
    const second = 'https://api.test/items?per_page=100&page=2';
    const runs = 'https://api.test/runs?per_page=100';
    const { fetch } = fakeFetch({
      [first]: [{ status: 200, body: [1, 2], headers: { link: `<${second}>; rel="next"` } }],
      [second]: [{ status: 200, body: [3], headers: { link: `<${first}>; rel="prev"` } }],
      [runs]: [{ status: 200, body: { total_count: 1, check_runs: ['run'] } }],
    });
    const api = createClient({ apiUrl: 'https://api.test', fetch });
    await expect(api.getAll('/items')).resolves.toEqual([1, 2, 3]);
    await expect(api.getAll('/runs', 'check_runs')).resolves.toEqual(['run']);
  });

  it("sends the last ETag and reuses the answer when GitHub says it hasn't changed", async () => {
    const url = 'https://api.test/pull';
    const { calls, fetch } = fakeFetch({
      [url]: [{ status: 200, body: { n: 1 }, headers: { etag: '"abc"' } }, { status: 304 }],
    });
    const api = createClient({ token: 'secret', apiUrl: 'https://api.test', fetch });
    await expect(api.get('/pull')).resolves.toEqual({ n: 1 });
    await expect(api.get('/pull')).resolves.toEqual({ n: 1 });
    expect(calls[0].headers.Authorization).toBe('Bearer secret');
    expect(calls[0].headers['If-None-Match']).toBeUndefined();
    expect(calls[1].headers['If-None-Match']).toBe('"abc"');
  });

  it.each([403, 429])(
    'says when the rate limit ends after a %s, and gives the reset time to retry at',
    async status => {
      const url = 'https://api.test/pull';
      const { fetch } = fakeFetch({
        [url]: [
          {
            status,
            body: { message: 'API rate limit exceeded' },
            headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1791400000' },
          },
        ],
      });
      const api = createClient({ apiUrl: 'https://api.test', fetch });
      await expect(api.get('/pull')).rejects.toMatchObject({
        message: "GitHub's rate limit is used up until 2026-10-07T19:06:40.000Z",
        retryAt: 1791400000000,
      });
    }
  );

  it.each([
    ['a server error', { status: 503 }, { retryable: true, refused: false, retryAt: null }],
    ['a 401', { status: 401 }, { retryable: false, refused: true, retryAt: null }],
    [
      'a 403 that refuses the token',
      { status: 403, body: { message: 'Resource not accessible by integration' } },
      { retryable: false, refused: true, retryAt: null },
    ],
    ['a 404', { status: 404 }, { retryable: false, refused: false, retryAt: null }],
  ])('marks %s', async (_name, answer, marks) => {
    const url = 'https://api.test/pull';
    const { fetch } = fakeFetch({ [url]: [answer] });
    const api = createClient({ apiUrl: 'https://api.test', fetch });
    await expect(api.get('/pull')).rejects.toMatchObject({ status: answer.status, ...marks });
  });

  it.each([
    [
      'a 403 that names a secondary rate limit',
      { status: 403, body: { message: 'You have exceeded a secondary rate limit.' } },
      60_000,
    ],
    ['a 429', { status: 429 }, 60_000],
    [
      'a 429 with a Retry-After in seconds',
      { status: 429, headers: { 'retry-after': '5' } },
      5_000,
    ],
  ])('waits out %s', async (_name, answer, wait) => {
    const url = 'https://api.test/pull';
    const { fetch } = fakeFetch({ [url]: [answer] });
    const api = createClient({ apiUrl: 'https://api.test', fetch });
    const before = Date.now();
    const error = (await api.get('/pull').catch((e: unknown) => e)) as { retryAt: number };
    expect(error).toMatchObject({ retryable: true, refused: false });
    expect(error.retryAt).toBeGreaterThanOrEqual(before + wait);
    expect(error.retryAt).toBeLessThanOrEqual(Date.now() + wait);
  });

  it('reads a Retry-After that gives a date', async () => {
    const url = 'https://api.test/pull';
    const date = 'Wed, 07 Oct 2026 19:06:40 GMT';
    const { fetch } = fakeFetch({ [url]: [{ status: 403, headers: { 'retry-after': date } }] });
    const api = createClient({ apiUrl: 'https://api.test', fetch });
    await expect(api.get('/pull')).rejects.toMatchObject({
      retryAt: 1791400000000,
      retryable: true,
      refused: false,
    });
  });

  it('marks a network error as one that another try can help', async () => {
    const fetch = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof globalThis.fetch;
    const api = createClient({ apiUrl: 'https://api.test', fetch });
    await expect(api.get('/pull')).rejects.toMatchObject({
      message: "GitHub didn't answer for https://api.test/pull: fetch failed",
      retryable: true,
      refused: false,
    });
  });

  it.each([200, 403, 429, 503])(
    'marks a %s whose body stops as one that another try can help',
    async status => {
      const fetch = (async () =>
        new Response(
          new ReadableStream({
            start(controller): void {
              controller.error(new TypeError('terminated'));
            },
          }),
          { status }
        )) as unknown as typeof globalThis.fetch;
      const api = createClient({ apiUrl: 'https://api.test', fetch });
      await expect(api.get('/pull')).rejects.toMatchObject({
        message: "GitHub didn't answer for https://api.test/pull: terminated",
        retryable: true,
        refused: false,
      });
    }
  );

  it.each([
    [401, { retryable: false, refused: true }],
    [404, { retryable: false, refused: false }],
  ])('reads a %s with no requests left as that error', async (status, marks) => {
    const url = 'https://api.test/pull';
    const headers = { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1791400000' };
    const { fetch } = fakeFetch({ [url]: [{ status, body: { message: 'No' }, headers }] });
    const api = createClient({ apiUrl: 'https://api.test', fetch });
    await expect(api.get('/pull')).rejects.toMatchObject({
      message: `GitHub answered ${status} for ${url}: {"message":"No"}`,
      status,
      retryAt: null,
      ...marks,
    });
  });

  it.each([
    [401, { retryable: false, refused: true }],
    [404, { retryable: false, refused: false }],
  ])('reads a %s whose body stops by its status', async (status, marks) => {
    const fetch = (async () =>
      new Response(
        new ReadableStream({
          start(controller): void {
            controller.error(new TypeError('terminated'));
          },
        }),
        { status }
      )) as unknown as typeof globalThis.fetch;
    const api = createClient({ apiUrl: 'https://api.test', fetch });
    await expect(api.get('/pull')).rejects.toMatchObject({
      message: `GitHub answered ${status} for https://api.test/pull: `,
      status,
      retryAt: null,
      ...marks,
    });
  });

  it('keeps the cause of a network error in its message', async () => {
    const cause = new Error('read ECONNRESET');
    const fetch = (async () => {
      throw new TypeError('fetch failed', { cause });
    }) as unknown as typeof globalThis.fetch;
    const api = createClient({ apiUrl: 'https://api.test', fetch });
    const error = (await api.get('/pull').catch((e: unknown) => e)) as Error;
    expect(error.message).toBe(
      "GitHub didn't answer for https://api.test/pull: fetch failed (read ECONNRESET)"
    );
    expect((error.cause as Error).cause).toBe(cause);
  });

  it("marks a 200 whose body isn't JSON as one that another try can help", async () => {
    const fetch = (async () =>
      new Response('<html>', { status: 200 })) as unknown as typeof globalThis.fetch;
    const api = createClient({ apiUrl: 'https://api.test', fetch });
    await expect(api.get('/pull')).rejects.toMatchObject({
      message: "GitHub's answer for https://api.test/pull isn't JSON: <html>",
      retryable: true,
      refused: false,
      retryAt: null,
    });
  });

  it.each(['not-a-url', 'localhost:3000', 'api.github.com:443', 'ftp://api.github.com'])(
    'rejects the API URL %s',
    apiUrl => {
      expect(() => createClient({ apiUrl })).toThrow(
        `The GitHub API URL isn't an http or https URL: ${apiUrl}`
      );
    }
  );

  it('reports any other error with its status', async () => {
    const url = 'https://api.test/pull';
    const { fetch } = fakeFetch({ [url]: [{ status: 404, body: { message: 'Not Found' } }] });
    const api = createClient({ apiUrl: 'https://api.test', fetch });
    await expect(api.get('/pull')).rejects.toMatchObject({
      message: `GitHub answered 404 for ${url}: {"message":"Not Found"}`,
      status: 404,
    });
  });
});
