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

For a plain scalar with no conversion, the columnar parser can use the validated
first part directly. It checks the type, positivity and finiteness before writing
the row. Feet still need the second pass for inches, even when the feet value
is zero. The object APIs always include the raw input and matches. In particular,
passing a reusable parser to `Array.map` must never select the compact path.

Check each unit code against `UNIT_CODES`. Compare the mixed batch and the
decimal batches in `bench/batch.bench.ts` when changing how codes are assigned.
Also measure single-unit columns. A table lookup can slow those down even
when the mixed batch shows little change.

- Source: `src/parseMeasurement.ts`, `src/units.ts`, `src/types.ts`, `src/index.ts`
- Tests: `tests/parseMeasurements.test.ts`, `tests/batchFastPath.test.ts`, `tests/hugeInputs.test.ts`
  (the memory of a columnar parse)
- Corpus parity is checked across all entries in `tests/corpus/measurements.jsonl` grouped by
  options.
