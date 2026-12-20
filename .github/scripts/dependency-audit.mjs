import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { escapeData } from './workflow-commands.mjs';

export const ACCEPTED = '.github/accepted-advisories.json';

export function readReport(text) {
  const report = text.trim() ? JSON.parse(text) : {};
  if (!report.advisories) {
    throw new Error(`pnpm audit gave no report: ${report.error?.message ?? 'empty output'}`);
  }
  return Object.values(report.advisories).flatMap(advisory =>
    advisory.findings.map(({ version, paths }) => ({
      advisory: advisory.github_advisory_id,
      package: `${advisory.module_name}@${version}`,
      summary: `${advisory.severity}: ${advisory.title} (${paths[0]})`,
    }))
  );
}

export function readAccepted(text) {
  const entries = JSON.parse(text);
  for (const entry of entries) {
    for (const field of ['advisory', 'package', 'reason']) {
      if (typeof entry[field] !== 'string' || !entry[field].trim()) {
        throw new Error(`${ACCEPTED}: ${JSON.stringify(entry)} has no ${field}`);
      }
    }
  }
  return entries;
}

export function compare(findings, accepted) {
  const same = a => b => a.advisory === b.advisory && a.package === b.package;
  return {
    open: findings.filter(finding => !accepted.some(same(finding))),
    unused: accepted.filter(entry => !findings.some(same(entry))),
  };
}

function main() {
  const findings = readReport(readFileSync(0, 'utf8'));
  const accepted = readAccepted(readFileSync(process.argv[2] ?? ACCEPTED, 'utf8'));
  const { open, unused } = compare(findings, accepted);
  for (const finding of open) {
    const { advisory, package: name, summary } = finding;
    console.log(`::error::${escapeData(`${advisory} ${name} ${summary}`)}`);
  }
  for (const { advisory, package: name } of unused) {
    console.log(
      `::warning file=${ACCEPTED}::${escapeData(`${advisory} ${name} is no longer reported. Remove its entry.`)}`
    );
  }
  console.log(`${open.length} open and ${findings.length - open.length} accepted advisories.`);
  process.exitCode = open.length ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main();
}
