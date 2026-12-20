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

- `unit`: the files that start no child process. The `test` job runs them with coverage, so they
  must reach 100% coverage of `src/` without the other groups.
- `subprocess`: the files that import `child_process` or `tests/gitEnvironment.ts`.
- `git-isolation`: `tests/gitEnvironment.test.ts`, which runs the `subprocess` files again in a
  repository that the tests must not change.

### Mutation shards

CI runs the mutation tests in ten parallel shards, and then checks one score for all of them.
`.github/scripts/mutation-shards.mjs` gives each shard a range of `src/parseMeasurement.ts`, a
range of `src/tokenize.ts`, or both. Shard 6 also has each other file. A range starts at a
top-level function that the script names. If you rename or move one of these functions, change its
name or order in the script. `tests/mutationShards.test.mjs` fails until the ranges cover both files.

The ranges give each shard about the same run time, not the same number of mutants. A mutant that
makes a loop endless takes about ten times as long as another mutant, because Stryker waits for its
timeout. If one `mutation` job takes much longer than the others, move a range start to another
top-level function. A change to the ranges changes no result: the report job fails unless the shards
together have each mutant of a full run one time.

### Bundle size

The budgets are 8.0 kB for `dist/index.js` and 8.0 kB for `dist/index.cjs`, minified and
Brotli-compressed. `.size-limit.cjs` sets them; if this note disagrees, that file is right.

### Benchmarks

`pnpm bench` builds `dist/` and measures it with the files in `bench/`. `typical.bench.ts` has
README and `PARSING.md` examples and the measurement corpus. `worstCase.bench.ts` has the timing
test inputs and inputs at the default `maxLength`. `pnpm check` doesn't run the benchmarks, and
they don't count toward coverage or mutation testing.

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

## Commit messages

Commits and PR titles follow [Conventional Commits](https://www.conventionalcommits.org/), as
`commitlint.config.js` and `commitlint.pr-title.config.js` configure. CI checks both. PR titles
are at most 65 characters and have no Linear ticket ID.

## License

Contributions are under the project's [MIT License](LICENSE).
