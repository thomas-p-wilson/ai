---
name: board
description: Read-only snapshot of every feature-pipeline artifact in flight in this project — ideas, design docs, PRDs, CRDs, and their Ralph implementation and PR status — in one table. Use when the user asks "what's in progress", "show me the board", "what's in flight", "what am I working on", "list my PRDs and CRDs", or wants an overview of docs/features/*.
---

# /ic:board - Feature Pipeline Status Board

One table: everything sitting in `<project-root>/docs/features/*`, at whatever stage it's in, plus live Ralph progress and PR state where applicable. Strictly read-only: it never edits a file. To act on an item, use its own skill (`/ic:ideate`, `/ic:brainstorm`, `/ic:prd`, `/ic:crd`, `/ic:ralph-prep`).

**Not the same as `/ic:pulse` or `/ic:standup`:** `/ic:pulse` is about external signals (GitHub/Jira/PagerDuty/Dynatrace) around your services and team, and `/ic:standup` is about your own tickets and PRs. `/ic:board` is about this project's own `docs/features/` pipeline: where every idea, design, PRD and CRD you've captured actually stands, and whether Ralph has built it yet. Tickets run through `/ic:factory` are GitHub issues, not `docs/features` items, so they don't appear here.

## Arguments

- No arguments: items still in flight.
- `--all`: also show finished items (see "Hidden by default").

## What it does

1. Find every `<project-root>/docs/features/{{slug}}/` directory.
2. For each slug, report the **furthest-along** stage only. A slug that went idea → design → PRD shows as one PRD row, not three.
   - **`cr.md` present → CRD.** Show its type from `<meta><type>` (`feature-add`, `feature-modify`, `feature-remove`, `refactor`), and mark it `draft` when `<meta><status>` is `draft` (it has open TBD items). Read `<implementation>`: `status` (default `not-started` if the block is missing, i.e. an older CRD), `ralph-branch`, `pr-url` and `issues`.
   - **`prd.md` present, no `cr.md` → PRD.** Read `<meta><status>` (`draft` or `ready`; older PRDs use `in-progress` or `complete`), the number of items in its `<tbd>` (older PRDs keep them in `what-next.md`'s `<tbd-items>`), and `<implementation>` as for a CRD, including `issues`.
   - **`design.md` present, no `prd.md` or `cr.md` → Design.** Read the Mode (Quick, Deep or Grill) from its `**Mode**:` line.
   - **`idea.md` only → Idea.** Read its status (`raw`, `exploring`, `in-prd`, `in-crd`, `shipped`, `shelved`): the `status:` line in its frontmatter, or the `**Status**:` bullet in an older file.

   An `idea.md` next to a CRD or PRD is normally the same item (started with `--idea`), so it adds nothing to the row. Older projects may have an idea that only shares the folder with an unrelated CRD or PRD: its status is `raw`, `exploring` or `shelved`, or `in-prd` next to a `cr.md`, or `in-crd` next to a `prd.md`. List that idea as its own row.
3. **Ralph runs.** `/ic:ralph-prep` commits a run's setup on its own branch (`ralph/<slug>`, or `ralph/<slug>-2` and so on), so the document in the current checkout can still say `not-started` while Ralph works. For every CRD or PRD that isn't `filed`:
   - **Find the run's branch:**
     - `<ralph-branch>`, if the document in this checkout names one;
     - otherwise the newest local branch named `ralph/<slug>` or `ralph/<slug>-<n>` (`git for-each-ref --sort=-committerdate --format='%(refname:short)' 'refs/heads/ralph/<slug>' 'refs/heads/ralph/<slug>-*'`).
   - **Read the state from that branch, not from this checkout:**
     - the document's `<implementation>` block: `git show <branch>:docs/features/<slug>/cr.md` (or `prd.md`);
     - its `prd.json`: `git show <branch>:prd.json` while the run is going. After completion, `ralph.sh` moves it to `docs/features/<slug>/ralph/prd.json`.

     Ralph commits both with every story, so this is current even when Ralph runs in another worktree.
   - **While in progress,** count the stories with `passes: true` against the total in `userStories`, giving `N/M stories`. If no `prd.json` can be read, show `in progress (no prd.json found)`.
   - **Once complete,** take `<pr-url>` from the branch's copy of the document when this checkout's copy has none.

   A `prd.json` in the project root whose `sourceDoc` is missing or matches no slug (hand-written, or its document was moved or deleted) is listed separately under "Untracked Ralph run". Don't force it into the table.
4. **Filed issues**, for a CRD or PRD whose `<implementation><status>` is `filed`: read each issue in `<implementation><issues>` with `gh issue view <url> --json state,number` and show `issues #12 #13 (1/2 closed)`. Treat it as finished once every issue is closed. If `gh` can't check, show `filed`.
5. **PR state**, for every item whose `<pr-url>` is set: run `gh pr view <pr-url> --json state,isDraft`, which only reads. Show `PR open` (or `PR draft`), `merged` or `PR closed`. If `gh` isn't installed, isn't logged in or fails, show `done` and add a one-line note that PR states couldn't be checked.
6. **Last updated**, per slug: the date of the last commit to the folder, from `git log -1 --format=%cI -- docs/features/{{slug}}`. If the folder has uncommitted changes (`git status --porcelain -- <folder>`), or has never been committed, use the newest file modification time instead. For an idea, use its `updated` frontmatter date when that is newer. Sort the table by this date, most recent first.

### Hidden by default

These items are finished, so they're left out unless `--all` is given:

- ideas whose status is `shipped` or `shelved`, and designs whose `idea.md` is `shelved` (a brainstorm that concluded "don't build this");
- CRDs and PRDs whose PR has merged;
- CRDs and PRDs with `<implementation><status>complete` and no `<pr-url>` (Ralph ran with `RALPH_SKIP_PR=1`);
- CRDs and PRDs filed as issues whose issues are all closed.

Say how many were hidden, in one line under the table.

### Inbox ideas

Ideas in the personal inbox (`~/.local/claude/@intellect-collective/ideas/*/idea.md`) don't belong to this project, so they aren't rows. Count the ones whose status isn't `shipped` or `shelved`. If there are any, add one line: "N ideas in your inbox: `/ic:ideate` lists them."

## Output

```
# Feature Board — <date>

| Slug | Stage | Status | Ralph / PR | Last updated |
|------|-------|--------|------------|--------------|
| dark-mode | CRD (feature-add) | in-progress | 3/5 stories | 2026-09-20 |
| notif-system | PRD | complete | PR open | 2026-09-18 |
| offline-mode | Design (Deep) | — | — | 2026-09-15 |
| bulk-export | Idea | raw | — | 2026-09-10 |

2 finished items hidden (`/ic:board --all` to show them).
Untracked Ralph run: prd.json (branch ralph/old-experiment, 2/4 stories); no matching sourceDoc found.
4 ideas in your inbox: `/ic:ideate` lists them.
```

- **Ralph / PR column:**
  - `N/M stories` while Ralph is in progress;
  - the PR state once there's a `<pr-url>`;
  - the issues and how many are closed, for a CRD or PRD filed for `/ic:factory`;
  - `done` when complete with no PR, or when the PR couldn't be checked;
  - `—` when Ralph was never involved (`<implementation>` block absent or still `not-started`).
- **Empty board:** if `docs/features/` doesn't exist or is empty, say so plainly and suggest `/ic:ideate` or `/ic:crd` to start something. Still show the inbox line if it applies.
- **Archived runs:** runs under `archive/` aren't included. This is a snapshot of what's currently active, not a history.

## Guardrails

- Strictly read-only: never edit, move, or archive anything found while building the board. The only commands it runs are `git log`, `git status`, `git show`, `git for-each-ref`, `gh pr view`, and `gh issue view`.
- Report state only. Don't recommend what to work on next or editorialize on priority; that's the user's call.
