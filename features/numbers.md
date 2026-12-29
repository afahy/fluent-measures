# Numbers

<!-- cspell:ignore fourty ninty NFKC -->

## What it does

The user gets the value of a number in digits, in words, or in words and digits, with decimals,
fractions, decimal commas and thousands groups.

## How a user reaches it

- Decimals: `72.5 kg`, `.5 m`.
- Spoken decimals: `seventy point five kilograms`, `kg point five`; malformed decimal phrases
  return `null` rather than a numeric suffix.
- Words: `eighty kilograms`, `one hundred and 50 pounds`, `six and a half feet`.
- Fractions: `5 1/2 ft`, `5½ ft`.
- The character `↉` (zero thirds) after a space and digits, which starts a new number before a slash:
  `ft:5 1 ↉/2` gives 60.5 in, and `5 1 ↉/2 ft` gives `null`. Without the space, `5 1↉/2 ft` gives 5.5 ft.
- Commas: `1,000 lbs`, `72,5 kg`, `1,234,56 kg`.
- Decimal commas in compact heights: `5ft11,5in`, `1m80,5`; malformed groups still reject.
- Spoken decimals after compact units or bare meters: `5ft11 point five` and `one meter eighty point five`.
- Incomplete comma-separated phrases reject: `my son is two, thirty pounds` gives `null`.
- Arbitrary metadata rejects: `phase twenty, 5 cm` gives `null`.
- Number-word typos on the fuzzy typo list, only with `fuzzy: true`: `fourty kg` and
  `ninty five pounds`.
- Signs, which give `null` for a negative value: `-70 kg`, Unicode minus signs.
- A standalone zero invalidates the entry: `0 kg, 80 lb` gives `null`; `1 m 0 cm` gives 100 cm with both parts.
- `import` and `require`.

## Where the rules are

- README.md, "Usage"
- PARSING.md, "Numbers"
- PARSING.md, "Commas"
- PARSING.md, "The Fuzzy Typo List"

## How to verify it

`PLAIN` checks the entire input, including the unit or the second part of a
height. Its scalar alternative uses the exact names in `ALL_NAMES`, omitting
the entries marked with `~` for fuzzy matching. Avoid names with characters
that have a special meaning in a regular expression. The pattern also accepts curly closing
quotes, `㎝`, `㎏` and an attached `#`. A space before `#` changes its meaning.
The unit is optional, so a bare number takes the same path and uses `defaultUnit`.
Without a default it returns `null` before any conversion. Short inputs use `test`.
The scalar, feet-and-inches and meter-centimeter alternatives share one leading integer. Keeping
that integer outside the alternatives avoids scanning a long run of leading
zeroes again when the parser reaches the inches. For inputs over 22 characters,
`longNumberEnd` runs `exec` and returns zero on a miss. A match always has at
least one integer digit, so the sum of the integer and decimal lengths is
positive. The helper clears the last regex match for inputs over 1,000 characters.
Keep long-match handling outside the short digit loop. Check `6 ft`, `150 lbs`, uncached weight conversion and
normalized height batches alongside decimals with and without an explicit unit.
Multiplying the length of the number by
`1e15` gives a starting value that selects native conversion. The pattern has no
shared cursor, so a nested parse cannot change where the outer number ends.
Check both orders of nested calls in `tests/parseMeasurement.callIsolation.test.ts`.

Up to 22 characters, the loop reads digits directly. That covers 17 digits, a
decimal point, a space and `lbs`. Folding a character with `| 32` and then applying
`^ 48` maps the digits to codes below 10. Only the comma, period and space act as
separators. The folded codes for comma (28) and period (30) differ by one bit,
so `code | 2` maps both to 30. Check space (16) separately. Quotes and the
pound sign also fall between 16 and 30. The first separator sets the decimal scale. A space can
only follow the number, where the scale no longer changes the result. Once the sum of
the unscaled value and its decimal scale reaches `1e15`, the parser uses native
conversion. Below that cutoff both integers are exact, so a single division gives the
rounded value.

A second loop reads inches or centimeters. Only the last five characters can contain
significant digits and their suffix, as in `11 in` or `99 cm`. The loop starts there or just after the
first unit character, whichever is later. For a bare number it starts past the end of
the input. The second value stays `undefined` until the loop finds a digit, so
`5 ft 0 in` and `1 m 00 cm` keep their explicit zero. Bare zero second parts
still go through the general parser. Check the read counts and
the bounds in `tests/plainInputs.test.ts` when changing either loop.

For object results, pass the first part and optional second part directly to the result builder.
Wrapping them in a temporary array adds an allocation before the builder
creates `matches`. Only the general parser unpacks the pair from `expression`.
Keep its second slot explicitly `undefined` when absent so inherited array
properties cannot supply a second part. Check both cases in
`tests/parseMeasurement.callIsolation.test.ts`. Run the centimeter batches in
`bench/batch.bench.ts` after the mixed inputs to catch allocation costs that
can disappear when the parser sees only decimals.

After `pnpm build`, run `node bench/decimal-batches.ts` to compare decimal batches
after whole feet and inches with the same batches after whole centimeters. Each
warmup runs in a fresh process. Set `BENCH_PARSER=dist/index.cjs` to check CommonJS.
The maximum-length decimal and zero-padded height in `bench/worstCase.bench.ts`
exercise both alternatives on the long path.

`src/patterns.ts` defines the tokenizer patterns that use shared fragments. The build
replaces each `patterns.NAME` reference in `src/tokenize.ts` with a regular expression
literal. Keep each shared pattern at module scope. Watch mode uses the original
module so edits trigger a rebuild. Check both package formats after changing the
patterns.

The positions in `Bit` correspond to the single-bit masks in `K`. In the word
list starting at `Bit.And`, empty slots reserve positions for tokens registered
elsewhere and give the end token its zero mask. The six aliases starting at
`Bit.Slash` share their masks with the corresponding primary tokens. Keep each
opening bracket immediately before its closing bracket in both lists. The parser
uses their positions to distinguish parentheses from square brackets. Check the
aliases in `tests/tokenize.scan.test.ts` when editing these lists.

The number words in `NW` run from zero through nineteen, then twenty through
ninety in tens, followed by the multipliers hundred and thousand. The table
assigns values and masks in one pass. Positions 20 through 28 represent 20
through 100 in steps of ten. Position 29 represents 1,000. Only this list reaches
the index of `hundred` (28). Keep all other lists shorter so their tokens retain
their own masks and positions. `tests/tokenize.scan.test.ts` checks both properties.

After normalization and fuzzy lookup, a digit token followed by an unknown token
cannot start a measurement, even with a default unit. A digit token or a single
number word immediately followed by a unit supplies one complete part. Keep
the number token. Checking the next token's kind populates `first.next` so
the cursor can move directly to the unit. The
expression parser still checks the rest of the input, including any second part
or second measurement. Check the work bounds in `tests/leadingRejectWork.test.ts`
and `tests/numberReadingWork.test.ts`.

The integer loop reads the kind and value from the same token. When the next
token is a hyphen, `step` checks the preceding kind to decide what may follow.
The work test compares three and nine number words with the same unit.

In a written number, `thousands` holds the completed group and starts at zero.
The first `thousand` always contributes a positive value because an omitted or zero
multiplier defaults to one. That makes the value itself enough to detect a repeated
`thousand`. Each side of it may have its own `hundred`.

`GATE` checks whether normalization might change the text. At each digit it
looks back at most two characters for a comma or a compact unit ending,
so words in phrases such as `seventy kilograms` need no such check.
Before a digit or a period followed by a digit, only the endings of `I'm`, `ft`, `foot`, `feet`,
`m`, `meter`, `metre` and their supported plurals can trigger the compact form
rule. Other ASCII endings such as the `x` in `0x10` need no rewrite. The separate
Unicode check covers forms with a long s (U+017F). The scanner looks for a digit
followed by an ASCII slash to avoid looking back at each slash in a long run.
After a replacement leaves fewer than 22 characters, the scanner repeats the
check and stops if no rule can apply.

When `GATE` finds a possible rewrite in fewer than 22 characters, `EARLY`
checks whether the scanner needs the first eight rules. Longer inputs use
the full rule list directly so a trigger near the end of a long prefix
doesn't cause a second scan of that prefix. Printable ASCII, single prime
marks, the fraction slash and the supported fraction glyphs can start at
`COMPACT`, unless the input contains repeated spaces, paired inch marks or
a spelling on the fuzzy number list.
For those short inputs, `BEFORE_FRACTIONS` checks for a comma followed by a
digit, a zero thirds glyph or a possible compact unit followed by a number.
The comma in `5½ ft, 70½ kg` separates the two measurements, so the scanner
can start at the fraction rules. In `5½ ft, 70,5 kg` the second comma still
triggers the numeric comma rule. Derive the start indices for
typos, compact units and fraction glyphs from `RULES` so a new earlier rule
cannot leave them pointing at the wrong entry.

After quote normalization, `EARLY` also guards the Unicode letter, number and
mark replacement. When it misses, the remaining characters are printable ASCII,
prime marks, a fraction slash or supported fraction glyphs. None need that
replacement. When it matches, process `LETTERS` one match at a time at every
input length. V8 collects all matches before calling a native `replace`
callback. A run of combining marks or non-ASCII digits can produce a match
per character. Check the skipped and required cases in `tests/tokenize.forms.test.ts`
and the heap bound in `tests/hugeInputs.test.ts`.

Each callback pattern is global and must consume at least one character
per match. For short inputs and callbacks without a guard, the scanner
copies the gap before each match, appends the replacement and saves the
end of that match before searching again.
The callback needs only the matched text and captures. Keep scanning the
original text for that rule so a replacement cannot affect later matches.
Restore the pattern's previous `lastIndex` even when a nested parse throws.
When a global pattern guards its own string replacement, `test` advances
`lastIndex` and the native global `replace` starts again at zero.

At 22 characters and above, use native `replace` for the other guarded callbacks.
The guards look for quote marks, a comma followed by a digit, fraction
glyphs or slashes. A single input can contain hundreds of curly marks,
and the comma rule also matches plain numbers. Once the guard succeeds,
go straight to `replace` to avoid matching the first number or mark twice.
Check the boundary and match counts in
`tests/tokenize.forms.test.ts` and `tests/tokenize.longInputs.test.ts`.
Compare pairs with two fractions, curly marks and decimal commas in
`bench/typical.bench.ts`. Check widely separated fractions and long runs
of decimal commas or curly marks in `bench/worstCase.bench.ts`.

Check for a fraction glyph or slash before running the corresponding fraction
pattern. This avoids scanning long runs of unrelated digits after an earlier
rewrite. Keep `VULGAR` as a single character class so the other patterns can
reuse its contents.

The fraction pattern captures and consumes any digits immediately after the
glyph. Reject a decimal whole number or a digit suffix such as the `2` in
`5½2` before normalizing the glyph. Each supported glyph expands under NFKC
to a numerator, a fraction slash and a denominator. Use the entire denominator
for `⅒`. Check repeated malformed fractions and a padded weight in
`bench/worstCase.bench.ts`.

The global `PIECE` pattern runs outside Unicode mode so V8 can read long word and
digit runs without exhausting the regex stack. Its fallback takes one code unit
and an optional low surrogate to keep supplementary characters together. A stray
low surrogate after a punctuation mark can join that mark in one invalid token.
`DASH` must match the entire token so that a dash followed by a stray surrogate
cannot join two measurements. See `tests/tokenize.scan.test.ts` and
`tests/hugeInputs.test.ts`.

`PIECE` scans the normalized text from an absolute position. The scanner trims
the input before taking a window. Keep the final normalized text free of
trailing spaces so a token is available at every remaining scan position.
At the end of the text it returns the empty
token directly. Once the first part ends there, the parser skips the checks
for a smaller unit, `tall` and a final period. The expression parser checks
the unit's type only for a named measurement or a `tall` suffix. A failed global
match would reset `lastIndex` to zero. When a window grows, the scanner reads the previous
token again from its saved start. It reserves 1,000 characters of context at
the end of each partial window and expands the window before reading tokens
if that context contains a run of 99 digits, periods or commas. This keeps a
numeric rewrite across the boundary from invalidating the saved start.
Restore `lastIndex` after each match so a nested parse leaves the outer cursor
intact.

After the whole pattern matches, the first unit character determines the unit.
The folded code above selects a bit offset with `(code ^ 2172) % 28`.
Read three bits of `8489490` at that offset to index the keys of `FACTOR`.
The fields overlap. For example, both `l` and `p` select offset 8 and index 2.
Keep the following order and rerun the exact suffix tests in `tests/plainInputs.test.ts`
whenever a spelling, symbol or factor changes.

| Index | Unit | Initial characters | Bit offsets   |
| ----: | ---- | ------------------ | ------------- |
|     0 | ft   | `f` `'` `’` `′`    | 18, 27, 25, 6 |
|     1 | cm   | `c` `㎝`           | 23, 1         |
|     2 | lb   | `l` `p` `#`        | 8, 8, 3       |
|     3 | kg   | `k` `㎏`           | 15, 15        |
|     4 | in   | `i` `"` `”` `″`    | 13, 2, 21, 7  |
|     5 | m    | `m`                | 9             |

- Source: `src/words.ts`, `src/patterns.ts`, `src/tokenize.ts`, `src/expression.ts`, `src/parseMeasurement.ts`
- Tests: `tests/plainInputs.test.ts`, `tests/parseMeasurement.curlyInchPair.test.ts`, `tests/parseMeasurement.curlyWrapperComposition.test.ts`, `tests/parseMeasurement.curlyQuoteOwnership.test.ts`, `tests/parseMeasurement.curlyScalarClose.test.ts`, `tests/parseMeasurement.curlyEntryClose.test.ts`, `tests/curlyEntryCloseTokens.test.ts`, `tests/parseMeasurement.completeEntryRoundFive.test.ts`, `tests/parseMeasurement.completeEntryQuoteSurvivors.test.ts`, `tests/parseMeasurement.completeEntryQuotes.test.ts`, `tests/parseMeasurement.completeEntryRoundThree.test.ts`, `tests/parseMeasurement.completeEntryRoundTwo.test.ts`, `tests/parseMeasurement.completeEntryReview.test.ts`, `tests/parseMeasurement.completeEntryPrefix.test.ts`, `tests/parseMeasurement.completeEntry.test.ts`, `tests/parseMeasurement.completeEntryDecimals.test.ts`, `tests/parseMeasurement.completeEntryWork.test.ts`, `tests/numberReading.test.ts`, `tests/numberReadingWork.test.ts`, `tests/parseMeasurement.signedOtherTypeOwnership.test.ts`, `tests/parseMeasurement.signedWeightOwnership.test.ts`, `tests/parseMeasurement.quoteContext.test.ts`, `tests/parseMeasurement.fractionBoundaries.test.ts`, `tests/parseMeasurement.rangeUnits.test.ts`, `tests/parseMeasurement.andAHalf.test.ts`, `tests/parseMeasurement.commaBoundaries.test.ts`, `tests/parseMeasurement.compactUnits.test.ts`, `tests/parseMeasurement.spokenDecimalFields.test.ts`, `tests/parseMeasurement.spokenDecimalSemicolons.test.ts`, `tests/parseMeasurement.spokenDecimalReview.test.ts`, `tests/parseMeasurement.calculator.test.ts`, `tests/parseMeasurement.spokenDecimalBoundaries.test.ts`, `tests/parseMeasurement.spokenDecimals.test.ts`, `tests/parseMeasurement.unicodeMinusCost.test.ts`, `tests/parseMeasurement.unicodeMinusLabels.test.ts`, `tests/parseMeasurement.wordedRangeBoundaries.test.ts`, `tests/parseMeasurement.wordedRanges.test.ts`,
  `tests/parseMeasurement.numberWordCommas.test.ts`, `tests/parseMeasurement.commaBetweenWords.test.ts`,
  `tests/parseMeasurement.commaWeightOwnership.test.ts`,
  `tests/parseMeasurement.commaFractions.test.ts`, `tests/parseMeasurement.commaGroups.test.ts`,
  `tests/parseMeasurement.commaSyntax.test.ts`, `tests/parseMeasurement.commas.test.ts`,
  `tests/tokenize.registration.test.ts`,
  `tests/parseMeasurement.fractions.test.ts`, `tests/parseMeasurement.numberWords.test.ts`,
  `tests/parseMeasurement.numberPhrases.test.ts`, `tests/parseMeasurement.zeroThirds.test.ts`,
  `tests/parseMeasurement.signedParts.test.ts`, `tests/parseMeasurement.spokenNumbers.test.ts`,
  `tests/parseMeasurement.unicodeMinus.test.ts`, `tests/parseMeasurement.zeroBeforeUnit.test.ts`,
  `tests/wordKinds.test.ts`, `tests/wordsToNumber.test.ts`, `tests/wordsToNumberTable.test.ts`,
  `tests/tokenize.forms.test.ts`,
  `tests/tokenize.fractions.test.ts`, `tests/parseMeasurement.fuzzyTypos.test.ts`
- Properties: "generated single measurements" in `tests/properties.test.ts`
- Properties: "generated number phrases" in `tests/properties.test.ts`
- Corpus categories: `words`, `mixed-numbers`, `decimals`, `commas`
