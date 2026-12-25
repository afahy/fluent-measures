import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const coverageRoot = fileURLToPath(new URL('.', import.meta.url))
  .replace(/\\/g, '/')
  .replace(/[\\*?{}()[\]]/g, '\\$&');

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    fileParallelism: false,
    maxWorkers: '50%',
    expect: { requireAssertions: true },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html', 'lcov'],
      include: ['src/**'],
      exclude: [
        'coverage/**',
        'dist/**',
        `${coverageRoot}**/[.]**`,
        'commitlint.config.js',
        'tests/**',
      ],
      thresholds: {
        branches: 100,
        functions: 100,
        lines: 100,
        statements: 100,
      },
    },
  },
});
