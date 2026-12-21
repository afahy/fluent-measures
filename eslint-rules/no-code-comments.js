import { realpathSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('..', import.meta.url));

function publicSymbols(program) {
  if (!program) return new Set();
  const checker = program.getTypeChecker();
  function exportsOf(path) {
    const source = program.getSourceFile(path);
    const module = source && checker.getSymbolAtLocation(source);
    return module ? checker.getExportsOfModule(module) : [];
  }
  const api = [
    ...exportsOf('src/index.ts'),
    ...exportsOf('src/types.ts').filter(symbol => symbol.name === 'Match'),
  ];
  return new Set(
    api.map(symbol =>
      symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
    )
  );
}

function allowApiDocs(sourceCode, file, allowed) {
  const { program, getSymbolAtLocation } = sourceCode.parserServices;
  const symbols = publicSymbols(program);
  const isPublic = id => id && symbols.has(getSymbolAtLocation?.(id));

  function isApiDeclaration(declaration) {
    if (declaration.type === 'VariableDeclaration') {
      return declaration.declarations.some(({ id }) => isPublic(id));
    }
    return isPublic(declaration.id);
  }

  function allowDoc(node) {
    const comment = sourceCode.getCommentsBefore(node).findLast(item => !isStrykerDirective(item));
    if (comment?.type === 'Block' && /^\*[^*]/.test(comment.value)) allowed.add(comment);
  }

  for (const node of sourceCode.ast.body) {
    const declaration = node.declaration ?? node;
    const entryExport = file === 'src/index.ts' && node.type.startsWith('Export');
    if (!entryExport && !isApiDeclaration(declaration)) continue;
    allowDoc(node);
    if (declaration.type === 'TSInterfaceDeclaration') declaration.body.body.forEach(allowDoc);
    if (
      declaration.type === 'TSTypeAliasDeclaration' &&
      declaration.typeAnnotation.type === 'TSTypeLiteral'
    ) {
      declaration.typeAnnotation.members.forEach(allowDoc);
    }
  }
}

function isTypeAnnotation(value) {
  if (!value.startsWith('*') || !value.includes('@type')) return false;
  const file = ts.createSourceFile('type.js', `/*${value}*/ let x;`, ts.ScriptTarget.Latest, true);
  const [tag, extra] = ts.getJSDocTags(file.statements[0]);
  if (
    !tag ||
    extra ||
    !ts.isJSDocTypeTag(tag) ||
    tag.parent.comment ||
    tag.comment ||
    file.jsDocDiagnostics?.length
  )
    return false;
  const expression = tag.typeExpression?.getText();
  if (!expression?.startsWith('{')) return false;
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    false,
    ts.LanguageVariant.Standard,
    expression
  );
  for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
    if (token === ts.SyntaxKind.SingleLineCommentTrivia) return false;
  }
  return true;
}

function isStrykerDirective({ type, value }) {
  if (type !== 'Line') return false;
  const match = /^\s?Stryker (disable(?: next-line)?|restore) ([a-zA-Z, ]+)(?::(.*))?$/.exec(value);
  if (!match) return false;
  const [, action, names, reason] = match;
  if (!names.split(',').every(name => /^[a-zA-Z]+$/.test(name.trim()))) return false;
  return action === 'restore' ? reason === undefined : Boolean(reason?.trim());
}

function isException(comment, file) {
  const { type, value } = comment;
  if (type === 'Shebang') return true;
  if (type === 'Block') return /\.[cm]?jsx?$/.test(file) && isTypeAnnotation(value);
  if (file === 'eslint.config.js') return !/^\s*eslint-disable\b/.test(value);
  if (file.startsWith('src/')) return isStrykerDirective(comment);
  return /^tests\/.*\.[cm]?tsx?$/.test(file) && /^\s*@ts-expect-error(?:[\s:]|$)/.test(value);
}

export default {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      disallowed:
        'Remove this comment. Only public API docs, JS type annotations, tool directives and ESLint configuration reasons are allowed.',
    },
  },
  create({ cwd, filename, sourceCode, report }) {
    const path = resolve(realpathSync(cwd), relative(cwd, filename));
    const file = relative(root, path).replaceAll('\\', '/');
    return {
      Program() {
        const allowed = new Set(sourceCode.getInlineConfigNodes());
        if (file.startsWith('src/')) allowApiDocs(sourceCode, file, allowed);
        for (const comment of sourceCode.getAllComments()) {
          if (!allowed.has(comment) && !isException(comment, file)) {
            report({ loc: comment.loc, messageId: 'disallowed' });
          }
        }
      },
    };
  },
};
