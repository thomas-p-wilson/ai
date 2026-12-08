---
name: cr-context-update
description: Incrementally refreshes an existing PROJECT.md by diffing since its last recorded commit, instead of re-investigating the whole codebase. Runs automatically from /ic:crd when PROJECT.md is stale; can also be run directly to bring it current.
---

# /ic:cr-context-update - Incremental PROJECT.md Refresh

Called by `/ic:crd` (Phase 2) when `PROJECT.md` exists but its `last-context-hash` is behind the current `HEAD`. Operates on the current working directory.

## What it does

1. Read `PROJECT.md` and extract `<last-context-hash>`. If `PROJECT.md` doesn't exist, tell the user and suggest `/ic:cr-investigate` instead, then stop.
2. If `<last-context-hash>` is `none` (recorded when the repo had no commits yet), there's no valid commit to diff from — tell the user to run `/ic:cr-investigate` instead for a full re-investigation, then stop.
3. Run `git diff {{last-context-hash}}..HEAD --name-only` to list changed files.
4. If there are no changes, report that `PROJECT.md` is already current and stop.
5. Classify each changed file against existing `<features>`, `<apis>`, and `<schemas>` entries (path/import match) into:
   - Touches an existing feature/API/schema → candidate for update
   - New file with no match → candidate for a new entry
   - Deleted file matching an existing entry → candidate for removal
6. For each candidate, re-derive the relevant section content (same method as `/ic:cr-investigate`, scoped to just that file/feature) — do not re-derive sections nothing touched.
7. Apply updates in place: edit changed `<feature>`/`<endpoint>`/`<schema>` entries, add new ones, remove ones for deleted code.
8. Update `<last-context-hash>` to the current `git rev-parse HEAD` and `<generated>` to today's date.

## Completion

Report a one-line diff summary — N features updated, N added, N removed; same for APIs and schemas — and confirm `last-context-hash` now matches `HEAD`.
