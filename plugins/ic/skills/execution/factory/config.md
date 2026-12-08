# `.claude/tickets.json`

The per-repo config that `/ic:triage`, `/ic:factory` and the `ic:factory-workflow` workflow read. It lives in the repo it describes and is committed, so everyone who runs the pipeline there gets the same behaviour. Every section is optional. A missing section takes the defaults below.

The workflow can't read files, so `factory` reads this file and passes it to the workflow unchanged. The workflow applies the defaults and rejects a malformed config before any agent starts.

Things the pipeline looks up itself and never needs configuring:

- **The repository and its default branch:** `gh repo view --json nameWithOwner,defaultBranchRef`.
- **Whether each reviewer posted:** the PR's comments are searched for `<!-- pipeline-review:<lens> -->` markers.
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

The implementer follows these, and the `conventions` review lens checks them. The default is `docs: ["CLAUDE.md"]` and `rules: []`.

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
  "columns": { "backlog": "Backlog", "ready": "Ready", "inProgress": "In progress", "review": "In review", "done": "Done" }
}
```

`statusField` and `columns` default to the values shown. `gh` needs the `project` scope (`gh auth refresh -s project`).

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
  "command": null,
  "selectCommand": null
}
```

Without a `command`, the skill works out eligibility itself. A ticket is eligible when all of the following hold:

1. **It is open and ready.** Ready means:
   - in the board's Ready column for a `github-project` board;
   - carrying `readyLabel` when that is set;
   - with no board and no `readyLabel`, every open issue counts. A `commands` board can't be read generically, so give it an eligibility `command` or a `readyLabel`.
2. **It has acceptance criteria**, meaning at least one `- [ ]` item, when `requireAcceptanceCriteria` is true.
3. **It has no excluded label.**
4. **It has no open blocker.** A blocker is an open issue named in "Blocked by #N" or "Depends on #N".
5. **Nobody else is on it.** It has no assignee other than the current `gh` user, and no open PR that closes it.

Eligible tickets are ordered by the first label they carry from `priorityLabels`, unlabelled last, then by issue number. Two tickets overlap when their bodies list the same path under an "Affected files" heading.

`command` is an escape hatch for repos that already have their own eligibility script. It must print JSON in the report format below. `selectCommand` takes `{tickets}` (comma-separated numbers) and must print the same report with a `selection` object added. Without `selectCommand`, the skill builds `selection` from the output of `command`.

```json
{
  "eligible": [{ "number": 12, "title": "…", "priority": "high", "kind": "bug", "criteria": 3,
                 "unblocks": [{ "number": 40, "title": "…", "fully": true, "remaining": [] }] }],
  "overlaps": [{ "a": 12, "b": 34, "paths": ["src/api/users.ts"] }],
  "readyButIneligible": [{ "number": 18, "title": "…", "reasons": ["no acceptance criteria"] }],
  "triageCandidates": [{ "number": 51, "title": "…" }],
  "selection": { "notEligible": [{ "number": 18, "reasons": ["…"] }], "unblocks": [40], "overlaps": [] }
}
```

### `review`

Five lenses run by default, one reviewer each: `correctness`, `security`, `performance`, `tests` and `conventions`. The workflow holds their default wording. Entries in `review.lenses` are matched to the defaults by `key`:

```json
"review": {
  "lenses": [
    { "key": "security", "append": "Every query must be scoped to the caller's organisation." },
    { "key": "performance", "enabled": false },
    { "key": "accessibility", "focus": "Accessibility: keyboard navigation, labels, contrast, focus order." }
  ]
}
```

- `append` adds text to a default lens.
- `focus` replaces a lens's text, or defines a new lens.
- `enabled: false` removes a lens.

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

### `merge`

```json
"merge": { "enabled": true, "method": "squash", "deleteBranch": true, "humanLabel": "needs-human", "readyLabel": "ready-to-merge" }
```

- `method` is `squash`, `merge` or `rebase`.
- With `enabled: false`, a PR that passes every check gets `readyLabel` and a comment instead of being merged. This is a safer way to start on a new repo.
- PRs that need a human always get `humanLabel`.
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

Tickets start in the order given. When a slot frees up, cleanup goes first, then fixes to open PRs, then a new ticket. That way PRs already in flight are finished before more are started.

The right value depends on the machine more than the repo. `/ic:factory --local-checks N` overrides it for one run.

### `models`

```json
"models": { "default": "sonnet", "review": "opus" }
```

These keys are optional: `default`, `implement`, `review`, `fix`, `verdict` and `merge`. Without them, each agent uses the session's model.

## Drafting a missing config

When `.claude/tickets.json` doesn't exist, draft one and stop. Don't run anything against tickets without it. Steps:

1. **Commands.** Detect the package manager from the lockfile, then take `setup`, `test` and `check` from the repo's scripts.
2. **Board.**
   - Check `gh repo view --json projectsV2`. With exactly one linked project, propose `github-project`, using `gh project field-list` to read its status field and column names.
   - With a `scripts/board.sh` or similar, propose `commands`.
   - Otherwise, propose `none`.
3. **Hooks.** Look for per-worktree setup and teardown, such as `.env` files, test databases or docker compose, and propose `hooks` for them.
4. **Write the file.** Write only the sections that differ from the defaults, plus `merge.enabled: false` for a first run.
5. **Hand over.** Show the file and tell the user to review and commit it. Mention that the worktree folder belongs in `.gitignore`.
