---
name: release
description: Rules for releasing `@afahy/fluent-measures`. Load before you prepare a version PR, run `pnpm release` or `pnpm release:version`, validate a release candidate, or do anything that touches npm publication, release tags or the verified docs.
---

# Releasing

Follow `RELEASING.md` step by step. These rules always apply:

- Prepare the version PR on the release ticket's branch, as the pull-request skill says, and get
  it reviewed and merged like any PR.
- Verify that main CI succeeded for the PR's exact merged SHA, and validate a clean checkout.
- Publishing to npm needs separate, explicit maintainer approval that names the version and the
  full SHA. Approval to work a ticket, merge a PR or follow `RELEASING.md` doesn't grant it.
- `pnpm release` only validates. It never publishes.
- Never push a branch or unrelated tags as part of publication.
