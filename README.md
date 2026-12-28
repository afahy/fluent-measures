# fluent-measures

[![CI](https://github.com/afahy/fluent-measures/actions/workflows/ci.yml/badge.svg)](https://github.com/afahy/fluent-measures/actions/workflows/ci.yml)
[![npm version](https://badge.fury.io/js/%40afahy%2Ffluent-measures.svg)](https://badge.fury.io/js/%40afahy%2Ffluent-measures)
[![Bundle Size](https://img.shields.io/bundlephobia/minzip/@afahy/fluent-measures)](https://bundlephobia.com/package/@afahy/fluent-measures)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/afahy/fluent-measures/blob/main/LICENSE)

A TypeScript library for parsing heights and weights people type or say. It understands
`5' 11"`, `five foot eleven`, `72,5 kg` and `one hundred fifty pounds`. You can keep the
original units or convert every entry to the unit your app uses.

The package has no runtime dependencies. Size Limit enforces a 4.9 kB limit for ESM
and a 5.0 kB limit for CommonJS. It uses esbuild to bundle and minify each format,
then measures its Brotli-compressed size.

## Installation

```bash
npm install @afahy/fluent-measures
```

## Usage

Pass a complete entry to `parseMeasurement`. It uses the unit to identify a height or weight
and returns `null` if it can't interpret the whole entry.

```typescript
import { parseMeasurement } from '@afahy/fluent-measures';

parseMeasurement('6 ft');
// { value: 6, unit: 'ft', type: 'height', matches: [{ value: 6, unit: 'ft' }], raw: '6 ft' }

parseMeasurement('150 lbs');
// { value: 150, unit: 'lb', type: 'weight', matches: [{ value: 150, unit: 'lb' }], raw: '150 lbs' }

parseMeasurement('not a measurement');
// null
```

For CommonJS, use `const { parseMeasurement } = require('@afahy/fluent-measures')`.

The result keeps the original text in `raw` and each part in `matches`. For a height in feet
and inches, `value` is the total in inches.

```typescript
parseMeasurement('five foot ten', { type: 'height' });
// { value: 70, unit: 'in', type: 'height', matches: [{ value: 5, unit: 'ft' }, { value: 10, unit: 'in' }], raw: 'five foot ten' }
```

**Restrict a field to one measurement type.** Set `type` to `'weight'` to reject heights,
or `'height'` to reject weights.

```typescript
parseMeasurement('eighty kilograms', { type: 'weight' });
// { value: 80, unit: 'kg', type: 'weight', matches: [{ value: 80, unit: 'kg' }], raw: 'eighty kilograms' }
```

**Convert the result.** Set `normalizedUnit` to the unit you want to store. This changes
`value` and `unit` while preserving the original units in `matches`.

```typescript
parseMeasurement('5\' 11"', { type: 'height', normalizedUnit: 'cm' });
// { value: 180.34, unit: 'cm', type: 'height', matches: [{ value: 5, unit: 'ft' }, { value: 11, unit: 'in' }], raw: '5\' 11"' }

parseMeasurement('150 lbs', { type: 'weight', normalizedUnit: 'kg' });
// { value: 68.0388555, unit: 'kg', type: 'weight', matches: [{ value: 150, unit: 'lb' }], raw: '150 lbs' }
```

**Accept a number without a unit.** If a field is labeled “Height (in)”, set `defaultUnit`
to `'in'` so that `72` means 72 inches. An explicit unit like `cm` takes precedence.
Setting `normalizedUnit` alone leaves a bare number ambiguous.

```typescript
parseMeasurement('72', { defaultUnit: 'in' });
// { value: 72, unit: 'in', type: 'height', matches: [{ value: 72, unit: 'in' }], raw: '72' }
```

**Allow typos.** Set `fuzzy: true` to accept unit names with one spelling error.
This can also turn ordinary words into units, so `5 feat` counts as five feet.

```typescript
parseMeasurement('5 foots 10 inc', { fuzzy: true });
// { value: 70, unit: 'in', type: 'height', matches: [{ value: 5, unit: 'ft' }, { value: 10, unit: 'in' }], raw: '5 foots 10 inc' }
```

## Reuse a parser

If you use the same settings for every entry, `createMeasurementParser` validates them once.
For repeated inputs, set `cacheSize` to the maximum number of entries to remember.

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

Caching is off by default. With caching enabled, inputs longer than 64 characters still
parse normally. Set `maxCachedInputLength` to change that cutoff.

## Parse a batch

Use `parseMeasurements` to get one result per input, with `null` for invalid entries.
If you only need values, units and types, `parseMeasurementsColumnar` returns three typed
arrays. Invalid entries have a value of `NaN` and a code of `0` in both code arrays.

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

## Supported units

<!-- cspell:ignore centimetre centimetres kilogramme kilogrammes -->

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

Short phrases like `about 180 cm` work. Unrelated text like `Top 10 in the class` returns
`null`. Pass just the field value and keep dates, ages and previous readings separate.

If an entry contains both a height and a weight, use `type` or `normalizedUnit` to select one.
For example, `5'11", 180 lbs` gives 71 inches with `type: 'height'`, 180 pounds with
`type: 'weight'` and `null` without either selector. Both measurements must be valid.

## Troubleshooting

If a field returns `null`, check the [Supported units](#supported-units) and make sure a bare
number has a `defaultUnit`. Shorthand like `5-11` needs `type: 'height'`. Inputs longer than
1,000 UTF-16 code units before trimming also return `null`. Set `maxLength` to change the limit.

Invalid options throw an error. Make sure `type`, `defaultUnit` and `normalizedUnit` all describe
the same kind of measurement.

See the [documentation](https://afahy.github.io/fluent-measures/) for the full API and
[PARSING.md](https://github.com/afahy/fluent-measures/blob/main/PARSING.md) for the complete
input rules and examples.

[Versioned docs](https://afahy.github.io/fluent-measures/#versions) ·
[Markdown reference](https://afahy.github.io/fluent-measures/README.md) ·
[Agent index (llms.txt)](https://afahy.github.io/fluent-measures/llms.txt)

## License

This project uses the MIT License. See the
[LICENSE](https://github.com/afahy/fluent-measures/blob/main/LICENSE) file.

© 2025 Adam Fahy (afahy)
