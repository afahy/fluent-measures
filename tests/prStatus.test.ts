import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { env as parentEnv, execPath } from 'node:process';
import { afterEach, describe, expect, it } from 'vitest';
import type { Snapshot } from '../.github/scripts/pr-state.mjs';

const script = resolve('.github/scripts/pr-status.mjs');
const repo = 'afahy/fluent-measures';
const servers: Server[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

function fixture(name: string): Snapshot {
  return JSON.parse(readFileSync(`tests/fixtures/pr-status/${name}.json`, 'utf8')) as Snapshot;
}

type Failure = { status: number; headers?: Record<string, string> };

async function serve(
  snapshots: Snapshot[],
  failures: (Failure | undefined)[] = []
): Promise<{ url: string; polls: () => number; hits: (end: string) => number }> {
  let polls = 0;
  let requests = 0;
  const paths: string[] = [];
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '', 'http://localhost').pathname;
    paths.push(path);
    const base = `/repos/${repo}`;
    if (path.endsWith('/pulls/43')) {
      const failure = failures[requests++];
      if (failure) {
        response.writeHead(failure.status, {
          'Content-Type': 'application/json',
          ...failure.headers,
        });
        response.end(JSON.stringify({ message: 'Failed' }));
        return;
      }
      polls++;
    }
    const s = snapshots[Math.min(polls, snapshots.length) - 1] as Snapshot | undefined;
    const sha = s?.pull.head.sha ?? '';
    const routes: Record<string, unknown> = {
      [`${base}/pulls/43`]: s?.pull,
      [`${base}/activity`]: s?.pushes,
      [`${base}/issues/43/events`]: s?.events,
      [`${base}/git/commits/${sha}`]: s?.headCommit,
      [`${base}/commits/${sha}/check-runs`]: {
        total_count: s?.checkRuns.length,
        check_runs: s?.checkRuns,
      },
      [`${base}/commits/${sha}/statuses`]: s?.statuses,
      [`${base}/issues/43/comments`]: s?.issueComments,
      [`${base}/pulls/43/reviews`]: s?.reviews,
      [`${base}/pulls/43/comments`]: s?.reviewComments,
    };
    const body = routes[path];
    response.writeHead(body === undefined ? 404 : 200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(body ?? { message: 'Not Found' }));
  });
  servers.push(server);
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    polls: () => polls,
    hits: end => paths.filter(path => path.endsWith(end)).length,
  };
}

function run(
  apiUrl: string,
  args: string[]
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const env: Record<string, string | undefined> = { ...parentEnv };
  for (const name of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy']) delete env[name];
  Object.assign(env, { GITHUB_API_URL: apiUrl, GH_TOKEN: 'test', GITHUB_REPOSITORY: repo });
  return new Promise(done => {
    execFile(execPath, [script, ...args], { env }, (error, stdout, stderr) => {
      done({ code: error ? (error.code as number) : 0, stdout, stderr });
    });
  });
}

function answered(): Snapshot {
  const snapshot = fixture('pr-43-at-1810');
  for (const id of [4187121862, 4187191635]) {
    snapshot.reviewComments.push({
      id: id + 1,
      user: { login: 'afahy', type: 'User' },
      in_reply_to_id: id,
      created_at: '2026-10-05T18:09:30Z',
      html_url: `https://github.com/${repo}/pull/43#discussion_r${id + 1}`,
    });
  }
  return snapshot;
}

describe('pr-status.mjs', () => {
  it('prints what the PR needs and exits with the needs-agent code', async () => {
    const api = await serve([fixture('pr-43-at-1810')]);
    const result = await run(api.url, ['43']);
    expect(result.code).toBe(10);
    expect(result.stdout).toContain('#43 needs-agent: fix: read the number after any unit label');
    expect(result.stdout).toContain('  Head 333a541, pushed 2026-10-05T17:51:02Z');
    expect(result.stdout).toContain('  GitHub merge state: clean');
    expect(result.stdout).toContain('  CI: 12 passed');
    expect(result.stdout).toContain(
      `    - chatgpt-codex-connector[bot] left a thread with no reply: https://github.com/${repo}/pull/43#discussion_r4187121862`
    );
  });

  it('prints JSON with --json', async () => {
    const snapshot = answered();
    snapshot.reviews = [];
    snapshot.issueComments = [];
    const api = await serve([snapshot]);
    const result = await run(api.url, ['#43', '--json']);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual([
      expect.objectContaining({
        pr: 43,
        state: 'ready',
        head: '333a541a23a7202e471f558968e08b42f8cd6468',
      }),
    ]);
  });

  it('with --wait, stays quiet while the PR waits on a person and returns when it merges', async () => {
    const blocked = answered();
    blocked.pull.mergeable_state = 'blocked';
    const merged = answered();
    Object.assign(merged.pull, {
      state: 'closed',
      merged: true,
      merged_at: '2026-10-05T18:30:00Z',
    });
    const api = await serve([blocked, blocked, merged]);
    const result = await run(api.url, ['43', '--wait', '--interval', '1']);
    expect(result.code).toBe(40);
    expect(api.polls()).toBe(3);
    expect(result.stdout.split('\n')[0]).toBe('After 0 min: #43 is now merged.');
  });

  it('with --wait, returns at once when the PR already needs the agent', async () => {
    const api = await serve([fixture('pr-43-at-1810')]);
    const result = await run(api.url, ['43', '--wait', '--interval', '1']);
    expect(result.code).toBe(10);
    expect(api.polls()).toBe(1);
  });

  it.each([
    ['a server error', { status: 503 }],
    ['a secondary rate limit', { status: 403, headers: { 'retry-after': '1' } }],
  ])('with --wait, tries its first request again after %s', async (_name, failure) => {
    const api = await serve([fixture('pr-43-at-1810')], [failure]);
    const result = await run(api.url, ['43', '--wait', '--interval', '1']);
    expect(result.code).toBe(10);
    expect(api.polls()).toBe(1);
    expect(result.stdout).toContain('#43 needs-agent');
  });

  it('with --wait, exits with 1 at once for a 404', async () => {
    const api = await serve([fixture('pr-43-at-1810')]);
    const result = await run(api.url, ['44', '--wait', '--interval', '1']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('GitHub answered 404');
    expect(api.hits('/pulls/44')).toBe(1);
  });

  it(
    'with --wait, exits with 1 after five server errors in a row',
    { timeout: 20_000 },
    async () => {
      const failure = { status: 503, headers: { 'retry-after': '1' } };
      const api = await serve([fixture('pr-43-at-1810')], Array<Failure>(10).fill(failure));
      const result = await run(api.url, ['43', '--wait', '--interval', '1']);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain('GitHub answered 503');
      expect(api.hits('/pulls/43')).toBe(5);
    }
  );

  it('with --wait, gives the last error when no poll gets through in time', async () => {
    const api = await serve([fixture('pr-43-at-1810')], Array<Failure>(10).fill({ status: 503 }));
    const result = await run(api.url, ['43', '--wait', '--interval', '1', '--timeout', '0.02']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('GitHub answered 503');
    expect(api.hits('/pulls/43')).toBeLessThan(5);
  });

  it('with --wait, exits with 1 at once for a rate limit that lasts past --timeout', async () => {
    const reset = String(Math.floor(Date.now() / 1000) + 3600);
    const failure = {
      status: 403,
      headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset },
    };
    const api = await serve([fixture('pr-43-at-1810')], [failure]);
    const result = await run(api.url, ['43', '--wait', '--interval', '1', '--timeout', '1']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("GitHub's rate limit is used up until");
    expect(api.hits('/pulls/43')).toBe(1);
  });

  it(
    'with --wait, exits with 1 after five rate limits whose reset time has passed',
    { timeout: 20_000 },
    async () => {
      const reset = String(Math.floor(Date.now() / 1000) - 60);
      const failure = {
        status: 403,
        headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset },
      };
      const api = await serve([fixture('pr-43-at-1810')], Array<Failure>(10).fill(failure));
      const result = await run(api.url, ['43', '--wait', '--interval', '1']);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain("GitHub's rate limit is used up until");
      expect(api.hits('/pulls/43')).toBe(5);
    }
  );

  it('without --wait, exits with 1 at once for a server error', async () => {
    const api = await serve([fixture('pr-43-at-1810')], [{ status: 503 }]);
    const result = await run(api.url, ['43']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('GitHub answered 503');
    expect(api.polls()).toBe(0);
  });

  it.each([401, 403])(
    'exits with 3 for a %s that refuses the token, even with --wait',
    async status => {
      const api = await serve([fixture('pr-43-at-1810')], [{ status }]);
      const result = await run(api.url, ['43', '--wait', '--interval', '1']);
      expect(result.code).toBe(3);
      expect(result.stderr).toContain(`GitHub answered ${status}`);
      expect(result.stderr).toContain('GitHub refused the token');
      expect(api.polls()).toBe(0);
    }
  );

  it('with --wait, prints the last result with its --timeout when nothing changes', async () => {
    const blocked = answered();
    blocked.pull.mergeable_state = 'blocked';
    const api = await serve([blocked]);
    const result = await run(api.url, ['43', '--wait', '--interval', '1', '--timeout', '0.03']);
    expect(result.code).toBe(30);
    expect(result.stdout.split('\n')[0]).toBe('Nothing changed in 0.03 min.');
  });

  it('with --wait, prints the last result when a later rate limit lasts past --timeout', async () => {
    const blocked = answered();
    blocked.pull.mergeable_state = 'blocked';
    const limit = { status: 429, headers: { 'retry-after': '3600' } };
    const api = await serve([blocked], [undefined, limit]);
    const result = await run(api.url, ['43', '--wait', '--interval', '1', '--timeout', '0.05']);
    expect(result.code).toBe(30);
    expect(result.stdout.split('\n')[0]).toBe(
      'Nothing changed in 0 min. The next try would come after --timeout: GitHub answered 429 for ' +
        `${api.url}/repos/${repo}/pulls/43: {"message":"Failed"}`
    );
    expect(api.hits('/pulls/43')).toBe(2);
  });

  it('with --wait, waits at least --interval after a short rate limit', async () => {
    const limit = { status: 429, headers: { 'retry-after': '1' } };
    const api = await serve([fixture('pr-43-at-1810')], Array<Failure>(10).fill(limit));
    const result = await run(api.url, ['43', '--wait', '--interval', '2', '--timeout', '0.05']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('GitHub answered 429');
    expect(api.hits('/pulls/43')).toBe(2);
  });

  it('with --wait, exits with 1 after five rate limits in a row', { timeout: 20_000 }, async () => {
    const limit = { status: 429, headers: { 'retry-after': '1' } };
    const api = await serve([fixture('pr-43-at-1810')], Array<Failure>(10).fill(limit));
    const result = await run(api.url, ['43', '--wait', '--interval', '1', '--timeout', '1']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('GitHub answered 429');
    expect(api.hits('/pulls/43')).toBe(5);
  });

  it("with --wait, exits with 1 at once for an API URL that isn't a URL", async () => {
    const result = await run('not-a-url', ['43', '--wait', '--interval', '1']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("The GitHub API URL isn't an http or https URL: not-a-url");
  });

  it('exits with 2 and the usage for a bad argument, and 1 for an API error', async () => {
    const api = await serve([fixture('pr-43-at-1810')]);
    const usage = await run(api.url, ['--wait']);
    expect(usage.code).toBe(2);
    expect(usage.stderr).toContain('Usage: pnpm pr:status <pr>...');
    const missing = await run(api.url, ['44']);
    expect(missing.code).toBe(1);
    expect(missing.stderr).toContain('GitHub answered 404');
  });
});
