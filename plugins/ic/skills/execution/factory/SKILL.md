---
name: factory
description: Implement, review and merge the given tickets autonomously. One pipeline per ticket — implement in a worktree, open a PR, parallel adversarial reviews, fix findings, verdict, then merge or label for a human — driven by the repo's `.claude/tickets.json`. Pass ticket numbers as args, e.g. `/ic:factory 190 204`.
disable-model-invocation: true
---

# Factory

The user named the tickets in the args (e.g. `190 204` or `#190, #204`), optionally with `--local-checks N` to change how many agents may run local checks at once for this run. Running this skill is their opt-in to the multi-agent `ic:factory-workflow` workflow.

Everything specific to the repo (commands, board, review lenses, escalation rules, hooks, merge behaviour) comes from `.claude/tickets.json` at the repo root. `config.md` in this skill's folder documents every field and its default. Read the sections you need from it rather than guessing.

## 1. Load the config

```bash
ROOT="$(git rev-parse --show-toplevel)"
cat "$ROOT/.claude/tickets.json"
gh repo view --json nameWithOwner,defaultBranchRef
```

- **No `.claude/tickets.json`:** follow "Drafting a missing config" in `config.md`, then stop. Don't run tickets on guessed settings.
- **It isn't valid JSON:** show the parse error and stop.
- **The worktree folder** (`worktrees.dir`, default `.worktrees`) isn't ignored (`git check-ignore -q <dir>/x` fails): warn that worktrees will show up as untracked files, and suggest adding it to `.gitignore`.

## 2. Check the selection

If the args contain no ticket numbers, ask for them and suggest `/ic:triage`.

Check the chosen tickets against the `eligibility` rules:

- With `eligibility.selectCommand`, run it with `{tickets}` replaced by the comma-separated numbers and use its `selection`.
- With only `eligibility.command`, run it and work out the selection from its report.
- Otherwise follow "Building the report" in `config.md`, applying the rules to just these tickets. You still need every open issue for blockers and unblocks, and the open PRs for overlaps.

Then:

- **Tickets not eligible:** name each ticket and its reasons, then ask whether to go ahead with them anyway. The user naming a ticket allows working on it outside the Ready column. It doesn't fix a missing acceptance criterion, though, so recommend dropping tickets without acceptance criteria or with open blockers.
- **Overlapping tickets:** tickets that list the same affected file, or one an open PR changes, will probably conflict. Ask whether to run them in this batch anyway (merges are serialised and each branch is updated before merging, so it usually works out) or to leave the later ones for a second run.

When nothing needs asking, don't ask. Say which tickets are starting and what they'll unblock, then go on. If `merge.enabled` is false, say that passing PRs will be labelled for merging rather than merged.

## 3. Run the workflow

Call the Workflow tool with `name: "ic:factory-workflow"` and these args, as real JSON values, not strings:

```json
{
  "tickets": [190, 204],
  "config": { "…": "the parsed contents of .claude/tickets.json, unchanged" },
  "repo": { "name": "<nameWithOwner>", "defaultBranch": "<defaultBranchRef.name>" },
  "concurrency": { "localChecks": 3 }
}
```

Include `concurrency` only when the user passed `--local-checks`. Otherwise the config's `concurrency.localChecks` applies (default 2).

Tickets start in the order given, and at most `localChecks` agents run local commands (setup, tests, git hooks) at once. The rest wait their turn. Reviews, CI waits and merges run alongside them. So any number of tickets can go in one run.

The workflow applies the defaults and validates the config before any agent starts. If it fails at once with ".claude/tickets.json is invalid", show the listed problems and stop.

Otherwise it runs in the background. Tell the user it has started, which tickets are in it and in what order, how many can do local work at once, and that `/workflows` shows live progress. Then stop and wait for the completion notification. Don't poll, and don't make up results.

## 4. Report

The workflow returns `{ results: [{ ticket, pr, outcome, summary, reasons }] }`, where `outcome` is one of:

- `merged`
- `ready`: every check passed and the PR is labelled `merge.readyLabel` (merging is turned off)
- `needs-human`: a PR exists and is labelled `merge.humanLabel`
- `stopped`: the pipeline couldn't finish. `summary` says where. The issue has a comment, and the card is back in Ready, or the PR is labelled.

Check each `merged` result before saying it merged: `gh pr view <pr> --json state,mergedAt`.

Present one table: ticket, PR link, outcome, and a one-line reason for anything not merged. For `needs-human` PRs, list the reasons (escalation rules, unresolved blocking findings, unmet acceptance criteria) so the user knows what to decide. Worktrees of PRs that weren't merged are kept, at `<worktrees.dir>/<worktrees.name>`.

Then check eligibility again, the same way as in step 2, and say which tickets the merges made newly eligible.
