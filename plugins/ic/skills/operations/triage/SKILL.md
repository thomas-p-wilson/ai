---
name: triage
description: Evaluate the project board and list tickets that are ready to pick up next — scoped, prioritised, unblocked, in Ready — plus what finishing them would unblock, using the repo's `.claude/tickets.json`. Read-only. Use when the user asks "what should we work on next", "what's ready", "pick up some tickets", or before /ic:factory.
---

# Triage

List the tickets an agent may pick up, then let the user choose. This skill changes nothing: it never moves cards, edits issues or starts work.

The rules come from the `eligibility` and `board` sections of `.claude/tickets.json` at the repo root. Fields and defaults are documented in `config.md` in the factory skill's folder (`../../execution/factory/config.md` relative to this skill's folder).

## 1. Load the config

```bash
cat "$(git rev-parse --show-toplevel)/.claude/tickets.json"
```

If it's missing, carry on with the defaults: no board, every open issue is a candidate, acceptance criteria required. At the end, mention that `/ic:factory` needs a `.claude/tickets.json` and offer to draft one, following "Drafting a missing config" in `config.md`. Draft it only if the user says yes. If the file isn't valid JSON, show the parse error and stop.

## 2. Get the report

**With `eligibility.command`:** run it and use its output. If it fails, show the error and stop. A failure usually means `gh` isn't authenticated or lacks the `project` scope (`gh auth refresh -s project`). Don't re-judge eligibility yourself.

**Otherwise, build the report yourself.** The output format is documented in `config.md`.

1. **Candidates.** Get the issues that count as ready:
   - **`github-project` board:** list the items with `gh project item-list <number> --owner <owner> --format json --limit 1000`. Ready means the status field equals `columns.ready`. Items in `columns.backlog` (default `Backlog`) that pass every other rule are `triageCandidates`.
   - **`readyLabel` set:** `gh issue list --state open --label <readyLabel> --json number,title,labels,body,assignees --limit 200`. Open issues without the label that pass every other rule are `triageCandidates`.
   - **Otherwise** (no board, or a `commands` board with neither an eligibility command nor `readyLabel`): every open issue counts as ready, and there are no triage candidates.
2. **Details.** For each candidate, read its body, labels and assignees (`gh issue view <N> --json number,title,body,labels,assignees,state`). Read the open PRs once: `gh pr list --state open --json number,closingIssuesReferences`.
3. **Rules.** Apply the eligibility rules from `config.md`:
   - acceptance criteria present;
   - no excluded label;
   - no open blocker named in "Blocked by #N" or "Depends on #N";
   - not assigned to someone else;
   - no open PR closing it.

   Tickets that fail a rule go in `readyButIneligible`, with the failed rules as `reasons`.
4. **Ordering.** Order the eligible tickets by the first `priorityLabels` entry each one has (unlabelled last), then by number. Take `kind` from labels: security, bug, enhancement or chore.
5. **Unblocks.** For each eligible ticket, find the open issues that name it as a blocker. A ticket `fully` unblocks one of those issues when it is that issue's only open blocker. Otherwise list the issue's other open blockers in `remaining`.
6. **Overlaps.** Two eligible tickets overlap when their bodies list the same path under an "Affected files" heading.

## 3. Present it

Keep it scannable:

1. **Eligible tickets**, as a table: `#`, title, priority, kind, number of acceptance criteria, and **Unblocks**. For Unblocks, list `#N` when that ticket alone fully unblocks N, and `#N (also needs #M)` otherwise.
2. **Conflicts**: one line per overlap: "#A and #B both touch `path`. Run them one after the other."
3. **In Ready but not eligible**: `#N`, title, reasons. These usually need a small edit to the issue (add a checklist, list the affected files) or a dependency that isn't done yet.
4. **Could be moved to Ready**: the count, and up to the first 10 `triageCandidates` by number and title. Moving them is the user's call: on a `github-project` board they move the card, and on a `commands` board they run the `ready` command. Don't offer to do it unless they ask you to triage.

If nothing is eligible, say so, and point at the Ready-but-ineligible and triage-candidate lists as the way forward.

## 4. Let the user choose

Ask which tickets to pick up. With four or fewer eligible tickets, use AskUserQuestion with `multiSelect: true`. With more, ask in a sentence and let them type numbers.

Once they've chosen, check the selection:

- With `eligibility.selectCommand`, run it with `{tickets}` replaced by the chosen numbers, comma-separated.
- Otherwise, work out the selection from the report above.

Report the selection's unblocks ("Finishing these unblocks #N, #M") and any overlaps within it. If any chosen tickets aren't eligible, name them and why. They can still be picked up, but only because the user named them.

Then tell the user to start the work with `/ic:factory 12 34`. `/ic:factory` merges PRs, so only the user starts it. Don't invoke it yourself.
