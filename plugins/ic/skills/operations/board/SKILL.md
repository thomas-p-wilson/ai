---
name: board
description: Read-only snapshot of every feature-pipeline artifact in flight in this project — ideas, design docs, PRDs, CRDs, and their Ralph implementation status — in one table. Use when the user asks "what's in progress", "show me the board", "what's in flight", "what am I working on", "list my PRDs and CRDs", or wants an overview of docs/features/*.
---

# /ic:board - Feature Pipeline Status Board

One table: everything sitting in `<project-root>/docs/features/*`, at whatever stage it's in, plus live Ralph implementation progress where applicable. Strictly read-only — it never edits a file. To act on an item, use its own skill (`/ic:ideate`, `/ic:brainstorm`, `/ic:prd`, `/ic:crd`, `/ic:ralph-prep`).

**Not the same as `/ic:pulse` or `/ic:standup`:** `/ic:pulse` is about external signals (GitHub/Jira/PagerDuty/Dynatrace) around your services and team, and `/ic:standup` is about your own tickets and PRs. `/ic:board` is about this project's own `docs/features/` pipeline — where every idea/design/PRD/CRD you've captured actually stands, and whether Ralph has picked it up yet.

## What it does

1. Find every `<project-root>/docs/features/{{slug}}/` directory.
2. For each slug, check which files exist and report the **furthest-along** stage only — a slug that went idea → design → PRD shows as one PRD row, not three:
   - `cr.md` present → **CRD** — read `<meta><status>` (type) and `<implementation><status>` (default `not-started` if the block predates this field, i.e. an older CRD)
   - `prd.md` present (no `cr.md`) → **PRD** — read `<meta><status>` (document-drafted state), the TBD count from `what-next.md`, and `<implementation><status>`
   - `design.md` present, no `prd.md`/`cr.md` → **Design** — read the Mode (Quick/Deep/Grill) from its header
   - `idea.md` only → **Idea** — read its status directly (`raw`/`exploring`/`in-prd`/`in-crd`/`shipped`/`shelved`): the `status:` line in its frontmatter, or the `**Status**:` bullet in an older file

   A `cr.md` next to an `idea.md` whose status is `in-crd` or `shipped` is the same item (the CRD was started with `/ic:crd --idea`), so show just the CRD row. If the `idea.md` has any other status it's unrelated (the two pipelines share the `docs/features/` namespace), so report both as separate rows rather than picking one.
3. If `<project-root>/prd.json` exists, read it and `progress.txt`:
   - Count `passes: true` vs total `userStories` → `N/M stories`
   - If its `sourceDoc` field matches one of the slugs found in step 1, attach that count to that row's "Ralph" column instead of listing it separately
   - If `sourceDoc` is missing, or doesn't match any known slug (hand-authored prd.json, or the doc was since moved/deleted), list it separately under "Untracked Ralph run" — don't force it into the table
4. Sort the table by each slug's most-recently-modified file, most recent first.

## Output

```
# Feature Board — <date>

| Slug | Stage | Status | Ralph | Last updated |
|------|-------|--------|-------|--------------|
| dark-mode | CRD (feature-add) | in-progress | 3/5 stories | 2026-09-20 |
| notif-system | PRD | complete | done | 2026-09-18 |
| offline-mode | Design (Deep) | — | — | 2026-09-15 |
| bulk-export | Idea | raw | — | 2026-09-10 |

Untracked Ralph run: prd.json (branch ralph/old-experiment, 2/4 stories) — no matching sourceDoc found.
```

- "Ralph" column: `N/M stories` while in progress; `done` once `<implementation><status>` is `complete`; `—` if Ralph was never involved (`<implementation>` block absent or still `not-started`).
- If `docs/features/` doesn't exist or is empty, say so plainly and suggest `/ic:ideate` or `/ic:crd` to start something.
- Archived runs under `archive/` aren't included — this is a snapshot of what's currently active, not a history.

## Guardrails

- Strictly read-only — never edit, move, or archive anything found while building the board.
- Report state only. Don't recommend what to work on next or editorialize on priority — that's the user's call.
