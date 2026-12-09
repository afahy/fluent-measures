import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const [directory, diagnosticsPath, sizePath, setup, requireInstall] = process.argv.slice(2);
const installationFailure = () => {
  if (requireInstall === '--require-install') process.exitCode = 1;
};
const diagnostics = [];

function run(args, capture = false) {
  return spawnSync('pnpm', args, {
    cwd: directory,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    maxBuffer: 16 * 1024 * 1024,
  });
}

function failure(result) {
  return result.error?.message ?? `exit ${result.status} (${result.signal ?? 'no signal'})`;
}

if (setup !== 'success') {
  installationFailure();
  diagnostics.push(
    `pnpm setup unavailable (${setup}); install, build and size measurement were not run.`
  );
} else {
  const install = run(['install', '--frozen-lockfile']);
  if (install.error || install.status !== 0) {
    installationFailure();
    diagnostics.push(
      `dependency installation unavailable (${failure(install)}); build and size measurement were not run. See the build step logs.`
    );
  } else {
    const build = run(['build']);
    if (build.error || build.status !== 0) {
      diagnostics.push(
        `build unavailable (${failure(build)}); corpus replay and size measurement are unavailable. See the build step logs.`
      );
    } else {
      const measure = run(['exec', 'size-limit', '--json'], true);
      writeFileSync(sizePath, measure.stdout ?? '');
      let valid;
      try {
        const sizes = JSON.parse(measure.stdout);
        valid =
          Array.isArray(sizes) &&
          sizes.length > 0 &&
          sizes.every(entry => typeof entry.name === 'string' && Number.isFinite(entry.size));
      } catch {
        valid = false;
      }
      if (!valid)
        diagnostics.push(
          `size measurement unavailable (${failure(measure)}); no valid sizes were recorded. See the build step logs.`
        );
    }
  }
}
writeFileSync(diagnosticsPath, JSON.stringify(diagnostics));
