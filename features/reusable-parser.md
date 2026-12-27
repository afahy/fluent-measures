# Reusable parsers and caching

## What it does

`createMeasurementParser(options)` validates options once when the parser is created and returns a
reusable parser function that produces the same results as `parseMeasurement(input, options)`.
When `cacheSize` is set to a positive safe integer, the parser also caches results for short
strings in a private bounded `Map`, returning a fresh clone on every miss and hit.

## How a user reaches it

- Calling `createMeasurementParser()` with no options, `undefined`, or `{}` creates a reusable
  parser with default settings and caching disabled (`cacheSize: 0`).
- Passing any valid `ParseOptions` pre-validates them once at creation time so repeated parses
  avoid per-call validation overhead; mutating the options object afterward has no effect.
- Setting `cacheSize` to a positive safe integer enables a per-parser bounded `Map` cache with
  oldest-first eviction, caching both `ParsedValue` and `null` results.
- Setting `maxCachedInputLength` (default 64) caps the raw `input.length` eligible for caching;
  longer strings still parse normally without touching the cache, and inputs above `maxLength`
  return `null` without polluting the cache.
- Invalid `ParseOptions`, `cacheSize`, or `maxCachedInputLength` throw at creation time in fixed
  validation order without repeating unknown values.
- `import` and `require`.

## Where the rules are

- README.md, "Reuse a parser"
- PARSING.md, "Reusable Parsers"

## How to verify it

Keep cache validation outside the returned parser's closure so the parser can release
the original options and any data their getters reference. Check both cache modes in
`tests/hugeInputs.test.ts`. The test counts live options in a worker while the parser
is still in use.

- Source: `src/parseMeasurement.ts`, `src/types.ts`, `src/index.ts`
- Tests: `tests/parseMeasurement.createParser.test.ts`, `tests/hugeInputs.test.ts`
