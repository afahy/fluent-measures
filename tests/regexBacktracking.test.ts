import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { check } from 'recheck';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { underStryker } from './timing';

interface Pattern {
  where: string;
  source: string;
  flags: string;
}

const LIMITS = { timeout: 120_000, attackTimeout: null, incubationTimeout: null, randomSeed: 0 };
const slashes = (path: string): string => path.replace(/\\/g, '/');

function written(directory: string): { literals: Pattern[]; constructors: string[] } {
  const literals: Pattern[] = [];
  const constructors: string[] = [];
  for (const path of readdirSync(directory, { encoding: 'utf8', recursive: true })) {
    if (!path.endsWith('.ts')) continue;
    const file = slashes(path);
    const code = readFileSync(`${directory}${file}`, 'utf8');
    const tree = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      const where = `${file}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
      if (ts.isRegularExpressionLiteral(node)) {
        const end = node.text.lastIndexOf('/');
        literals.push({ where, source: node.text.slice(1, end), flags: node.text.slice(end + 1) });
      }
      if (
        (ts.isNewExpression(node) || ts.isCallExpression(node)) &&
        node.expression.getText() === 'RegExp'
      ) {
        constructors.push(where);
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
  return { literals, constructors };
}

async function constructed(directory: string, load: () => Promise<unknown>): Promise<Pattern[]> {
  const patterns: Pattern[] = [];
  const record = (regex: RegExp): RegExp => {
    const stack = slashes(new Error().stack ?? '');
    const start = stack.indexOf(directory);
    const where = /^[^:]+:\d+/.exec(stack.slice(start + directory.length))?.[0];
    if (start >= 0 && where) patterns.push({ where, source: regex.source, flags: regex.flags });
    return regex;
  };
  vi.resetModules();
  vi.stubGlobal(
    'RegExp',
    new Proxy(RegExp, {
      apply: (target, _self, args): RegExp => record(Reflect.apply(target, undefined, args)),
      construct: (target, args): RegExp => record(Reflect.construct(target, args)),
    })
  );
  await load();
  vi.unstubAllGlobals();
  return patterns;
}

async function problems(folder: string, load: () => Promise<unknown>): Promise<string[]> {
  const directory = slashes(fileURLToPath(new URL(folder, import.meta.url)));
  const { literals, constructors } = written(directory);
  const built = await constructed(directory, load);
  const found = constructors
    .filter(where => !built.some(pattern => pattern.where === where))
    .map(where => `${where}: not built when the module loads, so this test can't check it`);
  for (const { where, source, flags } of [...literals, ...built]) {
    const result = await check(source, flags, LIMITS);
    if (result.status === 'safe') continue;
    const reason = result.status === 'unknown' ? result.error.kind : result.complexity.type;
    found.push(`${where}: /${source}/${flags} is ${reason}`);
  }
  return found;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe.skipIf(underStryker)('regexes that can backtrack in super-linear time', () => {
  it('finds the regexes that AFA-36 and #65 fixed, and one that it cannot check', async () => {
    const found = await problems(
      './fixtures/regexes/',
      () => import('./fixtures/regexes/superLinear')
    );
    expect(found).toEqual([
      "superLinear.ts:7: not built when the module loads, so this test can't check it",
      String.raw`superLinear.ts:3: /\.+$/ is polynomial`,
      String.raw`superLinear.ts:5: /(?<![\w-])(?=[a-z]+-)(?<=(\S*)\s*)([a-z]+)-(?=\.?\d)/g is polynomial`,
      'superLinear.ts:4: /[.;]+$/ is polynomial',
    ]);
  }, 120_000);

  it('finds none in src/', async () => {
    expect(await problems('../src/', () => import('../src'))).toEqual([]);
  }, 120_000);
});
