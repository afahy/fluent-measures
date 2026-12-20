import { resolve } from 'node:path';
import { env } from 'node:process';
import { defineConfig } from 'vitest/config';

const parser = resolve(env.BENCH_PARSER ?? 'dist/index.js');
const wasmParser = resolve('dist/wasm.js');

export default defineConfig({
  resolve: {
    alias: [
      { find: /^\.\.\/src$/, replacement: parser },
      { find: /^\.\.\/src\/wasm$/, replacement: wasmParser },
    ],
  },
  test: {
    environment: 'node',
    fileParallelism: false,
    benchmark: { include: ['bench/**/*.bench.ts'] },
  },
});
