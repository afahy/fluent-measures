import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('..', import.meta.url));

function publicSymbols(program) {
  const entry = program?.getSourceFile('src/index.ts');
  if (!entry) return new Set();
  const checker = program.getTypeChecker();
  const module = checker.getSymbolAtLocation(entry);
  if (!module) return new Set();
  return new Set(
    checker
      .getExportsOfModule(module)
      .map(symbol =>
        symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
      )
  );
}

function allowApiDocs(sourceCode, file, allowed) {
  const { program, getSymbolAtLocation } = sourceCode.parserServices;
  const symbols = publicSymbols(program);
  const isPublic = id => id && symbols.has(getSymbolAtLocation?.(id));

  function isApiExport(declaration) {
    if (file === 'src/index.ts') return true;
    if (!declaration) return false;
    if (declaration.type === 'VariableDeclaration') {
      return declaration.declarations.some(({ id }) => isPublic(id));
    }
    if (
      file === 'src/types.ts' &&
      ['TSInterfaceDeclaration', 'TSTypeAliasDeclaration'].includes(declaration.type)
    ) {
      return true;
    }
    return isPublic(declaration.id);
  }

  function allowDoc(node) {
    const comment = sourceCode.getCommentsBefore(node).at(-1);
    if (comment?.type === 'Block' && /^\*[^*]/.test(comment.value)) allowed.add(comment);
  }

  for (const node of sourceCode.ast.body) {
    if (node.type !== 'ExportNamedDeclaration' && node.type !== 'ExportDefaultDeclaration')
      continue;
    const { declaration } = node;
    if (!isApiExport(declaration)) continue;
    allowDoc(node);
    if (declaration?.type === 'TSInterfaceDeclaration') declaration.body.body.forEach(allowDoc);
    if (
      declaration?.type === 'TSTypeAliasDeclaration' &&
      declaration.typeAnnotation.type === 'TSTypeLiteral'
    ) {
      declaration.typeAnnotation.members.forEach(allowDoc);
    }
  }
}

function isTypeAnnotation(value) {
  const match = /^\*\s*@type\s+(\{[\s\S]+\})\s*$/.exec(value);
  if (!match) return false;
  const file = ts.createSourceFile('type.js', `/*${value}*/ let x;`, ts.ScriptTarget.Latest, true);
  const [tag] = ts.getJSDocTags(file.statements[0]);
  return tag && ts.isJSDocTypeTag(tag) && tag.typeExpression?.getText(file) === match[1];
}

function isException({ type, value }, file) {
  if (type === 'Shebang') return true;
  if (type === 'Block') return /\.[cm]?jsx?$/.test(file) && isTypeAnnotation(value);
  if (file === 'eslint.config.js') return !/^\s*eslint-disable\b/.test(value);
  if (file.startsWith('src/'))
    return /^\s?Stryker disable (?:next-line )?[\w, ]+:\s*\S/.test(value);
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
  create({ filename, sourceCode, report }) {
    const file = relative(root, filename).replaceAll('\\', '/');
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
