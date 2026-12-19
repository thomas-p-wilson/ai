---
name: factory
description: Implement, review and merge the given tickets autonomously. One pipeline per ticket — implement in a worktree, open a PR, parallel adversarial reviews, fix findings, verdict, then merge or label for a human — driven by the repo's `.claude/tickets.json`. Pass ticket numbers as args, e.g. `/ic:factory 190 204`, optionally with `--waive <rules>` (or `--waive all`) to waive escalation rules for the run.
disable-model-invocation: true
---

# Factory

The user named the tickets in the args (e.g. `190 204` or `#190, #204`), optionally with `--local-checks N` to change how many agents may run local checks at once for this run, and `--waive <rule>[,<rule>…]` (e.g. `--waive dependencies,migrations`) to waive those escalation rules for this run, or `--waive all` to waive every rule that can be waived. Running this skill is their opt-in to the multi-agent `ic:factory-workflow` workflow.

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

Two reasons a ticket fails the rules are handled by the run itself, so they don't count against it:

- **Its PR already exists.** An open PR closing the ticket (`gh pr list --state open --json number,closingIssuesReferences`, already read if you built the report yourself) means an earlier run, or a human, left it there. The run picks it up at review instead of implementing again: put it in `resume` as `{"<ticket>": <PR>}`. If several open PRs close it, ask which one.
- **It's blocked by another ticket in this run.** Put it in `after` as `{"<ticket>": [<blockers in the run>]}`. It starts once they've merged, and stops without changing anything if one doesn't.

Then:

- **Tickets not eligible for any other reason:** name each ticket and its reasons, then ask whether to go ahead with them anyway. The user naming a ticket allows working on it outside the Ready column, or while it's assigned to someone else. It doesn't fix a missing acceptance criterion or a blocker outside the run, though, so recommend dropping those.
- **Overlapping tickets:** tickets that list the same affected file run side by side. Don't ask, and don't add them to `after`. Merges are serialised and each branch is updated before merging. A conflict goes back to the implementer, who merges the default branch in and resolves it, then the PR is reviewed again; it reaches a human only if that fails. Name the overlapping tickets and their shared files in the summary below.

  A ticket that overlaps an open PR outside the run: say so, and recommend leaving it out until that PR merges.
- **Merging is off** (`merge.enabled: false`) and `after` isn't empty: a ticket waits for its blockers to *merge*, so the tickets waiting on others won't start. Say so and suggest running them later.
- **`after` would form a loop:** say which tickets and ask which dependency to drop. The workflow rejects loops.
- **`--waive` names a rule that isn't in the config** (the defaults `ci`, `dependencies`, `migrations` plus `escalation.rules`, less any disabled), and the config has no `escalation.command` that might report it: say so and ask whether it's a typo. `ci` can't be waived, because a PR that edits CI can make its own checks pass: say so and leave it out. `all` can't be combined with rule names: it already covers them, so pass `all` alone.

When nothing needs asking, don't ask. Say which tickets are starting, in what order, which ones wait on which, which overlap (and on which files), which are picked up from an existing PR, and what they'll unblock. Then go on. If `merge.enabled` is false, say that passing PRs will be labelled for merging rather than merged. With `--waive`, say which rules are waived: PRs matching them can merge without the user, and each such PR gets a comment listing what was waived. For `--waive all`, name the rules that covers (every rule in the config, and anything `escalation.command` reports) and say that `ci` and failed escalation checks still go to the user.

## 3. Run the workflow

Call the Workflow tool with `name: "ic:factory-workflow"` and these args, as real JSON values, not strings:

```json
{
  "tickets": [190, 204],
  "config": { "…": "the parsed contents of .claude/tickets.json, unchanged" },
  "repo": { "name": "<nameWithOwner>", "defaultBranch": "<defaultBranchRef.name>" },
  "concurrency": { "localChecks": 3 },
  "after": { "204": [190] },
  "resume": { "190": 312 },
  "escalation": { "waive": ["dependencies"] }
}
```

- `concurrency`: only when the user passed `--local-checks`. Otherwise the config's `concurrency.localChecks` applies (default 2).
- `after` and `resume`: only when step 2 filled them. Keys are ticket numbers as strings.
- `escalation`: only when the user passed `--waive`, with the rule names split on commas, or `["all"]` for `--waive all`. Never add rules the user didn't name.

Order `tickets` with blockers before the tickets that wait on them, then the user's order.

Tickets start in the order given, and at most `localChecks` agents run local commands (setup, tests, git hooks) at once. The rest wait their turn. Reviews, CI waits and merges run alongside them. So any number of tickets can go in one run.

The workflow applies the defaults and validates the config and args before any agent starts. If it fails at once with ".claude/tickets.json is invalid" or "factory-workflow args are invalid", show the listed problems and stop.

Otherwise it runs in the background. Tell the user it has started, which tickets are in it and in what order, how many can do local work at once, and that `/workflows` shows live progress. Then stop and wait for the completion notification. Don't poll, and don't make up results.

## 4. Report

The workflow returns `{ results: [{ ticket, pr, outcome, summary, reasons, resumed, waitedFor, waived, worktreeKept }] }`, where `outcome` is one of:

- `merged`
- `ready`: every check passed and the PR is labelled `merge.readyLabel` (merging is turned off)
- `needs-human`: a PR exists and is labelled `merge.humanLabel`
- `stopped`: the pipeline couldn't finish, or never started because a ticket it waited for (`waitedFor`) didn't merge. `summary` says which.

Check each `merged` result before saying it merged: `gh pr view <pr> --json state,mergedAt`.

Group the results by what the user has to do, leaving out empty groups:

1. **Decide** (`needs-human`): ticket, PR link, and the reasons as bullets (escalation rules, unresolved blocking findings, unmet acceptance criteria, problems in commits after the review). Once they've dealt with a PR, `/ic:factory <ticket>` picks it up again: it re-reviews the PR as it is and can merge it.
2. **Merge** (`ready`): ticket and PR link. Merging was off, so these are waiting for them.
3. **Re-run** (`stopped`): ticket, PR link if any, and the summary in one line. Tickets that never started because of a blocker (`waitedFor`) go here too, with `/ic:factory <ticket>` to run them once the blocker is sorted out.
4. **Merged**: ticket and PR link, on one line each. Mention resumed tickets (`resumed`) as picked up from an existing PR, and for any ticket with `waived` entries, the escalations that were waived (e.g. "waived: dependencies, changes package.json"), so the user can look them over later.

Then:

- **Kept worktrees** (`worktreeKept`): list each one at `<worktrees.dir>/<worktrees.name>`, with the command to remove it once its PR is done: `git worktree remove <path>`. Mention any teardown hook failures from a merged ticket's summary.
- **Newly eligible:** check eligibility again, the same way as in step 2, and say which tickets the merges made eligible.
