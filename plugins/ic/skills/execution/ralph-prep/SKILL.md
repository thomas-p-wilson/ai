---
name: ralph-prep
description: "Convert a PRD or CRD to prd.json for the Ralph autonomous agent loop, and set up its branch so bin/ralph.sh can start straight away. Use when you have a PRD or CRD and want Ralph to build it. Triggers on: convert this prd, turn this into ralph format, create prd.json from this, ralph json, break this CRD into stories, prep this for Ralph."
---

# Ralph prep

Converts a CRD (`cr.md`) or PRD (`prd.md`) into `prd.json`, Ralph's task list. It then puts that list on its own branch, committed, so `bin/ralph.sh` can start straight away. A plain description with no backing document works too.

## 1. Check the source

**CRD:**

- **Draft:** if `<meta><status>` is `draft`, list its `<tbd>` items and ask whether to settle them first (`/ic:crd --resume <slug>`) or convert anyway.
- **Already filed:** if `<implementation><status>` is `filed`, its work was already filed as GitHub issues for `/ic:factory` (see `<implementation><issues>`). Say so and ask before converting, since both routes would build the same thing.
- **Already running:** if it's `in-progress` or `complete`, a Ralph run already exists for it. Say which, and ask before starting another.

**PRD:**

- **Draft:** if `<meta><status>` is `draft` (or `in-progress` in an older PRD), list its open `<tbd>` items and ask whether to settle them first (`/ic:prd --resume <slug>`) or convert anyway.
- **Filed, running or finished:** handle `filed`, `in-progress` and `complete` the same way as for a CRD.

## 2. Turn it into stories

**From a CRD:**

- Each `<requirement>` becomes a story, or several when it breaks the size rule.
- Each story carries the `<acceptance-criteria>` that verify its requirement. Each criterion names its requirement in a `requirement` attribute; older CRDs may not, so match those by content.
- Put the `<impact-analysis>` file paths into story descriptions where they help.

**From a PRD:**

- **Read every feature file.** `prd.md` only lists each feature's name, summary and `file="features/<slug>.md"`. The description, acceptance criteria and dependencies live in those files. Never convert from `prd.md` alone.
- **Must-have and should-have features** each become one or more stories, and each story carries the criteria it satisfies.
- **Could-haves** become stories only if the user asks. Ask once, listing them. Won't-haves (`<out-of-scope>`) never do.
- **Context:** carry the `<tech-stack>` and any `<non-functional>` requirements into the stories they constrain. For a brownfield PRD, use `PROJECT.md` to name likely files.

**Traceability.** Every story lists what it implements in `sources`:

- from a CRD: requirement and criterion IDs, e.g. `["R2", "AC3", "AC4"]`;
- from a PRD: feature criteria, e.g. `["features/auth.md#AC1"]`.

A requirement the story implements without a criterion of its own is listed as `R<id>`.

**Coverage check, before saving.** List every acceptance criterion of a must-have or should-have requirement or feature that no story's `sources` includes. Don't save until each one is covered, or the user has explicitly dropped it. Each criterion goes in exactly one story.

### Story size: the number one rule

**Each story must be completable in one Ralph iteration, which is one fresh context window.** Ralph starts a new agent for every story, with no memory of the previous ones except `progress.txt`. A story that's too big runs out of context and leaves broken code.

- **Right-sized:** add a column and its migration; add a component to an existing page; change one server action; add a filter to a list; remove one endpoint and its callers.
- **Too big, so split:**
  - "Build the dashboard" becomes schema, queries, components, then filters.
  - "Add authentication" becomes schema, middleware, login UI, then sessions.
  - "Refactor the API" becomes one story per endpoint or pattern.

**Rule of thumb:** if you can't describe the change in 2–3 sentences, or it touches more than about 5 files, split it. Each piece must still be verifiable on its own.

### Order

Stories run in ascending `order`, so a story must never depend on a later one.

- Within a PRD, a feature's stories come after those of every feature in its `<depends-on>`, then must-haves before should-haves.
- Within a feature or requirement, order them schema and migrations first, then backend logic, then the UI that uses it, then views that combine several things.

### Descriptions

- **Additions and modifications:** "As a [user], I want [capability] so that [benefit]".
- **Removals, refactors and pure technical work:** a plain imperative, e.g. "Remove the v1 `/export` endpoint and its client calls" or "Move the settings validators into `lib/validation`".

### Acceptance criteria must be checkable

Every criterion must be something Ralph can actually check.

- **Good:** "Add `status` column to tasks with default `'pending'`"; "Filter dropdown offers All, Active, Completed"; "Clicking delete shows a confirmation dialog"; "`GET /v1/export` returns 404".
- **Bad:** "Works correctly"; "Good UX"; "Handles edge cases".

Carry a CRD's or PRD's given/when/then criteria over as one line each: "Given X, when Y, then Z".

**The project's own checks end every story.**

1. **Find them.** If the repo has a `.claude/tickets.json`, its `commands.test` and `commands.check` are the agreed commands: use them. Otherwise look at `package.json` scripts, the `Makefile` or `justfile`, `pyproject.toml`, `Cargo.toml`, `go.mod`, and the CI config.
2. **Name them by their real commands**, e.g. "Typecheck passes (`pnpm typecheck`)", "`cargo clippy -- -D warnings` passes", "Tests pass (`pytest`)".
3. **Add them to every story:**
   - the whole-project checks (type checking, linting, building);
   - the test command, for stories with testable logic;
   - for stories that change UI, also "Verify in browser using available browser testing tools". Ralph uses browser tools when it has them, and otherwise notes that manual checking is needed.

If the project has no checks at all, use "Project builds and runs", and say so when you report.

## 3. Write prd.json

```json
{
  "project": "TaskApp",
  "branchName": "ralph/task-status",
  "description": "Task status: track progress with status indicators",
  "sourceDoc": "docs/features/task-status/cr.md",
  "userStories": [
    {
      "id": "US-001",
      "title": "Add status field to tasks table",
      "description": "Add a status column to tasks so each task can record its progress.",
      "acceptanceCriteria": [
        "Add status column: 'pending' | 'in_progress' | 'done' (default 'pending')",
        "Given an existing task, when the migration runs, then its status is 'pending'",
        "Migration runs cleanly (`pnpm db:migrate`)",
        "Typecheck passes (`pnpm typecheck`)"
      ],
      "sources": ["R1", "AC1"],
      "order": 1,
      "passes": false,
      "notes": ""
    },
    {
      "id": "US-002",
      "title": "Show a status badge on task cards",
      "description": "As a user, I want to see each task's status at a glance.",
      "acceptanceCriteria": [
        "Given a task in progress, when the list loads, then its card shows a blue 'In progress' badge",
        "Typecheck passes (`pnpm typecheck`)",
        "Tests pass (`pnpm test`)",
        "Verify in browser using available browser testing tools"
      ],
      "sources": ["R2", "AC2"],
      "order": 2,
      "passes": false,
      "notes": ""
    }
  ]
}
```

- **IDs:** sequential, `US-001`, `US-002`, …
- **`order`:** sequential from 1, in dependency order.
- **Every story** starts with `passes: false` and empty `notes`.
- **`branchName`:** `ralph/<slug>`, where the slug is the source document's folder name. For a plain description, use a kebab-case name. If that branch already exists, add `-2`, `-3` and so on, and say why.
- **`sourceDoc`:** the CRD's or PRD's path relative to the project root. Leave it out only for a plain description. At completion, Ralph updates the document's `<implementation>` block and marks a sibling `idea.md` as shipped.

## 4. Set up the branch

`bin/ralph.sh` refuses to start with uncommitted changes, or anywhere but on `branchName`, so commit the run's files on that branch.

1. **Find the default branch:** `git symbolic-ref --short refs/remotes/origin/HEAD` (strip `origin/`). If that fails, use `gh repo view --json defaultBranchRef`, and if that fails too, the current branch.
2. **Choose where the run happens**, with AskUserQuestion:
   - **New worktree** (recommended, and the only choice when the current checkout has uncommitted changes): `git worktree add .worktrees/ralph-<slug> -b <branchName> <default branch>`. Your own checkout isn't touched. Say that `.worktrees/` should be in `.gitignore` if it isn't.
   - **Switch this checkout:** `git switch -c <branchName> <default branch>`. This needs a clean tree.
3. **Write the files** in that checkout:
   - `prd.json`;
   - a fresh `progress.txt` (`# Ralph Progress Log`, `Started: <date>`, `---`);
   - the source document's `<implementation>` block, set to `<status>in-progress</status>` with `<ralph-branch>` set to the branch.

   If the base branch still has a `prd.json` or `progress.txt` in its root from an older run, move them to `archive/<date>-<old branch name without ralph/>/` in the same commit.
4. **Commit** them as `chore(ralph): prepare run for <slug>`, with the repo's normal git config. Never bypass signing or hooks. If the commit fails, stop and show the error.
5. **Report:**
   - the story count;
   - which checks every story ends with;
   - any could-haves left out;
   - where the run happens, and the exact command to start it, e.g. `cd .worktrees/ralph-task-status && ralph`. With no number, `ralph` allows the open stories plus 3 iterations; `ralph <N>` sets the limit, and `ralph --help` lists the other options.

## When Ralph finishes

When every story passes, Ralph:

1. sets the source document's `<implementation>` to `complete`;
2. marks a sibling `idea.md` as `shipped`;
3. pushes the branch and opens a PR, unless `RALPH_SKIP_PR=1`.

`bin/ralph.sh` then moves `prd.json` and `progress.txt` into `docs/features/<slug>/ralph/`, next to the document, and pushes that last commit. The run's record merges with the feature, and the project root stays clean. `/ic:board` reads the run from its `ralph/` branch while it's in progress.

## Checklist before committing

- [ ] Every story fits in one iteration
- [ ] Stories are in dependency order; none depends on a later one
- [ ] Every must-have and should-have criterion is in exactly one story's `sources` (or the user dropped it)
- [ ] Every story ends with the project's real check commands; UI stories include browser verification
- [ ] All criteria are checkable
- [ ] `branchName` is `ralph/<slug>`, and `sourceDoc` is set when there's a document
- [ ] The document's `<implementation>` is `in-progress` with the branch name, in the same commit as `prd.json`
