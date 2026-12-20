import { readFileSync } from 'node:fs';
import { isAbsolute, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MESSAGE =
  'Remove this comment so the code speaks for itself. Allowed: public API JSDoc in src/, Stryker disable pragmas in src/, rule reason comments in eslint.config.js, pure /** @type {...} */ annotations in JS scripts, @ts-expect-error in tests, and shebangs.';

const CONTAINER_NODES = new Set([
  'Program',
  'TSInterfaceBody',
  'TSTypeLiteral',
  'BlockStatement',
  'ClassBody',
]);

function normalizePath(filename) {
  const rel = isAbsolute(filename) ? relative(ROOT, filename) : filename;
  return rel.replace(/\\/g, '/').replace(/^\.\//, '');
}

function readPublicExports() {
  const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  const map = new Map();
  const re = /export\s+(?:type\s+)?\{([^}]+)\}\s+from\s+['"]\.\/([^'"]+)['"]/g;
  for (const [, specifiers, moduleName] of index.matchAll(re)) {
    const file = moduleName.endsWith('.ts') ? `src/${moduleName}` : `src/${moduleName}.ts`;
    const names = map.get(file) ?? new Set();
    for (const part of specifiers.split(',')) {
      const cleaned = part.replace(/^\s*type\s+/, '').trim();
      if (!cleaned) continue;
      const local = cleaned.split(/\s+as\s+/)[0].trim();
      if (local) names.add(local);
    }
    map.set(file, names);
  }
  return map;
}

const PUBLIC_EXPORTS = readPublicExports();

function isJsFile(filePath) {
  return /\.[cm]?jsx?$/.test(filePath);
}

function isPureTypeAnnotation(comment) {
  if (comment.type !== 'Block') return false;
  const match = /^\*\s*@type\s+\{/.exec(comment.value);
  if (!match) return false;
  let depth = 0;
  let quote = '';
  let close = -1;
  for (let i = match[0].length - 1; i < comment.value.length; i++) {
    const ch = comment.value[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        close = i;
        break;
      }
    }
  }
  return close > match[0].length - 1 && /^\s*$/.test(comment.value.slice(close + 1));
}

function isEslintInlineConfig(comment) {
  if (comment.type === 'Block') {
    return /^\s*(?:eslint(?:-disable(?:-next-line|-line)?|-enable)?|globals?|exported)(?:\s|$)/.test(
      comment.value
    );
  }
  return comment.type === 'Line' && /^\s*eslint-disable-(?:next-)?line(?:\s|$)/.test(comment.value);
}

function isStrykerPragma(comment, filePath) {
  return (
    filePath.startsWith('src/') &&
    comment.type === 'Line' &&
    /^\s*Stryker disable\b/.test(comment.value)
  );
}

function isTsExpectError(comment, filePath) {
  return (
    filePath.startsWith('tests/') &&
    comment.type === 'Line' &&
    /^\s*@ts-expect-error(?:\b|$)/.test(comment.value)
  );
}

function isEslintConfigReason(comment, filePath) {
  return (
    filePath === 'eslint.config.js' &&
    comment.type === 'Line' &&
    !/^\s*eslint-disable\b/.test(comment.value)
  );
}

function nodeStartingAt(sourceCode, offset) {
  let node = sourceCode.getNodeByRangeIndex(offset);
  while (
    node?.parent &&
    !CONTAINER_NODES.has(node.parent.type) &&
    node.parent.range[0] === offset
  ) {
    node = node.parent;
  }
  return node;
}

function declaredNames(exportNode) {
  const { declaration } = exportNode;
  if (!declaration) return [];
  if (declaration.id?.name) return [declaration.id.name];
  if (declaration.type === 'VariableDeclaration') {
    return declaration.declarations
      .map(d => (d.id.type === 'Identifier' ? d.id.name : ''))
      .filter(Boolean);
  }
  return [];
}

function isExportedTypeMember(node) {
  if (node.type !== 'TSPropertySignature' && node.type !== 'TSMethodSignature') return false;
  let current = node.parent;
  while (current) {
    if (
      (current.type === 'TSInterfaceDeclaration' || current.type === 'TSTypeAliasDeclaration') &&
      (current.parent?.type === 'ExportNamedDeclaration' ||
        current.parent?.type === 'ExportDefaultDeclaration')
    ) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

function isPublicApiJsdoc(comment, filePath, sourceCode) {
  if (
    !filePath.startsWith('src/') ||
    comment.type !== 'Block' ||
    !comment.value.startsWith('*') ||
    comment.value.startsWith('**')
  ) {
    return false;
  }
  const next = sourceCode.getTokenAfter(comment, { includeComments: true });
  if (!next || next.type === 'Line' || next.type === 'Block') return false;
  const node = nodeStartingAt(sourceCode, next.range[0]);
  if (!node) return false;
  if (filePath === 'src/types.ts') {
    return (
      node.type === 'ExportNamedDeclaration' ||
      node.type === 'ExportDefaultDeclaration' ||
      isExportedTypeMember(node)
    );
  }
  if (filePath === 'src/index.ts') {
    return node.type === 'ExportNamedDeclaration' || node.type === 'ExportDefaultDeclaration';
  }
  const allowed = PUBLIC_EXPORTS.get(filePath);
  if (!allowed) return false;
  if (node.type === 'ExportNamedDeclaration') {
    return declaredNames(node).some(name => allowed.has(name));
  }
  return node.type === 'ExportDefaultDeclaration' && allowed.has('default');
}

function isAllowedComment(comment, filePath, sourceCode) {
  if (comment.type === 'Shebang') return true;
  if (isEslintInlineConfig(comment)) return true;
  if (isStrykerPragma(comment, filePath)) return true;
  if (isTsExpectError(comment, filePath)) return true;
  if (isEslintConfigReason(comment, filePath)) return true;
  if (isJsFile(filePath) && isPureTypeAnnotation(comment)) {
    return true;
  }
  return isPublicApiJsdoc(comment, filePath, sourceCode);
}

export default {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow non-essential code comments' },
    messages: { disallowed: MESSAGE },
    schema: [],
  },
  create(context) {
    const { sourceCode } = context;
    const filePath = normalizePath(context.filename);
    return {
      Program() {
        for (const comment of sourceCode.getAllComments()) {
          if (!isAllowedComment(comment, filePath, sourceCode)) {
            context.report({ loc: comment.loc, messageId: 'disallowed' });
          }
        }
      },
    };
  },
};
