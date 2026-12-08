import ts from 'typescript';

const IGNORED_PROPERTIES = new Set([
  'pos',
  'end',
  'id',
  'kind',
  'text',
  'escapedText',
  'flags',
  'modifierFlagsCache',
  'transformFlags',
  'multiLine',
  'numericLiteralFlags',
  'hasExtendedUnicodeEscape',
  'singleQuote',
]);
const SYNTAX_FLAGS = ts.NodeFlags.BlockScoped | ts.NodeFlags.GlobalAugmentation;

const withoutPositions = (key, value) => (key === 'pos' || key === 'end' ? undefined : value);

function directives(file) {
  const pragmas = [...(file.pragmas ?? [])].map(([name, value]) => [
    name,
    [value].flat().map(pragma => pragma.arguments),
  ]);
  const comments = (file.commentDirectives ?? []).map(({ range, type }) => [
    type,
    file.text.slice(range.end).trimStart().split('\n')[0].trim(),
  ]);
  return JSON.stringify({ pragmas, comments }, withoutPositions);
}

function shape(node) {
  let result = `(${node.kind}`;
  if (node.kind === ts.SyntaxKind.SourceFile) {
    result += directives(node);
  } else {
    if (typeof node.text === 'string') result += JSON.stringify(node.text);
    for (const key of Object.keys(node).sort()) {
      const value = node[key];
      if (!IGNORED_PROPERTIES.has(key) && ['string', 'number', 'boolean'].includes(typeof value)) {
        result += ` ${key}=${JSON.stringify(value)}`;
      }
    }
    if (node.flags & SYNTAX_FLAGS) result += ` flags=${node.flags & SYNTAX_FLAGS}`;
  }
  ts.forEachChild(node, child => {
    result += shape(child);
  });
  return `${result})`;
}

export function normalizeSource(path, text) {
  if (path.endsWith('.json')) return JSON.stringify(JSON.parse(text));
  if (!/\.[cm]?[jt]sx?$/.test(path)) return text;
  return shape(ts.createSourceFile(path, text, ts.ScriptTarget.Latest));
}
