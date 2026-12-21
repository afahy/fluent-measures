# Feature map

Each feature links input forms and options to the public rules in `README.md` and
`PARSING.md`, the implementation and the tests. Check each way to reach an affected
feature or explain in the PR why a case cannot change. After `pnpm build`, run
`pnpm test:package` to check both `import` and `require`.

Keep new input forms and test files with their feature. `tests/featureMap.test.ts` checks
the file paths, parser tests, corpus categories and parsing rule headings.

These tests check every feature, so no feature file lists them: `tests/corpus.test.ts`,
`tests/readme.test.ts`, `tests/docsExamples.test.ts`, `tests/resultSnapshot.test.ts`,
`tests/invariants.test.ts` and `tests/unicodeFuzz.test.ts`.

## Features

- [Units and unit names](units.md)
- [Feet and inches](feet-and-inches.md)
- [Numbers](numbers.md)
- [Labels and text around a measurement](labels-and-text.md)
- [More than one measurement](multiple-measurements.md)
- [Conversion to one unit](conversion.md)
- [Numbers with no unit](unqualified.md)
- [Unit names with spelling errors](fuzzy-matching.md)
- [Input type and length limits](input-limits.md)
- [Batch and columnar parsing](batch-parsing.md)
- [Reusable parsers and caching](reusable-parser.md)
