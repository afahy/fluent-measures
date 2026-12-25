# More than one measurement

## What it does

Independent readings of one dimension return `null`, regardless of agreement. Feet/inch and
meter/centimeter compounds still form one measurement. Exactly one complete height and weight
requires `type` or `normalizedUnit` to select one; without a selector the result is `null`.

## How a user reaches it

- Duplicate readings reject even when they agree: `70 kg (154 lbs)`, `180 cm (5'11")`.
- Ranges reject the whole entry: `150-180 lbs 70 kg`, `6 ft 1-2 eleven point five in`,
  `kg seventy point five 1-2`, `150 to 180 lbs`, `from 150 to 180 lbs`, `between 150 and 180 lbs`.
- Exactly one valid expression per dimension with a selector: `5'11", 180 lbs`.
- With `type: 'weight'`, `175cm/70kg` gives 70 kg. With `type: 'height'`,
  `5 1/2 ft/180 lbs` gives 5.5 ft.
- `import` and `require`.

## Where the rules are

- README.md, "Limits"
- PARSING.md, "Complete Entries"
- PARSING.md, "Ranges"
- PARSING.md, "More Than One Measurement"

## How to verify it

An ASCII fraction needs a digit immediately before the slash. In `175cm/70kg`
the slash follows a unit, so the tokenizer can skip normalization. Check the
search and replacement counts in `tests/plainInputs.test.ts` and the compact
pair benchmark in `bench/typical.bench.ts`. A fraction within either measurement
still requires normalization.

- Source: `src/parseMeasurement.ts`, `src/expression.ts`, `src/tokenize.ts`
- Tests: `tests/parseMeasurement.zeroThirds.test.ts`, `tests/parseMeasurement.compoundBoundaries.test.ts`, `tests/parseMeasurement.completeEntryRoundFive.test.ts`, `tests/parseMeasurement.completeEntryQuoteSurvivors.test.ts`, `tests/parseMeasurement.completeEntryQuotes.test.ts`, `tests/parseMeasurement.completeEntryRoundThree.test.ts`, `tests/parseMeasurement.completeEntryRoundTwo.test.ts`, `tests/parseMeasurement.completeEntryReview.test.ts`, `tests/parseMeasurement.completeEntryPrefix.test.ts`, `tests/parseMeasurement.completeEntry.test.ts`, `tests/parseMeasurement.completeEntryDecimals.test.ts`, `tests/parseMeasurement.completeEntryWork.test.ts`, `tests/numberReading.test.ts`, `tests/numberReadingWork.test.ts`, `tests/parseMeasurement.duplicateReadings.test.ts`, `tests/parseMeasurement.signedOtherTypeOwnership.test.ts`, `tests/parseMeasurement.signedWeightOwnership.test.ts`, `tests/parseMeasurement.quoteContext.test.ts`, `tests/parseMeasurement.fractionBoundaries.test.ts`, `tests/parseMeasurement.rangeUnits.test.ts`, `tests/parseMeasurement.separateMeasurements.test.ts`, `tests/parseMeasurement.compactUnits.test.ts`, `tests/parseMeasurement.spokenDecimalFields.test.ts`, `tests/parseMeasurement.spokenDecimalSemicolons.test.ts`, `tests/parseMeasurement.spokenDecimalReview.test.ts`, `tests/parseMeasurement.calculator.test.ts`, `tests/parseMeasurement.spokenDecimalBoundaries.test.ts`, `tests/parseMeasurement.unicodeMinusLabels.test.ts`, `tests/parseMeasurement.wordedRangeBoundaries.test.ts`, `tests/parseMeasurement.wordedRanges.test.ts`,
  `tests/parseMeasurement.numberWordCommas.test.ts`, `tests/parseMeasurement.commaBetweenWords.test.ts`,
  `tests/parseMeasurement.commaWeightOwnership.test.ts`
- Properties: "generated pairs of measurements" in `tests/properties.test.ts`
- Corpus categories: `multiple-measurements`
- Benchmark: `bench/typical.bench.ts` prepares an uncached parser for each height and weight
  pair with a saved selector. `bench/corpus.ts` uses the corpus labels and excludes any
  expectation that allows `null`, so both builds time the same entries. `tests/corpus.test.ts`
  checks that each input works with both selectors. A single height expressed in two units
  belongs in the category for the feature under test.
