import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { classify, collect, createClient, OWN_STATUS } from './pr-state.mjs';

/** @type {Record<string, 'success' | 'failure' | 'pending'>} */
export const COMMIT_STATES = {
  ready: 'success',
  'needs-agent': 'failure',
  waiting: 'pending',
  'waiting-human': 'success',
};

const MAX_DESCRIPTION = 140;

const FOUR_BYTE =
  /\s*\((?:(?:\u200D|\uFE0F|\s)*[\u{10000}-\u{10FFFF}])+(?:\u200D|\uFE0F|\s)*\)|[ \t]?\u200D?[\u{10000}-\u{10FFFF}](?:\u200D|\uFE0F)*|[\uD800-\uDFFF]/gu;

export function describeStatus(status) {
  const items = status.state === 'waiting' ? status.waits : status.reasons;
  const first = items[0]
    ?.replace(/(?::| in)? https:\/\/\S+/g, '')
    .replace(FOUR_BYTE, '')
    .trim();
  const more = items.length > 1 ? ` (+${items.length - 1} more)` : '';
  const text =
    status.state === 'ready'
      ? 'ready: Maintainer review and merge'
      : `${status.state}${first ? `: ${first}` : ''}${more}`;
  return text.length > MAX_DESCRIPTION ? `${text.slice(0, MAX_DESCRIPTION - 1)}…` : text;
}

export async function prsForEvent(api, repo, name, event) {
  switch (name) {
    case 'pull_request':
    case 'pull_request_review':
    case 'pull_request_review_comment':
      return [event.pull_request.number];
    case 'issue_comment':
      return event.issue.pull_request ? [event.issue.number] : [];
    case 'workflow_run': {
      const run = event.workflow_run;
      const listed = run.pull_requests.map((/** @type {any} */ p) => p.number);
      if (listed.length > 0) return listed;
      const head = encodeURIComponent(`${run.head_repository.owner.login}:${run.head_branch}`);
      const pulls = /** @type {{ number: number }[]} */ (
        await api.getAll(`/repos/${repo}/pulls?state=open&head=${head}`)
      );
      return pulls.map(p => p.number);
    }
    case 'schedule':
    case 'workflow_dispatch': {
      const pulls = /** @type {{ number: number }[]} */ (
        await api.getAll(`/repos/${repo}/pulls?state=open`)
      );
      return pulls.map(p => p.number);
    }
    default:
      return [];
  }
}

export async function setStatus(api, post, repo, number, now = Date.now()) {
  const snapshot = await collect(api, repo, number);
  const status = classify(snapshot, now);
  const state =
    status.state === 'waiting-human' && status.waits.length > 0
      ? 'pending'
      : COMMIT_STATES[status.state];
  if (!state) return null;
  const description = describeStatus(status);
  const current = snapshot.statuses
    .filter(s => s.context === OWN_STATUS)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  if (current?.state === state && current.description === description) return null;
  await post(`/repos/${repo}/statuses/${status.head}`, {
    state,
    context: OWN_STATUS,
    description,
    target_url: status.url,
  });
  return { state, description };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const name = process.env.GITHUB_EVENT_NAME ?? '';
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8'));
  const repo = process.env.GITHUB_REPOSITORY ?? '';
  const token = process.env.GITHUB_TOKEN ?? '';
  const apiUrl = process.env.GITHUB_API_URL || 'https://api.github.com';
  const api = createClient({ token, apiUrl });
  /** @type {(path: string, body: unknown) => Promise<unknown>} */
  const post = async (path, body) => {
    const response = await fetch(`${apiUrl}${path}`, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`POST ${path} answered ${response.status}`);
    return response.json();
  };
  for (const number of await prsForEvent(api, repo, name, event)) {
    try {
      const set = await setStatus(api, post, repo, number);
      console.log(set ? `#${number}: ${set.state}, ${set.description}` : `#${number}: no change`);
    } catch (error) {
      console.error(`#${number}: ${/** @type {Error} */ (error).message}`);
      process.exitCode = 1;
    }
  }
}
