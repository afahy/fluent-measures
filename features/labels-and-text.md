# Labels and text around a measurement

## What it does

The user gets one complete measurement after a finite introduction or approximation word.
Unknown fields, arbitrary prose and fragments reject the whole entry.

## How a user reaches it

- Finite wrappers: `I weigh 150 lbs`, `I'm five foot eleven`, `about 180 cm`.
- Directional labels: `Height (in): 72`, `kg=72`, `in. 5`, `m: 1.8`.
- A unit before a complete number phrase: `kg seventy two`.
- Quotation marks and brackets cannot surround an entry, one measurement of a pair, or a
  number: `(180 cm)`, `"180 lbs"`, `“5’11””` and `(180) lbs` reject (AFA-277).
- Unrelated fields and interrupted expressions reject: `age=28, kg=72`, `180;lbs`,
  `phase twenty, 5 cm`, `weighed 70 kg in 2020`.
- Explicit suffixes cannot be ignored for bare centimeters: `1 m 80;kg` and `1 m 80 (m)` reject.
- `import` and `require`.

## Where the rules are

- PARSING.md, "Surrounding Words"
- PARSING.md, "Units Before a Number"
- PARSING.md, "Labels"
- PARSING.md, "Semicolons"

### Early rejection

After `PLAIN` misses, `scan` chooses a check based on the options and the
field length. Exact units such as `5 ft` and `123456.123456 centimeters`
have already had a chance to match. A direct call to `scan` without its
fourth argument can still read `5 ft` without applying the check.

For fields up to 26 UTF-16 code units with fuzzy matching off and no
`defaultUnit`, `STRICT_START` rejects a word of 1–12 ASCII letters alone
or after a number and at most one space. The number
has 1–6 ASCII digits and may have a decimal point followed by 1–6 more digits.
A word alone lacks a number or a unit, and a remaining suffix such as `stone`
in `12 stone` cannot be an exact unit. The check also rejects one or two
periods. It requires a non-whitespace character, so it stops at the first
one in a padded field and rejects a blank field. Mixed-width spellings and
labels such as `kg.one` remain available to the tokenizer.

Longer fields use `START` because none of the extra whole-field cases can
match. This avoids checking a long run of padding for an all-blank field.
With fuzzy matching or a default unit, `START` leaves `5 inc`, `one` and
`5 hundred` available to the grammar. It rejects a lone ASCII letter or period
and fields made of 1–3 ASCII digits, an optional space and 1–2 ASCII letters
such as `500 ml`. Fuzzy unit matches need at least three letters.

Both checks test invalid prefixes before trying whole words. They reject an
empty field, a leading ASCII plus or minus sign, a question mark, a dash
or quote in U+2010 through U+201F, or a word starting with `u`. For `n`
followed by another character, keep both ordinary and full-width `i` in either
case so mixed-width forms of `nine` still work.

A straight quote followed by an ASCII word character cannot be a unit label.
Keep other quote prefixes available for labels such as `": 5` and `'=6`.
Leading whitespace before non-whitespace text still goes through the tokenizer.
`tests/leadingRejectWork.test.ts` checks the same invalid fields with and without
a leading space and counts how often the tokenizer starts. `tests/hugeInputs.test.ts`
also checks both forms with millions of letters and digits. Check these boundaries
when adding a unit, a number word or an introduction.

`bench/batch.bench.ts` measures short invalid fields with and without the rows
containing digits. This separates the cost of recognizing a short word from
the cost of checking for compact measurements.

## How to verify it

- Source: `src/tokenize.ts`, `src/expression.ts`, `src/parseMeasurement.ts`
- Tests: `tests/parseMeasurement.compoundBoundaries.test.ts`, `tests/parseMeasurement.curlyInchPair.test.ts`, `tests/parseMeasurement.curlyWrapperComposition.test.ts`, `tests/parseMeasurement.curlyQuoteOwnership.test.ts`, `tests/parseMeasurement.curlyScalarClose.test.ts`, `tests/parseMeasurement.curlyEntryClose.test.ts`, `tests/curlyEntryCloseTokens.test.ts`, `tests/parseMeasurement.completeEntryRoundFive.test.ts`, `tests/parseMeasurement.completeEntryQuoteSurvivors.test.ts`, `tests/parseMeasurement.completeEntryQuotes.test.ts`, `tests/parseMeasurement.completeEntryRoundThree.test.ts`, `tests/parseMeasurement.completeEntryRoundTwo.test.ts`, `tests/parseMeasurement.completeEntryReview.test.ts`, `tests/parseMeasurement.completeEntryPrefix.test.ts`, `tests/parseMeasurement.completeEntry.test.ts`, `tests/parseMeasurement.completeEntryDecimals.test.ts`, `tests/parseMeasurement.completeEntryWork.test.ts`, `tests/numberReading.test.ts`, `tests/numberReadingWork.test.ts`, `tests/parseMeasurement.duplicateReadings.test.ts`, `tests/parseMeasurement.signedOtherTypeOwnership.test.ts`, `tests/parseMeasurement.signedWeightOwnership.test.ts`, `tests/parseMeasurement.quoteContext.test.ts`, `tests/parseMeasurement.fractionBoundaries.test.ts`, `tests/parseMeasurement.rangeUnits.test.ts`, `tests/parseMeasurement.commaLabels.test.ts`, `tests/parseMeasurement.inPreposition.test.ts`, `tests/parseMeasurement.compactUnits.test.ts`, `tests/parseMeasurement.spokenDecimalFields.test.ts`, `tests/parseMeasurement.spokenDecimalSemicolons.test.ts`, `tests/parseMeasurement.spokenDecimalReview.test.ts`, `tests/parseMeasurement.calculator.test.ts`, `tests/parseMeasurement.spokenDecimalBoundaries.test.ts`, `tests/parseMeasurement.spokenDecimals.test.ts`, `tests/parseMeasurement.unicodeMinusCost.test.ts`, `tests/parseMeasurement.unicodeMinusLabels.test.ts`, `tests/parseMeasurement.wordedRangeBoundaries.test.ts`, `tests/parseMeasurement.wordedRanges.test.ts`,
  `tests/parseMeasurement.numberWordCommas.test.ts`, `tests/parseMeasurement.commaBetweenWords.test.ts`,
  `tests/parseMeasurement.commaWeightOwnership.test.ts`,
  `tests/parseMeasurement.labelValues.test.ts`, `tests/parseMeasurement.leadingScan.test.ts`,
  `tests/parseMeasurement.longRuns.test.ts`, `tests/leadingRejectWork.test.ts`,
  `tests/parseMeasurement.unicodeLabels.test.ts`, `tests/parseMeasurement.unitFirstPhrases.test.ts`,
  `tests/parseMeasurement.unitLabels.test.ts`, `tests/tokenize.longInputs.test.ts`, `tests/tokenize.test.ts`
- Properties: "generated number phrases" in `tests/properties.test.ts`
- Properties: "generated rejection of unrelated fields" in `tests/properties.test.ts`
- Corpus categories: `surrounding-text`, `prose`
