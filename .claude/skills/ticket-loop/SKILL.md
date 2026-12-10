---
name: ticket-loop
description: Work through this repository's `agent-ready` Linear tickets one after another, from the claim to the merge. Use only when the maintainer asks you to work tickets, to start the ticket loop, or to pick the next ticket.
---

# Working tickets in a loop

The pull-request skill gives the rules for each ticket and PR, and the steward skill says how to
watch and finish it. This file adds only the loop: which ticket to take next, how to work on
tickets at the same time, and when to stop.

## Pick a ticket

- Pick the next `agent-ready` ticket whose blockers are done. Skip tickets that are In Progress
  or In Review. Order tickets by milestone number, then priority, then lowest ID. Take tickets
  with no milestone last.
- Build it as the pull-request skill says, and finish it as the steward skill says.

## Work on tickets at the same time

- While a PR waits for merge, you may start a ticket that changes different files, in its own
  worktree. Do tickets that change the same files one at a time.
- After a PR merges and you pull `main`, merge `main` into each other open agent PR in its
  worktree, and run lint and the tests. Push the merge only if it has a conflict or a check
  fails, and fix the branch first.

## Go on to the next ticket

- When CI on `main` passes after a merge, pick the next ticket.
- When a ticket needs a "Stop and ask" decision, ask as the pull-request skill says. Then pick
  the next ticket.
- While tickets are left, don't end a turn with a report only because the turn is long or a
  milestone is done.
- When no `agent-ready` ticket is left that you can start, report each PR and ticket that waits
  on the maintainer. Then watch the open PRs as the steward skill says, and finish each one as it
  says when it merges. Stop when they have all merged or closed, or when the steward skill's
  check-ins run out. When each PR left is `ready` and awaits merge, end your turn. That is not
  a stop: at the start of your next turn, look at those PRs again and continue the loop.
