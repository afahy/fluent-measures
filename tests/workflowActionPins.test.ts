import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const files = [
  ...readdirSync('.github/actions', { recursive: true, encoding: 'utf8' })
    .map(name => name.replace(/\\/g, '/'))
    .filter(name => /(?:^|\/)action\.ya?ml$/.test(name))
    .map(name => `.github/actions/${name}`),
  ...readdirSync('.github/workflows')
    .filter(name => /\.ya?ml$/.test(name))
    .map(name => `.github/workflows/${name}`),
];

function actionReferences(text: string): string[] {
  return [...text.matchAll(/^ *(?:- )?uses: +(.*)$/gm)].map(([, reference]) => reference);
}

function unpinnedActions(text: string): string[] {
  return actionReferences(text).filter(
    reference =>
      !reference.startsWith('./') && !/^[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(reference)
  );
}

describe('GitHub Actions in the workflows', () => {
  it('pins each action to a commit SHA and names its version', () => {
    expect(files).toContain('.github/actions/setup/action.yml');
    expect(files).toContain('.github/workflows/ci.yml');
    expect(actionReferences(readFileSync('.github/workflows/ci.yml', 'utf8'))).toContain(
      './.github/actions/setup'
    );
    expect(
      files.flatMap(file =>
        unpinnedActions(readFileSync(file, 'utf8')).map(reference => `${file}: ${reference}`)
      )
    ).toEqual([]);
  });

  it('reports a version tag, a branch, a short SHA and a SHA with no version', () => {
    const sha = '11d5960a326750d5838078e36cf38b85af677262';
    const workflow = [
      '      - uses: actions/checkout@v4',
      '      - uses: actions/checkout@main',
      '        uses: actions/checkout@11d5960',
      `      - uses: actions/checkout@${sha}`,
      `      - uses: actions/checkout@${sha} # v4.4.0`,
      '      - uses: ./.github/actions/setup',
      '    uses: ./.github/workflows/ci.yml',
    ].join('\n');
    expect(unpinnedActions(workflow)).toEqual([
      'actions/checkout@v4',
      'actions/checkout@main',
      'actions/checkout@11d5960',
      `actions/checkout@${sha}`,
    ]);
  });
});
