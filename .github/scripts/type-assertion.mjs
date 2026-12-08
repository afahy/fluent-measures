import ts from 'typescript';

const UNUSED_EXPECT_ERROR = 'TS2578';
const ASSERTIONS = new Set(['expectTypeOf', 'assertType']);

function chainStart(node) {
  while (
    ts.isCallExpression(node) ||
    ts.isPropertyAccessExpression(node) ||
    ts.isElementAccessExpression(node) ||
    ts.isNonNullExpression(node)
  ) {
    node = node.expression;
  }
  return ts.isIdentifier(node) ? node.text : undefined;
}

export function isTypeAssertionError(path, text, { line, column, code }) {
  if (code === UNUSED_EXPECT_ERROR) return true;
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const position = file.getPositionOfLineAndCharacter(line - 1, column - 1);
  const inAssertion = node => {
    if (position < node.getStart(file) || position >= node.end) return false;
    if (ts.isCallExpression(node) && ASSERTIONS.has(chainStart(node.expression))) return true;
    return ts.forEachChild(node, inAssertion) ?? false;
  };
  return ts.forEachChild(file, inAssertion) ?? false;
}
