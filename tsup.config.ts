import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['cjs', 'esm'],
  dts: true,
  splitting: false,
  sourcemap: true,
  esbuildOptions(opts) {
    opts.mangleProps = /^(?:known|kind|text)$/;
  },
  clean: true,
  minify: true,
  treeshake: true,
});
