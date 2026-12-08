import base from './commitlint.config.js';

export default {
  ...base,
  defaultIgnores: false,
  plugins: [
    {
      rules: {
        'no-ticket-id': ({ header }) => [
          !/(?<![a-z0-9])afa-\d+/i.test(header ?? ''),
          'put the Linear ticket on the Fixes line of the PR description, not in the title',
        ],
      },
    },
  ],
  rules: {
    ...base.rules,
    'header-max-length': [2, 'always', 65],
    'no-ticket-id': [2, 'always'],
  },
};
