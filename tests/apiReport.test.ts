import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { apiReport, REPORT, WASM_REPORT } from '../.github/scripts/api-report.mjs';

describe('apiReport', () => {
  it('removes comments and formats the declarations as Prettier does', async () => {
    const built = [
      'interface Options {',
      '    /** The unit. */',
      '    unit?: "ft" | "in";',
      '}',
      '// A line comment.',
      'declare function parse(input: string, options?: Options): number | null;',
      '',
      'export { type Options, parse };',
      '',
    ].join('\n');
    await expect(apiReport(built)).resolves.toBe(
      [
        'interface Options {',
        "  unit?: 'ft' | 'in';",
        '}',
        'declare function parse(input: string, options?: Options): number | null;',
        'export { type Options, parse };',
        '',
      ].join('\n')
    );
  });

  it('keeps each change to a type', async () => {
    const before = await apiReport(
      'interface Options {\n  unit?: string;\n}\nexport { type Options };\n'
    );
    const after = await apiReport(
      'interface Options {\n  unit: string;\n}\nexport { type Options };\n'
    );
    expect(after).not.toBe(before);
  });

  it('gives the committed report for the committed report', async () => {
    const committed = readFileSync(REPORT, 'utf8');
    await expect(apiReport(committed)).resolves.toBe(committed);
    const wasmCommitted = readFileSync(WASM_REPORT, 'utf8');
    await expect(apiReport(wasmCommitted, WASM_REPORT)).resolves.toBe(wasmCommitted);
  });
});
