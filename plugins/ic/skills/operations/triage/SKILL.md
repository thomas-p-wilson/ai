---
name: triage
description: Evaluate the project board and list tickets that are ready to pick up next (scoped, prioritised, unblocked, in Ready), what finishing them would unblock, and where they'd collide with each other or with open PRs; then recommend a batch and an order for /ic:factory. Uses the repo's `.claude/tickets.json`. Read-only. Use when the user asks "what should we work on next", "what's ready", "pick up some tickets", or before /ic:factory.
---

# Triage

List the tickets an agent may pick up, recommend a batch, then let the user choose. This skill changes nothing: it never moves cards, edits issues or starts work.

The rules come from the `eligibility` and `board` sections of `.claude/tickets.json` at the repo root. The fields, the rules and the procedure for building the report are all in `config.md` in the factory skill's folder (`../../execution/factory/config.md` relative to this skill's folder). Read its `board` and `eligibility` sections before step 2.

## 1. Load the config

```bash
cat "$(git rev-parse --show-toplevel)/.claude/tickets.json"
```

If it's missing, carry on with the defaults: no board, every open issue is a candidate, acceptance criteria required. At the end, mention that `/ic:factory` needs a `.claude/tickets.json` and offer to draft one, following "Drafting a missing config" in `config.md`. Draft it only if the user says yes. If the file isn't valid JSON, show the parse error and stop.

## 2. Get the report

**With `eligibility.command`:** run it and use its output. If it fails, show the error and stop. A failure usually means `gh` isn't authenticated or lacks the `project` scope (`gh auth refresh -s project`). Don't re-judge eligibility yourself. If its output has no `prOverlaps`, work them out from the `affectedFiles` it gives (or the issue bodies) and the open PRs, as in step 8 of "Building the report".

**Otherwise,** follow "Building the report" in `config.md` for the whole board.

## 3. Recommend a batch

`/ic:factory` starts tickets in the order it's given and runs two at a time by default, so the order matters.

1. **Order** the eligible tickets by priority, then by how many issues they fully unblock (most first), then by number.
2. **Build the recommended batch** by walking that order and taking each ticket that doesn't overlap a ticket already taken or an open PR. Stop at 5 tickets. Then add, after them, any ticket in Ready whose only failed rule is a blocker that the batch fully unblocks: `/ic:factory` starts it once its blockers merge.
3. **Leave out of the batch, and say why:**
   - tickets that overlap one already in it ("waits for #12: both touch `src/api/users.ts`");
   - tickets that overlap an open PR ("waits for PR #88").

   Tickets with no "Affected files" section can go in, but are marked "overlap unknown".

## 4. Present it

Keep it scannable:

1. **Eligible tickets**, as a table in the order from step 3: `#`, title, priority, kind, number of acceptance criteria, **Unblocks**, and a mark for those in the recommended batch. For Unblocks, list `#N` when that ticket alone fully unblocks N, and `#N (also needs #M)` otherwise.
2. **Conflicts**, one line each:
   - "#A and #B both touch `path`. Run them one after the other.";
   - "#A touches `path`, which open PR #88 changes. Wait for it to merge.";
   - "#A, #B have no Affected files section, so overlaps can't be checked."
3. **In Ready but not eligible**: `#N`, title, reasons. The reasons say what to fix (add a checklist, finish a blocker, pick the sub-issues). When the only reason is an open PR that a factory run left (it carries `merge.humanLabel` or `merge.readyLabel`), say `/ic:factory <N>` picks it up again once a human has dealt with it.
4. **Could be moved to Ready**: the count, and up to the first 10 `triageCandidates` by number and title. Moving them is the user's call: on a `github-project` board they move the card, and on a `commands` board they run the `ready` command. Don't offer to do it unless they ask you to triage.
5. **Truncation**, if the board listing hit its limit.

If nothing is eligible, say so, and point at the Ready-but-ineligible and triage-candidate lists as the way forward.

## 5. Let the user choose

Ask with AskUserQuestion, single choice:

- **Recommended batch** (first): its numbers in order, e.g. "#12 #34 #40", and what it unblocks.
- **All eligible**, when that differs from the batch: say how many overlap.
- **I'll pick**: the user types numbers.

Leave out an option that would be the same as another. If only one ticket is eligible, ask a plain yes or no.

Once they've chosen, check the selection:

- With `eligibility.selectCommand`, run it with `{tickets}` replaced by the chosen numbers, comma-separated.
- Otherwise, work out the selection from the report above.

Report the selection's unblocks ("Finishing these unblocks #N, #M") and any overlaps within it or with open PRs. If any chosen tickets aren't eligible, name them and why. They can still be picked up, but only because the user named them.

Then give the command to start the work, with the tickets in the order from step 3 (the user's own order if they typed one): `/ic:factory 12 34 40`. `/ic:factory` merges PRs, so only the user starts it. Don't invoke it yourself.
