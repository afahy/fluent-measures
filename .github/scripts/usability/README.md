# Usability grader

<!-- cspell:words selfcheck -->

Keep the answer key outside the repository and reviewer folders. Set `KEY` to its absolute
path, `ROUND` to the round directory and `REVIEWER` to one of its `reviewer-*` directories.
Each reviewer needs the package under test installed in `sandbox/`. The grader runs submitted
code with your permissions. Inspect the files before grading and use an isolated environment.

Run these commands from the repository root.

```sh
node .github/scripts/usability/grade.mjs selfcheck --key "$KEY" --sandbox "$REVIEWER/sandbox"
node .github/scripts/usability/grade.mjs reviewer --key "$KEY" --dir "$REVIEWER"
node .github/scripts/usability/grade.mjs round --key "$KEY" --round "$ROUND"
```

1. Run `selfcheck` for each sandbox package. Stop if the reference calls disagree with the key.
2. Run `reviewer` for each reviewer. It reads `answers.json`, plus `trace.jsonl` and `tasks.md`
   when present, and writes `grade.json`. Check `runLog` for commands that exited successfully
   with a wrong result. Count those wrong turns in `synthesis.md`.
3. Run `round` after grading everyone. It writes `metrics.json` and `metrics.md`. Only core
   tasks count toward the metric thresholds. Compare holdout results separately. A round
   passes when the metrics pass and `synthesis.md` has no open S1 or S2 finding in scope.
