import { readFile } from 'node:fs/promises';
import { defineConfig, type Options } from 'tsup';
import * as patterns from './src/patterns';

const inlinePatterns: NonNullable<Options['esbuildPlugins']>[number] = {
  name: 'inline-tokenizer-patterns',
  setup(build): void {
    build.onLoad({ filter: /[/\\]src[/\\]tokenize\.ts$/ }, async ({ path }) => {
      const source = await readFile(path, 'utf8');
      const contents = source.replace(/\bpatterns\.([A-Z]+)\b/g, (_, name: keyof typeof patterns) =>
        patterns[name].toString()
      );
      return { contents, loader: 'ts' };
    });
  },
};

export default defineConfig(
  ({ watch }): Options => ({
    entry: ['src/index.ts'],
    format: ['cjs', 'esm'],
    dts: true,
    splitting: false,
    sourcemap: true,
    esbuildOptions(opts): void {
      opts.mangleProps = /^(?:known|kind|text)$/;
    },
    esbuildPlugins: watch ? [] : [inlinePatterns],
    clean: true,
    minify: true,
    treeshake: true,
  })
);
