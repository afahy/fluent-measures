# Contributing to fluent-measures

## Development setup

Use Node.js 22.22.1 or later in 22.x, 24.11 or later in 24.x, or 26 or later, and Git 2.32.0 or
later.

```bash
git clone https://github.com/your-username/fluent-measures.git
cd fluent-measures
pnpm install
```

## Commands

Run these from the repository root.

```bash
pnpm test                  # unit tests and type check
pnpm test:unit             # unit tests
pnpm test:unit:watch       # unit tests in watch mode
pnpm test:unit:coverage    # unit tests; fails below 100% coverage of src/
pnpm test:group unit       # one group of the unit tests: unit, subprocess or git-isolation
pnpm test:types            # tsc --noEmit
pnpm test:mutation         # Stryker; fails below the break threshold in stryker.config.json
pnpm lint                  # ESLint, Prettier check and cspell
pnpm lint:eslint:fix       # fix ESLint problems
pnpm lint:format:fix       # format with Prettier
pnpm build                 # build dist/
pnpm dev                   # build in watch mode
pnpm check:size            # check dist/ against .size-limit.cjs
pnpm check:api             # compare the build's exported types with api-report.d.ts
pnpm check:api --update    # rewrite api-report.d.ts
pnpm test:package          # run the result tests against dist/, after pnpm build
pnpm check                 # all of the above checks
pnpm bench                 # build dist/ and measure the parser speed
pnpm changeset             # add a changeset
pnpm docs:build            # build the docs site into build/docs/
pnpm docs:preview          # copy docs/ to .docs-preview/ with palette controls
pnpm docs:audit            # Lighthouse and axe audit of the built docs site
pnpm docs:sweep            # load the docs page at each width in light and dark
pnpm docs:shot             # screenshot the docs page, e.g. --width 1440 --scheme dark --full
```

After you edit `docs/site.css` or `docs/tailwind.config.cjs`, rebuild and commit `docs/tailwind.css`:

```bash
pnpm dlx tailwindcss@3.4.17 -c docs/tailwind.config.cjs -o docs/tailwind.css
pnpm exec prettier --write docs/tailwind.css
```

To check that mutants on changed lines are killed, after `pnpm test:mutation`:

```bash
node .github/scripts/mutation-check.mjs --base origin/main --report reports/mutation/mutation.json
```

A `// Stryker disable next-line <mutator>: <reason>` comment must have a reason.

### Test groups in CI

Vitest runs the test files one at a time, and the files that start child processes take most of
the time. `pnpm test:unit` runs each file. CI runs three groups of them in parallel jobs, and
`.github/scripts/test-groups.mjs` puts each test file in exactly one group:

- `subprocess`: the files that import `child_process` or `tests/gitEnvironment.ts`.
- `git-isolation`: `tests/gitEnvironment.test.ts`, which runs the `subprocess` files again in a
  repository that the tests must not change.
- `unit`: each other file. The `test` job runs them with coverage, so they must reach 100% coverage
  of `src/` without the other groups.

Vitest takes a file name as a filter, and runs each file whose path contains it. `pnpm test:group`
thus fails when a file name of one group is part of the path of a file in another group. Rename one
of the two files.

### Mutation shards

CI runs the mutation tests in ten parallel shards, and then checks one score for all of them.
`.github/scripts/mutation-shards.mjs` gives each shard a range of `src/parseMeasurement.ts`, a
range of `src/tokenize.ts`, or both. Shard 6 also has each other file. A range starts at a
top-level function that the script names. If you rename or move one of these functions, change its
name or order in the script. `tests/mutationShards.test.mjs` fails until the ranges cover both files.
The recorded shard reports in `tests/fixtures/mutation/shards/` have the same names. If you change a
name in the script, record them again, as `tests/fixtures/mutation/README.md` says.

The ranges give each shard about the same run time, not the same number of mutants. A mutant that
makes a loop endless takes about ten times as long as another mutant, because Stryker waits for its
timeout. If one `mutation` job takes much longer than the others, move a range start to another
top-level function. A change to the ranges changes no result: the report job fails unless the shards
together have each mutant of a full run one time.

### Lint rules

ESLint uses type information for each file that `tsconfig.json` or `tsconfig.scripts.json` includes.
The second file is only for ESLint. If a rule is wrong for this code, turn it off in
`eslint.config.js` and give the reason there. Don't add a disable comment to a line.

### Bundle size

The budgets are 9.0 kB for `dist/index.js` and 9.0 kB for `dist/index.cjs`, minified and
Brotli-compressed. `.size-limit.cjs` sets them; if this note disagrees, that file is right.

### Benchmarks

`pnpm bench` builds `dist/` and measures it with the files in `bench/`. `typical.bench.ts` has
README and `PARSING.md` examples and the measurement corpus. `worstCase.bench.ts` has the timing
test inputs and inputs at the default `maxLength`. `batch.bench.ts` measures `parseMeasurements`
and `parseMeasurementsColumnar` against scalar loops across batch sizes and workloads.
`createMeasurementParser.bench.ts` compares `parseMeasurement` with options against pre-validated
and cached `createMeasurementParser` instances. `pnpm check` doesn't run the benchmarks, and they
don't count toward coverage or mutation testing.

On each PR, the Benchmark workflow builds `main` and the PR, and measures both builds in turns on
one runner. The job summary shows the times side by side. A slower result doesn't fail the PR. To
compare two builds on your machine:

```bash
node .github/scripts/bench-compare.mjs <base build>/index.js dist/index.js
```

### Measurement corpus

`tests/corpus/measurements.jsonl` has one JSON entry per line, with these fields:

- `id`: unique, lowercase letters and digits with hyphens, such as `unicode-curly-quotes-1`.
- `input`: the text to parse.
- `options`: the `parseMeasurement` options, if any.
- `expected`: `{ "value": 70, "unit": "kg", "type": "weight" }`, `null`, or a list of both.
- `category`: one of `symbols`, `words`, `mixed-numbers`, `decimals`, `commas`, `hyphens`,
  `compact`, `unicode`, `typos`, `surrounding-text`, `multiple-measurements`, `unqualified`,
  `conversion`, `unsupported` and `prose`.
- `source`: `handwritten`, a Linear ticket ID such as `AFA-15`, or a URL.
- `note`: optional.

Run `pnpm test:unit -u` to update `tests/__snapshots__/corpus.test.ts.snap`. A `fix` PR that
changes `src/` must add an entry whose `source` is the ticket on its `Fixes` or `Part of` line.

### Unicode fuzz test

`tests/unicodeFuzz.test.ts` gives `parseMeasurement` generated strings from all of Unicode and
checks that each call doesn't throw, isn't slow, and returns `null` or a valid result.
`pnpm test` runs a small number of inputs with a fixed seed. `.github/workflows/nightly.yml` sets
the number of inputs for each night in `FUZZ_RUNS`, with a new seed.

A failure prints the seed, the path and the smallest failing input, such as:

```text
{ seed: 20261219, path: "9:1:1:1:1:1:1:1:1:1:1", endOnFailure: true }
Counterexample: ["\ud800",{"type":undefined,"normalizedUnit":undefined, ...}]
```

To replay it:

1. Check out the commit that failed. The same seed and path can give a different input after a
   change to the test or to fast-check.
2. Run the test with the printed seed and path:

   ```bash
   FUZZ_SEED=20261219 FUZZ_PATH=9:1:1:1:1:1:1:1:1:1:1 pnpm test:unit tests/unicodeFuzz.test.ts
   ```

3. Add the smallest failing input to a regression test. The path finds the input only while the
   generator stays the same.

If the job stops with no path, a parse possibly never ended. To find its input:

1. In `tests/unicodeFuzz.ts`, temporarily add `writeFileSync('fuzz-input.txt', escaped(raw))`
   before the `parseWithin` call.
2. Run the test with the `FUZZ_RUNS` and `FUZZ_SEED` values in the job's log. When it stops, the
   file has the input.

Each night uses a new seed, so a later pass doesn't show that a failure is fixed. A failure is
fixed only when its input passes.

### Security checks

- **Regexes:** `tests/regexBacktracking.test.ts` checks each regex literal and `RegExp` call in
  `src/` with [recheck](https://makenowjust-labs.github.io/recheck/). It fails when a regex can
  backtrack in super-linear time, or when it cannot check a `RegExp` call, such as one in a
  function. CodeQL also has ReDoS rules, but it did not report `/\.+$/` and `/;+$/` while `src/`
  had them. The test finds both, and it runs in `pnpm test`.
- **Dependencies:** `dependency-audit.yml` runs this command on `main` each night. It fails for each
  advisory that `.github/accepted-advisories.json` does not list:

  ```bash
  pnpm audit:deps
  ```

  Only the maintainer accepts an advisory. An entry names one installed version and the reason:
  `{ "advisory": "<advisory ID>", "package": "name@1.2.3", "reason": "<reason>" }`.

- **CodeQL:** the repository's default setup scans pull requests (not from forks), pushes to
  `main` and, each week, `main`. Do not add a CodeQL workflow: GitHub rejects its results while
  default setup is on. To read the setup and the open alerts:

  ```bash
  gh api repos/afahy/fluent-measures/code-scanning/default-setup
  gh api 'repos/afahy/fluent-measures/code-scanning/alerts?state=open'
  ```

## Commit messages

Commits and PR titles follow [Conventional Commits](https://www.conventionalcommits.org/), as
`commitlint.config.js` and `commitlint.pr-title.config.js` configure. CI checks both. PR titles
are at most 65 characters and have no Linear ticket ID.

## License

Contributions are under the project's [MIT License](LICENSE).
