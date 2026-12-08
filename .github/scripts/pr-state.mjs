export const CODEX = 'chatgpt-codex-connector[bot]';
export const CLAUDE = 'claude[bot]';
const REVIEW_BOTS = new Set([CODEX, CLAUDE]);
const CLAUDE_SUMMARY = 'github-actions[bot]';

export const OWN_STATUS = 'pr-status';
export const OWN_CHECK = 'Set the PR status';

const MINUTE = 60 * 1000;
export const CI_START_WAIT = 30 * MINUTE;

const FAILED_CONCLUSIONS = new Set([
  'failure',
  'timed_out',
  'cancelled',
  'action_required',
  'startup_failure',
  'stale',
]);

export const STATES = {
  'needs-agent': 10,
  ready: 0,
  merged: 40,
  closed: 41,
  'waiting-human': 30,
  waiting: 20,
};

function byBot(item) {
  return item.user?.type === 'Bot' || (item.user?.login ?? '').endsWith('[bot]');
}

function byReviewBot(item) {
  return REVIEW_BOTS.has(item.user?.login ?? '');
}

function who(item) {
  return item.user?.login ?? 'a deleted account';
}

function byTime(a, b) {
  return Date.parse(a) - Date.parse(b);
}

function latest(times) {
  return [...times].sort(byTime)[times.length - 1];
}

export function pushedAt(snapshot) {
  const head = snapshot.pull.head.sha;
  const push = snapshot.pushes.find(p => p.after === head);
  if (push) return push.timestamp;
  const starts = snapshot.checkRuns
    .map(run => run.started_at)
    .filter(Boolean)
    .sort(byTime);
  return starts[0] ?? snapshot.headCommit.committer.date;
}

export function clockStart(snapshot) {
  const ready = snapshot.events.filter(e => e.event === 'ready_for_review').map(e => e.created_at);
  return latest([pushedAt(snapshot), snapshot.pull.created_at, ...ready]);
}

export function ciSummary(checkRuns, statuses) {
  /** @type {Map<string, import('./pr-state.d.mts').CheckRun>} */
  const runs = new Map();
  for (const run of checkRuns) {
    if (run.name === OWN_CHECK || run.name === 'Claude review') continue;
    const key = `${run.app?.slug ?? ''}\u0000${run.name}`;
    const seen = runs.get(key);
    if (!seen || run.id > seen.id) runs.set(key, run);
  }
  /** @type {Map<string, import('./pr-state.d.mts').CommitStatus>} */
  const contexts = new Map();
  for (const status of statuses) {
    if (status.context === OWN_STATUS) continue;
    const seen = contexts.get(status.context);
    if (!seen || byTime(status.created_at, seen.created_at) > 0)
      contexts.set(status.context, status);
  }
  /** @type {import('./pr-state.d.mts').CiSummary} */
  const summary = { passed: [], pending: [], failed: [] };
  for (const run of runs.values()) {
    if (run.status !== 'completed') summary.pending.push(run.name);
    else if (FAILED_CONCLUSIONS.has(run.conclusion ?? '')) summary.failed.push(run.name);
    else summary.passed.push(run.name);
  }
  for (const status of contexts.values()) {
    if (status.state === 'pending') summary.pending.push(status.context);
    else if (status.state === 'success') summary.passed.push(status.context);
    else summary.failed.push(status.context);
  }
  for (const list of Object.values(summary)) list.sort();
  return summary;
}

const BOT_COMMAND = /^\s*(?:agent:\s*)?@codex\s+\S+[\s.]*$/i;

function repliedThreads(comments) {
  return new Set(comments.filter(c => !byBot(c) && c.in_reply_to_id).map(c => c.in_reply_to_id));
}

export function unansweredBotThreads(comments) {
  const answered = repliedThreads(comments);
  return comments
    .filter(c => !c.in_reply_to_id && byReviewBot(c) && !answered.has(c.id))
    .sort((a, b) => byTime(a.created_at, b.created_at));
}

export function botFollowUps(comments) {
  /** @type {Map<number, import('./pr-state.d.mts').ReviewComment[]>} */
  const threads = new Map();
  for (const comment of comments) {
    if (!comment.in_reply_to_id) continue;
    const thread = threads.get(comment.in_reply_to_id) ?? [];
    thread.push(comment);
    threads.set(comment.in_reply_to_id, thread);
  }
  /** @type {import('./pr-state.d.mts').ReviewComment[]} */
  const followUps = [];
  for (const thread of threads.values()) {
    thread.sort((a, b) => byTime(a.created_at, b.created_at));
    const last = thread[thread.length - 1];
    if (byReviewBot(last) && thread.some(c => !byBot(c))) followUps.push(last);
  }
  return followUps.sort((a, b) => byTime(a.created_at, b.created_at));
}

function answers(snapshot) {
  return [
    ...snapshot.issueComments
      .filter(c => !byBot(c) && !BOT_COMMAND.test(c.body ?? ''))
      .map(c => ({ time: c.updated_at ?? c.created_at, body: c.body ?? '' })),
    ...snapshot.reviews
      .filter(r => !byBot(r) && r.submitted_at)
      .map(r => ({ time: r.submitted_at ?? '', body: r.body ?? '' })),
  ];
}

function answered(said, time, anchor) {
  const link = new RegExp(`${anchor}(?!\\d)`);
  return said.some(a => byTime(a.time, time) > 0 && link.test(a.body));
}

export function botChangeRequests(snapshot) {
  const pushed = pushedAt(snapshot);
  const replied = repliedThreads(snapshot.reviewComments);
  const said = answers(snapshot);
  return snapshot.reviews.filter(r => {
    if (!byReviewBot(r) || !r.submitted_at || byTime(r.submitted_at, pushed) < 0) return false;
    if (r.state !== 'CHANGES_REQUESTED') return false;
    if (snapshot.reviewComments.some(c => c.pull_request_review_id === r.id && replied.has(c.id))) {
      return false;
    }
    return !answered(said, r.submitted_at, `#pullrequestreview-${r.id}`);
  });
}

export function unansweredClaudeSummaries(snapshot) {
  const said = answers(snapshot);
  return snapshot.issueComments
    .filter(
      c =>
        c.user?.login === CLAUDE_SUMMARY && !answered(said, c.created_at, `#issuecomment-${c.id}`)
    )
    .sort((a, b) => byTime(a.created_at, b.created_at));
}

export function botOutputSincePush(snapshot) {
  const pushed = pushedAt(snapshot);
  /** @type {string[]} */
  const notes = [];
  for (const comment of snapshot.issueComments) {
    if (!byReviewBot(comment) || byTime(comment.created_at, pushed) < 0) continue;
    if (/codex-pull-request-review-summary/i.test(comment.body ?? '')) continue;
    notes.push(`${who(comment)} commented: ${comment.html_url}`);
  }
  return notes;
}

function changesRequested(reviews) {
  /** @type {Map<string, import('./pr-state.d.mts').Review>} */
  const latestByUser = new Map();
  for (const review of reviews) {
    if (byBot(review) || !review.submitted_at) continue;
    if (!['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)) continue;
    const login = who(review);
    const seen = latestByUser.get(login);
    if (!seen || byTime(review.submitted_at, seen.submitted_at ?? '') > 0) {
      latestByUser.set(login, review);
    }
  }
  return [...latestByUser.values()].filter(r => r.state === 'CHANGES_REQUESTED');
}

export function classify(snapshot, now = Date.now()) {
  const { pull } = snapshot;
  const head = pull.head.sha;
  const pushed = pushedAt(snapshot);
  const start = clockStart(snapshot);
  const ci = ciSummary(snapshot.checkRuns, snapshot.statuses);
  /** @type {string[]} */
  const reasons = [];
  /** @type {string[]} */
  const notes = [];
  /** @type {string[]} */
  const waits = [];
  const result = (/** @type {import('./pr-state.d.mts').PrState} */ state) => ({
    pr: pull.number,
    title: pull.title,
    url: pull.html_url,
    state,
    head,
    pushedAt: pushed,
    mergeableState: pull.mergeable_state ?? null,
    reasons,
    notes,
    waits,
    ci,
  });

  for (const thread of unansweredBotThreads(snapshot.reviewComments)) {
    reasons.push(`${who(thread)} left a thread with no reply: ${thread.html_url}`);
  }
  for (const summary of unansweredClaudeSummaries(snapshot)) {
    reasons.push(
      `The Claude review posted a summary. Answer in a PR comment that links to it: ${summary.html_url}`
    );
  }
  for (const reply of botFollowUps(snapshot.reviewComments)) {
    notes.push(`${who(reply)} replied after your reply: ${reply.html_url}`);
  }
  notes.push(...botOutputSincePush(snapshot));
  if (pull.merged || pull.merged_at) return result('merged');
  if (pull.state === 'closed') return result('closed');

  if (ci.failed.length > 0) reasons.push(`CI failed: ${ci.failed.join(', ')}`);
  if (ci.passed.length + ci.pending.length + ci.failed.length === 0) {
    if (now - Date.parse(start) >= CI_START_WAIT) {
      reasons.push(`No CI ran on ${head.slice(0, 7)} in the 30 minutes after it could start`);
    } else {
      waits.push(`CI hasn't started on ${head.slice(0, 7)}`);
    }
  }
  for (const review of botChangeRequests(snapshot)) {
    reasons.push(
      `${who(review)} requested changes: ${review.html_url}. Answer in its threads or in a PR comment that links to it.`
    );
  }
  for (const review of changesRequested(snapshot.reviews)) {
    reasons.push(`${who(review)} requested changes: ${review.html_url}`);
  }
  if (pull.mergeable_state === 'dirty') reasons.push('The PR has a merge conflict with its base');
  if (ci.pending.length > 0) waits.push(`CI is running: ${ci.pending.join(', ')}`);
  if (!pull.mergeable_state || pull.mergeable_state === 'unknown') {
    waits.push('GitHub is still working out whether the PR can merge');
  }
  if (reasons.length > 0) return result('needs-agent');
  if (pull.draft) {
    reasons.push('The PR is a draft');
    return result('waiting-human');
  }
  if (waits.length > 0) return result('waiting');

  if (pull.mergeable_state === 'blocked') {
    reasons.push('GitHub blocks the merge, usually until a required review');
    return result('waiting-human');
  }
  return result('ready');
}

export function mostUrgent(states) {
  const order = /** @type {import('./pr-state.d.mts').PrState[]} */ (Object.keys(STATES));
  return order.find(state => states.includes(state)) ?? 'waiting';
}

export function digest(status) {
  const { state, head, reasons, notes } = status;
  return JSON.stringify({ state, head, reasons, notes });
}

function passingError(message, cause) {
  return Object.assign(new Error(message, { cause }), {
    retryAt: null,
    retryable: true,
    refused: false,
  });
}

export function createClient({
  token,
  apiUrl = 'https://api.github.com',
  fetch: get = fetch,
} = {}) {
  if (!/^https?:$/.test(URL.canParse(apiUrl) ? new URL(apiUrl).protocol : '')) {
    throw new Error(`The GitHub API URL isn't an http or https URL: ${apiUrl}`);
  }
  /** @type {Map<string, { etag: string, data: unknown, next: string | null }>} */
  const cache = new Map();

  async function page(url) {
    /** @type {Record<string, string>} */
    const headers = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'fluent-measures-pr-status',
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    const cached = cache.get(url);
    if (cached) headers['If-None-Match'] = cached.etag;
    async function answer(step) {
      try {
        return await step();
      } catch (error) {
        const { message, cause } = /** @type {Error & { cause?: Error & { code?: string } }} */ (
          error
        );
        const reason = cause?.message || cause?.code;
        const text = `GitHub didn't answer for ${url}: ${message}${reason ? ` (${reason})` : ''}`;
        throw passingError(text, error);
      }
    }
    const response = await answer(() => get(url, { headers }));
    if (response.status === 304 && cached) return cached;
    if (!response.ok) {
      const { status } = response;
      const read =
        [403, 429].includes(status) || status >= 500
          ? answer(() => response.text())
          : response.text().catch(() => '');
      const text = (await read).slice(0, 200);
      const remaining = response.headers.get('x-ratelimit-remaining');
      const reset = response.headers.get('x-ratelimit-reset');
      const limited = (status === 403 || status === 429) && remaining === '0' && reset;
      const after = response.headers.get('retry-after');
      const secondary =
        !limited &&
        (status === 429 || (status === 403 && (after !== null || /rate limit/i.test(text))));
      const afterAt =
        after === null
          ? NaN
          : /^\s*\d+\s*$/.test(after)
            ? Date.now() + Number(after) * 1000
            : Date.parse(after);
      const retryAt = limited
        ? Number(reset) * 1000
        : secondary
          ? Number.isFinite(afterAt)
            ? afterAt
            : Date.now() + 60_000
          : null;
      const error = new Error(
        limited
          ? `GitHub's rate limit is used up until ${new Date(Number(reset) * 1000).toISOString()}`
          : `GitHub answered ${status} for ${url}: ${text}`
      );
      throw Object.assign(error, {
        status,
        retryAt,
        retryable: retryAt !== null || status >= 500,
        refused: retryAt === null && (status === 401 || status === 403),
      });
    }
    const next = /<([^>]+)>;\s*rel="next"/.exec(response.headers.get('link') ?? '')?.[1] ?? null;
    const body = await answer(() => response.text());
    /** @type {unknown} */
    let data;
    try {
      data = JSON.parse(body);
    } catch (error) {
      throw passingError(`GitHub's answer for ${url} isn't JSON: ${body.slice(0, 200)}`, error);
    }
    const result = { data, next };
    const etag = response.headers.get('etag');
    if (etag) cache.set(url, { etag, ...result });
    else cache.delete(url);
    return result;
  }

  return {
    async get(path) {
      return (await page(`${apiUrl}${path}`)).data;
    },
    async getAll(path, key) {
      const items = [];
      /** @type {string | null} */
      let url = `${apiUrl}${path}${path.includes('?') ? '&' : '?'}per_page=100`;
      while (url) {
        const { data, next } = await page(url);
        const list = key ? /** @type {Record<string, unknown>} */ (data)[key] : data;
        if (!Array.isArray(list)) throw new Error(`Expected a list from ${url}`);
        items.push(...list);
        url = next;
      }
      return items;
    },
  };
}

export async function collect(api, repo, number) {
  const base = `/repos/${repo}`;
  const pull = /** @type {import('./pr-state.d.mts').Pull} */ (
    await api.get(`${base}/pulls/${number}`)
  );
  const { sha, ref } = pull.head;
  const headRepo = pull.head.repo?.full_name;
  const branch = encodeURIComponent(ref);
  const [headCommit, pushes, events, checkRuns, statuses, issueComments, reviews, reviewComments] =
    await Promise.all([
      api.get(`${base}/git/commits/${sha}`),
      headRepo ? api.get(`/repos/${headRepo}/activity?ref=${branch}&per_page=100`) : [],
      api.getAll(`${base}/issues/${number}/events`),
      api.getAll(`${base}/commits/${sha}/check-runs`, 'check_runs'),
      api.getAll(`${base}/commits/${sha}/statuses`),
      api.getAll(`${base}/issues/${number}/comments`),
      api.getAll(`${base}/pulls/${number}/reviews`),
      api.getAll(`${base}/pulls/${number}/comments`),
    ]);
  return /** @type {import('./pr-state.d.mts').Snapshot} */ ({
    pull,
    headCommit,
    pushes,
    events,
    checkRuns,
    statuses,
    issueComments,
    reviews,
    reviewComments,
  });
}
