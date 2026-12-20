import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { parseMeasurement, type ParseOptions } from '../src';

const page = readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');

function evaluate(source: string): unknown {
  return (new Function(`return (${source});`) as () => unknown)();
}

function callArgs(args: string): [string, ParseOptions?] {
  return evaluate(`[${args}]`) as [string, ParseOptions?];
}

function examples(html: string): { input: string; options?: ParseOptions; shown: unknown }[] {
  const pattern =
    /parseMeasurement\(([^)]*)\);\s*(?:\/\/ ✓ Returns:(.*)|\/\* ✓ Returns:([\s\S]*?)\*\/)/g;
  return [...html.matchAll(pattern)].map(([, args, line, block]) => {
    const [input, options] = callArgs(args);
    return { input, options, shown: evaluate(line || block) };
  });
}

describe('the docs page examples', () => {
  it('reads a result for each "✓ Returns" comment', () => {
    expect(examples(page).length).toBeGreaterThan(0);
    expect(examples(page)).toHaveLength(page.split('✓ Returns').length - 1);
  });

  it.each(examples(page))('returns what the page shows for $input with $options', example => {
    expect(parseMeasurement(example.input, example.options)).toEqual(example.shown);
  });
});

type Shown = { value: number; unit: string } | null;

type ShownCase = { label: string; input: string; options?: ParseOptions; shown: Shown };

function shownResult(isNull: boolean, html: string): Shown {
  const text = html.trim();
  if (isNull) {
    if (text !== 'null') throw new Error(`An "is-null" result shows "${text}"`);
    return null;
  }
  const match = /^<b>([^<]+)<\/b>\s*([^<\s]*)$/.exec(text);
  if (!match) throw new Error(`Can't read the result "${text}"`);
  return { value: Number(match[1]), unit: match[2] };
}

function short(input: string, options?: ParseOptions): Shown {
  const result = parseMeasurement(input, options);
  return result && { value: result.value, unit: result.unit ?? '' };
}

function shownCase(input: string, options: ParseOptions | undefined, shown: Shown): ShownCase {
  const result = shown ? `${shown.value} ${shown.unit}`.trim() : 'null';
  const call = `${JSON.stringify(input)} with ${options ? JSON.stringify(options) : 'no options'}`;
  return { label: `${result} for ${call}`, input, options, shown };
}

function callsIn(code: string): { name: string; input: string; options?: ParseOptions }[] {
  const source = ts.createSourceFile('example.ts', code, ts.ScriptTarget.Latest, true);
  const calls: { name: string; input: string; options?: ParseOptions }[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'parseMeasurement'
    ) {
      const [input, options] = callArgs(node.arguments.map(arg => arg.getText(source)).join(', '));
      const { parent } = node;
      const assigned = ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name);
      calls.push({ name: assigned ? parent.name.text : '', input, options });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return calls;
}

function heroRows(html: string): ShownCase[] {
  const list = /<dl class="demo-list"[^>]*>([\s\S]*?)<\/dl>/.exec(html)?.[1] ?? '';
  const row =
    /<dt>\s*<span class="demo-input">([^<]*)<\/span>\s*<span class="demo-opts( is-none)?"\s*>([\s\S]*?)<\/span\s*>\s*<\/dt>\s*<dd( class="is-null")?>\s*<svg[\s\S]*?<\/svg>\s*<span>([\s\S]*?)<\/span>\s*<\/dd>/g;
  return [...list.matchAll(row)].map(([, input, none, optionsHtml, isNull, result]) => {
    const keys = optionsHtml
      .split(/<[^>]*>/)
      .join('')
      .replace(/\s+/g, ' ');
    const options = none ? undefined : (evaluate(`{${keys}}`) as ParseOptions);
    return shownCase(input, options, shownResult(Boolean(isNull), result));
  });
}

function returnsBlocks(html: string): {
  calls: { name: string; input: string; options?: ParseOptions }[];
  summaries: { key: string; shown: Shown }[];
}[] {
  const pieces = html.split(/(<div class="returns(?:\s[^"]*)?"[^>]*>)/);
  const blocks: {
    calls: { name: string; input: string; options?: ParseOptions }[];
    summaries: { key: string; shown: Shown }[];
  }[] = [];
  for (let i = 1; i < pieces.length; i += 2) {
    const openingTag = pieces[i];
    if (openingTag.includes('data-full-object')) continue;
    const before = pieces[i - 1];
    const block = pieces[i + 1];
    const code = [...before.matchAll(/<code class="language-[\w-]+">([\s\S]*?)<\/code>/g)];
    const summary =
      /<p class="summary">\s*(?:<span class="summary-key">([^<]*)<\/span>)?<span( class="is-null")?>([\s\S]*?)<\/span\s*>/g;
    blocks.push({
      calls: code.flatMap(([, text]) => callsIn(text)),
      summaries: [...block.matchAll(summary)].map(([, key, isNull, result]) => ({
        key: (key as string | undefined) ?? '',
        shown: shownResult(Boolean(isNull), result),
      })),
    });
  }
  return blocks;
}

const rows = heroRows(page);
const blocks = returnsBlocks(page);

const summaryCases = [
  ...new Map(
    blocks
      .flatMap(({ calls, summaries }) =>
        summaries.flatMap(({ key, shown }) =>
          calls
            .filter(call => call.name === key)
            .map(({ input, options }) => shownCase(input, options, shown))
        )
      )
      .map(item => [item.label, item])
  ).values(),
];

describe('the short results on the docs page', () => {
  it('reads each row of the hero demo card', () => {
    expect(rows.length).toBeGreaterThan(0);
    expect(rows).toHaveLength(page.split('class="demo-input"').length - 1);
  });

  it('preserves the eight hero input/options/result triples in their curated order', () => {
    expect(rows.map(({ input, options, shown }) => ({ input, options, shown }))).toEqual([
      {
        input: '5\' 11"',
        options: { type: 'height', normalizedUnit: 'cm' },
        shown: { value: 180.34, unit: 'cm' },
      },
      { input: 'eighty kilograms', options: { type: 'weight' }, shown: { value: 80, unit: 'kg' } },
      { input: '5 foots 10 inc', options: { fuzzy: true }, shown: { value: 70, unit: 'in' } },
      { input: 'not a measurement', options: undefined, shown: null },
      {
        input: '150 lbs',
        options: { type: 'weight', normalizedUnit: 'kg' },
        shown: { value: 68.0388555, unit: 'kg' },
      },
      { input: 'five foot ten', options: { type: 'height' }, shown: { value: 70, unit: 'in' } },
      { input: '72,5 kg', options: undefined, shown: { value: 72.5, unit: 'kg' } },
      { input: '150-180 lbs', options: undefined, shown: null },
    ]);
  });

  it.each(rows.map(row => [row.label, row]))('the hero shows %s', (_, row) => {
    expect(short(row.input, row.options)).toEqual(row.shown);
  });

  it('reads each Returns summary and the calls that it is about', () => {
    expect.hasAssertions();
    expect(blocks.length).toBeGreaterThan(0);
    expect(blocks.flatMap(block => block.summaries)).toHaveLength(
      page.split('<p class="summary">').length - 1
    );
    for (const { calls, summaries } of blocks) {
      expect(calls.length).toBeGreaterThan(0);
      const keys = summaries.map(summary => summary.key);
      expect(new Set(keys).size).toBe(keys.length);
      expect([...new Set(calls.map(call => call.name))].sort()).toEqual([...keys].sort());
    }
  });

  it.each(summaryCases.map(item => [item.label, item]))('a summary shows %s', (_, item) => {
    expect(short(item.input, item.options)).toEqual(item.shown);
  });
});

function compactRows(html: string): ShownCase[] {
  const lists = [...html.matchAll(/<dl class="input-results"[^>]*>([\s\S]*?)<\/dl>/g)];
  const row =
    /<dt>\s*<code class="input-text">([^<]*)<\/code\s*>\s*(?:<code class="input-options">([^<]*)<\/code>)?\s*<\/dt>\s*<dd( class="is-null")?>([\s\S]*?)<\/dd>/g;
  return lists.flatMap(([, list]) =>
    [...list.matchAll(row)].map(([, input, options, isNull, result]) =>
      shownCase(
        input,
        options ? (evaluate(options) as ParseOptions) : undefined,
        shownResult(Boolean(isNull), result)
      )
    )
  );
}

const compact = compactRows(page);

describe('compact docs examples', () => {
  it('checks every displayed compact result', () => {
    expect(compact.length).toBeGreaterThan(0);
    expect(compact).toHaveLength(page.split('class="input-text"').length - 1);
  });

  it.each(compact.map(row => [row.label, row]))('shows %s', (_, row) => {
    expect(short(row.input, row.options)).toEqual(row.shown);
  });

  it.each([
    {
      input: '150 lbs',
      options: undefined,
      expected: {
        value: 150,
        unit: 'lb',
        type: 'weight',
        matches: [{ value: 150, unit: 'lb' }],
        raw: '150 lbs',
      },
    },
    {
      input: 'five foot ten',
      options: { type: 'height' } as const,
      expected: {
        value: 70,
        unit: 'in',
        type: 'height',
        matches: [
          { value: 5, unit: 'ft' },
          { value: 10, unit: 'in' },
        ],
        raw: 'five foot ten',
      },
    },
    { input: 'not a measurement', options: undefined, expected: null },
  ])('preserves the complete documented result for $input', ({ input, options, expected }) => {
    expect(compact.some(row => row.input === input)).toBe(true);
    expect(parseMeasurement(input, options)).toEqual(expected);
  });
});
