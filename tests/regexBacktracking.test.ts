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
const CANNOT_CHECK =
  'this test can only check a RegExp call at the top level of a module that src/index.ts loads';
const slashes = (path: string): string => path.replace(/\\/g, '/');

interface Written {
  literals: Pattern[];
  atLoad: string[];
  unchecked: string[];
}

function written(directory: string): Written {
  const literals: Pattern[] = [];
  const atLoad: string[] = [];
  const unchecked: string[] = [];
  for (const path of readdirSync(directory, { encoding: 'utf8', recursive: true })) {
    if (!/\.[cm]?tsx?$/.test(path)) continue;
    const file = slashes(path);
    const code = readFileSync(`${directory}${file}`, 'utf8');
    const tree = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
    const at = (node: ts.Node): string => {
      const { line, character } = tree.getLineAndCharacterOfPosition(node.getStart());
      return `${file}:${line + 1}:${character + 1}`;
    };
    const visit = (node: ts.Node, inFunction: boolean): void => {
      if (ts.isRegularExpressionLiteral(node)) {
        const end = node.text.lastIndexOf('/');
        literals.push({
          where: at(node),
          source: node.text.slice(1, end),
          flags: node.text.slice(end + 1),
        });
      }
      if (ts.isIdentifier(node) && node.text === 'RegExp' && !ts.isTypeReferenceNode(node.parent)) {
        const { parent } = node;
        const called =
          (ts.isNewExpression(parent) || ts.isCallExpression(parent)) && parent.expression === node;
        if (called && !inFunction) atLoad.push(at(parent));
        else unchecked.push(at(node));
      }
      ts.forEachChild(node, child => visit(child, inFunction || ts.isFunctionLike(node)));
    };
    visit(tree, false);
  }
  return { literals, atLoad, unchecked };
}

async function constructed(directory: string, load: () => Promise<unknown>): Promise<Pattern[]> {
  const patterns: Pattern[] = [];
  const record = (regex: RegExp): RegExp => {
    const stack = slashes(new Error().stack ?? '');
    const start = stack.indexOf(directory);
    const where = /^[^:]+:\d+:\d+/.exec(stack.slice(start + directory.length))?.[0];
    if (start >= 0 && where) patterns.push({ where, source: regex.source, flags: regex.flags });
    return regex;
  };
  vi.resetModules();
  vi.stubGlobal(
    'RegExp',
    new Proxy(RegExp, {
      apply: (target, _self, args): RegExp =>
        record(Reflect.apply(target, undefined, args) as RegExp),
      construct: (target, args): RegExp => record(Reflect.construct(target, args) as RegExp),
    })
  );
  await load();
  vi.unstubAllGlobals();
  return patterns;
}

async function problems(folder: string, load: () => Promise<unknown>): Promise<string[]> {
  const directory = slashes(fileURLToPath(new URL(folder, import.meta.url)));
  const { literals, atLoad, unchecked } = written(directory);
  const built = await constructed(directory, load);
  const notBuilt = atLoad.filter(where => !built.some(pattern => pattern.where === where));
  const found = [...unchecked, ...notBuilt].map(where => `${where}: ${CANNOT_CHECK}`);
  for (const { where, source, flags } of [...literals, ...built]) {
    const result = await check(source, flags, LIMITS);
    if (result.status === 'safe') continue;
    const reason =
      result.status === 'unknown' ? `not checked: ${result.error.kind}` : result.complexity.type;
    found.push(`${where}: /${source}/${flags} is ${reason}`);
  }
  return found;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe.skipIf(underStryker)('regexes that can backtrack in super-linear time', () => {
  it('finds the regexes that AFA-36 and #65 fixed, and each RegExp that it cannot check', async () => {
    const found = await problems(
      './fixtures/regexes/',
      () => import('./fixtures/regexes/superLinear')
    );
    expect(found).toEqual([
      `superLinear.ts:7:46: ${CANNOT_CHECK}`,
      `superLinear.ts:9:67: ${CANNOT_CHECK}`,
      `superLinear.ts:10:50: ${CANNOT_CHECK}`,
      String.raw`superLinear.ts:3:24: /\.+$/ is polynomial`,
      String.raw`superLinear.ts:5:27: /(?<![\w-])(?=[a-z]+-)(?<=(\S*)\s*)([a-z]+)-(?=\.?\d)/g is polynomial`,
      'superLinear.ts:4:28: /[.;]+$/ is polynomial',
      'superLinear.ts:11:23: /,+$/ is polynomial',
    ]);
  }, 120_000);

  it('finds none in src/', async () => {
    expect(await problems('../src/', () => import('../src'))).toEqual([]);
  }, 120_000);
});
