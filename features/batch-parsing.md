# Batch and columnar parsing

## What it does

`parseMeasurements` reads an array of strings and returns a matching array of `ParsedValue | null`
results using one shared options check. `parseMeasurementsColumnar` reads an array of strings into
compact typed arrays (`Float64Array` values and `Uint8Array` unit and type codes) with `NaN` and `0`
for invalid entries, avoiding per-row result objects on the ASCII fast path.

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

- README.md, "Usage"
- README.md, "API reference"
- PARSING.md, "Batch Parsing"

## How to verify it

- Source: `src/parseMeasurement.ts`, `src/units.ts`, `src/types.ts`, `src/index.ts`
- Tests: `tests/parseMeasurements.test.ts`, `tests/batchFastPath.test.ts`
- Corpus parity is checked across all entries in `tests/corpus/measurements.jsonl` grouped by
  options.
