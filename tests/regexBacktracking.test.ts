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
  'this test can only check a static or parameterless RegExp call that its loader runs';
const slashes = (path: string): string => path.replace(/\\/g, '/');

interface Written {
  literals: Pattern[];
  expected: string[];
  unchecked: string[];
}

function collectBindingNames(name: ts.BindingName, out: Set<string>): void {
  if (ts.isIdentifier(name)) {
    out.add(name.text);
    return;
  }
  for (const element of name.elements) {
    if (!ts.isOmittedExpression(element)) collectBindingNames(element.name, out);
  }
}

function isVariableReference(node: ts.Identifier): boolean {
  const { parent } = node;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false;
  if (ts.isPropertyAssignment(parent) && parent.name === node) return false;
  if (ts.isBindingElement(parent) && parent.name === node) return false;
  if (ts.isParameter(parent) && parent.name === node) return false;
  if (ts.isVariableDeclaration(parent) && parent.name === node) return false;
  if (ts.isFunctionDeclaration(parent) && parent.name === node) return false;
  if (ts.isImportSpecifier(parent) || ts.isImportClause(parent) || ts.isNamespaceImport(parent)) {
    return false;
  }
  return true;
}

interface Def {
  node: ts.Node;
  scope: Scope;
}

interface Scope {
  consts: Map<string, Def>;
  mutables: Set<string>;
}

function collectStatementsScope(statements: ts.NodeArray<ts.Statement>, parent?: Scope): Scope {
  const scope: Scope = {
    consts: new Map(parent?.consts),
    mutables: new Set(parent?.mutables),
  };
  for (const stmt of statements) {
    if (ts.isVariableStatement(stmt)) {
      const isConst = (stmt.declarationList.flags & ts.NodeFlags.Const) !== 0;
      for (const decl of stmt.declarationList.declarations) {
        if (isConst && ts.isIdentifier(decl.name) && decl.initializer) {
          scope.consts.set(decl.name.text, { node: decl.initializer, scope });
          scope.mutables.delete(decl.name.text);
        } else if (!isConst) {
          const names = new Set<string>();
          collectBindingNames(decl.name, names);
          for (const name of names) {
            scope.mutables.add(name);
            scope.consts.delete(name);
          }
        }
      }
    } else if (ts.isFunctionDeclaration(stmt) && stmt.name && stmt.body) {
      scope.consts.set(stmt.name.text, { node: stmt.body, scope });
      scope.mutables.delete(stmt.name.text);
    }
  }
  return scope;
}

function isPureLazyCall(call: ts.NewExpression | ts.CallExpression, callScope: Scope): boolean {
  const seen = new Set<ts.Node>();
  const checkNode = (node: ts.Node, scope: Scope, shadowed: Set<string>): boolean => {
    if (node.kind === ts.SyntaxKind.ThisKeyword) return false;
    let nextScope = scope;
    let nextShadowed = shadowed;
    if (ts.isBlock(node)) {
      nextScope = collectStatementsScope(node.statements, scope);
    } else if (ts.isCatchClause(node) && node.variableDeclaration) {
      nextScope = { consts: new Map(scope.consts), mutables: new Set(scope.mutables) };
      collectBindingNames(node.variableDeclaration.name, nextScope.mutables);
    } else if (ts.isFunctionLike(node) && node.parameters.length > 0) {
      nextShadowed = new Set(shadowed);
      for (const param of node.parameters) collectBindingNames(param.name, nextShadowed);
    }
    if (ts.isIdentifier(node) && isVariableReference(node) && !nextShadowed.has(node.text)) {
      if (node.text === 'arguments' || nextScope.mutables.has(node.text)) return false;
      const def = nextScope.consts.get(node.text);
      if (def && !seen.has(def.node)) {
        seen.add(def.node);
        if (!checkNode(def.node, def.scope, new Set())) return false;
      }
    }
    let ok = true;
    ts.forEachChild(node, child => {
      if (ok && !checkNode(child, nextScope, nextShadowed)) ok = false;
    });
    return ok;
  };
  return (call.arguments ?? []).every(arg => checkNode(arg, callScope, new Set()));
}

function written(directory: string): Written {
  const literals: Pattern[] = [];
  const expected: string[] = [];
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
    const rootScope = collectStatementsScope(tree.statements);
    const visit = (
      node: ts.Node,
      inFunction: boolean,
      disallowLazy: boolean,
      scope: Scope
    ): void => {
      let nextScope = scope;
      if (ts.isBlock(node)) {
        nextScope = collectStatementsScope(node.statements, scope);
      } else if (ts.isCatchClause(node) && node.variableDeclaration) {
        nextScope = { consts: new Map(scope.consts), mutables: new Set(scope.mutables) };
        collectBindingNames(node.variableDeclaration.name, nextScope.mutables);
      }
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
        if (called && (!inFunction || (!disallowLazy && isPureLazyCall(parent, nextScope)))) {
          expected.push(at(parent));
        } else {
          unchecked.push(at(node));
        }
      }
      const nextInFunction = inFunction || ts.isFunctionLike(node);
      const nextDisallowLazy =
        disallowLazy ||
        (ts.isFunctionLike(node) &&
          (node.parameters.length > 0 ||
            ts.isMethodDeclaration(node) ||
            ts.isAccessor(node) ||
            ts.isConstructorDeclaration(node)));
      ts.forEachChild(node, child => visit(child, nextInFunction, nextDisallowLazy, nextScope));
    };
    visit(tree, false, false, rootScope);
  }
  return { literals, expected, unchecked };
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
  const { literals, expected, unchecked } = written(directory);
  const built = await constructed(directory, load);
  const byWhere = new Map<string, Pattern>();
  const inconsistent: string[] = [];
  for (const pattern of built) {
    const existing = byWhere.get(pattern.where);
    if (existing && (existing.source !== pattern.source || existing.flags !== pattern.flags)) {
      inconsistent.push(pattern.where);
    } else {
      byWhere.set(pattern.where, pattern);
    }
  }
  const notBuilt = expected.filter(where => !byWhere.has(where));
  const found = [...unchecked, ...notBuilt, ...inconsistent].map(
    where => `${where}: ${CANNOT_CHECK}`
  );
  for (const { where, source, flags } of [...literals, ...byWhere.values()]) {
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

  it('checks parameterless lazy RegExps and rejects unrun, mutable, parameterized or method ones', async () => {
    const found = await problems('./fixtures/regexes-lazy/', async () => {
      const mod = await import('./fixtures/regexes-lazy/lazy');
      mod.lazySuperLinear();
      mod.lazyFromLet();
      mod.lazyFromHelper();
      mod.nestedParam('a')();
      mod.lazyThis.build();
    });
    expect(found).toEqual([
      `lazy.ts:15:14: ${CANNOT_CHECK}`,
      `lazy.ts:19:14: ${CANNOT_CHECK}`,
      `lazy.ts:22:20: ${CANNOT_CHECK}`,
      `lazy.ts:27:16: ${CANNOT_CHECK}`,
      `lazy.ts:11:10: ${CANNOT_CHECK}`,
      String.raw`lazy.ts:7:25: /\.+$/ is polynomial`,
      'lazy.ts:22:16: /a+$/ is polynomial',
    ]);
  }, 120_000);

  it('finds none in src/', async () => {
    expect(
      await problems('../src/', async () => {
        const { parseMeasurement } = await import('../src');
        parseMeasurement('5’11”');
        parseMeasurement('1/2 ft');
        parseMeasurement('5 ft é');
        parseMeasurement('5 ft’');
        parseMeasurement('5 ft é5ft');
        parseMeasurement('fourty kg', { fuzzy: true });
        parseMeasurement('5 ft −11 in');
        parseMeasurement('five’ eleven”');
        parseMeasurement('5 ft—11 in');
      })
    ).toEqual([]);
  }, 120_000);
});
