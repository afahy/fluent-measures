import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { format, resolveConfig } from 'prettier';
import ts from 'typescript';

export const REPORT = 'api-report.d.ts';
export const WASM_REPORT = 'api-report-wasm.d.ts';

const ENTRIES = [
  { report: REPORT, builds: ['dist/index.d.ts', 'dist/index.d.cts'] },
  { report: WASM_REPORT, builds: ['dist/wasm.d.ts', 'dist/wasm.d.cts'] },
];

export async function apiReport(declarations, reportFile = REPORT) {
  const file = ts.createSourceFile('index.d.ts', declarations, ts.ScriptTarget.Latest);
  const printed = ts.createPrinter({ removeComments: true }).printFile(file);
  return format(printed, { ...(await resolveConfig(reportFile)), filepath: reportFile });
}

function read(path, fix) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    throw new Error(`${path} is missing. ${fix}`);
  }
}

async function main() {
  const update = process.argv.includes('--update');
  const builtEntries = await Promise.all(
    ENTRIES.map(async entry => ({
      ...entry,
      reports: await Promise.all(
        entry.builds.map(async build =>
          apiReport(read(build, 'Run `pnpm build` first.'), entry.report)
        )
      ),
    }))
  );
  if (update) {
    for (const { builds, reports } of builtEntries) {
      if (reports.some(generated => generated !== reports[0])) {
        throw new Error(`The types in ${builds.join(' and ')} do not match.`);
      }
    }
    for (const { report, builds, reports } of builtEntries) {
      writeFileSync(report, reports[0]);
      console.log(`Wrote ${report} from ${builds[0]}.`);
    }
    return;
  }
  let changed = false;
  for (const { report, builds, reports } of builtEntries) {
    const committed = read(report, 'Run `pnpm check:api --update` to write it from the build.');
    for (const [index, generated] of reports.entries()) {
      if (generated === committed) continue;
      changed = true;
      const scratch = mkdtempSync(join(tmpdir(), 'api-report-'));
      const built = join(scratch, report);
      try {
        writeFileSync(built, generated);
        console.log(`The types in ${builds[index]} don't match ${report}:`);
        spawnSync('git', ['diff', '--no-index', '--no-color', report, built], { stdio: 'inherit' });
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    }
  }
  if (!changed) {
    console.log(`The exported types match ${ENTRIES.map(entry => entry.report).join(' and ')}.`);
    return;
  }
  console.error(
    `::error::The exported types changed. A change to exported types needs ` +
      `the maintainer's approval. When the ticket has it, run \`pnpm check:api --update\` and ` +
      `commit the updated report files.`
  );
  process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main();
}
