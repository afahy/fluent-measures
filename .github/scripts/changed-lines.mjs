import { createRequire } from 'node:module';

export function revisions(base, { fromMergeBase }) {
  return fromMergeBase ? [`${base}...HEAD`] : [base, 'HEAD'];
}

const GIT_OUTPUT_VARIABLES = new Set([
  'GIT_LITERAL_PATHSPECS',
  'GIT_GLOB_PATHSPECS',
  'GIT_NOGLOB_PATHSPECS',
  'GIT_ICASE_PATHSPECS',
  'GIT_DIFF_OPTS',
]);

export function gitEnvironment(env) {
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => !GIT_OUTPUT_VARIABLES.has(name))
  );
}

export function decodeNames(output) {
  const strict = new TextDecoder('utf-8', { fatal: true });
  const loose = new TextDecoder('utf-8');
  /** @type {string[]} */
  const names = [];
  /** @type {string[]} */
  const invalid = [];
  for (let start = 0; start < output.length; ) {
    let end = output.indexOf(0, start);
    if (end === -1) end = output.length;
    if (end > start) {
      const bytes = output.subarray(start, end);
      try {
        names.push(strict.decode(bytes));
      } catch {
        invalid.push(loose.decode(bytes));
      }
    }
    start = end + 1;
  }
  return { names, invalid };
}

export function isSourceFile(file) {
  return file.endsWith('.ts') && !file.endsWith('.d.ts');
}

export function isUnmutatedCode(file) {
  return (
    /\.(?:[cm]?[jt]s|[jt]sx)$/.test(file) && !isSourceFile(file) && !/\.d\.[cm]?ts$/.test(file)
  );
}

export function controlPaths(files) {
  return files.filter(file => /[\p{Cc}\u2028\u2029]/u.test(file));
}

export function backslashPaths(files) {
  return files.filter(file => file.includes('\\'));
}

export function hunkRanges(diff) {
  /** @type {Array<[number, number]>} */
  const ranges = [];
  for (const [, from, count = '1'] of diff.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)) {
    if (Number(count) > 0) ranges.push([Number(from), Number(from) + Number(count) - 1]);
  }
  return ranges;
}

function escapedSeparators(source) {
  const escaped = new Set();
  if (!/\\[\u2028\u2029]/.test(source)) return escaped;
  /** @type {typeof import('typescript')} */
  const ts = createRequire(import.meta.url)('typescript');
  const file = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true);
  /** @type {import('typescript').Node[]} */
  const stack = [file];
  for (let node = stack.pop(); node; node = stack.pop()) {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      for (let at = node.getStart(file); at < node.end; at++) {
        if (source[at] !== '\\') continue;
        at++;
        if (source[at] === '\u2028' || source[at] === '\u2029') escaped.add(at);
      }
    } else {
      ts.forEachChild(node, child => {
        stack.push(child);
      });
    }
  }
  return escaped;
}

function gitPositions(source) {
  const escaped = escapedSeparators(source);
  const starts = [{ line: 1, column: 0 }];
  let line = 1;
  let gitStart = 0;
  for (const match of source.matchAll(/\r\n|[\r\n\u2028\u2029]/g)) {
    if (escaped.has(match.index)) continue;
    const at = match.index + match[0].length;
    if (match[0].endsWith('\n')) {
      line++;
      gitStart = at;
    }
    starts.push({ line, column: at - gitStart });
  }
  return point => {
    const start = starts[point.line - 1];
    return start ? { line: start.line, column: start.column + point.column } : point;
  };
}

function changedMutants(report, changed) {
  return Object.entries(report.files).flatMap(([file, { source = '', mutants }]) => {
    const ranges = changed.get(file) ?? [];
    if (ranges.length === 0) return [];
    const position = gitPositions(source);
    return mutants.flatMap(mutant => {
      const location = {
        start: position(mutant.location.start),
        end: position(mutant.location.end),
      };
      return ranges.some(([from, to]) => location.start.line <= to && location.end.line >= from)
        ? [{ file, mutant: { ...mutant, location } }]
        : [];
    });
  });
}

export function unkilledMutants(report, changed) {
  return changedMutants(report, changed)
    .filter(({ mutant }) => mutant.status === 'Survived' || mutant.status === 'NoCoverage')
    .map(({ file, mutant }) => ({
      file,
      line: mutant.location.start.line,
      column: mutant.location.start.column,
      mutator: mutant.mutatorName,
      replacement: mutant.replacement ?? '',
      status: /** @type {'Survived' | 'NoCoverage'} */ (mutant.status),
    }));
}

const DEFAULT_IGNORE_REASON = 'Ignored using a comment';

export function unexplainedIgnores(report, changed) {
  return changedMutants(report, changed)
    .filter(
      ({ mutant }) =>
        mutant.status === 'Ignored' &&
        (!mutant.statusReason?.trim() || mutant.statusReason === DEFAULT_IGNORE_REASON)
    )
    .map(({ file, mutant }) => ({
      file,
      line: mutant.location.start.line,
      column: mutant.location.start.column,
      mutator: mutant.mutatorName,
    }));
}

const DIRECTIVE = /^\s?Stryker disable(?: next-line)? [a-zA-Z, ]+(?::(.+))?/;

function comments(source) {
  /** @type {typeof import('typescript')} */
  const ts = createRequire(import.meta.url)('typescript');
  const file = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true);
  /** @type {Map<number, import('typescript').CommentRange>} */
  const ranges = new Map();
  /** @type {import('typescript').Node[]} */
  const stack = [file];
  for (let node = stack.pop(); node; node = stack.pop()) {
    const children = node.getChildren(file).filter(child => child.kind !== ts.SyntaxKind.JSDoc);
    for (const child of children) stack.push(child);
    if (children.length > 0) continue;
    for (const range of [
      ...(ts.getLeadingCommentRanges(source, node.pos) ?? []),
      ...(ts.getTrailingCommentRanges(source, node.end) ?? []),
    ]) {
      ranges.set(range.pos, range);
    }
  }
  return [...ranges.values()].map(({ pos, end, kind }) => {
    const text = source.slice(
      pos + 2,
      kind === ts.SyntaxKind.MultiLineCommentTrivia && source.endsWith('*/', end) ? end - 2 : end
    );
    return { at: pos + 2 + Math.max(text.indexOf('Stryker'), 0), text };
  });
}

export function reasonlessDirectives(source, ranges) {
  return directiveLines(source, ranges).lines;
}

export function directiveLines(source, ranges) {
  const changed = (/** @type {number} */ line) =>
    ranges.some(([from, to]) => line >= from && line <= to);
  const sourceLines = source.split('\n');
  if (!sourceLines.some((text, index) => changed(index + 1) && text.includes('Stryker'))) {
    return { lines: [], parsed: true };
  }
  /** @type {Array<{ at: number, text: string }>} */
  let found;
  try {
    found = comments(source);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return {
      lines: sourceLines.flatMap((text, index) =>
        changed(index + 1) && text.includes('Stryker disable') ? [index + 1] : []
      ),
      parsed: false,
    };
  }
  const offsets = found
    .filter(({ text }) => {
      const directive = DIRECTIVE.exec(text);
      return directive !== null && !directive[1]?.trim();
    })
    .map(({ at }) => at)
    .sort((a, b) => a - b);
  /** @type {Set<number>} */
  const lines = new Set();
  let line = 1;
  let next = source.indexOf('\n');
  for (const at of offsets) {
    for (; next !== -1 && next < at; next = source.indexOf('\n', next + 1)) line++;
    if (changed(line)) lines.add(line);
  }
  return { lines: [...lines].sort((a, b) => a - b), parsed: true };
}
