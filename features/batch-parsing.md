# Batch and columnar parsing

## What it does

`parseMeasurements` reads an array of strings and returns a matching array of `ParsedValue | null`
results using one shared options check. `parseMeasurementsColumnar` reads an array of strings into
compact typed arrays (`Float64Array` values and `Uint8Array` unit and type codes) with `NaN` and `0`
for invalid entries.

## How a user reaches it

- Calling `parseMeasurements(inputs, options?)` with an array of strings and any valid
  `ParseOptions`.
- Calling `parseMeasurementsColumnar(inputs, options?)` and comparing `units` and `types` against
  `UNIT_CODES` and `TYPE_CODES`.
- Non-array `inputs` throws `TypeError` before reading `options`. Invalid `options` throws once for
  the batch, including for empty arrays or arrays of non-strings.
- Elements are read via standard index access (`inputs[i]`); non-string values, ordinary sparse
  array holes and elements exceeding `maxLength` return `null` (or `NaN` with code `0` in columnar
  output).
- `import` and `require`.

## Where the rules are

- README.md, "Parse a batch"
- PARSING.md, "Batch Parsing"

## How to verify it

For a plain scalar, the columnar parser checks the type and converts the number
directly if a normalized unit was requested. It checks positivity and finiteness
after conversion and writes just the value and unit. Whole feet and meters still need
the second pass for inches or centimeters, even when the first value is zero.
A decimal scale above one means the short input contained a fractional digit.
Only the scalar form permits it, so these rows can skip the second pass.
Long inputs use native conversion and still check for a second part.
The object APIs always include the raw input and matches. In particular,
passing a reusable parser to `Array.map` must never select the compact path.

The column writer uses constant codes for centimeters, inches and pounds and
looks up the other units in `UNIT_CODES`. Compare the mixed batch and the
decimal batches in `bench/batch.bench.ts` when changing how codes are assigned.
Also measure single-unit columns. A table lookup can slow those down even
when the mixed batch shows little change.

- Source: `src/parseMeasurement.ts`, `src/units.ts`, `src/types.ts`, `src/index.ts`
- Tests: `tests/parseMeasurements.test.ts`, `tests/batchFastPath.test.ts`, `tests/hugeInputs.test.ts`
  (the memory of a columnar parse)
- Corpus parity is checked across all entries in `tests/corpus/measurements.jsonl` grouped by
  options.
