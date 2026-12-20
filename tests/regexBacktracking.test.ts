import { readdirSync, readFileSync } from 'node:fs';
import { dirname, posix } from 'node:path';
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

type StaticValue =
  | { kind: 'string'; value: string }
  | { kind: 'regex'; source: string }
  | { kind: 'words'; value: readonly string[] }
  | { kind: 'pairs'; value: readonly (readonly [string, string])[] };

interface ModuleIndex {
  file: string;
  tree: ts.SourceFile;
  consts: Map<string, ts.Expression>;
  exports: Set<string>;
  imports: Map<string, { target: string; exported: string }>;
  mutatedConsts: Set<string>;
  zeroParamFunctions: Map<string, ts.FunctionLikeDeclarationBase>;
}

const LIMITS = { timeout: 120_000, attackTimeout: null, incubationTimeout: null, randomSeed: 0 };
const CANNOT_CHECK =
  'this test can only check a top-level or statically constant lazy RegExp call that its loader runs';
const slashes = (path: string): string => path.replace(/\\/g, '/');
const NATIVE_REGEXP = RegExp;
const MUTATING_METHODS = new Set([
  'copyWithin',
  'fill',
  'pop',
  'push',
  'reverse',
  'shift',
  'sort',
  'splice',
  'unshift',
  'set',
  'delete',
  'clear',
  'add',
]);

interface Written {
  literals: Pattern[];
  atLoad: string[];
  staticLazy: Pattern[];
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

function isExported(node: ts.Node): boolean {
  const mods = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  return Boolean(mods?.some(mod => mod.kind === ts.SyntaxKind.ExportKeyword));
}

function resolveImport(
  fromFile: string,
  specifier: string,
  files: Set<string>
): string | undefined {
  if (!specifier.startsWith('.')) return undefined;
  const base = posix.normalize(posix.join(dirname(fromFile), specifier));
  for (const candidate of [base, `${base}.ts`, `${base}.mts`, `${base}.cts`, `${base}/index.ts`]) {
    if (files.has(candidate)) return candidate;
  }
  return undefined;
}

function isAssignmentOperator(kind: ts.SyntaxKind): boolean {
  return kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment;
}

function findMutatedIdentifiers(tree: ts.SourceFile): Set<string> {
  const mutated = new Set<string>();
  const markTarget = (expr: ts.Expression): void => {
    let cur = expr;
    while (ts.isParenthesizedExpression(cur)) cur = cur.expression;
    if (ts.isPropertyAccessExpression(cur) || ts.isElementAccessExpression(cur)) {
      markTarget(cur.expression);
      return;
    }
    if (ts.isIdentifier(cur)) mutated.add(cur.text);
  };
  const walk = (node: ts.Node): void => {
    if (ts.isBinaryExpression(node) && isAssignmentOperator(node.operatorToken.kind)) {
      markTarget(node.left);
    } else if (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken)
    ) {
      markTarget(node.operand);
    } else if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      MUTATING_METHODS.has(node.expression.name.text)
    ) {
      markTarget(node.expression.expression);
    } else if (ts.isDeleteExpression(node)) {
      markTarget(node.expression);
    } else if (ts.isAsExpression(node) && !isAsConst(node)) {
      markTarget(node.expression);
    }
    ts.forEachChild(node, walk);
  };
  walk(tree);
  return mutated;
}

function isAsConst(node: ts.AsExpression): boolean {
  return (
    ts.isTypeReferenceNode(node.type) &&
    ts.isIdentifier(node.type.typeName) &&
    node.type.typeName.text === 'const'
  );
}

function indexModules(directory: string): Map<string, ModuleIndex> {
  const tsFiles = readdirSync(directory, { encoding: 'utf8', recursive: true })
    .filter(path => /\.[cm]?tsx?$/.test(path))
    .map(slashes);
  const fileSet = new Set(tsFiles);
  const modules = new Map<string, ModuleIndex>();
  for (const file of tsFiles) {
    const code = readFileSync(`${directory}${file}`, 'utf8');
    const tree = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
    const consts = new Map<string, ts.Expression>();
    const exports = new Set<string>();
    const imports = new Map<string, { target: string; exported: string }>();
    const zeroParamFunctions = new Map<string, ts.FunctionLikeDeclarationBase>();
    for (const stmt of tree.statements) {
      if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
        const target = resolveImport(file, stmt.moduleSpecifier.text, fileSet);
        const bindings = stmt.importClause?.namedBindings;
        if (target && bindings && ts.isNamedImports(bindings)) {
          for (const spec of bindings.elements) {
            imports.set(spec.name.text, {
              target,
              exported: spec.propertyName?.text ?? spec.name.text,
            });
          }
        }
      } else if (ts.isVariableStatement(stmt)) {
        const isConst = (stmt.declarationList.flags & ts.NodeFlags.Const) !== 0;
        if (!isConst) continue;
        const exported = isExported(stmt);
        for (const decl of stmt.declarationList.declarations) {
          if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
          const name = decl.name.text;
          if (exported) exports.add(name);
          if (
            (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer)) &&
            decl.initializer.parameters.length === 0
          ) {
            zeroParamFunctions.set(name, decl.initializer);
          } else {
            consts.set(name, decl.initializer);
          }
        }
      } else if (ts.isFunctionDeclaration(stmt) && stmt.name && stmt.parameters.length === 0) {
        zeroParamFunctions.set(stmt.name.text, stmt);
        if (isExported(stmt)) exports.add(stmt.name.text);
      }
    }
    modules.set(file, {
      file,
      tree,
      consts,
      exports,
      imports,
      mutatedConsts: findMutatedIdentifiers(tree),
      zeroParamFunctions,
    });
  }
  return modules;
}

function evalPairsFilter(
  pairs: readonly (readonly [string, string])[],
  arg: ts.Expression,
  evalExpr: (expr: ts.Expression) => StaticValue | undefined
): StaticValue | undefined {
  if (!ts.isArrowFunction(arg) || arg.parameters.length !== 1) return undefined;
  const param = arg.parameters[0].name;
  if (!ts.isArrayBindingPattern(param) || param.elements.length !== 2) return undefined;
  const [first, second] = param.elements;
  if (
    !ts.isOmittedExpression(first) ||
    ts.isOmittedExpression(second) ||
    !ts.isIdentifier(second.name)
  )
    return undefined;
  const wordParam = second.name.text;
  if (
    !ts.isCallExpression(arg.body) ||
    !ts.isPropertyAccessExpression(arg.body.expression) ||
    arg.body.expression.name.text !== 'includes' ||
    arg.body.arguments.length !== 1
  ) {
    return undefined;
  }
  const [arg0] = arg.body.arguments;
  if (!ts.isIdentifier(arg0) || arg0.text !== wordParam) return undefined;
  const wordsVal = evalExpr(arg.body.expression.expression);
  if (wordsVal?.kind !== 'words') return undefined;
  return { kind: 'pairs', value: pairs.filter(([, word]) => wordsVal.value.includes(word)) };
}

function evalPairsMap(
  pairs: readonly (readonly [string, string])[],
  arg: ts.Expression
): StaticValue | undefined {
  if (!ts.isArrowFunction(arg) || arg.parameters.length !== 1) return undefined;
  const param = arg.parameters[0].name;
  if (!ts.isArrayBindingPattern(param) || param.elements.length !== 1) return undefined;
  const [first] = param.elements;
  if (ts.isOmittedExpression(first) || !ts.isIdentifier(first.name)) return undefined;
  if (!ts.isIdentifier(arg.body) || arg.body.text !== first.name.text) return undefined;
  return { kind: 'words', value: pairs.map(([key]) => key) };
}

function evalStatic(
  node: ts.Expression,
  mod: ModuleIndex,
  modules: Map<string, ModuleIndex>,
  locals: Map<string, StaticValue | undefined>,
  seen: Set<string>
): StaticValue | undefined {
  const recurse = (expr: ts.Expression): StaticValue | undefined =>
    evalStatic(expr, mod, modules, locals, seen);

  if (ts.isParenthesizedExpression(node)) return recurse(node.expression);
  if (ts.isAsExpression(node)) {
    if (!isAsConst(node)) return undefined;
    if (ts.isArrayLiteralExpression(node.expression)) {
      const pairs: [string, string][] = [];
      for (const el of node.expression.elements) {
        if (!ts.isArrayLiteralExpression(el) || el.elements.length !== 2) return undefined;
        const a = recurse(el.elements[0]);
        const b = recurse(el.elements[1]);
        if (a?.kind !== 'string' || b?.kind !== 'string') return undefined;
        pairs.push([a.value, b.value]);
      }
      return { kind: 'pairs', value: pairs };
    }
    return recurse(node.expression);
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return { kind: 'string', value: node.text };
  }
  if (ts.isRegularExpressionLiteral(node)) {
    return { kind: 'regex', source: node.text.slice(1, node.text.lastIndexOf('/')) };
  }
  if (ts.isTemplateExpression(node)) {
    let out = node.head.text;
    for (const span of node.templateSpans) {
      const part = recurse(span.expression);
      if (part?.kind !== 'string') return undefined;
      out += part.value + span.literal.text;
    }
    return { kind: 'string', value: out };
  }
  if (ts.isTaggedTemplateExpression(node)) {
    if (
      !ts.isPropertyAccessExpression(node.tag) ||
      !ts.isIdentifier(node.tag.expression) ||
      node.tag.expression.text !== 'String' ||
      node.tag.name.text !== 'raw' ||
      locals.has('String') ||
      mod.consts.has('String') ||
      mod.imports.has('String')
    ) {
      return undefined;
    }
    if (ts.isNoSubstitutionTemplateLiteral(node.template)) {
      return node.template.rawText === undefined
        ? undefined
        : { kind: 'string', value: node.template.rawText };
    }
    if (ts.isTemplateExpression(node.template)) {
      if (node.template.head.rawText === undefined) return undefined;
      let out = node.template.head.rawText;
      for (const span of node.template.templateSpans) {
        const part = recurse(span.expression);
        if (part?.kind !== 'string' || span.literal.rawText === undefined) return undefined;
        out += part.value + span.literal.rawText;
      }
      return { kind: 'string', value: out };
    }
    return undefined;
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = recurse(node.left);
    const right = recurse(node.right);
    return left?.kind === 'string' && right?.kind === 'string'
      ? { kind: 'string', value: left.value + right.value }
      : undefined;
  }
  if (ts.isPropertyAccessExpression(node) && node.name.text === 'source') {
    const target = recurse(node.expression);
    return target?.kind === 'regex' ? { kind: 'string', value: target.source } : undefined;
  }
  if (ts.isIdentifier(node)) {
    if (locals.has(node.text)) return locals.get(node.text);
    const key = `${mod.file}:${node.text}`;
    if (seen.has(key)) return undefined;
    if (mod.consts.has(node.text)) {
      if (mod.mutatedConsts.has(node.text)) return undefined;
      seen.add(key);
      const val = evalStatic(mod.consts.get(node.text)!, mod, modules, new Map(), seen);
      seen.delete(key);
      return val;
    }
    const imp = mod.imports.get(node.text);
    if (imp) {
      const target = modules.get(imp.target);
      if (
        !target ||
        !target.exports.has(imp.exported) ||
        !target.consts.has(imp.exported) ||
        target.mutatedConsts.has(imp.exported)
      ) {
        return undefined;
      }
      seen.add(key);
      const val = evalStatic(target.consts.get(imp.exported)!, target, modules, new Map(), seen);
      seen.delete(key);
      return val;
    }
    return undefined;
  }
  if (ts.isCallExpression(node)) {
    if (ts.isIdentifier(node.expression) && node.arguments.length === 0) {
      if (locals.has(node.expression.text)) return undefined;
      let fnMod = mod;
      let fnName = node.expression.text;
      let fn = mod.zeroParamFunctions.get(fnName);
      if (!fn) {
        const imp = mod.imports.get(fnName);
        if (!imp) return undefined;
        const target = modules.get(imp.target);
        if (!target || !target.exports.has(imp.exported)) return undefined;
        fnMod = target;
        fnName = imp.exported;
        fn = target.zeroParamFunctions.get(fnName);
      }
      if (!fn || !fn.body) return undefined;
      const key = `fn:${fnMod.file}:${fnName}`;
      if (seen.has(key)) return undefined;
      seen.add(key);
      let result: StaticValue | undefined;
      if (ts.isBlock(fn.body)) {
        const fnLocals = new Map<string, StaticValue | undefined>();
        for (const stmt of fn.body.statements) {
          if (
            ts.isVariableStatement(stmt) &&
            (stmt.declarationList.flags & ts.NodeFlags.Const) !== 0
          ) {
            for (const decl of stmt.declarationList.declarations) {
              if (!ts.isIdentifier(decl.name) || !decl.initializer) {
                seen.delete(key);
                return undefined;
              }
              fnLocals.set(
                decl.name.text,
                evalStatic(decl.initializer, fnMod, modules, fnLocals, seen)
              );
            }
          } else if (ts.isReturnStatement(stmt) && stmt.expression) {
            result = evalStatic(stmt.expression, fnMod, modules, fnLocals, seen);
            break;
          } else {
            seen.delete(key);
            return undefined;
          }
        }
      } else {
        result = evalStatic(fn.body, fnMod, modules, new Map(), seen);
      }
      seen.delete(key);
      return result;
    }
    if (ts.isPropertyAccessExpression(node.expression)) {
      const receiver = recurse(node.expression.expression);
      const method = node.expression.name.text;
      if (receiver?.kind === 'string' && method === 'replace' && node.arguments.length === 2) {
        const [pat, rep] = node.arguments;
        const repVal = recurse(rep);
        if (ts.isRegularExpressionLiteral(pat) && repVal?.kind === 'string') {
          const end = pat.text.lastIndexOf('/');
          const rx = new NATIVE_REGEXP(pat.text.slice(1, end), pat.text.slice(end + 1));
          return { kind: 'string', value: receiver.value.replace(rx, repVal.value) };
        }
        return undefined;
      }
      if (receiver?.kind === 'string' && method === 'split' && node.arguments.length === 1) {
        const sep = recurse(node.arguments[0]);
        return sep?.kind === 'string'
          ? { kind: 'words', value: receiver.value.split(sep.value) }
          : undefined;
      }
      if (receiver?.kind === 'pairs' && method === 'filter' && node.arguments.length === 1) {
        return evalPairsFilter(receiver.value, node.arguments[0], recurse);
      }
      if (receiver?.kind === 'pairs' && method === 'map' && node.arguments.length === 1) {
        return evalPairsMap(receiver.value, node.arguments[0]);
      }
      if (receiver?.kind === 'words' && method === 'join' && node.arguments.length === 1) {
        const sep = recurse(node.arguments[0]);
        return sep?.kind === 'string'
          ? { kind: 'string', value: receiver.value.join(sep.value) }
          : undefined;
      }
    }
  }
  return undefined;
}

function collectHoistedVars(root: ts.Node, out: Set<string>): void {
  const walk = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return;
    if (
      ts.isVariableDeclarationList(node) &&
      (node.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const)) === 0
    ) {
      for (const decl of node.declarations) collectBindingNames(decl.name, out);
    }
    ts.forEachChild(node, walk);
  };
  ts.forEachChild(root, walk);
}

function extendBlockLocals(
  statements: ts.NodeArray<ts.Statement>,
  parent: Map<string, StaticValue | undefined>,
  mod: ModuleIndex,
  modules: Map<string, ModuleIndex>
): Map<string, StaticValue | undefined> {
  const locals = new Map(parent);
  for (const stmt of statements) {
    if (ts.isVariableStatement(stmt)) {
      const isConst = (stmt.declarationList.flags & ts.NodeFlags.Const) !== 0;
      for (const decl of stmt.declarationList.declarations) {
        if (isConst && ts.isIdentifier(decl.name) && decl.initializer) {
          locals.set(
            decl.name.text,
            mod.mutatedConsts.has(decl.name.text)
              ? undefined
              : evalStatic(decl.initializer, mod, modules, locals, new Set())
          );
        } else {
          const names = new Set<string>();
          collectBindingNames(decl.name, names);
          for (const name of names) locals.set(name, undefined);
        }
      }
    } else if ((ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt)) && stmt.name) {
      locals.set(stmt.name.text, undefined);
    }
  }
  return locals;
}

function evalStaticRegExpCall(
  call: ts.NewExpression | ts.CallExpression,
  mod: ModuleIndex,
  modules: Map<string, ModuleIndex>,
  locals: Map<string, StaticValue | undefined>
): { source: string; flags: string } | undefined {
  const args = call.arguments ?? [];
  if (args.length < 1 || args.length > 2) return undefined;
  const pattern = evalStatic(args[0], mod, modules, locals, new Set());
  if (pattern?.kind !== 'string') return undefined;
  let flags = '';
  if (args.length === 2) {
    const flagVal = evalStatic(args[1], mod, modules, locals, new Set());
    if (flagVal?.kind !== 'string') return undefined;
    flags = flagVal.value;
  }
  try {
    const built = new NATIVE_REGEXP(pattern.value, flags);
    return { source: built.source, flags: built.flags };
  } catch {
    return undefined;
  }
}

function written(directory: string): Written {
  const literals: Pattern[] = [];
  const atLoad: string[] = [];
  const staticLazy: Pattern[] = [];
  const unchecked: string[] = [];
  const modules = indexModules(directory);
  for (const [file, mod] of modules) {
    const { tree } = mod;
    const at = (node: ts.Node): string => {
      const { line, character } = tree.getLineAndCharacterOfPosition(node.getStart());
      return `${file}:${line + 1}:${character + 1}`;
    };
    const visit = (
      node: ts.Node,
      inFunction: boolean,
      disallowLazy: boolean,
      locals: Map<string, StaticValue | undefined>
    ): void => {
      let nextLocals = locals;
      if (
        (ts.isFunctionDeclaration(node) ||
          ts.isFunctionExpression(node) ||
          ts.isArrowFunction(node) ||
          ts.isMethodDeclaration(node) ||
          ts.isAccessor(node) ||
          ts.isConstructorDeclaration(node)) &&
        node.body
      ) {
        nextLocals = new Map(locals);
        for (const param of node.parameters) {
          const names = new Set<string>();
          collectBindingNames(param.name, names);
          for (const name of names) nextLocals.set(name, undefined);
        }
        const hoisted = new Set<string>();
        collectHoistedVars(node.body, hoisted);
        for (const name of hoisted) nextLocals.set(name, undefined);
      } else if (ts.isBlock(node)) {
        nextLocals = extendBlockLocals(node.statements, locals, mod, modules);
      } else if (ts.isCaseClause(node) || ts.isDefaultClause(node)) {
        nextLocals = extendBlockLocals(node.statements, locals, mod, modules);
      } else if (
        (ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node)) &&
        node.initializer &&
        ts.isVariableDeclarationList(node.initializer)
      ) {
        nextLocals = new Map(locals);
        const names = new Set<string>();
        for (const decl of node.initializer.declarations) collectBindingNames(decl.name, names);
        for (const name of names) nextLocals.set(name, undefined);
      } else if (ts.isCatchClause(node) && node.variableDeclaration) {
        nextLocals = new Map(locals);
        const names = new Set<string>();
        collectBindingNames(node.variableDeclaration.name, names);
        for (const name of names) nextLocals.set(name, undefined);
      }

      if (ts.isRegularExpressionLiteral(node)) {
        const end = node.text.lastIndexOf('/');
        literals.push({
          where: at(node),
          source: node.text.slice(1, end),
          flags: node.text.slice(end + 1),
        });
      }
      if (
        ts.isElementAccessExpression(node) &&
        (ts.isStringLiteral(node.argumentExpression) ||
          ts.isNoSubstitutionTemplateLiteral(node.argumentExpression)) &&
        node.argumentExpression.text === 'RegExp'
      ) {
        unchecked.push(at(node.argumentExpression));
      }
      if (
        ts.isIdentifier(node) &&
        node.text === 'RegExp' &&
        !ts.isTypeReferenceNode(node.parent) &&
        !ts.isTypeQueryNode(node.parent)
      ) {
        const { parent } = node;
        const called =
          (ts.isNewExpression(parent) || ts.isCallExpression(parent)) && parent.expression === node;
        if (called && !inFunction) {
          atLoad.push(at(parent));
        } else if (called && !disallowLazy) {
          const evaluated = evalStaticRegExpCall(parent, mod, modules, nextLocals);
          if (evaluated) {
            staticLazy.push({ where: at(parent), ...evaluated });
          } else {
            unchecked.push(at(node));
          }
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
      ts.forEachChild(node, child => visit(child, nextInFunction, nextDisallowLazy, nextLocals));
    };
    visit(tree, false, false, new Map());
  }
  return { literals, atLoad, staticLazy, unchecked };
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
  const { literals, atLoad, staticLazy, unchecked } = written(directory);
  const built = await constructed(directory, load);
  const builtByWhere = new Map<string, Pattern[]>();
  for (const pattern of built) {
    const list = builtByWhere.get(pattern.where);
    if (list) list.push(pattern);
    else builtByWhere.set(pattern.where, [pattern]);
  }
  const notBuilt = [
    ...atLoad.filter(where => !builtByWhere.has(where)),
    ...staticLazy.filter(({ where }) => !builtByWhere.has(where)).map(({ where }) => where),
  ];
  const inconsistent = new Set<string>();
  for (const expected of staticLazy) {
    for (const actual of builtByWhere.get(expected.where) ?? []) {
      if (actual.source !== expected.source || actual.flags !== expected.flags) {
        inconsistent.add(expected.where);
      }
    }
  }
  const found = [...unchecked, ...notBuilt, ...inconsistent].map(
    where => `${where}: ${CANNOT_CHECK}`
  );
  const checked = new Set<string>();
  for (const { where, source, flags } of [...literals, ...built]) {
    const key = `${where}\0${source}\0${flags}`;
    if (checked.has(key)) continue;
    checked.add(key);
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

  it('checks statically constant lazy RegExps and rejects dynamic, mutable, cross-file, computed or unrun ones', async () => {
    const found = await problems('./fixtures/regexes-lazy/', async () => {
      const mod = await import('./fixtures/regexes-lazy/lazy');
      mod.lazySuperLinear();
      mod.lazyFromLet();
      mod.lazyFromHelper();
      mod.lazyFromDefaultParam();
      mod.lazyFromConstObject();
      mod.lazyFromConstArray();
      mod.lazyFromClassStatic();
      mod.lazyFromImportedLet();
      mod.lazyFromImportedHelper();
      mod.lazyFromArrayDestructure();
      mod.lazyFromShadowedDestructure();
      mod.lazyFromForOf();
      mod.lazyFromForLet();
      mod.lazyFromSwitchLet();
      mod.lazyFromSwitchClauseVar();
      mod.lazyFromHoistedVar();
      mod.lazyFromGlobal();
      mod.lazyFromEnv();
      mod.nestedParam('a')();
      mod.lazyThis.build();
    });
    expect(found).toEqual([
      `lazy.ts:38:14: ${CANNOT_CHECK}`,
      `lazy.ts:41:14: ${CANNOT_CHECK}`,
      `lazy.ts:44:14: ${CANNOT_CHECK}`,
      `lazy.ts:47:14: ${CANNOT_CHECK}`,
      `lazy.ts:50:14: ${CANNOT_CHECK}`,
      `lazy.ts:53:14: ${CANNOT_CHECK}`,
      `lazy.ts:56:14: ${CANNOT_CHECK}`,
      `lazy.ts:59:14: ${CANNOT_CHECK}`,
      `lazy.ts:63:14: ${CANNOT_CHECK}`,
      `lazy.ts:67:14: ${CANNOT_CHECK}`,
      `lazy.ts:70:43: ${CANNOT_CHECK}`,
      `lazy.ts:74:58: ${CANNOT_CHECK}`,
      `lazy.ts:81:18: ${CANNOT_CHECK}`,
      `lazy.ts:89:18: ${CANNOT_CHECK}`,
      `lazy.ts:98:14: ${CANNOT_CHECK}`,
      `lazy.ts:102:14: ${CANNOT_CHECK}`,
      `lazy.ts:105:14: ${CANNOT_CHECK}`,
      `lazy.ts:108:20: ${CANNOT_CHECK}`,
      `lazy.ts:113:16: ${CANNOT_CHECK}`,
      `lazy.ts:117:73: ${CANNOT_CHECK}`,
      `lazy.ts:34:10: ${CANNOT_CHECK}`,
      String.raw`lazy.ts:30:25: /\.+$/ is polynomial`,
      'lazy.ts:108:16: /a+$/ is polynomial',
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
        parseMeasurement('fourty kg', { fuzzy: true });
        parseMeasurement('5 ft −11 in');
        parseMeasurement('five’ eleven”');
        parseMeasurement('5 ft—11 in');
      })
    ).toEqual([]);
  }, 120_000);
});
