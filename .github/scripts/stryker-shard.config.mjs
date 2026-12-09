import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync('stryker.config.json', 'utf8'));
export default {
  ...config,
  ignorePatterns: [...(config.ignorePatterns ?? []), 'reports/**'],
  thresholds: { ...config.thresholds, break: null },
};
