import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { env } from 'node:process';
import { defineConfig } from 'vitest/config';

const parser = resolve(env.BENCH_PARSER ?? 'dist/index.js');
const wasmParser = resolve(dirname(parser), 'wasm.js');
const hasWasm = existsSync(wasmParser);

export default defineConfig({
  resolve: {
    alias: [
      { find: /^\.\.\/src$/, replacement: parser },
      ...(hasWasm ? [{ find: /^\.\.\/src\/wasm$/, replacement: wasmParser }] : []),
    ],
  },
  test: {
    environment: 'node',
    fileParallelism: false,
    benchmark: {
      include: ['bench/**/*.bench.ts'],
      ...(hasWasm ? {} : { exclude: ['bench/wasm.bench.ts'] }),
    },
  },
});
