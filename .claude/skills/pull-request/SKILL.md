---
name: pull-request
description: Rules for ticket work and pull requests in this repository. Load before you claim a Linear ticket, create a branch for one, or open or update a PR. It gives the ticket requirement, the numbered PR rules, which actions need the maintainer, the steps to build a PR, how to decide open questions, and when to stop and ask.
---

# Tickets and pull requests

After a push, watch the PR with the steward skill. Judge findings and CI failures with the
handle-findings skill.

## Tickets

Linear tickets are available through the Linear MCP connector (`get_issue`, `save_issue`,
`save_comment`). Without Linear tools, ask the maintainer for the ticket ID and text. Never open
a PR without a ticket ID.

## Approvals

- **Two-way door** (easy to undo): file edits, local commits, pushes to a feature branch, PRs,
  PR comments, and Linear tickets, comments, labels and statuses. Do these without asking. In
  your report, list them and say how to undo any that aren't obvious.
- **One-way door** (hard to undo): pushes to `main`, merges, force-pushes, deleting work that
  isn't on `main`, publishing a package, and changes to repository settings or secrets. Ask the
  maintainer first, or leave the action to them.
- If you aren't sure which kind an action is, treat it as a one-way door.
- "Stop and ask" below is the exception: easy to undo, but the maintainer decides.

The skills in `.claude/skills/` are the maintainer's standing written approval for each action
they tell you to take. Take these without asking, under the conditions the skills give:

- File, claim, label, comment on and move Linear tickets.
- Create a branch and a worktree for each ticket, commit, push to the ticket's branch, and merge
  `main` into it.
- Open PRs, post `Agent:` comments, reply to and resolve threads, and convert a PR to a draft.
- Re-run CI jobs that no runner picked up, or that an Actions incident stopped.
- Pull `main` after a merge, and remove the merged PR's worktree and local branch.
- Raise a limit in `.size-limit.cjs` by 0.5 kB.
- Start subagents that build a ticket in its own worktree, review a branch or watch PRs.

If a tool's permission check stops one of these, say so in one line in your report and continue
with other work. Don't look for a way around the check.

## Pull request rules

1. One Linear ticket per PR. Reference it only on the template's `Fixes` line, as `Fixes AFA-n`,
   or `Part of AFA-n` when the PR covers only part of the ticket. No ticket ID in the PR title.
2. Every bug fix adds a regression test built from the ticket's failure inputs. Confirm that it
   fails on `main` and passes with the fix, and say so in the PR body. When the fix changes the
   parser in `src/`, also add the failure inputs to the corpus with the ticket ID as `source`
   ("Measurement corpus" in `CONTRIBUTING.md`). The regression test check fails without it.
3. Never skip, delete, loosen, or mark as expected to fail an existing test to make CI pass.
4. Add a changeset for any change to `src/` or to `package.json` fields that reach consumers.
   Write `.changeset/<short-name>.md` yourself (`pnpm changeset` is interactive): a `---` line,
   `'@afahy/fluent-measures': patch`, a `---` line, then a summary for users. Use `minor` when
   the PR changes a non-`null` result that `main` returns, or a type that `src/index.ts`
   exports. Never use `major`. Don't change the version in `package.json`.
5. Commit messages and PR titles follow Conventional Commits (`commitlint.config.js`; titles
   also `commitlint.pr-title.config.js`). Titles are `type: summary`. Types: `feat`, `fix`,
   `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`. Optional
   scopes: `core`, `docs`, `deps`, `ci`, `config`. Titles are at most 65 characters.
6. A new or changed timing test checks a CPU-time limit with `parseWithin` from
   `tests/timing.ts`. Set the limit as the comment on `parseWithin` says.
7. The README and `PARSING.md` examples are the public specification. When code and an example
   disagree, follow the ticket on which one changes. If it doesn't say, ask on the ticket.
8. Never use a branch-protection bypass. Don't enable auto-merge until AFA-29 is complete.
9. Write every PR description from `.github/pull_request_template.md`. Keep its headings in
   order, fill each section as its comments say, and tick only the checklist items that are
   true.
10. Every test must be able to fail. Take each expected value from the ticket, a README or
    `PARSING.md` example, or a hand calculation, never from the code's current output or the
    code under test. Each test reaches at least one `expect`. After adding tests, run mutation
    testing. Make the tests kill each surviving mutant in covered code, or say in the PR why it
    can't change behavior.

## Build the PR

1. Move the ticket to In Progress before you start. That is your claim.
2. If an open PR or a branch already names the ticket, continue on that branch.
3. Push only to the ticket's branch, never to `main`.
4. Before you change a result, read the `features/` file for each feature the change touches.
   Test each way to reach the feature that it lists, and add each new test file to it.
5. Use the `fix` type when the PR changes a result that `parseMeasurement` returns. Never change
   a PR's type to skip a CI check.
6. Run `pnpm install` and `pnpm check`.
7. When the Evidence check lists changed results, add a "Changed results" line or heading under
   "Description" in the PR body, listing each one that the ticket doesn't ask for (decision
   rule 3).
8. For a PR that changes `src/`, start a new subagent that follows the find-failing-inputs
   skill, with only the branch name and the ticket ID. Handle each input it reports as the
   handle-findings skill says.
9. Note the full SHA of the branch's head commit. Then review your own diff against the
   checklist in `.github/workflows/claude-review.yml` and fix the in-scope findings. In Claude
   Code, start a new subagent that runs the `code-review` skill at `high` on the branch, with
   only the branch name and the ticket ID.
10. If the smallest fix goes over a limit in `.size-limit.cjs`, raise that limit by 0.5 kB in
    the same PR, update the "Bundle size" note in `CONTRIBUTING.md`, and give the sizes before
    and after in the PR body.
11. Open the PR. Under "Description" in its body, write the line `Reviewed at <SHA>` with the
    full SHA from step 9. Leave the line out if you don't know that SHA. Then move the ticket
    to In Review, and watch the PR with the steward skill.
12. When the branch conflicts or fails with the latest `main`, merge `main` into it and push.
    Don't rebase or force-push a branch that has an open PR.

## Make your own decisions

Apply the first rule that answers the question. Record each decision under "Description" in the
PR body. If it changes the ticket's scope or expected results, explain it in a ticket comment;
don't edit the ticket description.

1. Keep each result that an existing test or a README or `PARSING.md` example shows, unless the
   ticket asks for the change.
2. Fix a second bug in the same PR when it has the same cause and fix location, its input is
   plausible (handle-findings skill), it has no ticket of its own, and the fix breaks no
   existing test. Give it its own regression test.
3. Keep each other result that `main` gives, unless the ticket asks for the change. If the fix
   can't avoid changing one, list it in the PR and in a ticket comment.
4. If two parts of a ticket conflict, choose the option that changes the fewest results from
   `main`.
5. Otherwise, use your own recommendation and continue.

## Stop and ask

Unless the ticket or the maintainer asks for it, ask before you:

- Change a README or `PARSING.md` example, or choose between code and an example that disagree.
- Change a type that `src/index.ts` exports.
- Raise a limit in `.size-limit.cjs` by more than 0.5 kB. File a separate `needs-decision`
  ticket for the raise, and mark the current ticket as blocked by it.

A ticket that an agent filed asks for one of these only after the maintainer approves it. Label
such a ticket `needs-decision`, and change it to `agent-ready` only when the maintainer says so.

To ask, comment on the Linear ticket with the question, the options and your recommendation, and
label it `needs-decision`. If the ticket has an open PR, push your work, convert the PR to a
draft and link it in the comment. Don't wait: continue with other work, and watch the draft PR
with the steward skill.
