import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { classify, collect, createClient, mostUrgent, STATES } from './pr-state.mjs';
import { pollStatuses } from './pr-poll.mjs';

if ((process.env.HTTPS_PROXY || process.env.https_proxy) && !process.env.NODE_USE_ENV_PROXY) {
  const self = fileURLToPath(import.meta.url);
  const child = spawnSync(
    process.execPath,
    ['--disable-warning=UNDICI-EHPA', self, ...process.argv.slice(2)],
    { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1' } }
  );
  process.exit(child.status ?? 1);
}

const USAGE =
  'Usage: pnpm pr:status <pr>... [--json] [--wait] [--timeout <minutes>] ' +
  '[--interval <seconds>] [--repo <owner/name>]';

function parseArgs(args) {
  const options = { prs: /** @type {number[]} */ ([]), json: false, wait: false };
  let timeout = 100;
  let interval = 60;
  let repo = '';
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--json') options.json = true;
    else if (arg === '--wait') options.wait = true;
    else if (arg === '--timeout') timeout = Number(args[++i]);
    else if (arg === '--interval') interval = Number(args[++i]);
    else if (arg === '--repo') repo = args[++i] ?? '';
    else if (/^#?\d+$/.test(arg)) options.prs.push(Number(arg.replace('#', '')));
    else throw new Error(`Unknown argument "${arg}".\n${USAGE}`);
  }
  if (options.prs.length === 0) throw new Error(USAGE);
  if (!(timeout > 0)) throw new Error('--timeout takes a number of minutes above 0.');
  if (!(interval >= 1)) throw new Error('--interval takes a number of seconds of at least 1.');
  return { ...options, timeout, interval, repo: repo || findRepo() };
}

function findRepo() {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  const remote = spawnSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' });
  const match = /([^/:]+)\/([^/]+?)(?:\.git)?\s*$/.exec(remote.stdout ?? '');
  if (!match) throw new Error('Pass --repo <owner/name>: there is no origin remote to read.');
  return `${match[1]}/${match[2]}`;
}

function findToken() {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  const gh = spawnSync('gh', ['auth', 'token'], { encoding: 'utf8' });
  return gh.status === 0 && gh.stdout.trim() ? gh.stdout.trim() : null;
}

function describe(status) {
  const lines = [
    `#${status.pr} ${status.state}: ${status.title}`,
    `  ${status.url}`,
    `  Head ${status.head.slice(0, 7)}, pushed ${status.pushedAt}`,
    `  GitHub merge state: ${status.mergeableState ?? 'not worked out yet'}`,
  ];
  const { passed, pending, failed } = status.ci;
  const ci = [`${passed.length} passed`];
  if (pending.length) ci.push(`${pending.length} running (${pending.join(', ')})`);
  if (failed.length) ci.push(`${failed.length} failed (${failed.join(', ')})`);
  lines.push(`  CI: ${ci.join(', ')}`);
  for (const [title, items] of /** @type {const} */ ([
    ['Why', status.reasons],
    ['Waiting on', status.waits],
    ['Notes', status.notes],
  ])) {
    if (items.length) lines.push(`  ${title}:`, ...items.map(item => `    - ${item}`));
  }
  return lines.join('\n');
}

function finish(statuses, json, heading) {
  if (json) console.log(JSON.stringify(statuses, null, 2));
  else console.log([heading, ...statuses.map(describe)].filter(Boolean).join('\n\n'));
  process.exit(STATES[mostUrgent(statuses.map(s => s.state))]);
}

let options;
try {
  options = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(/** @type {Error} */ (error).message);
  process.exit(2);
}
const { prs, json, repo } = options;
const token = findToken();

try {
  const api = createClient({
    token,
    apiUrl: process.env.GITHUB_API_URL || 'https://api.github.com',
  });
  const check = async () =>
    Promise.all(prs.map(async pr => classify(await collect(api, repo, pr))));
  await pollStatuses(options, {
    check,
    finish: (statuses, heading) => finish(statuses, json, heading),
  });
} catch (error) {
  const { message, refused } = /** @type {import('./pr-state.d.mts').ClientError} */ (error);
  const hint = refused
    ? 'GitHub refused the token. Set GH_TOKEN, or run `gh auth login`.'
    : token
      ? ''
      : 'No token was found. Set GH_TOKEN, or run `gh auth login`.';
  console.error([message, hint].filter(Boolean).join('\n'));
  process.exit(refused ? 3 : 1);
}
