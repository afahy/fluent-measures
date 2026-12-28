# Security policy

<!-- cspell:words anthropics GHSA publint -->

## Supported versions

Only the latest published version of `@afahy/fluent-measures` gets security fixes.

## Report a vulnerability

Use GitHub private vulnerability reporting. GitHub shows the report only to you and the maintainers of
this repository. Do not put the details in a public issue, PR or comment.

1. Sign in to GitHub and open [Report a vulnerability](https://github.com/afahy/fluent-measures/security/advisories/new).
2. Give the package version, the input and options, the result, and the effect on your application.

No response time is promised.

## Threat model

This model covers the `@afahy/fluent-measures` package, its release process, and the CI workflows and
agents that work on this repository. Each threat lists the mitigations on `main` and the gaps.

### What the library protects

`parseMeasurement`, `createMeasurementParser`, `parseMeasurements` and `parseMeasurementsColumnar`
are synchronous functions. Their source imports no package and no Node.js module. They open no file
and no network connection. These are the things to protect:

- **Availability:** the CPU time and memory of the process that calls the parser.
- **Correctness:** a result that agrees with the text, or `null`.
- **Package integrity:** the npm package contains only the files and the build of a reviewed commit.
- **Repository integrity:** the source, the workflows, the release tags and the CI secrets.

The library does not protect the confidentiality of its input. A result returns the input in `raw`,
and a cached parser retains up to `cacheSize` raw input strings in memory until eviction.

### Attackers and entry points

| Attacker                                     | Entry point                                                   | Threats |
| -------------------------------------------- | ------------------------------------------------------------- | ------- |
| A person who types or says a measurement     | `input` / `inputs` of the parse functions or a created parser | 1, 2    |
| A person who controls the caller's options   | `options` of the parse functions or `createMeasurementParser` | 1, 2, 3 |
| A person who controls a dependency or action | `pnpm-lock.yaml`, `.github/workflows/`                        | 4       |
| A person who gets the maintainer's access    | The npm account, the GitHub account, the release checkout     | 4, 5    |
| Any GitHub user                              | The title, body, code and comments of a PR, or an issue text  | 6       |

### 1. CPU or memory exhaustion from untrusted input

An attacker sends a long or unusual string to block the process.

Mitigations:

- The parser returns `null` for a string of more than 1,000 UTF-16 code units, before it trims or
  reads the text. `maxLength` changes the limit. See `src/parseMeasurement.ts`, and the tests in
  `tests/parseMeasurement.inputLimits.test.ts`.
- When a caller raises that limit and the general parser scans more than 1,000 input code units,
  `src/expression.ts` finishes with a successful match on an empty string. This releases the
  normalized text held by V8's last regular expression match, including on rejection. The caller
  still owns the original text in a returned result's `raw` field. See `tests/hugeInputs.test.ts`.
  `src/parseMeasurement.ts` does the same when its fast path matches more than 1,000 code units.
  See `tests/plainInputs.test.ts`.
- `createMeasurementParser` disables caching by default (`cacheSize: 0`). When enabled, each
  parser keeps a private `Map` bounded to at most `cacheSize` entries (oldest-first eviction) and
  skips caching strings longer than `Math.min(maxCachedInputLength, maxLength)` (default 64
  UTF-16 code units). On a cache miss, it copies the key string before parsing so short substrings
  sliced from larger strings do not pin the parent string buffer in V8. Non-string inputs bypass
  the cache, and every returned result is cloned so caller mutations cannot corrupt cached entries.
  See `src/parseMeasurement.ts` and `tests/parseMeasurement.createParser.test.ts`.
- Tests parse strings far above that limit and fail when the CPU time is too high. They use
  `parseWithin` from `tests/timing.ts`. Examples are `tests/parseMeasurement.longRuns.test.ts`,
  `tests/parseMeasurement.unicodeMinusCost.test.ts` and `tests/tokenize.forms.test.ts`.
- `tests/unicodeFuzz.test.ts` gives the parser random strings from all of Unicode, with runs of up
  to 100,000 characters. It fails when a parse throws or its CPU time is too high. The `fuzz` job in
  `.github/workflows/nightly.yml` runs it with more strings and a new seed each night.
- A regular expression in `src/tokenize.ts` with an unbounded loop has no `u` flag and no capture
  group in the loop, because V8 then stores no state for each character and throws no `RangeError`
  on a long string. `tests/hugeInputs.test.ts` gives the built package strings of 4 to 24 million
  characters, and fails when a parse throws.
- The general parser checks at most two leading UTF-16 code units for invalid prefixes. With
  fuzzy matching off, it also checks for unknown words before tokenization on inputs of at most
  1,000 code units. Raising `maxLength` leaves that bound in place. Longer inputs still go
  through the regular expression cleanup in `src/expression.ts`.
- Direct fraction matching runs only on trimmed, lowercased text shorter than 22 code units.
  The tokenizer restores each global pattern's position even if another parse runs during
  the match or fraction conversion. See `tests/parseMeasurement.callIsolation.test.ts`.
- The tokenizer rewrites the first 9,000 characters, and reads more only when the grammar needs the
  text after them. The grammar stops at the first word that cannot continue the entry, reads a
  second number only after a unit that has a smaller unit, and keeps one token for the digits after
  `point`. See `src/tokenize.ts` and `src/expression.ts`. `tests/tokenize.longInputs.test.ts`,
  `tests/leadingRejectWork.test.ts` and `tests/numberReadingWork.test.ts` count this work.
  The tokenizer processes Unicode letters, numbers and combining marks one match at a time
  so it doesn't retain every match until the end of the string. `tests/hugeInputs.test.ts`
  covers a padded weight followed by 262,144 combining marks and strings of about 1.5 million
  characters with a heap limit of 24 MiB.
- `parseMeasurementsColumnar` keeps no result objects. `tests/hugeInputs.test.ts` parses a million
  rows with a heap limit of 64 MB.
- CodeQL scans `main` with queries for slow regular expressions (`js/redos` and
  `js/polynomial-redos`). Threat 4 says how CodeQL runs.
- `tests/regexBacktracking.test.ts` checks each regular expression literal and `RegExp` call in `src/`
  with `recheck`, on each PR and each push to `main`. It fails when one can backtrack in super-linear
  time, or when a `RegExp` call is neither a top-level call that loads nor a zero-argument lazy call
  whose pattern and flags evaluate statically from constants and match what runs.

Gaps:

- A large `maxLength` weakens the limit, and `Infinity` removes it. A large `cacheSize` or
  `maxCachedInputLength` likewise weakens the cache memory bound, and a `cacheSize` above the
  JavaScript engine's `Map` capacity (2^24 entries in V8) can throw once that capacity is reached.
  String representation and detachment depend on the JavaScript engine. The repository states no
  safe upper value.
- The other timing tests cover only the patterns that they list, and the strings of
  `tests/unicodeFuzz.test.ts` are random. The regular expression test does not check slow code
  outside regular expressions, a string that code passes to `match` or `search` as a pattern, or an
  indirect constructor lookup with a dynamic property key (such as `globalThis[name]`). For some
  regular expressions with a lookaround, `recheck` searches for an attack string and gives no proof
  that none exists.
- The memory tests cover only `parseMeasurementsColumnar` and the strings that they list. A valid
  entry of millions of characters still needs memory for its complete text.
- The limit applies to each string element, not to the number of calls or batch size. For
  `parseMeasurements` and `parseMeasurementsColumnar`, the parser allocates output arrays of size
  `inputs.length` and parses all elements synchronously; callers control the input array size and
  must bound `inputs.length` when accepting untrusted arrays.

### 2. A wrong result that looks valid

The parser returns a number that does not agree with the text, and the application uses it.

Mitigations:

- The parser reads the complete entry. It returns `null` for an entry that is unsupported,
  incomplete or ambiguous. `README.md` and `PARSING.md` specify this, and `tests/readme.test.ts`
  runs their examples.
- A result has a finite value above 0, in a unit of its type. `tests/invariants.test.ts` tests this
  with generated entries.
- A bare number returns `null` without `defaultUnit`. A misspelled unit returns `null` without
  `fuzzy`.
- `tests/corpus/measurements.jsonl` records expected results, and `tests/corpus.test.ts` checks
  them. `tests/properties.test.ts` compares results with a separate model in
  `tests/measurementModel.ts`.
- CI fails below 100% coverage of `src/` (`vitest.config.ts`). On a PR that changes an input of the
  mutation tests, and each night on `main`, CI also fails below the mutation score in
  `stryker.config.json`.
- `.github/workflows/registry-examples.yml` tests the published package against the examples each
  week.

Gaps:

- The parser has no limit for a plausible person. `500000 kg` returns 500000. The caller must check
  the range.
- `fuzzy: true` accepts a unit with one spelling error, and the typos that `PARSING.md` lists. It
  reads `180 ponds` as 180 pounds. The caller must decide if that is safe.
- `raw` is the input without changes, so it can contain quotation marks and line breaks. The caller
  must pass it to SQL as a bound parameter, encode it for HTML, and escape line breaks in a log.
- The generated tests use fixed seeds, so each run tests the same entries. Only the nightly run of
  `tests/unicodeFuzz.test.ts` uses a new seed. That test does not know the correct result of an
  entry, so it cannot find a wrong result that has a valid form.

### 3. Hostile option values

An application passes options from an untrusted source, such as a request body.

Mitigations:

- The parser checks the options object, `maxLength`, `type`, `normalizedUnit`, `defaultUnit` and
  `fuzzy`, and throws for an invalid value. It does this before it reads the text.
  `createMeasurementParser` validates those same options once at creation time along with
  `cacheSize` (non-negative safe integer) and `maxCachedInputLength` (positive safe integer), and
  snapshots the validated settings so later mutations to the options object have no effect. See
  `src/parseMeasurement.ts`, `tests/parseMeasurement.inputLimits.test.ts`,
  `tests/parseMeasurement.defaultUnit.test.ts`, `tests/parseMeasurement.fuzzyUnits.test.ts` and
  `tests/parseMeasurement.createParser.test.ts`.
- An error message of the parser does not repeat an unknown value. When two valid options conflict,
  the message can name the unit and the type.
- The parser compares a unit option with the own property names of the unit table, so `__proto__`
  and `constructor` are not units. See `src/parseMeasurement.ts` and `src/units.ts`. The word table
  and the per-parser caches use a `Map`, so prototype property names cannot collide with a word or
  a cached entry.
- The parser reads each option one time per call (once at creation for `createMeasurementParser`,
  and once per batch for `parseMeasurements` and `parseMeasurementsColumnar`). An option getter
  that throws, or that calls the parser, does not change a later result.
  `tests/parseMeasurement.callIsolation.test.ts`, `tests/parseMeasurement.createParser.test.ts` and
  `tests/parseMeasurements.test.ts` test this.
- A numeric property that other code adds to `Object.prototype`, `Array.prototype` or
  `String.prototype` does not change how the parser reads a text. The parser reads no character
  after the end of a string and links its tokens without an array. The internal pair of
  measurement parts always has its own second slot, even when its value is `undefined`.
  The batch parser gives its new output array a null prototype while filling it, so
  inherited numeric getters and setters cannot intercept the writes. It restores
  `Array.prototype` before returning the array. See `tests/parseMeasurements.test.ts`.
- A patched `RegExp.prototype.exec` can trigger another parse while a match is in progress.
  The plain parser shares an anchored pattern without the global or sticky flags.
  Each long input gets its numeric boundary from its own match, so a nested parse
  cannot move that boundary.
  The tokenizer saves and restores the position of the token pattern and each normalization
  pattern, even if the nested call throws. See `tests/parseMeasurement.callIsolation.test.ts`
  and `tests/hugeInputs.test.ts`.

Gaps:

- The parser cannot know who chose a valid value. `maxLength: Infinity` is valid and removes the
  limit in threat 1, and large `cacheSize` or `maxCachedInputLength` values weaken the cache
  memory cap (or can exceed the engine's `Map` capacity). Do not pass options from an untrusted
  source.
- The parser ignores an unknown option name, except three retired names that throw. A misspelled
  option thus has no effect and gives no error.
- The parser reads inherited properties. If other code changes `Object.prototype` or
  `Array.prototype`, a call with an options object or a sparse input array can use the changed
  value.
- An option getter is the caller's code. It runs before the length check, and the parser passes on
  each error that it throws.

### 4. A compromised dependency or build

A development dependency, a GitHub Action or a runner changes the code that the project builds.

Mitigations:

- The package has no runtime dependencies. `package.json` lists only `devDependencies`.
- `pnpm-lock.yaml` records an integrity hash for each dependency. `.github/actions/setup/action.yml`
  installs with `--frozen-lockfile`.
- pnpm 10 does not run the install scripts of dependencies unless the project allows them.
  `package.json` pins the pnpm version and allows none.
- Each workflow and `.github/actions/setup/action.yml` use each action by commit SHA, with its
  version in a comment. `tests/workflowActionPins.test.ts` tests this. A repository setting also
  makes a job fail if it uses an action by tag or branch.
- Each month, Dependabot opens a PR for the new minor and patch versions of the actions, and a PR
  for the new major versions. Each PR updates the commit SHA and the version comment. Dependabot
  waits until a version is 7 days old before it uses that version. The default wait is 3 days. The
  longer wait gives more time for a person to find a bad release and for its publisher to remove it.
  `.github/dependabot.yml` configures this.
- Each workflow in `.github/workflows/` declares `contents: read` as its default token permission.
  Only `release-candidate.yml` (`actions: read`) and `release-docs.yml` (`actions: write`) add to
  that default. A job that needs more access declares it.
- CodeQL scans the code and the workflows through the default setup of GitHub code scanning. No file
  in the repository configures it. To check it, see the `CodeQL` check on a PR from a branch of this
  repository. GitHub does not run it on a PR from a fork.
- `.github/workflows/dependency-audit.yml` runs the `audit:deps` script on `main` each night. It
  fails for each known vulnerability in `pnpm-lock.yaml` that `.github/accepted-advisories.json` does
  not list. Only the maintainer accepts a vulnerability, for one installed version and with a reason.
- After the release tag is pushed, `.github/workflows/deploy-docs.yml` builds the tagged commit
  again. `.github/scripts/docs-release.mjs` then compares each file with the npm package.

Gaps:

- Development dependencies run in CI and in the release build. A compromised build tool could change
  the package. The second build uses the same lock file, so it could contain the same change.
- The job in `deploy-docs.yml` installs and runs development dependencies with a token that can
  write to the repository and to GitHub Pages. A compromised dependency could use that token.
- A release tag keeps the pnpm version of its commit, and pnpm changes to that version in the source
  of the tag. `deploy-docs.yml` thus installs and builds each tag up to `v0.3.1` with pnpm 10.10.0,
  which has known vulnerabilities. GHSA-hwx4-2j3j-g496 lets a package replace project files during
  an install.
- Only Corepack compares pnpm with the hash in `packageManager`. `pnpm/action-setup` in CI and the
  fallback in `.husky/bin/pnpm` install that version with no hash check.
- The dependency audit is a nightly run, not a check on a PR. A PR can thus add a dependency with a
  known vulnerability, and a failed audit blocks no merge and no release. The audit does not cover
  GitHub Actions, the pinned pnpm, or the tools that a workflow runs with `npx`.
- For npm packages, `.github/dependabot.yml` sets `open-pull-requests-limit: 0`, so Dependabot opens
  no PR for a routine version update of a package.
- Dependabot gives no alert for an action that a workflow uses by commit SHA. Its PRs for newer
  versions come one time each month, and a person must merge them. An action with a known
  vulnerability can thus stay for a month or more. Dependabot does not update
  `anthropics/claude-code-action`, because `tests/claudeReviewWorkflow.test.ts` requires its commit
  SHA. A person must update that action and the test.
- The 7-day wait also applies to a version that fixes a vulnerability. If such a version is less
  than 7 days old, Dependabot can open a PR for the version before it. The fix then waits for the PR
  of the next month. GitHub does not document where Dependabot reads the age of a version. Its source
  code reads the date of the git tag, and the publisher of the action sets that date. A publisher can
  thus give a new version an old date, and the wait does not stop that version.
- The `package` job in `.github/workflows/ci.yml` runs `publint` and `@arethetypeswrong/cli` with
  `npx` at exact versions. `dependency-audit.yml` runs a newer pnpm in the same way. The lock file does
  not cover these tools or their dependencies, and npm can run their install scripts.

### 5. A compromised npm publication

An attacker publishes a changed package, or changes the package between the build and npm.

Mitigations:

- No workflow publishes to npm, and no workflow uses an npm token. The maintainer publishes from an
  interactive terminal with 2FA, as `RELEASING.md` says.
- `.github/workflows/release-candidate.yml` validates and packs each version commit on clean
  runners, after CI passes on `main`. It records the SHA-512 digest of the package.
- `.github/scripts/release.mjs` stops unless the checkout is clean, the commit is on `main`, CI
  passed for that commit, and the stored package matches its record. It publishes those bytes with
  lifecycle scripts disabled.
- The script compares the integrity value that npm serves with the recorded digest before it pushes
  the release tag. `tests/releaseScripts.test.ts` tests these steps.
- `RELEASING.md` requires the maintainer's approval for the exact version and commit SHA. It also
  forbids a person to give npm credentials to an agent.
- GitHub rulesets protect the release tags and the `verified-docs` branch. No person and no token
  can move or delete a `v*` tag, and only a repository administrator can create one. No person and
  no token can delete `verified-docs` or force-push to it.

Gaps:

- Releases have no npm provenance, so npm does not show which commit and build made a package.
- The script protects only a release that uses it. A person with access to the npm account can
  publish other bytes. No check on `main` reports an unexpected version.
- The comparison with a second build starts after npm serves the package, and only for a pushed
  release tag. A publication without a tag gets no comparison.
- The repository cannot show the 2FA and token settings of the npm account.
- The digest argument of `pnpm release:publish` is optional. Without it, the script compares the
  package only with the record in the same checkout.
- A repository administrator can change or delete a ruleset. A workflow token that can write to the
  repository can still add a commit to `verified-docs`.

### 6. Untrusted text that reaches CI workflows and agents

A PR, comment or issue contains a shell command, a workflow command or instructions for an agent.

Mitigations:

- No workflow uses `pull_request_target`. For a PR from a fork, GitHub gives a `pull_request`
  workflow a read-only token and no secrets. A repository setting stops each workflow run for a PR
  from a person outside the repository until the maintainer approves it.
- `commitlint.yml`, `evidence.yml` and `regression-test.yml` pass the PR title or body to a script
  as an environment variable, not as part of a shell command.
- `.github/scripts/workflow-commands.mjs` escapes the PR text in the annotations and file lists that
  the PR check scripts print, so that the text cannot become a workflow command.
  `tests/workflowCommands.test.ts` tests the escapes.
- `.github/workflows/pr-status.yml` does not run for the PR and review events of a fork. For a
  PR comment, a CI run or the schedule, it runs the workflow and scripts of the default branch, and
  reads the PR as data through the API.
- `.github/workflows/late-bot-findings.yml` runs the scripts of the default branch, and only for two
  review bots.
- `.github/workflows/claude-review.yml` reviews only non-draft PRs targeting `main`. It checks out
  the base SHA on `main` without storing credentials. It tells Claude to follow that commit's
  instructions and treat the PR as untrusted data. It allows inline comments and denies the shell.
  `tests/claudeReviewWorkflow.test.ts` tests these rules.
- `AGENTS.md` tells agents to treat PR content and comments as untrusted data and never to run a
  command from a comment. It requires maintainer approval for actions that are hard to undo.
  Agents need explicit approval to stack PRs, separate approval to merge each PR and separate
  approval to publish a package.

Gaps:

- The rules for agents are instructions. No technical control makes an agent obey them.
- A checkout of a PR branch runs the Git hooks of that branch from `.husky/`, and an install or a
  test runs its code. This code has the access of the local user. Read the diff of a fork on GitHub
  before you check it out.
- Output of other tools is not escaped. An example is the commit text that `commitlint.yml` prints.
- The `Main` ruleset requires no approving review, and it lets a repository administrator bypass
  each rule. An agent that uses an administrator's credentials can do the same.
- Text in a PR can mislead the Claude review. The review job also holds the Claude token. Only
  opening a PR or marking it ready for review triggers the workflow. Retargeting a PR or pushing
  a commit alone does not trigger it. Do not use it as the only review.
- A review bot can repeat untrusted text in a finding, and agents act on findings from that bot.
  After a PR closes, `late-bot-findings.yml` copies such text to a GitHub issue, or to Linear if a
  Linear key is set.
- `.github/scripts/pr-state.mjs` does not check the permissions of a person who replies to a review
  bot. Any GitHub user can thus mark a finding as answered, and the `pr-status` result can change to
  `ready`. Any GitHub user can also request changes, which tells an agent to read that review.
- A PR from a branch of this repository runs its own version of the `pull_request` workflows, with
  access to the repository secrets. Write access to the repository thus gives access to these
  secrets.

## Repository settings

These settings are not files, so a commit cannot show a change to them. The values are from 2026-12-19.

| Setting                                | Value                                                                                                                    |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Private vulnerability reporting        | On                                                                                                                       |
| Code scanning                          | CodeQL default setup, for JavaScript, TypeScript and GitHub Actions                                                      |
| `Main` ruleset                         | PRs only, squash merges only, no force-push, no deletion                                                                 |
| Required status checks in `Main`       | `ci-ok`, `Validate commits and PR title`, `Regression test fails without the fix`                                        |
| Other rules in `Main`                  | CodeQL: no security alert of high severity or above, and no error. Code quality: no error. Copilot review: on each push. |
| `Release tags: no change` ruleset      | `v*` tags: no update, no force-push, no deletion. No person can bypass it.                                               |
| `Release tags: creation` ruleset       | `v*` tags: only a repository administrator creates one                                                                   |
| `Verified docs` ruleset                | `verified-docs` branch: no force-push, no deletion. No person can bypass it.                                             |
| Secret scanning and push protection    | On                                                                                                                       |
| Dependabot alerts and security updates | On                                                                                                                       |
| Approval for workflow runs from a fork | For each contributor from outside the repository                                                                         |
| Permitted GitHub Actions               | All actions, each by full commit SHA                                                                                     |

To read the public settings again, run these commands:

```bash
gh api repos/afahy/fluent-measures/private-vulnerability-reporting
gh api repos/afahy/fluent-measures/rulesets/23835447
gh api repos/afahy/fluent-measures/rulesets/30021707
gh api repos/afahy/fluent-measures/rulesets/30021708
gh api repos/afahy/fluent-measures/rulesets/30021709
```
