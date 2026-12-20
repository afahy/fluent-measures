# fluent-measures

[![CI](https://github.com/afahy/fluent-measures/actions/workflows/ci.yml/badge.svg)](https://github.com/afahy/fluent-measures/actions/workflows/ci.yml)
[![npm version](https://badge.fury.io/js/%40afahy%2Ffluent-measures.svg)](https://badge.fury.io/js/%40afahy%2Ffluent-measures)
[![Bundle Size](https://img.shields.io/bundlephobia/minzip/@afahy/fluent-measures)](https://bundlephobia.com/package/@afahy/fluent-measures)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/afahy/fluent-measures/blob/main/LICENSE)

A TypeScript library that reads a height or a weight from everyday text, such as `5' 11"` or
`eighty kilograms`, and returns its value, unit and measurement type.

Use it to read measurements that people type, for example in health apps, fitness trackers and
web forms. The result is `null` when the complete entry is unsupported, incomplete or ambiguous.
Your app can then ask the person again.

[Documentation](https://afahy.github.io/fluent-measures/) ·
[Markdown reference](https://afahy.github.io/fluent-measures/README.md) ·
[Agent index (llms.txt)](https://afahy.github.io/fluent-measures/llms.txt)

## Documentation for your version

The public documentation identifies the exact published npm version and verified source revision
that it describes. npm may have a newer release while its documentation is being verified. This
repository's README and parsing rules describe the checked-out source, which can be unreleased.

Find your installed version with `npm ls @afahy/fluent-measures` in your app (or `pnpm list` /
`yarn why` with the same package name). Select that exact version from the
[verified documentation versions](https://afahy.github.io/fluent-measures/versions.json), then
follow its `versions/<version>/README.md` and `versions/<version>/PARSING.md` URLs. These references
retain their meaning across later deployments. Only complete verified sets appear in the index;
an absent version does not use the current site's specification as a substitute.

Releases use `v<version>` tags in the
[repository's tag list](https://github.com/afahy/fluent-measures/tags). For version **0.2.0**, use
the [tagged README](https://github.com/afahy/fluent-measures/blob/v0.2.0/README.md) and
[tagged parsing rules](https://github.com/afahy/fluent-measures/blob/v0.2.0/PARSING.md), or their
[raw README](https://raw.githubusercontent.com/afahy/fluent-measures/v0.2.0/README.md) and
[raw parsing rules](https://raw.githubusercontent.com/afahy/fluent-measures/v0.2.0/PARSING.md).
The [tagged package manifest](https://github.com/afahy/fluent-measures/blob/v0.2.0/package.json)
confirms version 0.2.0. When following links inside an older README, stay on that tag: its links
to `main` are not pinned to the release.

For another version, first inspect its tag's file list and package manifest. Older tags
`v0.1.0` and `v0.1.1` have a README but no `PARSING.md`. They also have historical metadata
mismatches: `v0.1.0` names the unscoped package, and `v0.1.1` still declares version 0.1.0.
For those versions, use the README shipped in your installed package as the release reference;
do not treat the current parsing rules as their specification.

## Features

- Reads heights and weights in `ft`, `in`, `cm`, `m`, `lb` and `kg`
- Reads numbers in digits or in words, as in `5' 11"`, `five feet eleven inches` and
  `one hundred fifty pounds`
- Reads thousands separators and decimal commas, as in `1,000 lbs` and `72,5 kg`
- Reads unit names with one spelling error when you set `fuzzy: true`, as in `5 foot 11 inc`
- Converts the result to the unit that you set in `normalizedUnit`
- Creates reusable parsers with upfront option checks and optional bounded caching
  (`createMeasurementParser`)
- Parses batches into arrays (`parseMeasurements`) or compact typed arrays
  (`parseMeasurementsColumnar`) with one shared options check
- Has no dependencies
- Is at most 9.0 kB for ESM and 9.0 kB for CommonJS, minified and compressed with Brotli; CI
  enforces these limits
- Supports ESM and CommonJS

## Installation

```bash
npm install @afahy/fluent-measures
```

You can also use `yarn add` or `pnpm add`.

## Usage

```typescript
import { parseMeasurement } from '@afahy/fluent-measures';
```

In CommonJS, use `require`:

```javascript
const { parseMeasurement } = require('@afahy/fluent-measures');
```

The unit in the text shows whether it is a height or a weight, so these calls need no options:

```typescript
parseMeasurement('6 ft');
// { value: 6, unit: 'ft', type: 'height', matches: [{ value: 6, unit: 'ft' }], raw: '6 ft' }

parseMeasurement('150 lbs');
// { value: 150, unit: 'lb', type: 'weight', matches: [{ value: 150, unit: 'lb' }], raw: '150 lbs' }
```

A height in feet and inches gives the total in inches, and `matches` lists each part:

```typescript
parseMeasurement('five foot ten', { type: 'height' });
// { value: 70, unit: 'in', type: 'height', matches: [{ value: 5, unit: 'ft' }, { value: 10, unit: 'in' }], raw: 'five foot ten' }
```

Set `type` when a field expects one kind of measurement, such as a weight. A single measurement
must have that kind, so a height typed into a weight field returns `null`. A complete height/weight pair
requires `type` or `normalizedUnit` to select one; an invalid part rejects the whole entry:

```typescript
parseMeasurement('eighty kilograms', { type: 'weight' });
// { value: 80, unit: 'kg', type: 'weight', matches: [{ value: 80, unit: 'kg' }], raw: 'eighty kilograms' }
```

Set `normalizedUnit` to get the result in the unit that you store. `matches` keeps each part in
its unit from the text:

```typescript
parseMeasurement('5\' 11"', { type: 'height', normalizedUnit: 'cm' });
// { value: 180.34, unit: 'cm', type: 'height', matches: [{ value: 5, unit: 'ft' }, { value: 11, unit: 'in' }], raw: '5\' 11"' }

parseMeasurement('150 lbs', { type: 'weight', normalizedUnit: 'kg' });
// { value: 68.0388555, unit: 'kg', type: 'weight', matches: [{ value: 150, unit: 'lb' }], raw: '150 lbs' }
```

People sometimes type only a number, for example in a calculator field labeled “Height (in)”.
Set `defaultUnit` to that field's source unit. Written units take precedence; `normalizedUnit`
only chooses the output unit and measurement type. It never supplies a source unit:

```typescript
parseMeasurement('72', { defaultUnit: 'in' });
// { value: 72, unit: 'in', type: 'height', matches: [{ value: 72, unit: 'in' }], raw: '72' }
```

Set `fuzzy: true` to read unit names that have one spelling error:

```typescript
parseMeasurement('5 foots 10 inc', { fuzzy: true });
// { value: 70, unit: 'in', type: 'height', matches: [{ value: 5, unit: 'ft' }, { value: 10, unit: 'in' }], raw: '5 foots 10 inc' }
```

Text with no measurement returns `null`, so check the result before you use it:

```typescript
parseMeasurement('not a measurement');
// null
```

When you parse many inputs with the same options, create a reusable parser once with
`createMeasurementParser`. It validates options upfront and optionally enables a per-parser
bounded cache:

```typescript
import { createMeasurementParser } from '@afahy/fluent-measures';

const parseWeight = createMeasurementParser({
  type: 'weight',
  normalizedUnit: 'kg',
  cacheSize: 256,
});

parseWeight('180 lbs');
// { value: 81.6466266, unit: 'kg', type: 'weight', matches: [{ value: 180, unit: 'lb' }], raw: '180 lbs' }
```

For columns or arrays of strings, use `parseMeasurements` to validate options once and return an
array of results, or `parseMeasurementsColumnar` to write values, unit codes and type codes into
compact typed arrays:

```typescript
import {
  parseMeasurements,
  parseMeasurementsColumnar,
  UNIT_CODES,
  TYPE_CODES,
} from '@afahy/fluent-measures';

parseMeasurements(['175 cm', '5\' 11"', 'invalid'], {
  type: 'height',
  normalizedUnit: 'cm',
});
// [
//   { value: 175, unit: 'cm', type: 'height', matches: [{ value: 175, unit: 'cm' }], raw: '175 cm' },
//   { value: 180.34, unit: 'cm', type: 'height', matches: [{ value: 5, unit: 'ft' }, { value: 11, unit: 'in' }], raw: '5\' 11"' },
//   null,
// ]

const columns = parseMeasurementsColumnar(['175 cm', '180 lbs', 'invalid']);
// columns.values -> Float64Array [175, 180, NaN]
// columns.units  -> Uint8Array [UNIT_CODES.cm, UNIT_CODES.lb, UNIT_CODES.none]
// columns.types  -> Uint8Array [TYPE_CODES.height, TYPE_CODES.weight, TYPE_CODES.none]
```

## API reference

### `parseMeasurement(input, options?): ParsedValue | null`

Reads one height or weight from a string.

#### Parameters

- `input: string`: the text to read, for example "6 ft", "150 lbs" or "180 cm"
- `options?: ParseOptions`: optional settings

#### `ParseOptions`

```typescript
interface ParseOptions {
  // The largest raw input.length before trimming or parsing; defaults to 1000.
  // Must be a number >= 1, or Infinity for no limit. Other values throw.
  maxLength?: number;

  // The measurement type to return from a valid complete entry
  type?: 'height' | 'weight';

  // Read a unit name with one spelling error, such as foots or ponds. Without it, a unit name
  // must be exact. Must be true or false when supplied.
  fuzzy?: boolean;

  // Source unit for one complete number with no unit. Without it, a bare number returns null.
  // Written units win. No magnitude guessing: 1.8 with defaultUnit: 'cm' means 1.8 cm.
  // Must agree with the dimension selected by type or normalizedUnit, when supplied.
  defaultUnit?: 'ft' | 'in' | 'cm' | 'm' | 'lb' | 'kg';

  // The unit of the result. It also selects the measurement type from a valid complete entry.
  // A type that contradicts it throws an error. Shorthand such as 5-11 still needs type.
  // This option never supplies a source unit for a bare number.
  normalizedUnit?: 'ft' | 'in' | 'cm' | 'm' | 'lb' | 'kg';
}
```

For string input, these checks run before raw length or text: the options object shape,
`maxLength`, `type`, `normalizedUnit`, `defaultUnit`, `fuzzy`, retired options, then dimension
conflicts. Invalid values for those checks throw, even for empty or overlong strings. Non-string
runtime input returns `null` before reading options. Empty strings and null values for `type` or `normalizedUnit` count as absent;
`defaultUnit` must be one of the six canonical units when defined, so null remains invalid.

Migration: remove `allowUnqualified` and `inferUnit`. Either retired option throws when its value
is defined, including `false`; an explicitly `undefined` property is absent. Replace imperial
height/weight inference with `defaultUnit: 'in'`/`'lb'`, metric weight with `'kg'`, and choose
`'m'` or `'cm'` explicitly for height. The parser no longer guesses meters below 3. A default
applies only to an entire unwrapped number, including supported fractions or number words.

`fuzziness` is retired too. Any defined value throws, including `0` and `Infinity`; an explicitly
`undefined` property is absent. Replace `fuzziness: 1` or `2` with `fuzzy: true`, and remove
`fuzziness: 0`. `fuzzy` reads one spelling error, so most unit names with two errors return
`null`. PARSING.md lists the few reviewed typos that `fuzzy` reads beyond that, such as `kilgrm`
and the number word `fourty`.

#### `ParsedValue`

```typescript
interface ParsedValue {
  // The value of the measurement
  value: number;

  // The unit of the value
  unit: 'ft' | 'in' | 'cm' | 'm' | 'lb' | 'kg' | null;

  // The measurement type
  type: 'height' | 'weight';

  // Each part of the measurement in its unit from the text, as 5 ft and 11 in for 5' 11"
  matches: Array<{
    value: number;
    unit: 'ft' | 'in' | 'cm' | 'm' | 'lb' | 'kg' | null;
  }>;

  // The input text
  raw: string;
}
```

### `createMeasurementParser(options?): MeasurementParser`

Creates a reusable parser with options validated once at creation time and an optional per-parser
bounded cache. Every call returns the same result as `parseMeasurement(input, options)`.

#### Parameters

- `options?: CreateMeasurementParserOptions`: optional settings

#### `CreateMeasurementParserOptions`

Extends `ParseOptions` with optional caching settings:

```typescript
interface CreateMeasurementParserOptions extends ParseOptions {
  // Maximum number of unique inputs to cache on this parser. Defaults to 0 (disabled).
  // Must be a non-negative safe integer; other values throw.
  cacheSize?: number;

  // Maximum raw input.length eligible for caching. Defaults to 64.
  // Must be a positive safe integer; other values throw.
  // Longer inputs still parse normally without being cached.
  maxCachedInputLength?: number;
}
```

#### `MeasurementParser`

```typescript
type MeasurementParser = (input: string) => ParsedValue | null;
```

`createMeasurementParser` validates all `ParseOptions` first (in the same order as
`parseMeasurement`), then `cacheSize` and `maxCachedInputLength`. Invalid options throw at
creation time, even when `cacheSize` is omitted or `0`. Mutating the `options` object after
creating the parser has no effect.

When `cacheSize` is greater than `0`, the parser keeps a private `Map` bounded to at most
`cacheSize` entries and evicts the oldest inserted entry when full. Only strings whose raw
`input.length` is at most `Math.min(maxCachedInputLength, maxLength)` are cached (including
`null` results); longer strings and non-string runtime inputs bypass the cache. Each returned
`ParsedValue` is a fresh clone (on both misses and hits), so mutating a returned object or its
`matches` array never corrupts cached entries.

### `parseMeasurements(inputs, options?): (ParsedValue | null)[]`

Reads heights or weights from an array of strings with one shared options validation pass.

- `inputs: readonly string[]`: array of entries to read. Non-array `inputs` throws `TypeError`
  before reading `options`.
- `options?: ParseOptions`: optional settings validated once for the entire batch, even when
  `inputs` is empty or contains non-string elements.
- Returns a dense array of the same length where each entry matches `parseMeasurement(inputs[i], options)`.
  Elements are read via standard index access (`inputs[i]`), so non-string values and unset
  elements (such as ordinary sparse array holes) return `null`.

### `parseMeasurementsColumnar(inputs, options?): MeasurementColumns`

Reads heights or weights from an array of strings into compact typed arrays without allocating
per-row result objects on the ASCII fast path (short ASCII unit forms allocate no per-row V8 heap;
longer ASCII aliases such as `pounds` slice and lowercase the unit token during lookup).

- `inputs: readonly string[]`: array of entries to read. Non-array `inputs` throws `TypeError`
  before reading `options`.
- `options?: ParseOptions`: optional settings validated once for the entire batch.
- Elements are read via standard index access (`inputs[i]`), so non-string values and unset
  elements (such as ordinary sparse array holes) write `NaN` with code `0`.
- Returns `MeasurementColumns`:

```typescript
interface MeasurementColumns {
  // Parsed numeric values, or NaN for invalid or non-string entries
  values: Float64Array;

  // Numeric unit codes matching UNIT_CODES (0 when invalid)
  units: Uint8Array;

  // Numeric measurement type codes matching TYPE_CODES (0 when invalid)
  types: Uint8Array;
}
```

#### `UNIT_CODES` and `TYPE_CODES`

Frozen name-to-code lookup tables for comparing or encoding `MeasurementColumns.units` and
`MeasurementColumns.types`:

```typescript
const UNIT_CODES = { none: 0, ft: 1, in: 2, cm: 3, m: 4, lb: 5, kg: 6 } as const;
const TYPE_CODES = { none: 0, height: 1, weight: 2 } as const;
```

## Supported units

<!-- cspell:ignore centimetre centimetres kilogramme kilogrammes kilgrm fourty -->

### Height

- **Imperial**: `ft` (feet, foot, `'`) and `in` (inch, inches, `"`)
- **Metric**: `cm` (cms, centimeter, centimeters, centimetre, centimetres) and `m` (meter, meters,
  metre, metres)

### Weight

- **Imperial**: `lb` (lbs, pound, pounds, and `#` directly after a number, as in `185#`)
- **Metric**: `kg` (kgs, kilo, kilos, kilogram, kilograms, kilogramme, kilogrammes)

Most units can also come before their number, as in `kg 70`. The short forms `in` and `m` can
come first only as a label, because before a number they are usually ordinary words.
[PARSING.md](https://github.com/afahy/fluent-measures/blob/main/PARSING.md#units-before-a-number)
says what counts as a label.

## Limits

```typescript
parseMeasurement('12st 4lb'); // null: stone is not a supported unit
parseMeasurement('150-180 lbs'); // null: a range is not one measurement
parseMeasurement('70 kg (154 lbs)'); // null: two weights, even when they agree
parseMeasurement('210 lbs to 180 lbs'); // null: two weights
```

The parser reads a complete entry, including a few ordinary words around it, such as
`I'm five foot eleven tall` and `about 180 cm`. It does not search arbitrary prose for a
usable fragment. Extra values, malformed fragments, unsupported units and ranges reject the
whole entry. `Top 10 in the class` returns `null`. Quotation marks and brackets cannot
surround the whole entry or a number: `(180 cm)` and `"180 lbs"` return `null`. Brackets still
mark a unit label, as in `Height (in): 72`. Curly quotes after a number are feet and inch marks,
so `5’11”` is 71 inches.

Feet and inches, or meters and centimeters, can form one compound height. Two independent
heights or two independent weights return `null`, even if they are equal or are conversions
of one another. There is no first-result or 1% agreement rule.

A complete pair with exactly one height and one weight is accepted only when `type` or
`normalizedUnit` selects one. For example, `5'11", 180 lbs` returns 71 inches with
`type: 'height'` and 180 pounds with `type: 'weight'`; without a selector it returns `null`.
Both measurements must be valid. The parser does not discard a negative, zero, ranged or
unsupported measurement to return the other one.

Send the current field value to the parser. Keep ages, dates, earlier readings and other
application metadata outside that value. To display an alternate unit, convert the selected
measurement instead of submitting both representations.

[PARSING.md](https://github.com/afahy/fluent-measures/blob/main/PARSING.md) gives the complete
entry grammar, the words that can surround a measurement, and examples. With `fuzzy: true`, an
ordinary word one letter from a unit name reads as that unit, such as `5 feat` as 5 ft; fuzzy
matching applies only within that grammar.

## Troubleshooting

If `parseMeasurement` returns `null`, look for these causes:

1. The unit isn't supported. See [Supported units](#supported-units).
2. The text doesn't say whether it is a height or a weight. Set `type`.
3. A number has no unit. Set `defaultUnit` to the source unit shown by the field.
4. A unit name has a spelling error. Set `fuzzy: true` to read one error.
5. The entry has a range, duplicate measurement, unsupported fragment or extra text. See
   [Limits](#limits).
6. The input isn't a string. Non-string input returns `null` at runtime; the TypeScript parameter
   remains `string`.
7. The raw `input.length`, before trimming, exceeds `maxLength` (default 1,000). Set a larger
   `maxLength` or `Infinity` for no limit. Length counts UTF-16 code units, as JavaScript does.

## License

This project uses the MIT License. See the
[LICENSE](https://github.com/afahy/fluent-measures/blob/main/LICENSE) file.

© 2025 Adam Fahy (afahy)
