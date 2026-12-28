# Input type and length limits

## What it does

The parser returns `null` for non-string input at runtime, or for a string longer than the raw
input length limit. The public TypeScript input parameter stays `string`.

## How a user reaches it

- Non-string values, including null, undefined, arrays, objects and boxed strings, return `null`
  before reading options or processing the input.
- Omitting `maxLength`, or setting it to undefined, uses 1,000 UTF-16 code units. The exact
  boundary is accepted; trailing spaces count before trimming or normalization.
- A custom `maxLength` accepts numbers of at least 1, including fractions, or `Infinity` to
  disable the limit. Each string above the limit returns `null` after options are validated.
- With `maxLength: Infinity`, entries of millions of characters give the same result as short ones,
  without a `RangeError`: long comma groups, letters outside ASCII, long digit runs and fractions
  with long numbers. A long text that isn't a measurement is rejected with little work, and
  repeated letters, marks, units or spoken digits need less than 24 MiB of heap.
  The combining mark case starts with a zero-padded weight so the tokenizer
  must read past its first two windows before rejecting the trailing marks.
- After a general parse above the default limit, a match on an empty string replaces the
  normalized text in V8's last match. This also runs when the grammar rejects the input. The
  numeric fast path does the same when it matches an input above the limit.
- Invalid `maxLength` values throw an error whose message doesn't contain the supplied value.
  Options validation also runs for empty and overlong strings. Null options throw for all string
  input. Runtime empty strings and null `type`/`normalizedUnit` values remain absent. The order is options
  shape, maxLength, type, normalizedUnit, defaultUnit, retired options, dimension conflicts, then
  raw length and lexical parsing (approved AFA-178/AFA-251 revision).
- `import` and `require`.

## Where the rules are

- README.md, "Troubleshooting"

## How to verify it

- Source: `src/parseMeasurement.ts`, `src/expression.ts`, `src/types.ts`
- Tests: `tests/parseMeasurement.nullOptionSentinels.test.ts`, `tests/parseMeasurement.defaultUnit.test.ts`, `tests/parseMeasurement.compactUnits.test.ts`, `tests/parseMeasurement.calculator.test.ts`,
  `tests/parseMeasurement.inputLimits.test.ts`, `tests/parseMeasurement.callIsolation.test.ts`,
  `tests/hugeInputs.test.ts`, `tests/plainInputs.test.ts`, `tests/tokenize.longInputs.test.ts`,
  `tests/leadingRejectWork.test.ts`, `tests/timing.test.ts`
- The existing long-input tests use `maxLength: Infinity` to continue exercising parsing and
  performance with their original inputs, expected results and time limits.
- The corpus's surrounding-text length boundary and override entries cover the string inputs.
