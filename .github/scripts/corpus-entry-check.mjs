import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { normalizeSource } from './normalize-source.mjs';
import { escapeData } from './workflow-commands.mjs';

const BASE = 'HEAD^1';
const CORPUS = 'tests/corpus/measurements.jsonl';
const NOT_PARSER = ['src/index.ts', 'src/types.ts'];
const REFERENCE = /^[^\w\n]*(?:fixes|closes|resolves|part of)\b[^\w\n]*(AFA-\d+|#\d+)\b/gim;
const REPOSITORY = 'afahy/fluent-measures';

function referenceOf(body) {
  return [...body.matchAll(REFERENCE)].at(-1)?.[1];
}

export function changesParser(files) {
  return files.some(file => file.startsWith('src/') && !NOT_PARSER.includes(file));
}

export function codeChanged(path, before, after) {
  return (
    before === null ||
    after === null ||
    normalizeSource(path, before) !== normalizeSource(path, after)
  );
}

function entryOf(line) {
  try {
    const entry = JSON.parse(line.slice(1));
    return entry && typeof entry === 'object' ? [entry] : [];
  } catch {
    return [];
  }
}

export function addedEntries(diff) {
  const lines = diff.split('\n');
  const removed = new Set(
    lines
      .filter(line => line.startsWith('-') && !line.startsWith('---'))
      .flatMap(entryOf)
      .map(entry => entry.id)
  );
  return lines
    .filter(line => line.startsWith('+') && !line.startsWith('+++'))
    .flatMap(entryOf)
    .filter(entry => !removed.has(entry.id));
}

export function ticketOf(body) {
  const reference = referenceOf(body);
  return reference && !reference.startsWith('#') ? reference.toUpperCase() : null;
}

export function issueOf(body) {
  const reference = referenceOf(body);
  return reference?.startsWith('#') ? Number(reference.slice(1)) : null;
}

export function hasTicketEntry(entries, ticket, issue = null) {
  const issues = `https://github.com/${REPOSITORY}/issues/`;
  return entries.some(({ source }) => {
    const text = String(source);
    if (ticket !== null) return text === ticket;
    if (issue !== null) return text === `${issues}${issue}`;
    return (
      /^AFA-\d+$/.test(text) || (text.startsWith(issues) && /^\d+$/.test(text.slice(issues.length)))
    );
  });
}

function fileAt(rev, path) {
  try {
    return execFileSync('git', ['show', `${rev}:${path}`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

function main() {
  const files = execFileSync(
    'git',
    ['diff', '--name-only', '-z', '--no-renames', BASE, 'HEAD', '--', 'src/'],
    { encoding: 'utf8' }
  )
    .split('\0')
    .filter(Boolean);
  const changed = files.filter(path => codeChanged(path, fileAt(BASE, path), fileAt('HEAD', path)));
  if (!changesParser(changed)) {
    console.log("The PR doesn't change the parser's code in src/, so it needs no corpus entry.");
    return;
  }
  const diff = execFileSync('git', ['diff', '--unified=0', BASE, 'HEAD', '--', CORPUS], {
    encoding: 'utf8',
  });
  const body = process.env.PR_BODY ?? '';
  const ticket = ticketOf(body);
  const issue = issueOf(body);
  const entries = addedEntries(diff);
  const named = ticket ?? (issue === null ? null : `issue #${issue}`);
  if (hasTicketEntry(entries, ticket, issue)) {
    console.log(
      `The PR adds ${entries.length} corpus entries, with one from ${named ?? 'a ticket'}.`
    );
    return;
  }
  const source = ticket
    ? `"${ticket}"`
    : issue === null
      ? 'the ticket ID or the URL of the issue'
      : `the URL of issue #${issue}`;
  console.log(
    `::error file=${CORPUS}::${escapeData(
      `A fix adds at least one new corpus entry built from the ticket's failure inputs, with ${source} as its "source". See "Measurement corpus" in CONTRIBUTING.md.`
    )}`
  );
  process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main();
}
