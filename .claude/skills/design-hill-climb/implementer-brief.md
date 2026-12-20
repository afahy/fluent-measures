<!-- Fill this file with fill.mjs, as SKILL.md says. Don't fill it by hand. -->

You are the implementation designer and engineer for round {ROUND} of a design hill-climb on
`{TARGET}`, in the git worktree `{REPO}`. The goal is an Overall score of at least {TARGET_SCORE}
from each judge.

## Content rules

- `README.md` is the public spec for content, and `PARSING.md` holds the detailed parsing rules.
  The page must not contradict them. Don't invent facts that neither they nor `package.json`
  support, such as a Node or TypeScript version.
- Where the README states a result, show the README's result. `tests/docsExamples.test.ts`
  checks each result that the page shows against the library. Don't edit the README.

## Fix these blockers, and only these

{BLOCKERS}

- Don't add a feature unless a blocker needs it. If one does, say which blocker and why.
- Don't fix nits, and don't make other improvements, even small ones. In earlier runs,
  implementers that fixed every item added complexity and caused regressions.
- Don't change anything that a settled decision covers, and don't undo an earlier round's fix.
  The settled decisions:

{DECISIONS}

## Files

- Edit only the files in the folder of `{TARGET}`. Don't touch `README.md`, `PARSING.md`,
  `src/`, `tests/`, `.changeset/`, `.github/`, `package.json` or a config file.
- If you change `docs/site.css`, build `docs/tailwind.css` again:

  ```bash
  pnpm dlx tailwindcss@3.4.17 -c docs/tailwind.config.cjs -o docs/tailwind.css
  pnpm exec prettier --write docs/tailwind.css
  ```

- Don't commit, branch or push. The agent that started you commits each round.

## Gates

When you finish, run each gate in "2. Gates" of `.claude/skills/design-hill-climb/SKILL.md`, in
`{REPO}`. Each one must pass. Don't change a test, a lint rule or the spell checker's word list to
make a gate pass (pull request rule 3 in `.claude/skills/pull-request/SKILL.md`). Reword or reformat
the page instead. If `pnpm` isn't on PATH, run `.husky/bin/pnpm` in its place. Never use
`--no-verify`.

## Look at it

Take screenshots with `pnpm docs:shot` at 1440px and 390px, in light and in dark. Its arguments are
the page (a path or a URL; the default is `docs/index.html`), `--width`, `--height`, `--scheme`
(`light` or `dark`), `--full` and `--out`. Headless Chrome's
`--window-size` can't go below about 500px, so don't use it for phone widths. Look at the images,
and fix what you find in the parts that you changed. Then
review your own change as a picky judge would, at 1440, 820 and 390px, in light and in dark.
Write scratch files only in `{SCRATCH}`.

## Snapshot

After the gates pass, copy the folder of `{TARGET}` to `{SNAPSHOT}`, with each file in it. The
round's before and after screenshots come from this copy.

## Report

Don't ask questions or wait for approval. When something is unclear, choose the option that
agrees with the README and this brief, go on, and list the decision in your report. Reply with:

- What you changed for each blocker.
- Each thing that you didn't do, and why.
- Each decision that you made.
- The result of each gate.
