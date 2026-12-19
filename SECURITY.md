# Security policy

<!-- cspell:words anthropics publint -->

## Supported versions

[supported versions]

## Report a vulnerability

Use GitHub private vulnerability reporting. Do not put the details in a public issue, PR or comment.

1. Open the [Security tab](https://github.com/afahy/fluent-measures/security) of this repository.
2. Select **Report a vulnerability**.
3. Give the package version, the input and options, the result, and the effect on your application.

If GitHub does not show **Report a vulnerability**, the setting is off. Then open an issue that asks
the maintainer for a private channel. Do not describe the vulnerability in that issue.

## Threat model

This model covers the `@afahy/fluent-measures` package, its release process, and the CI workflows and
agents that work on this repository. Each threat lists the mitigations on `main` and the gaps.

### What the library protects

`parseMeasurement` is a synchronous function. Its source imports no package and no Node.js module. It
opens no file and no network connection. These are the things to protect:

- **Availability:** the CPU time and memory of the process that calls the parser.
- **Correctness:** a result that agrees with the text, or `null`.
- **Package integrity:** the npm package contains only the files and the build of a reviewed commit.
- **Repository integrity:** the source, the workflows, the release tags and the CI secrets.

The library does not protect the confidentiality of its input. A result returns the input in `raw`.

### Attackers and entry points

| Attacker                                     | Entry point                                                  | Threats |
| -------------------------------------------- | ------------------------------------------------------------ | ------- |
| A person who types or says a measurement     | The `input` of `parseMeasurement`                            | 1, 2    |
| A person who controls the caller's options   | The `options` of `parseMeasurement`                          | 1, 2, 3 |
| A person who controls a dependency or action | `pnpm-lock.yaml`, `.github/workflows/`                       | 4       |
| A person who gets the maintainer's access    | The npm account, the GitHub account, the release checkout    | 4, 5    |
| Any GitHub user                              | The title, body, code and comments of a PR, or an issue text | 6       |

### 1. CPU or memory exhaustion from untrusted input

An attacker sends a long or unusual string to block the process.

Mitigations:

- The parser returns `null` for a string of more than 1,000 UTF-16 code units, before it trims or reads
  the text. `maxLength` changes the limit. See `src/parseMeasurement.ts`, and the tests in
  `tests/parseMeasurement.inputLimits.test.ts`.
- Tests parse strings far above that limit and fail when the CPU time is too high. They use
  `parseWithin` from `tests/timing.ts`. Examples are `tests/parseMeasurement.longRuns.test.ts`,
  `tests/parseMeasurement.unicodeMinusCost.test.ts` and `tests/tokenize.forms.test.ts`.

Gaps:

- A large `maxLength`, or `Infinity`, removes the limit. The repository states no safe upper value.
- The timing tests cover only the patterns that they list. No check on `main` searches the regular
  expressions for slow patterns. A ReDoS check is planned.
- No test measures memory.
- The limit applies to one call. The caller must limit the number of calls.

### 2. A wrong result that looks valid

The parser returns a number that does not agree with the text, and the application uses it.

Mitigations:

- The parser reads the complete entry. It returns `null` for an entry that is unsupported, incomplete
  or ambiguous. `README.md` and `PARSING.md` specify this, and `tests/readme.test.ts` runs their
  examples.
- A result has a finite value above 0, in a unit of its type. `tests/invariants.test.ts` tests this
  with generated entries.
- A bare number returns `null` without `defaultUnit`. A misspelled unit returns `null` without `fuzzy`.
- `tests/corpus/measurements.jsonl` records expected results, and `tests/corpus.test.ts` checks them.
  `tests/properties.test.ts` compares results with a separate model in `tests/measurementModel.ts`.
- CI fails below 100% coverage of `src/` (`vitest.config.ts`) and below the mutation score in
  `stryker.config.json`.
- `.github/workflows/registry-examples.yml` tests the published package against the examples each week.

Gaps:

- The parser has no limit for a plausible person. `500000 kg` returns 500000. The caller must check the
  range.
- `fuzzy: true` accepts a unit with one spelling error, so it reads `180 ponds` as 180 pounds. The
  caller must decide if that is safe.
- `raw` is the input without changes, so it can contain quotation marks and line breaks. The caller must
  escape it before it goes into HTML, SQL or a log.
- The generated tests use fixed seeds, so each run tests the same entries.

### 3. Hostile option values

An application passes options from an untrusted source, such as a request body.

Mitigations:

- The parser checks the options object, `maxLength`, `type`, `normalizedUnit`, `defaultUnit` and
  `fuzzy`, and throws for an invalid value. It does this before it reads the text. See
  `src/parseMeasurement.ts` and `tests/parseMeasurement.nullOptionSentinels.test.ts`.
- An error message does not contain the invalid value.
- The unit tables that check an option have no prototype, so `__proto__` and `constructor` are not
  units. See `src/units.ts`.
- The parser reads each option one time. An option getter that throws, or that calls the parser, does
  not change a later result. `tests/parseMeasurement.callIsolation.test.ts` tests this.

Gaps:

- The parser cannot know who chose a valid value. `maxLength: Infinity` is valid and removes the limit
  in threat 1. Do not pass options from an untrusted source.
- The parser ignores an unknown option name, so a misspelled option has no effect and gives no error.
- The parser reads inherited properties. If other code changes `Object.prototype`, a call with an
  options object can use the changed value.

### 4. A compromised dependency or build

A development dependency, a GitHub Action or a runner changes the code that the project builds.

Mitigations:

- The package has no runtime dependencies. `package.json` lists only `devDependencies`.
- `pnpm-lock.yaml` records an integrity hash for each dependency. `.github/actions/setup/action.yml`
  installs with `--frozen-lockfile`.
- pnpm 10 does not run the install scripts of dependencies unless the project allows them.
  `package.json` pins the pnpm version and allows none.
- The workflows pin `pnpm/action-setup` and `anthropics/claude-code-action` to a commit SHA.
- Each workflow in `.github/workflows/` declares `contents: read` as its default token permission. Only
  `release-candidate.yml` (`actions: read`) and `release-docs.yml` (`actions: write`) add to that
  default. A job that needs more access declares it.
- CodeQL scans the code and the workflows through the default setup of GitHub code scanning. No file in
  the repository configures it. To check it, see the `CodeQL` check on a PR.
- After a release, `.github/workflows/deploy-docs.yml` builds the tagged commit again.
  `.github/scripts/docs-release.mjs` then compares each file with the npm package.

Gaps:

- Development dependencies run in CI and in the release build. A compromised build tool could change
  the package. The second build uses the same lock file, so it could contain the same change.
- No CI check fails for a known vulnerability in a dependency. Dependabot alerts report them, but only
  to the maintainer. A dependency audit in CI is planned.
- On 2026-12-19, an audit with pnpm reports known vulnerabilities in the development dependencies, and
  none in the runtime dependencies.
- `.github/dependabot.yml` sets `open-pull-requests-limit: 0`, so Dependabot opens no PR for a routine
  version update.
- Most workflows use GitHub's own actions by version tag, such as `actions/checkout@v4`, not by commit
  SHA. This includes `release-candidate.yml` and `deploy-docs.yml`.
- The `package` job in `.github/workflows/ci.yml` runs `publint` and `@arethetypeswrong/cli` with `npx`
  at exact versions. The lock file does not cover them or their dependencies.

### 5. A compromised npm publication

An attacker publishes a changed package, or changes the package between the build and npm.

Mitigations:

- No workflow publishes to npm, and no workflow uses an npm token. The maintainer publishes from an
  interactive terminal with 2FA, as `RELEASING.md` says.
- `.github/workflows/release-candidate.yml` validates and packs each version commit on a clean runner,
  after CI passes on `main`. It records the SHA-512 digest of the package.
- `.github/scripts/release.mjs` stops unless the checkout is clean, the commit is on `main`, CI passed
  for that commit, and the stored package matches its record. It publishes those bytes with lifecycle
  scripts disabled.
- The script compares the integrity value that npm serves with the recorded digest before it pushes the
  release tag. `tests/releaseScripts.test.ts` tests these steps.
- `RELEASING.md` requires the maintainer's approval for the exact version and commit SHA. It also
  forbids a person to give npm credentials to an agent.

Gaps:

- Releases have no npm provenance, so npm does not show which commit and build made a package.
- The script protects only a release that uses it. A person with access to the npm account can publish
  other bytes. No check on `main` reports an unexpected version.
- The repository cannot show the 2FA and token settings of the npm account.
- The digest argument of `pnpm release:publish` is optional. Without it, the script compares the package
  only with the record in the same checkout.
- On 2026-12-19, no GitHub ruleset protects the release tags. The only ruleset covers the default
  branch.

### 6. Untrusted text that reaches CI workflows and agents

A PR, comment or issue contains a shell command, a workflow command or instructions for an agent.

Mitigations:

- No workflow uses `pull_request_target`. For a PR from a fork, GitHub gives a `pull_request` workflow a
  read-only token and no secrets.
- `commitlint.yml`, `evidence.yml` and `regression-test.yml` pass the PR title or body to a script as an
  environment variable, not as part of a shell command.
- The scripts that check a PR, such as `.github/scripts/evidence.mjs`, escape text with
  `.github/scripts/workflow-commands.mjs`, so that the text cannot become a workflow command.
  `tests/workflowCommands.test.ts` tests the escapes.
- `.github/workflows/pr-status.yml` does not run for the PR and review events of a fork.
  `.github/workflows/late-bot-findings.yml` runs the scripts of the default branch, and only for two
  review bots.
- `.github/workflows/claude-review.yml` checks out the base commit and gives the PR to Claude as files.
  Claude can post inline comments. It cannot use a shell. `tests/claudeReviewWorkflow.test.ts` tests
  the permitted tools.
- `AGENTS.md` and `.claude/skills/handle-findings/SKILL.md` tell agents to treat comments as data, and
  never to run a command from a comment.
- `.claude/skills/pull-request/SKILL.md` tells agents to ask the maintainer before an action that is
  hard to undo, such as a merge or a publication.

Gaps:

- The rules for agents are instructions. No technical control makes an agent obey them.
- The `Main` ruleset requires no approving review, and it lets a repository administrator bypass each
  rule. An agent that uses an administrator's credentials can do the same.
- Text in a PR can mislead the Claude review. The review job also holds the Claude token. Do not use
  that review as the only review.
- A review bot can repeat untrusted text in a finding, and agents act on findings from that bot.
- A PR from a branch of this repository runs its own version of the `pull_request` workflows, with
  access to the secrets. Write access to the repository thus gives access to the CI secrets.

## Repository settings

These settings are not files, so a commit cannot show a change to them. The values are from 2026-12-19.

| Setting                                | Value                                                                                                 |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Private vulnerability reporting        | Off. The maintainer must enable it for the steps in "Report a vulnerability".                         |
| Code scanning                          | CodeQL default setup, for JavaScript, TypeScript and GitHub Actions                                   |
| `Main` ruleset                         | PRs only, squash merges only, no force-push, no deletion                                              |
| Required checks in the `Main` ruleset  | `ci-ok`, `Validate commits and PR title`, `Regression test fails without the fix`, and CodeQL results |
| Secret scanning and push protection    | On                                                                                                    |
| Dependabot alerts and security updates | On                                                                                                    |
| Approval for workflow runs from a fork | Only for a first-time contributor                                                                     |
| Permitted GitHub Actions               | All actions, with no required commit SHA                                                              |

To read the two public settings again, run these commands:

```bash
gh api repos/afahy/fluent-measures/private-vulnerability-reporting
gh api repos/afahy/fluent-measures/rulesets/23835447
```
