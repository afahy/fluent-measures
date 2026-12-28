import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker, type ResourceLimits } from 'node:worker_threads';
import { build } from 'tsup';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
let directory: string;

function runBuild(
  code: string,
  resourceLimits?: ResourceLimits,
  beforeImport = ''
): Promise<unknown> {
  const url = pathToFileURL(join(directory, 'index.js')).href;
  const script = `${beforeImport}import(${JSON.stringify(url)}).then(library => {
    require('node:worker_threads').parentPort.postMessage((${code})(library));
  });`;
  return new Promise((resolve, reject) => {
    const worker = new Worker(script, { eval: true, resourceLimits });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', status => {
      reject(new Error(`The worker stopped with status ${status} and no result`));
    });
  });
}

beforeAll(async () => {
  directory = realpathSync(mkdtempSync(join(tmpdir(), 'fluent-measures-huge-')));
  await build({
    config: false,
    entry: [join(root, 'src/index.ts')],
    format: 'esm',
    minify: true,
    treeshake: true,
    silent: true,
    outDir: directory,
  });
}, 60_000);

afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

it.each([0, 4])('releases caller options with cache size %i', async cacheSize => {
  const result = await runBuild(`({ createMeasurementParser }) => {
    const { queryObjects } = require('node:v8');
    class Options {
      cacheSize = ${cacheSize};
      data = new Uint8Array(256 * 1024);
      get maxLength() { return this.data.length; }
    }
    const makeParser = () => createMeasurementParser(new Options());
    const parse = makeParser();
    return [queryObjects(Options), parse('175 cm')?.value];
  }`);
  expect(result).toEqual([0, 175]);
});

describe('inputs of millions of characters in the built package', () => {
  it('releases the normalized text after reading a large measurement', async () => {
    const result = await runBuild(`({ parseMeasurement }) => {
      const value = parseMeasurement('ABOUT ' + '0'.repeat(16_000_000) + '5 KG', {
        maxLength: Infinity,
      })?.value;
      return [value, RegExp.input.length];
    }`);
    expect(result).toEqual([5, 0]);
  }, 60_000);

  it.each([
    [
      'comma groups',
      [
        ["'1' + ',000'.repeat(6_000_000) + ' kg'", null],
        ["'0' + ',000'.repeat(5_999_999) + ',001 kg'", '1 kg'],
        ["'0' + ',000'.repeat(6_000_000) + ',5 kg'", '0.5 kg'],
      ],
    ],
    [
      'letters',
      [
        ["'я'.repeat(4_300_000)", null],
        ["'”' + 'a'.repeat(4_300_000)", null],
        ["' ”' + 'a'.repeat(4_300_000)", null],
        ["'a' + '0'.repeat(8_500_000) + '′'", null],
        ["'5 kg ' + 'ā'.repeat(4_300_000)", null],
      ],
    ],
    [
      'digits',
      [
        ["'”' + '1'.repeat(8_600_000)", null],
        ["' ”' + '1'.repeat(8_600_000)", null],
        ["'0'.repeat(8_500_000) + '5′'", '5 ft'],
        ["'０'.repeat(8_500_000) + '5 kg'", '5 kg'],
        ["'0'.repeat(8_500_000) + '5㎏'", '5 kg'],
      ],
    ],
    [
      'fraction digits',
      [
        ["'1/' + '0'.repeat(9_000_000) + '2′'", '0.5 ft'],
        ["'1/' + '0'.repeat(9_000_000) + '2″'", '0.5 in'],
        ["'0'.repeat(9_000_000) + '1⁄2 kg'", '0.5 kg'],
        ["'0'.repeat(9_000_000) + '1/2 ｋｇ'", '0.5 kg'],
        ["'0'.repeat(9_000_000) + '5↉ kg'", '5 kg'],
        ["'5 ' + '1'.repeat(9_000_000) + ' ↉ kg'", null],
      ],
    ],
  ] as [string, [string, string | null][]][])(
    'reads long runs of %s without an error',
    { timeout: 60_000 },
    async (_name, cases) => {
      const results = await runBuild(`({ parseMeasurement }) =>
        [${cases.map(([input]) => `() => ${input}`).join()}].map(input => {
          try {
            const result = parseMeasurement(input(), { maxLength: Infinity });
            return result && result.value + ' ' + result.unit;
          } catch (error) {
            return String(error);
          }
        })`);
      expect(results).toEqual(cases.map(([, expected]) => expected));
    }
  );

  it('keeps no result objects in a columnar parse', { timeout: 60_000 }, async () => {
    const results = await runBuild(
      `({ parseMeasurementsColumnar }) => {
        const rows = 1_000_000;
        const { values, units, types } = parseMeasurementsColumnar(
          new Array(rows).fill('5 ft 11 in')
        );
        return [values, units, types].map(column => [
          column.length,
          column.every(item => item === column[0]),
          column[0],
        ]);
      }`,
      { maxOldGenerationSizeMb: 64 }
    );
    expect(results).toEqual([
      [1_000_000, true, 71],
      [1_000_000, true, 2],
      [1_000_000, true, 1],
    ]);
  });
});

describe('long inputs with a small heap in the built package', () => {
  it.each([
    ['letters outside ASCII', "'я'.repeat(1_500_000)", null],
    [
      'combining marks after a padded weight',
      "'0'.repeat(81_100) + '5 kg ' + '\u0301'.repeat(262_144)",
      null,
    ],
    ['curly marks', "'1’'.repeat(750_000)", null],
    ['units joined to digits', "'foot5 '.repeat(250_000)", null],
    ['spoken digits', "'five point seven ' + 'zero '.repeat(350_000) + 'kg'", '5.7 kg'],
    ['digits after point', "'kg: five point seven' + ' 0'.repeat(750_000)", '5.7 kg'],
  ])('reads long runs of %s with 24 MiB', { timeout: 60_000 }, async (_name, input, expected) => {
    const result = await runBuild(
      `({ parseMeasurement }) => {
        const result = parseMeasurement(${input}, { maxLength: Infinity });
        return result && result.value + ' ' + result.unit;
      }`,
      { maxOldGenerationSizeMb: 24 }
    );
    expect(result).toBe(expected);
  });
});

describe('numeric properties on Object.prototype before the import of the built package', () => {
  it.each([
    [0, "'o'"],
    [1, 'true'],
    [2, "'r'"],
    [3, 'true'],
  ])('ignores the property %i with the value %s', { timeout: 60_000 }, async (index, value) => {
    const inputs = ['5 k', '5 fo', '5 mete', '5 kilogrm', '5’', 'five’ eleven”'];
    const results = await runBuild(
      `({ createMeasurementParser }) => {
        const parse = createMeasurementParser({ fuzzy: true, cacheSize: 9 });
        const read = () => ${JSON.stringify(inputs)}.map(input => {
          const result = parse(input);
          return result && result.value + ' ' + result.unit;
        });
        const whilePresent = [read(), read()];
        delete Object.prototype[${index}];
        return [...whilePresent, read()];
      }`,
      undefined,
      `Object.prototype[${index}] = ${value};`
    );
    const expected = [null, null, '5 m', '5 kg', '5 ft', '71 in'];
    expect(results).toEqual([expected, expected, expected]);
  });
});
