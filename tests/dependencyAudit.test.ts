import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ACCEPTED,
  compare,
  readAccepted,
  readReport,
} from '../.github/scripts/dependency-audit.mjs';

const recorded = readFileSync('tests/fixtures/dependency-audit/minimatch.json', 'utf8');
const entry = (advisory: string, name: string): string =>
  JSON.stringify([{ advisory, package: name, reason: 'No fix in the 10.x line.' }]);

function names(findings: { advisory: string; package: string }[]): string[] {
  return findings.map(finding => `${finding.advisory} ${finding.package}`);
}

describe('the nightly dependency audit', () => {
  it('reports each installed version that an advisory covers', () => {
    expect(names(compare(readReport(recorded), []).open)).toEqual([
      'GHSA-g3hv-75wg-m249 minimatch@10.2.6',
      'GHSA-c859-jr93-m5j4 minimatch@10.2.6',
      'GHSA-c859-jr93-m5j4 minimatch@11.0.5',
    ]);
  });

  it('accepts an advisory only for the version that its entry names', () => {
    const accepted = readAccepted(entry('GHSA-c859-jr93-m5j4', 'minimatch@10.2.6'));
    const { open, unused } = compare(readReport(recorded), accepted);
    expect(names(open)).toEqual([
      'GHSA-g3hv-75wg-m249 minimatch@10.2.6',
      'GHSA-c859-jr93-m5j4 minimatch@11.0.5',
    ]);
    expect(unused).toEqual([]);
  });

  it('names an accepted entry that the audit no longer reports', () => {
    const accepted = readAccepted(entry('GHSA-c859-jr93-m5j4', 'minimatch@10.2.6'));
    expect(names(compare([], accepted).unused)).toEqual(['GHSA-c859-jr93-m5j4 minimatch@10.2.6']);
  });

  it.each(['advisory', 'package', 'reason'])('rejects an accepted entry with no %s', field => {
    const [complete] = JSON.parse(entry('GHSA-c859-jr93-m5j4', 'minimatch@10.2.6')) as [object];
    expect(() => readAccepted(JSON.stringify([{ ...complete, [field]: ' ' }]))).toThrow(
      `has no ${field}`
    );
  });

  it('has a reason for each advisory that the repository accepts', () => {
    expect(readAccepted(readFileSync(ACCEPTED, 'utf8'))).toBeInstanceOf(Array);
  });

  it.each([
    ['an open advisory', recorded, 'none', 1],
    ['only accepted advisories', recorded, 'all', 0],
    ['no advisory', '{"advisories":{}}', 'none', 0],
    ['a registry error', '{"error":{"code":"ECONNREFUSED","message":"request failed"}}', 'all', 1],
    ['empty output', '', 'all', 1],
  ])('exits for %s with the right status', (_name, input, list, status) => {
    const accepted = `tests/fixtures/dependency-audit/accepted-${list}.json`;
    const result = spawnSync(process.execPath, ['.github/scripts/dependency-audit.mjs', accepted], {
      encoding: 'utf8',
      input,
    });
    expect(result.status, result.stderr).toBe(status);
  });

  it('runs every night on read-only contents, and takes its status from the script', () => {
    const workflow = readFileSync('.github/workflows/dependency-audit.yml', 'utf8');
    expect(workflow).toMatch(/^ {2}schedule:\n {4}- cron: '\d+ \d+ \* \* \*'\n/m);
    expect(workflow).toMatch(/^permissions:\n {2}contents: read\n\n/m);
    expect(workflow).toMatch(/^ {8}run: npm run audit:deps\n/m);
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(scripts['audit:deps']).toMatch(/ \| node \.github\/scripts\/dependency-audit\.mjs$/);
  });
});
