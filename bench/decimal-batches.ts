import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const warmup = process.argv.at(2);
if (warmup === undefined) {
  for (const sample of ['5 ft 11 in', '175 cm']) {
    const run = spawnSync(process.execPath, [fileURLToPath(import.meta.url), sample], {
      stdio: 'inherit',
    });
    if (run.error) throw run.error;
    if (run.status !== 0) process.exit(1);
  }
} else {
  const build = pathToFileURL(resolve(process.env.BENCH_PARSER ?? 'dist/index.js'));
  const { parseMeasurements } = (await import(build.href)) as typeof import('../src');
  const initial = Array<string>(1000).fill(warmup);
  const decimals = Array<string>(1000).fill('72.1111111111111111 kg');
  const sample = (inputs: string[]): number | undefined => parseMeasurements(inputs)[800]?.value;
  let value;
  for (let i = 0; i < 83; i++) value = sample(initial);
  assert.equal(value, warmup === '175 cm' ? 175 : 71);
  const times = [];
  for (let block = 0; block < 16; block++) {
    const start = process.hrtime.bigint();
    for (let i = 0; i < 10; i++) value = sample(decimals);
    times.push(Number(process.hrtime.bigint() - start) / (10 * decimals.length));
    assert.equal(value, 72.11111111111111);
  }
  const steady = times.slice(4).sort((a, b) => a - b);
  process.stdout.write(`After ${warmup} — ${Math.round((steady[5] + steady[6]) / 2)} ns/row\n`);
}
