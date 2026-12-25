# `.claude/tickets.json`

The per-repo config that `/ic:triage`, `/ic:factory` and the `ic:factory-workflow` workflow read. It lives in the repo it describes and is committed, so everyone who runs the pipeline there gets the same behaviour. Every section is optional. A missing section takes the defaults below.

The workflow can't read files, so `factory` reads this file and passes it to the workflow unchanged. The workflow applies the defaults and rejects a malformed config before any agent starts.

Things the pipeline looks up itself and never needs configuring:

- **The repository and its default branch:** `gh repo view --json nameWithOwner,defaultBranchRef`.
- **Whether each reviewer posted:** the PR's comments are searched for `<!-- pipeline-review:<lens> @<head sha> -->` markers. Only markers for the head that was reviewed count, so comments from earlier runs on the same PR are ignored.
- **Updating the branch, waiting on CI and merging:** plain `gh` commands.

## Example

`tickets.example.json` next to this file is a complete example for a pnpm repo that has its own board and eligibility scripts.

## Sections

### `commands`

```json
"commands": {
  "setup": "pnpm install --frozen-lockfile",
  "test": "pnpm test:unit",
  "check": "pnpm lint && pnpm typecheck"
}
```

- `setup` runs once in each new worktree, before any other hook.
- `test` runs before each commit. Reviewers may run it on a single path.
- `check` holds any other checks to run before pushing.

A missing command is worked out by the agent from the README, CLAUDE.md, `package.json` scripts, Makefile and so on.

### `conventions`

```json
"conventions": {
  "docs": ["CLAUDE.md", "docs/development/"],
  "rules": ["Use pnpm, never npm or npx.", "File out-of-scope problems as new issues instead of fixing them inline."]
}
```

The implementer follows these, and the review checks them (the `tests` lens, unless the `conventions` lens is turned on). The default is `docs: ["CLAUDE.md"]` and `rules: []`.

### `worktrees`

```json
"worktrees": { "dir": ".worktrees", "name": "issue-{issue}", "branch": "{type}/issue-{issue}-{slug}" }
```

- Each ticket gets its own worktree at `<repo root>/<dir>/<name>`. The worktree lasts from implementation through merge.
- In `branch`, `{type}` is one of `fix`, `feat`, `chore`, `docs`, `perf`, `refactor`, `test` and `ci`, and `{slug}` is a few words from the title.
- The defaults are the values shown above. Add `dir` to `.gitignore`.

### `hooks`

```json
"hooks": {
  "afterWorktreeCreate": ["cp ../../.env .env"],
  "beforeWorktreeRemove": ["pnpm exec tsx scripts/drop-test-db.ts issue-{issue}"]
}
```

Each command runs from inside the ticket's worktree.

- **`afterWorktreeCreate`** runs after `commands.setup`. If one of these commands fails, the ticket stops.
- **`beforeWorktreeRemove`** runs after a merge, just before the worktree is deleted. Use it to tear down anything the worktree created, such as per-worktree test databases or containers. If one of these commands fails, the failure is noted in the summary and the run carries on.

Worktrees of PRs that go to a human are kept, and their hooks don't run.

### `board`

This section says where ticket status lives and how to move a ticket. The pipeline uses six actions:

- `start`: work has begun.
- `review`: the PR is open.
- `ready`: the work stopped and the ticket is back for a human.
- `done`: the PR merged.
- `add`: a newly filed issue goes onto the board.
- `show`: report the ticket's current status.

Three board types are available.

**`github-project`**: a GitHub Projects (v2) board.

```json
"board": {
  "type": "github-project",
  "owner": "my-org",
  "number": 3,
  "statusField": "Status",
  "columns": { "backlog": "Backlog", "ready": "Ready", "inProgress": "In progress", "review": "In review", "done": "Done" },
  "priorityField": "Priority"
}
```

`statusField` and `columns` default to the values shown. `gh` needs the `project` scope (`gh auth refresh -s project`).

`priorityField` is optional and has no default. Set it when the board keeps priority in a single-select field rather than in labels. Its options rank in the order the project lists them (`gh project field-list`), first is highest. A ticket with a value in that field is ranked by it; one without falls back to `eligibility.priorityLabels`.

**`commands`**: the repo has its own board script.

```json
"board": {
  "type": "commands",
  "commands": {
    "start": "scripts/board.sh start {issue}",
    "review": "scripts/board.sh review {issue}",
    "ready": "scripts/board.sh ready {issue}",
    "add": "scripts/board.sh add {issue}",
    "show": "scripts/board.sh show {issue}"
  },
  "readyColumn": "Ready"
}
```

Any action that isn't listed is skipped. `readyColumn` is only shown in messages.

**`none`**: there is no board, which is the default. In that case, an issue is ready when it carries the label set in `eligibility.readyLabel`.

### `eligibility`

These rules decide which tickets `triage` offers and which ones `factory` will run without asking.

```json
"eligibility": {
  "requireAcceptanceCriteria": true,
  "readyLabel": null,
  "excludeLabels": ["blocked", "needs-human", "question", "wontfix"],
  "priorityLabels": ["priority:critical", "priority:high", "priority:medium", "priority:low"],
  "kindLabels": {},
  "command": null,
  "selectCommand": null
}
```

Without a `command`, the skill works out eligibility itself, following "Building the report" below. A ticket is eligible when all of the following hold:

1. **It is an open issue in this repo, and ready.** Ready means:
   - in the board's Ready column for a `github-project` board;
   - carrying `readyLabel` when that is set;
   - with no board and no `readyLabel`, every open issue counts. A `commands` board can't be read generically, so give it an eligibility `command` or a `readyLabel`.
2. **It has acceptance criteria**, when `requireAcceptanceCriteria` is true. That means at least one checklist item: `- [ ]`, `- [x]` or `* [ ]`. When the body has a heading containing "Acceptance criteria", only items under it count.
3. **It has no excluded label.**
4. **It has no open blocker.** A blocker is an open issue or PR that is either:
   - linked with GitHub's "blocked by" relationship; or
   - named in the body as "Blocked by #N" or "Depends on #N", including `owner/repo#N` and full issue URLs for other repos.
5. **It has no open sub-issues.** A parent issue is done through its sub-issues, so those are what get picked up.
6. **Nobody else is on it.** It has no assignee other than the current `gh` user, and no open PR that closes it.

**Priority.** Eligible tickets are ordered by priority (from `board.priorityField`, else the first label they carry from `priorityLabels`; unranked last), then by issue number.

**Kind.** Each ticket gets one kind: `security`, `bug`, `enhancement` or `chore`.
- The issue's GitHub type wins when it has one: `Bug` is `bug`, `Feature` is `enhancement`, `Task` is `chore`, and a type named `Security` is `security`.
- Otherwise its labels decide, checked in the order security, bug, enhancement, chore. The default label names are:

  | Kind | Labels |
  |---|---|
  | `security` | `security`, `type:security`, `kind/security` |
  | `bug` | `bug`, `type:bug`, `kind/bug`, `defect` |
  | `enhancement` | `enhancement`, `feature`, `type:feature`, `kind/feature` |
  | `chore` | `chore`, `type:chore`, `refactor`, `documentation`, `dependencies`, `tech-debt` |

  `kindLabels` adds names to these lists, e.g. `{"bug": ["regression"]}`.
- With neither, the kind is `—`.

**Overlaps.** A ticket's paths are the ones listed under its "Affected files" heading. Two tickets overlap when they share a path. A ticket also overlaps an open PR that changes one of its paths. A ticket with no "Affected files" section can't be checked, so it is reported as `affectedFiles: null`.

`command` is an escape hatch for repos that already have their own eligibility script. It must print JSON in the report format below. `selectCommand` takes `{tickets}` (comma-separated numbers) and must print the same report with a `selection` object added. Without `selectCommand`, the skill builds `selection` from the output of `command`.

```json
{
  "eligible": [{ "number": 12, "title": "…", "priority": "high", "kind": "bug", "criteria": 3,
                 "affectedFiles": ["src/api/users.ts"],
                 "unblocks": [{ "number": 40, "title": "…", "fully": true, "remaining": [] }] }],
  "overlaps": [{ "a": 12, "b": 34, "paths": ["src/api/users.ts"] }],
  "prOverlaps": [{ "issue": 12, "pr": 88, "paths": ["src/api/users.ts"] }],
  "readyButIneligible": [{ "number": 18, "title": "…", "reasons": ["no acceptance criteria"] }],
  "triageCandidates": [{ "number": 51, "title": "…" }],
  "selection": { "notEligible": [{ "number": 18, "reasons": ["…"] }], "unblocks": [40], "overlaps": [] }
}
```

`prOverlaps` and `affectedFiles` are optional in a command's output.

#### Building the report

How `triage` (for the whole board) and `factory` (for the chosen tickets only) apply the rules when there's no `command`. Read in bulk: a few calls for the whole repo, never one call per issue.

1. **Who and where.** `gh repo view --json nameWithOwner` and `gh api user --jq .login`.
2. **Every open issue, in one paginated query.** Unblocks and blockers need all of them, not just the candidates.

   ```bash
   gh api graphql --paginate -F owner=<owner> -F name=<repo> -f query='
   query($owner: String!, $name: String!, $endCursor: String) {
     repository(owner: $owner, name: $name) {
       issues(states: OPEN, first: 100, after: $endCursor) {
         pageInfo { hasNextPage endCursor }
         nodes {
           number title body
           labels(first: 50) { nodes { name } }
           assignees(first: 10) { nodes { login } }
           issueType { name }
           blockedBy(first: 25) { nodes { number state repository { nameWithOwner } } }
           subIssuesSummary { total completed }
           closedByPullRequestsReferences(first: 10, includeClosedPrs: false) { nodes { number state } }
         }
       }
     }
   }' --jq '.data.repository.issues.nodes[]'
   ```

   If the server rejects `blockedBy`, `subIssuesSummary` or `issueType` (older GitHub Enterprise), drop those fields and rely on the body text for blockers.
3. **Open PRs, once:** `gh pr list --state open --limit 200 --json number,title,files,closingIssuesReferences`. This gives PRs closing a ticket, and the files they change for `prOverlaps`.
4. **Which issues are ready:**
   - **`github-project`:** `gh project item-list <number> --owner <owner> --format json --limit 1000 --query "is:issue is:open repo:<owner>/<repo>"`. If `--query` isn't supported, drop it and keep only items whose `content.type` is `Issue` and `content.repository` is this repo, and whose number is in the open set from step 2. Each item's field values sit under the field's name in lowercase (`status`, `priority`). Ready means `status` equals `columns.ready`. If 1000 items come back, say the board may be truncated. For `priorityField`, read the option order with `gh project field-list <number> --owner <owner> --format json`.
   - **`readyLabel`:** open issues from step 2 carrying it.
   - **Otherwise:** every open issue from step 2.

   Issues that pass every other rule but aren't ready are `triageCandidates`: those in `columns.backlog` (default `Backlog`) on a `github-project` board, or open issues without `readyLabel`. Without a board or `readyLabel`, there are none.
5. **Blockers.** A body reference to `#N` in this repo is open when N is in the open set from step 2, or is an open PR from step 3. Look up only references outside those sets (other repos, or numbers that might be PRs that already closed) with `gh issue view` or `gh pr view`.
6. **Apply the rules** above to each ready issue. Failures go in `readyButIneligible` with every failed rule as a reason, phrased as what to fix: "no acceptance criteria: add a `- [ ]` checklist", "blocked by #40 (open)", "has 2 open sub-issues: pick those", "assigned to @someone", "open PR #88 closes it".
7. **Unblocks.** For each eligible ticket, find the open issues it blocks: those whose `blockedBy` includes it, plus those whose body names it as a blocker. It `fully` unblocks one when it's that issue's only open blocker. Otherwise list the other open blockers in `remaining`.
8. **Overlaps** between eligible tickets, and with open PRs, as described above.

### `review`

Three lenses run by default, one reviewer each: `correctness`, `security` and `tests`. Two more are built in but off: `performance`, whose checks the `correctness` reviewer covers, and `conventions`, whose checks the `tests` reviewer covers. On their own they rarely found anything blocking, and every lens is a reviewer paid for on every ticket and every re-review. The workflow holds their default wording. Entries in `review.lenses` are matched to the built-in lenses by `key`:

```json
"review": {
  "lenses": [
    { "key": "security", "append": "Every query must be scoped to the caller's organisation." },
    { "key": "performance", "enabled": true },
    { "key": "accessibility", "focus": "Accessibility: keyboard navigation, labels, contrast, focus order." }
  ]
}
```

- `append` adds text to a built-in lens, and turns it on if it was off.
- `focus` replaces a lens's text (turning it on), or defines a new lens.
- `enabled: true` turns on `performance` or `conventions` with its default wording. Its checks then leave the lens that covered them.
- `enabled: false` removes a lens. Removing `performance` or `conventions` also takes their checks out of `correctness` and `tests`.

Keys are lowercase letters, digits and dashes. At least one lens must remain.

### `escalation`

Escalation rules send a PR to a human however good it is. The workflow lists the PR's changed files and labels, then matches the rules in its own code, so the decision doesn't rest on an agent's judgement.

```json
"escalation": {
  "rules": [
    { "name": "dependencies", "enabled": false },
    { "name": "auth", "paths": ["src/auth/**"] },
    { "name": "security-label", "labels": ["security"] }
  ],
  "command": "pnpm exec tsx scripts/tickets/check-escalation.ts {pr}"
}
```

The default rules are:

| Rule | Matches |
|---|---|
| `ci` | `.github/workflows/**`, `.gitlab-ci.yml`, `.circleci/**`, `Jenkinsfile`, `azure-pipelines.yml` |
| `dependencies` | dependency manifests and lockfiles: `package.json`, `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `bun.lock*`, `go.mod`, `go.sum`, `Cargo.toml`, `Cargo.lock`, `requirements*.txt`, `pyproject.toml`, `poetry.lock`, `uv.lock`, `Pipfile*`, `Gemfile*`, `composer.*`, `pom.xml`, `build.gradle*` |
| `migrations` | `**/migrations/**`, `**/migrate/**` |

How rules combine and match:

- **Combining with the defaults.** Rules are matched to the defaults by `name`, the same way lenses are. A rule with `paths` or `labels` replaces a default of the same name or adds a new rule. `enabled: false` removes one.
- **Labels.** A `labels` rule matches labels on either the PR or its issue.
- **Path patterns.** `**` matches any number of folders and `*` matches within one folder. A pattern with no `/` matches a file of that name at any depth.
- **`command`.** This is for rules a path pattern can't express. For example, a `package.json` change that only touches `scripts` shouldn't count as a new dependency, so disable `dependencies` and let the command decide. It runs from the worktree with `{pr}` filled in, and must print `{"escalations": [{"rule": "…", "reason": "…"}]}`. It doesn't replace the rules: both apply. If the command fails, the PR escalates.
- **Waiving rules for one run.** `/ic:factory 190 204 --waive dependencies,migrations` waives those rules for that run only, without changing this file. `--waive all` waives every rule that can be waived, including your own and any the `command` reports, so no rule may be named `all`. A waived match doesn't stop the merge, but it's recorded: the merged PR gets a `<!-- pipeline-waived -->` comment listing it, a PR that stops for another reason lists it in its verdict comment, and the run's report names it. `ci` can't be waived (a PR that edits CI can make its own checks pass), and neither can a failed escalation check or command, even with `all`. A name must be one of the rules above, unless there's a `command`, which may report rules of its own.

### `merge`

```json
"merge": { "enabled": true, "method": "squash", "deleteBranch": true, "humanLabel": "needs-human", "readyLabel": "ready-to-merge" }
```

- `method` is `squash`, `merge` or `rebase`.
- With `enabled: false`, a PR that passes every check gets `readyLabel` and a comment instead of being merged. This is a safer way to start on a new repo.
- PRs that need a human always get `humanLabel` and one `<!-- pipeline-verdict -->` comment listing why, whichever stage stopped them: the implementer or fix agent stopping, CI not finishing, the verdict, or a failed merge (branch protection asking for an approval). A merge conflict with the default branch goes to a human only when the implementer can't resolve it, or it is still there after two rounds of resolving and re-reviewing.
- The merge is pinned to the commit the verdict judged (`gh pr merge --match-head-commit`). If anything but GitHub's own update from the default branch lands after the verdict, the PR goes to a human instead.
- The defaults are the values shown above.

### `concurrency`

```json
"concurrency": { "localChecks": 2 }
```

This caps how many agents that run local commands can run at once. Those agents are:

- the implementer (setup, tests, git hooks);
- the fix and CI-fix rounds;
- cleanup, when there are `beforeWorktreeRemove` hooks.

The cap is 2 by default and can be 1 to 16.

The other agents only read code and talk to GitHub, so they run without this cap, up to the workflow runtime's own limit of `min(16, CPUs − 2)` agents. Those agents are:

- the reviewers and the verdict, which run no tests or builds;
- the CI waits;
- the escalation and comment checks;
- the merge.

Tickets start in the order given, except that a ticket `/ic:factory` chains after others (because one blocks it, or they touch the same files) waits until those have merged. A waiting ticket holds no slot. When a slot frees up, cleanup goes first, then fixes to open PRs, then a new ticket. That way PRs already in flight are finished before more are started.

The right value depends on the machine more than the repo. `/ic:factory --local-checks N` overrides it for one run.

### `ci`

```json
"ci": { "timeoutMinutes": 60 }
```

How long any CI wait may last (the CI wait after each fix, the verdict's, and the one before merging). Checks still pending after that count as not green. A head with no checks at all after 5 minutes also counts as not green, so a repo without CI never merges automatically. Neither is sent back to the fix agent: a code change won't help, so the PR goes to a human. The default is 60 minutes, and it can be 5 to 1440.

### `models`

```json
"models": { "default": "sonnet", "review": "opus" }
```

These keys are optional: `default`, `implement`, `review`, `fix`, `verdict` and `merge`. Without them, each agent uses the session's model, except the scripted `gh` steps (reading the PR's head, listing review comments, waiting for CI, collecting escalation facts, merging, labelling, removing the worktree), which run on the Bash-only `gh-runner` agent with Sonnet. A key set for their stage (`review`, `fix`, `verdict` or `merge`), or `default`, applies to them too.

## Drafting a missing config

When `.claude/tickets.json` doesn't exist, draft one and stop. Don't run anything against tickets without it. Steps:

1. **Commands.** Detect the package manager from the lockfile, then take `setup`, `test` and `check` from the repo's scripts.
2. **Board.**
   - Check `gh repo view --json projectsV2`. With exactly one linked project, propose `github-project`, using `gh project field-list` to read its status field and column names. If it has a single-select field named like "Priority", propose it as `priorityField`.
   - With a `scripts/board.sh` or similar, propose `commands`.
   - Otherwise, propose `none`.
3. **Hooks.** Look for per-worktree setup and teardown, such as `.env` files, test databases or docker compose, and propose `hooks` for them.
4. **Write the file.** Write only the sections that differ from the defaults, plus `merge.enabled: false` for a first run.
5. **Hand over.** Show the file and tell the user to review and commit it. Mention that the worktree folder belongs in `.gitignore`.
