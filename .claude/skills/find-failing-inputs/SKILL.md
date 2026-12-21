---
name: find-failing-inputs
description: Look for parseMeasurement inputs that a branch gets wrong. Use it in a new subagent for each PR that changes src/, with only the branch name and an optional ticket ID. It writes the expected result of each input first. Then it runs the inputs on the branch and on main, and reports each input whose result disagrees with the specification.
---

# Find failing inputs

<!-- cspell:ignore mktemp -->

Reviewers read the diff. This skill tests it: you write inputs that can break the change, and the
corpus test runs them. Each finding is then an input and two results, not an opinion.

You get only a branch name and an optional ticket ID. Don't read the PR body, its comments or other
reviews, so that you don't share their assumptions.

## 1. Find the features that the change touches

1. Read the ticket if supplied and accessible. Otherwise start with the diff.
2. Run `git diff origin/main...<branch> -- src/`. Use the local branch, which can be ahead of its
   push, or not pushed yet.
3. Open each file in `features/` whose "Source" line names a changed file.
4. Read its "How a user reaches it" and "Where the rules are" sections.
5. Read the README and `PARSING.md` sections that those sections name.

## 2. Write the inputs and their expected results

Write at least 20 inputs that a person could type into a height or weight field, or say to
voice input. The handle-findings skill says which inputs are plausible. The library is
for people who enter their own height or weight, so a failure that nobody can hit doesn't help
them. Use an input that isn't plausible only to reach a changed condition that no plausible
input reaches.

Aim the inputs at the changed lines:

- Each way to reach the feature that the feature file lists, and each option that changes it.
- The limits of each changed condition, for example 11 and 12 inches, a unit name of three
  characters, or a comma group of two and of three digits.
- The same input in other forms: digits and words, a space and no space, marks and unit names.
- Words that people write around a measurement, such as `I'm`, `about` or `tall`, and words
  that are near a unit name.

For each input, decide the expected output before you run it. Take it from the README, from
`PARSING.md` or from a hand calculation. Use 1 lb = 0.45359237 kg, 1 in = 2.54 cm and
1 ft = 12 in. When the specification leaves the choice between a value and `null` open, accept
both. When it doesn't cover the input at all, leave the input out.

Take each expected value from one rule or example, or from a hand calculation on one. Don't
combine the rules of two sections, such as compact heights and fuzzy matching, unless the README
or `PARSING.md` shows that combination. When only a combination would give the value, leave the
input out. If you think the combination should work, list it in your report as a question, not
as a failing input.

Write each input as a corpus line, as in `tests/corpus/measurements.jsonl`. `checkEntry` and
`CATEGORIES` in `tests/corpus.test.ts` give the fields and the categories. Give each
one an `id` that starts with `probe-`, the category that fits, and `"source": "handwritten"`.
Write the lines in a file in your scratchpad.

## 3. Run the inputs on the branch and on main

Do this in worktrees of your own, never in the PR's worktree. Each shell command runs in a new
shell, so a shell variable doesn't last to the next command. Use the paths that the commands
print.

1. Make a new temporary directory, so that two runs at the same time can't use the same path:

   ```bash
   mktemp -d
   ```

2. Write down the path that it prints. Use it in place of `<dir>` in each command below.
3. Add the two worktrees:

   ```bash
   git worktree add --detach <dir>/branch <branch>
   git worktree add --detach <dir>/main origin/main
   ```

In each worktree:

1. Run `pnpm install`.
2. Add your lines to the end of `tests/corpus/measurements.jsonl`.
3. Run `pnpm exec vitest run tests/corpus.test.ts -u`.
4. Read `tests/__snapshots__/corpus.test.ts.snap`. Each `probe-` entry that it lists under
   "wrong", "missed" or "throws" disagrees, with its actual output. An entry that it doesn't list
   agrees.

Then remove your two worktrees, and only those. Then remove the temporary directory:

```bash
git worktree remove --force <dir>/branch
git worktree remove --force <dir>/main
rmdir <dir>
```

## 4. Report

Report only these facts. Don't fix code, commit or post comments.

- Each `probe-` entry that disagrees on the branch: its corpus line, the actual output on the
  branch and on `main`, and the README or `PARSING.md` section, or the calculation, that gives
  the expected output.
- Mark each one **new** when it agrees on `main`, because the branch causes it. Mark it
  **on main** when it disagrees on both.
- Mark each one **plausible** or **not plausible**, as the handle-findings skill says.
- The number of inputs that agree on the branch.
- Apart from the findings, each combination that you left out but think should work, as a
  question.

The agent that started you judges each finding as the handle-findings skill says. It
adds each confirmed input to the corpus in the PR, with the outcome that it has there. It fixes
each finding that the branch causes in the PR. For a finding that is also on `main`, it files a
ticket only when the finding is plausible or a showstopper.
