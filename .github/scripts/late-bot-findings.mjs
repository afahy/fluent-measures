import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const BOTS = new Set(['chatgpt-codex-connector[bot]', 'claude[bot]']);
export const LABEL = 'late-bot-finding';

const ROUTINE =
  /^\s*(?:<!-- codex-pull-request-review-summary -->|Codex Review: Didn't find any major issues|You have reached your Codex usage limits)/i;

const CODEX_TASK = /^\s*### Summary\b[\s\S]*\[View task →\]\(https:\/\/chatgpt\.com\/[^\s)]*\)\s*$/;

const BODY_FINDINGS = /(outside diff range) comments \((\d+)\)/gi;

const EXCERPT_LENGTH = 600;

const HTML_COMMENT = /<!--[\s\S]*?-->/g;
const TAG =
  /<\/?(?:a|b|blockquote|br|code|details|em|hr|i|img|li|ol|p|pre|relative-time|strong|sub|summary|sup|table|tbody|td|th|thead|tr|ul)(?:\s+[\w:.-]+(?:=(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*\s*\/?>/g;
const BLANK_LINES = /\n(?:[^\S\n]*\n){2,}/g;
const INNERMOST_DETAILS = /<details\b[^>]*>(?:(?!<details\b)[\s\S])*?<\/details>/gi;

function indentOf(line) {
  let columns = 0;
  for (const character of /^[ \t]*/.exec(line)?.[0] ?? '') {
    columns += character === '\t' ? 4 - (columns % 4) : 1;
  }
  return columns;
}

const LIST_MARKER = /^(?:[-+*]|\d{1,9}[.)])(?: {1,4}|$)/;

function sectionLine(line, next) {
  return (
    /^<\/blockquote><\/details>/.test(line) ||
    (/^<details>[ \t]*$/.test(line) && /^<summary>/.test(next))
  );
}

function fenceRun(words) {
  const open = /^(`{3,}|~{3,})(.*)$/.exec(words);
  return open && !(open[1][0] === '`' && open[2].includes('`')) ? open[1] : null;
}

function codeBlocks(text) {
  /** @type {{ start: number, end: number, inline: boolean, marks: number }[]} */
  const ranges = [];
  /** @type {{ start: number, end: number }[]} */
  const marks = [];
  /** @type {{ start: number, end: number, mark: string, length: number, quote: RegExp, list: number } | null} */
  let fence = null;
  let block = -1;
  let blockEnd = 0;
  const lists = [];
  let depth = 0;
  let blank = true;
  let start = 0;
  const lines = text.split('\n');
  const bare = (/** @type {number} */ at) =>
    (lines[at] ?? '').replace(/\r$/, '').replace(/^(?: {0,3}> ?)*/, '');
  const fenceLine = (open, at) => {
    const line = (lines[at] ?? '').replace(/\r$/, '');
    const quote = open.quote.exec(line);
    if (!quote) return 'ended';
    const rest = line.slice(quote[0].length);
    const indent = indentOf(rest);
    const close = /^(`+|~+)[ \t]*$/.exec(rest.trimStart());
    if (
      close &&
      close[1][0] === open.mark &&
      close[1].length >= open.length &&
      indent >= open.list &&
      indent <= open.list + 3
    ) {
      return 'close';
    }
    return rest.trim() === '' || indent >= open.list ? 'inside' : 'ended';
  };
  const closesInSection = (open, at) => {
    const summary = /^<details>[ \t]*$/.test(bare(at))
      ? /^<summary>(.*)$/.exec(bare(at + 1))?.[1].replace(/<[^>]*>/g, '')
      : undefined;
    if (summary !== undefined && /^\s*\p{Extended_Pictographic}/u.test(summary)) return false;
    for (let next = at + 1; next < lines.length; next++) {
      if (sectionLine(bare(next), bare(next + 1))) return false;
      const state = fenceLine(open, next);
      if (state !== 'inside') return state === 'close';
    }
    return false;
  };
  for (const [at, raw] of lines.entries()) {
    const end = start + raw.length;
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (fence && sectionLine(bare(at), bare(at + 1)) && !closesInSection(fence, at)) {
      marks.push({ start: fence.start, end: fence.end });
      fence = null;
      blank = true;
    }
    if (fence) {
      const state = fenceLine(fence, at);
      if (state === 'close') {
        ranges.push({ start: fence.start, end, inline: false, marks: 0 });
        fence = null;
        blank = true;
        start = end + 1;
        continue;
      }
      if (state === 'inside') {
        start = end + 1;
        continue;
      }
      ranges.push({ start: fence.start, end: start - 1, inline: false, marks: 0 });
      fence = null;
      blank = true;
    }
    const quote = /^(?: {0,3}> ?)*/.exec(line)?.[0] ?? '';
    const lineDepth = quote.split('>').length - 1;
    const rest = line.slice(quote.length);
    const empty = rest.trim() === '';
    const indent = indentOf(rest);
    const content = rest.trimStart();
    if (lineDepth !== depth) {
      if (block !== -1) ranges.push({ start: block, end: blockEnd, inline: false, marks: 0 });
      block = -1;
      lists.length = 0;
      if (lineDepth > depth) blank = true;
      depth = lineDepth;
    }
    if (empty) {
      blank = true;
      start = end + 1;
      continue;
    }
    if (indent < (lists.at(-1) ?? 0) && (blank || fenceRun(content) || LIST_MARKER.test(content))) {
      while (lists.length && indent < (lists.at(-1) ?? 0)) lists.pop();
    }
    const list = lists.at(-1) ?? 0;
    if (indent >= list + 4 && (blank || block !== -1)) {
      if (block === -1) block = start;
      blockEnd = end;
      start = end + 1;
      continue;
    }
    if (block !== -1) ranges.push({ start: block, end: blockEnd, inline: false, marks: 0 });
    block = -1;
    if (indent < list + 4) {
      let words = content;
      const item = LIST_MARKER.exec(content);
      if (item) {
        lists.push(indent + item[0].length);
        words = content.slice(item[0].length);
      }
      const run = fenceRun(words);
      if (run) {
        fence = {
          start,
          end,
          mark: run[0],
          length: run.length,
          quote: new RegExp(`^(?: {0,3}> ?){${lineDepth}}`),
          list: lists.at(-1) ?? 0,
        };
      }
    }
    blank = false;
    start = end + 1;
  }
  if (block !== -1) ranges.push({ start: block, end: blockEnd, inline: false, marks: 0 });
  if (fence) marks.push({ start: fence.start, end: fence.end });
  return { ranges, marks };
}

function codeRanges(text) {
  const { ranges, marks } = codeBlocks(text);
  const blocks = mask(text, [...ranges, ...marks]);
  let at = blocks.indexOf('`');
  while (at !== -1) {
    let slashes = 0;
    while (blocks[at - 1 - slashes] === '\\') slashes += 1;
    if (slashes % 2 === 1) {
      at = blocks.indexOf('`', at + 1);
      continue;
    }
    let end = at;
    while (blocks[end] === '`') end += 1;
    const run = blocks.slice(at, end);
    let close = blocks.indexOf(run, end);
    while (close !== -1 && (blocks[close - 1] === '`' || blocks[close + run.length] === '`')) {
      close = blocks.indexOf(run, close + 1);
    }
    if (close === -1 || /\n[^\S\n]*\n/.test(blocks.slice(end, close))) {
      at = blocks.indexOf('`', end);
      continue;
    }
    ranges.push({ start: at, end: close + run.length, inline: true, marks: run.length });
    at = blocks.indexOf('`', close + run.length);
  }
  return ranges;
}

function mask(text, ranges) {
  let masked = text;
  for (const { start, end } of ranges) {
    masked =
      masked.slice(0, start) + masked.slice(start, end).replace(/[^\n]/g, ' ') + masked.slice(end);
  }
  return masked;
}

function maskCode(text) {
  return mask(text, codeRanges(text));
}

function removeAll(text, patterns) {
  let previous;
  do {
    previous = text;
    for (const pattern of patterns) {
      for (const match of [...maskCode(text).matchAll(pattern)].reverse()) {
        const start = match.index ?? 0;
        text = text.slice(0, start) + text.slice(start + match[0].length);
      }
    }
  } while (text !== previous);
  return text;
}

function parts(name, event) {
  if (name === 'issue_comment') {
    if (!event.issue?.pull_request) return null;
    return { pull: event.issue, item: event.comment, kind: 'comment' };
  }
  if (name === 'pull_request_review_comment') {
    return { pull: event.pull_request, item: event.comment, kind: 'thread' };
  }
  if (name === 'pull_request_review') {
    return { pull: event.pull_request, item: event.review, kind: 'review' };
  }
  return null;
}

export function lateFinding(name, event) {
  const found = parts(name, event);
  if (!found || !found.item) return null;
  const { pull, item, kind } = found;
  if (pull.state !== 'closed') return null;
  const author = item.user?.login ?? '';
  if (!BOTS.has(author)) return null;
  const body = item.body ?? '';
  /** @type {string} */
  let summary;
  let text = body;
  if (kind === 'thread') {
    if (item.in_reply_to_id) return null;
    summary = `a review comment on \`${item.path}\``;
  } else if (kind === 'review') {
    const sections = findingSections(body);
    if (sections.titles.length === 0) return null;
    const names = sections.titles.map(
      m => `${m[2]} ${m[1].toLowerCase()} comment${m[2] === '1' ? '' : 's'}`
    );
    summary = `a review with ${names.join(' and ')}`;
    const prompts =
      /<details\b[^>]*>[\s>]*<summary>[^<]*prompt[^<]*<\/summary>(?:(?!<details\b)[\s\S])*?<\/details>/gi;
    text = plainText(removeAll(sections.text, [HTML_COMMENT, prompts]));
  } else {
    if (ROUTINE.test(body)) return null;
    if (author === 'chatgpt-codex-connector[bot]' && CODEX_TASK.test(body)) return null;
    summary = 'a comment';
  }
  const merged = Boolean(pull.merged_at || pull.pull_request?.merged_at);
  return {
    pr: pull.number,
    title: pull.title,
    prUrl: pull.html_url,
    closed: merged ? 'merged' : 'closed',
    author,
    url: item.html_url,
    summary,
    excerpt: excerpt(text),
  };
}

function findingSections(body) {
  const code = maskCode(body);
  const comments = [...code.matchAll(HTML_COMMENT)].map(({ index = 0, 0: comment }) => ({
    start: index,
    end: index + comment.length,
  }));
  const masked = mask(code, comments);
  const summaryTags = [...masked.matchAll(/<(\/?)summary\b[^>]*>/gi)];
  const inSummary = (/** @type {number} */ index) => {
    let open = false;
    for (const tag of summaryTags) {
      if ((tag.index ?? 0) >= index) break;
      open = !tag[1];
    }
    return open;
  };
  const all = [...masked.matchAll(BODY_FINDINGS)]
    .map(title => ({ title, collapsed: inSummary(title.index ?? 0) }))
    .filter(
      ({ title: { index = 0 }, collapsed }) =>
        collapsed ||
        /^[^\p{L}\p{N}]*$/u.test(masked.slice(masked.lastIndexOf('\n', index) + 1, index))
    );
  const titles = [];
  const parts = [];
  let end = 0;
  for (const [n, { title, collapsed }] of all.entries()) {
    const index = title.index ?? 0;
    if (index < end) continue;
    end = collapsed ? body.length : (all[n + 1]?.title.index ?? body.length);
    let depth = collapsed ? 1 : 0;
    const tags = /<(\/?)details\b[^>]*>(?:[\s>]*<summary\b[^>]*>([^<]*)<\/summary>)?/gi;
    for (const tag of masked.slice(index, end).matchAll(tags)) {
      const inner =
        !collapsed &&
        depth === 0 &&
        !tag[1] &&
        /prompt|^[\p{L}\p{N}._/-](?:[^<]*\S)? \(\d+\)$/iu.test(tag[2]?.trim() ?? '');
      if (depth === 0 && !collapsed && !inner) {
        end = index + (tag.index ?? 0);
        break;
      }
      depth += tag[1] ? -1 : 1;
      if (depth === 0 && collapsed) {
        end = index + (tag.index ?? 0);
        break;
      }
    }
    titles.push(title);
    parts.push(body.slice(index, end));
  }
  return { titles, text: parts.join('\n\n') };
}

export function plainText(html) {
  return removeAll(html, [HTML_COMMENT, TAG]).replace(BLANK_LINES, '\n\n').trim();
}

export function excerpt(body) {
  const text = removeAll(body, [HTML_COMMENT, INNERMOST_DETAILS])
    .replace(BLANK_LINES, '\n\n')
    .trim();
  const characters = Array.from(text);
  let short = text;
  if (characters.length > EXCERPT_LENGTH) {
    let cut = characters.slice(0, EXCERPT_LENGTH).join('').length;
    let close = '';
    for (const { start, end, inline, marks } of codeRanges(text)) {
      if (!inline || cut <= start || cut >= end) continue;
      if (cut <= start + marks) cut = start;
      else close = '`'.repeat(marks);
    }
    short = `${text.slice(0, cut).trimEnd()}${close}…`;
  }
  return short
    .split('\n')
    .map(line => `> ${line}`.trimEnd())
    .join('\n');
}

export function recordTitle(finding) {
  return `Bot findings after #${finding.pr} ${finding.closed}`;
}

export function recordEntry(finding) {
  return [
    `${finding.author} left ${finding.summary} on [#${finding.pr}](${finding.prUrl}) after it ${finding.closed}: ${finding.url}`,
    '',
    finding.excerpt,
  ].join('\n');
}

export function recordBody(finding) {
  return [
    `Codex or Claude posted findings on [#${finding.pr}](${finding.prUrl}) (${finding.title}) after it ${finding.closed}, so no agent was watching. Judge each one as .claude/skills/handle-findings/SKILL.md says.`,
    '',
    recordEntry(finding),
  ].join('\n');
}

async function call(get, url, init, allowed = []) {
  const response = await get(url, init);
  if (!response.ok && !allowed.includes(response.status)) {
    throw new Error(
      `${init.method ?? 'GET'} ${url} answered ${response.status}: ${(await response.text()).slice(0, 200)}`
    );
  }
  return { response, data: response.ok ? await response.json() : null };
}

export async function fileOnGitHub(
  finding,
  { repo, token, apiUrl = 'https://api.github.com', fetch: get = fetch }
) {
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
  };
  const title = recordTitle(finding);
  const records = async () => {
    /** @type {{ id: number, number: number, title: string, html_url: string }[]} */
    const issues = [];
    /** @type {string | null} */
    let url = `${apiUrl}/repos/${repo}/issues?labels=${LABEL}&state=open&per_page=100`;
    while (url) {
      const { response, data } = await call(get, url, { headers });
      issues.push(...data);
      url = /<([^>]+)>;\s*rel="next"/.exec(response.headers.get('link') ?? '')?.[1] ?? null;
    }
    return issues.filter(i => i.title === title).sort((a, b) => a.number - b.number);
  };
  const comment = async number =>
    call(get, `${apiUrl}/repos/${repo}/issues/${number}/comments`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ body: recordEntry(finding) }),
    });

  const [existing] = await records();
  if (existing) {
    await comment(existing.number);
    return existing.html_url;
  }
  await call(
    get,
    `${apiUrl}/repos/${repo}/labels`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: LABEL,
        color: 'f9d0c4',
        description: 'Codex or Claude posted findings after the PR closed',
      }),
    },
    [422]
  );
  const { data: created } = await call(get, `${apiUrl}/repos/${repo}/issues`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ title, body: recordBody(finding), labels: [LABEL] }),
  });
  const [oldest] = await records();
  if (oldest && oldest.number !== created.number) {
    await comment(oldest.number);
    await call(get, `${apiUrl}/repos/${repo}/issues/${created.number}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        state: 'closed',
        state_reason: 'duplicate',
        duplicate_issue_id: oldest.id,
      }),
    });
    return oldest.html_url;
  }
  return created.html_url;
}

export async function fileOnLinear(finding, { apiKey, teamId, projectId, fetch: get = fetch }) {
  const graphql = async (query, variables) => {
    const { data: result } = await call(get, 'https://api.linear.app/graphql', {
      method: 'POST',
      headers: { Authorization: apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    });
    if (result.errors?.length) throw new Error(`Linear: ${result.errors[0].message}`);
    for (const [name, value] of Object.entries(result.data ?? {})) {
      if (value?.success === false) throw new Error(`Linear: ${name} did not succeed`);
    }
    return result.data;
  };
  const title = recordTitle(finding);
  const records = async () => {
    const found = await graphql(
      `
        query Find($title: String!, $projectId: ID!) {
          issues(
            filter: {
              title: { eq: $title }
              project: { id: { eq: $projectId } }
              state: { type: { nin: ["completed", "canceled"] } }
            }
            orderBy: createdAt
            first: 50
          ) {
            nodes {
              id
              url
              createdAt
            }
          }
        }
      `,
      { title, projectId }
    );
    return [...found.issues.nodes].sort(
      (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
    );
  };
  const comment = async issueId =>
    graphql(
      'mutation Comment($input: CommentCreateInput!) { commentCreate(input: $input) { success } }',
      { input: { issueId, body: recordEntry(finding) } }
    );

  const [existing] = await records();
  if (existing) {
    await comment(existing.id);
    return existing.url;
  }
  const created = await graphql(
    'mutation Create($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { id url } } }',
    { input: { teamId, projectId, title, description: recordBody(finding) } }
  );
  const issue = created.issueCreate.issue;
  const [oldest] = await records();
  if (oldest && oldest.id !== issue.id) {
    await comment(oldest.id);
    await graphql('mutation Delete($id: String!) { issueDelete(id: $id) { success } }', {
      id: issue.id,
    });
    return oldest.url;
  }
  return issue.url;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8'));
  const finding = lateFinding(process.env.GITHUB_EVENT_NAME ?? '', event);
  if (!finding) {
    console.log('No finding from Codex or Claude on a closed PR.');
    process.exit(0);
  }
  const { LINEAR_API_KEY, LINEAR_TEAM_ID, LINEAR_PROJECT_ID, GITHUB_TOKEN, GITHUB_REPOSITORY } =
    process.env;
  const url = LINEAR_API_KEY
    ? await fileOnLinear(finding, {
        apiKey: LINEAR_API_KEY,
        teamId: LINEAR_TEAM_ID ?? '',
        projectId: LINEAR_PROJECT_ID ?? '',
      })
    : await fileOnGitHub(finding, { repo: GITHUB_REPOSITORY ?? '', token: GITHUB_TOKEN ?? '' });
  console.log(`Filed ${finding.author}'s finding on #${finding.pr} in ${url}`);
}
