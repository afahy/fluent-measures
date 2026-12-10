---
name: steward
description: Watch this repository's pull requests until they merge, and finish them. Load after each push to a PR, when a GitHub event, timer or background command wakes you about a PR, before you report a PR ready, merge it or close it, after it merges or closes, and before you end a turn while a PR is open. It says how to read `pnpm pr:status`, how to wait, the final checks before and after a merge, how to merge when asked, and when your task is finished.
---

# Watching a pull request

`pnpm pr:status <pr>...` decides what a PR needs. It reads GitHub's REST API for the PR's head
commit and reports CI, unanswered review findings and the merge state. Don't write your own
checks for these. If `pr:status` gets something wrong, file a ticket for
`.github/scripts/pr-state.mjs` with a test built from the PR's real API responses. Keep that fix
in its own PR.

## Each time you look at a PR

Run `pnpm pr:status <pr>` (or `pnpm pr:status 61 62 63` for several) and act on the state it
prints. Add `--json` if you need to parse the output.

| State           | Exit code | What to do                                                                                                                                 |
| --------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `needs-agent`   | 10        | Handle each item under "Why" as the handle-findings skill says. Push if you changed code, then wait.                                       |
| `waiting`       | 20        | Wait, as the next section says.                                                                                                            |
| `waiting-human` | 30        | Say once, in one line, what the maintainer needs to do. Then wait for the maintainer, as the next section says.                            |
| `ready`         | 0         | Do "Finish the PR" below, then wait for the maintainer. Arm no timed check-in for it ("Waiting", step 3).                                  |
| `merged`        | 40        | Do the comment check from "Finish the PR" at once. `pr:status` still lists bot threads with no reply. Then do the rest of "Finish the PR". |
| `closed`        | 41        | The same as `merged`.                                                                                                                      |

Read "Notes" for bot replies and other recent comments. Handle findings as the handle-findings
skill says.
Review requests and in-progress bot reviews do not affect the status. Existing Codex and Claude
findings, including Claude summaries posted by `github-actions[bot]`, still need an answer.

## Waiting

Before you end a turn, make sure something will wake you when the PR changes. Never end a turn
while a PR is `needs-agent` for a reason you can act on, or while nothing is armed for a PR
that's `waiting` or `waiting-human`. There are three exceptions:

- A PR can stay `needs-agent` for a reason you can't clear yet, for example failed CI on a draft
  that waits on a maintainer's decision ("Stop and ask" in the pull-request skill), or a CI failure
  during a GitHub Actions incident. Leave that PR out of `--wait`, which would return at once, and
  say so in your report.
- When the timed check-ins in step 3 run out, say so in your report and stop.
- A `ready` PR that awaits merge needs nothing armed, as step 3 says.

1. If the session can run a background command, run `pnpm pr:status <pr>... --wait` in the
   background. It polls until a PR needs you, is ready or closes, or until a PR waiting on a
   person gets news. It gives up after `--timeout` minutes, 100 by default. Give the background
   command a longer timeout. Claude Code stops a background command after 30 minutes unless you
   set a timeout, up to 2 hours. When a call returns with a state, or with "Nothing changed in …
   min.", act on what it printed, then run the call again for any PRs still waiting on CI.
   A call can also end with an error, or Claude Code can stop it at its timeout. Then read what
   it printed. Exit code 3 means that GitHub refused the token, and 2 that an argument is wrong.
   With code 1 after a 404 or 422, a PR number or the repository is wrong. Fix these before you
   run the call again. Network errors, server errors and rate limits end the call after five
   tries in a row. The next try can come after `--timeout`. Then the call ends with the error,
   and also prints its last result if it has one. After an error, run the call again after 10
   minutes, or after the rate limit resets. Do this also when "Nothing changed" names an error.
   Arm a timed check-in for that time, such as a scheduled wake-up. When you run a call again,
   leave out each PR that merged or closed and each `ready` PR, because `--wait` returns
   at once for those states. If every remaining PR is `waiting-human`, follow step 3.
2. In a cloud session, also subscribe to the PR's GitHub events. The container can stop and take
   the background command with it. On each event or check-in, run `pnpm pr:status <pr>...`
   first, as "Each time you look at a PR" says. Restart `--wait` if it stopped and a PR is
   still waiting on CI. If the output is the same as last time, end the turn in one short line.
3. Use a timed check-in (`send_later`, a scheduled wake-up or cron) when neither of those can
   wake you. Use one also for each PR that waits on the maintainer and that `--wait` doesn't
   watch, but never for a `ready` PR that awaits merge. Don't ask the maintainer to tell you
   when they merge.
   - While a PR is `waiting`, check in 40 to 50 minutes after the last turn, so the cache is
     still warm. After three check-ins in a row with CI still running, report that it is stuck
     and stop.
   - For a `ready` PR that awaits merge, a timed check-in would wake the session only to report
     no change. Without one, and without a GitHub event (step 2), nothing wakes you when the PR
     changes. The maintainer can merge it out of session, or a new finding or a conflict can
     arrive. Look at the PR again at the start of your next turn, for example when the
     maintainer writes. The steps after a merge in "Finish the PR" then run at that time, not
     at the time of the merge. If the PR is still `ready`, don't report it again.
   - For each other PR that waits on the maintainer, such as a `waiting-human` PR, check in
     every 4 hours, for up to 24 hours.

## CI on main

`pnpm pr:status` doesn't cover `main`. After a merge, watch CI on `main` by the merge commit's
full SHA. Its result is the CI workflow's `ci-ok` check, for example from
`gh api 'repos/afahy/fluent-measures/commits/<sha>/check-runs?check_name=ci-ok'`. `ci-ok` starts
after the other CI jobs end, and it fails when one of them fails. Wait until it is there and its
status is `completed`, then read its conclusion. If the conclusion isn't `success`, or `ci-ok`
hasn't completed 45 minutes after the merge, read the commit's other check runs. A `ci-ok` that
hasn't completed can be missing, or have a status such as `queued` or `in_progress`. Find the CI
job that failed or was cancelled, or the one that no runner picked up. If you find none, report
that CI on `main` is stuck, and stop. A push to `main` runs only CI's `test` and `package`
jobs, so its `ci-ok` doesn't cover mutation testing or the docs audit. `nightly.yml` runs them
on `main` each night. Its check runs are named `ci / <job>`, so they don't match the `ci-ok`
query, and they aren't part of watching a merge. Workflows other than CI, such as `pr-status.yml`,
`late-bot-findings.yml` and `deploy-docs.yml`, add check runs to the merge commit too. Their
results aren't CI results. Don't use `gh run list --branch main`, which hid queued runs during
an Actions incident.

Once the merge's `ci-ok` passes, also read the conclusion of the last completed Nightly run, for
example from
`gh run list --repo afahy/fluent-measures --workflow nightly.yml --branch main --status completed --limit 1 --json conclusion,headSha,url`.
If it isn't `success`, report the failure and its URL with your result. A Nightly failure is a
failure on `main` that no push showed, so it isn't caused by the PR that you merged.

## Finish the PR

- Before you report a PR ready to merge, or merge it, review what changed since its last review.
  For a PR that your `gh` account didn't open, or when you can't tell, that is all of step 9 of
  "Build the PR" in the pull-request skill, each time. For your own PR:

  1. `<old>` is the full SHA on the `Reviewed at` line of the PR body (step 11 of "Build the
     PR"). `<new>` is the `headRefOid` that `gh pr view <pr> --json headRefOid` prints.
  2. Do all of step 9 again if the PR body has no such line, or if one of these commands exits
     with a code other than 0: `git fetch origin`, `git merge-base --is-ancestor <old> <new>`
     or `git merge-base origin/main <old>`.
  3. Otherwise, if `<old>` and `<new>` are the same SHA, don't review again. Only this case, and
     a command in step 4 that prints nothing, need no review.
  4. Otherwise, run this command in a checkout of the repository:

     ```bash
     (git diff -z --name-only --no-renames origin/main...<old>
       git diff -z --name-only --no-renames origin/main...<new>) |
       xargs -0 git -C "$(git rev-parse --show-toplevel)" diff <old> <new> --
     ```

     It prints what changed from `<old>` to `<new>` in each file that the PR changes. If it
     fails, do all of step 9 again. If it prints nothing, there is nothing to review: go to
     step 5. Otherwise, review its output against the checklist in
     `.github/workflows/claude-review.yml`, and read callers and other context as they are at
     `<new>`. In Claude Code, start a new subagent for this review. Give it the command with the
     two SHAs in it, the checklist path, the branch name and the ticket ID, and not your own
     view of the change. It reads the output itself and doesn't run the `code-review` skill,
     which reviews a whole branch.

  5. Fix the in-scope findings of the review. Then set the `Reviewed at` line of the PR body to
     the commit that the review read. That is `<new>` after step 4, and the SHA that step 9
     notes after step 2. This edit of the PR body starts some checks again, so wait for them
     before you report the PR ready. If you made a fix commit, push it and start again at
     step 1.

- Report a PR ready only when each finding is fixed, filed as a ticket, or answered on its
  thread as not reproducible, not valid or not worth fixing, and these checks pass: `ci-ok`,
  `Validate commits and PR title`, `Regression test fails without the fix` and
  `Evidence of changed results`. A skipped check counts as passed.
- Right before you merge or close a PR, check its comments one last time. Run
  `pnpm pr:status <pr>` to list bot threads with no reply, then read all review threads, reviews
  and PR comments with `gh api --paginate`. Judge each unanswered finding with the
  handle-findings skill:
  - Showstopper: fix it, then do this check again.
  - Valid and worth fixing: file it. Put this check's new findings in one ticket unless an open
    ticket covers them, and reply on each thread with the ticket ID.
  - Otherwise: reply on its thread with the reason.
  - Then merge or close the PR if the maintainer authorized it.
- When the PR is ready, wait for the maintainer as "Waiting" says, with no timed check-in.
- When you see that the maintainer merged or closed the PR, do the same comment check at once.
  After a merge out of session, that is the next time you look at the PR. File each new
  finding that is valid and worth fixing. Give a showstopper's ticket Urgent priority, and tell
  the maintainer in your report.
- After GitHub shows the PR merged with your last commit, pull `main`, remove the PR's worktree
  and delete its local branch with `git branch -D`.
- Watch CI on `main` as "CI on main" says. If it fails for a reason other than a missing runner,
  report the failure and stop.

## Merging

The maintainer merges PRs. Merge only a specific PR that the maintainer explicitly asks you to:

1. Complete "Finish the PR", confirm `pnpm pr:status <pr>` reports `ready`, and resolve each
   "Stop and ask" decision (pull-request skill).
2. Record each result change that the ticket doesn't ask for in the PR body and a ticket comment.
3. Run `gh pr merge <number> --squash`. Never add `--admin` or `--auto`.
4. Comment on the ticket with the PR link and each decision the maintainer may want to change.

To undo a merge, open a revert PR. If merging starts to publish the package, stop and tell the
maintainer.

## Finish your task

A reply without a tool call ends your turn. For a ticket, the task ends after the merge, the
steps after it in "Finish the PR", and CI on `main`. While that work is open, don't end a turn
with a summary that names the next step without starting it, an offer to continue, or a list of
decisions that block nothing. Put status notes in the same message as your next tool call. End
your turn only when no work can continue without the maintainer. When the only work left is a
`ready` PR that awaits merge, end your turn. Its task stays open, and the steps after the merge
run the next time you look at the PR ("Waiting", step 3).
