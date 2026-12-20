import { rmSync } from 'node:fs';
import { defineConfig, type Options } from 'tsup';

const shared: Options = {
  format: ['cjs', 'esm'],
  dts: true,
  splitting: false,
  sourcemap: true,
  clean: false,
  minify: true,
  treeshake: true,
};

export default defineConfig(options => {
  if (options.clean !== false) {
    rmSync(options.outDir ?? 'dist', { recursive: true, force: true });
  }
  return [
    { ...shared, entry: ['src/index.ts'] },
    { ...shared, entry: ['src/wasm.ts'] },
  ];
});
