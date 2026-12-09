---
name: ralph-prep
description: "Convert a PRD or CRD to prd.json format for the Ralph autonomous agent system. Use when you have an existing PRD or CRD and need to convert it to Ralph's JSON format. Triggers on: convert this prd, turn this into ralph format, create prd.json from this, ralph json, break this CRD into stories."
user-invocable: true
---

# Ralph Task Converter

Converts an existing PRD (`prd.md`) or CRD (`cr.md`) to the prd.json format that Ralph uses for autonomous execution.

---

## The Job

Take a PRD or CRD (markdown file or text) and convert it to `prd.json` in your ralph directory.

**If converting a CRD:** first check its state. If `<meta><status>` is `draft`, list its `<tbd>` items and ask whether to settle them first (`/ic:crd --resume <slug>`) or convert anyway. If `<implementation><status>` is `filed`, its work was already filed as GitHub issues for `/ic:factory` (listed in `<implementation><issues>`): say so and ask before converting, since both routes would build the same thing. Then: its `<requirements>` (each already MoSCoW-prioritized) map to user stories directly — one requirement per story unless it fails the size rule below. Attach whichever of the CRD's `<acceptance-criteria>` entries verify that requirement (each criterion names its requirement in a `requirement` attribute; older CRDs may not, so match by content); carry over `<impact-analysis>` file paths into the story description where useful for context.

**If converting a PRD:** first check its state the same way: `<meta><status>` of `draft` (or `in-progress` in an older PRD) means it has open `<tbd>` items, so list them and ask whether to settle them first (`/ic:prd --resume <slug>`) or convert anyway. If `<implementation><status>` is `filed`, its features were already filed as GitHub issues: say so and ask before converting. Then:

- **Read every feature file.** `prd.md` only lists each feature's name, summary and `file="features/<slug>.md"`. The description, acceptance criteria and dependencies live in those files, so read each linked file. Never convert from `prd.md` alone.
- **Stories per feature.** Each must-have and should-have feature becomes one or more stories (split by the size rule below). Each story carries the feature's acceptance criteria that it satisfies. Every criterion must land in exactly one story.
- **Could-haves** become stories only if the user asks. Ask once, listing them. Won't-haves (`<out-of-scope>`) never do.
- **Order** stories so a feature's stories come after those of every feature in its `<depends-on>`, then must-haves before should-haves.
- **Context.** Carry the PRD's `<tech-stack>` and any `<non-functional>` requirements into the stories they constrain. For a brownfield PRD, use `PROJECT.md` to name likely files in story descriptions.

**After writing `prd.json`**, update the source CRD/PRD's own `<implementation>` block (see `/ic:crd`'s and `/ic:prd`'s schemas): set `<status>in-progress</status>` and `<ralph-branch>` to the `branchName` you picked. This is what lets `bin/ralph.sh` find its way back to the source doc at completion, and what `/ic:board` reads to show live progress — don't skip it.

---

## Output Format

```json
{
  "project": "[Project Name]",
  "branchName": "ralph/[feature-name-kebab-case]",
  "description": "[Feature description from PRD title/intro]",
  "sourceDoc": "docs/features/[slug]/cr.md",
  "userStories": [
    {
      "id": "US-001",
      "title": "[Story title]",
      "description": "As a [user], I want [feature] so that [benefit]",
      "acceptanceCriteria": [
        "Criterion 1",
        "Criterion 2",
        "[Project quality check, e.g. Typecheck passes (`npm run typecheck`)]"
      ],
      "order": 1,
      "passes": false,
      "notes": ""
    }
  ]
}
```

`sourceDoc`: path (relative to the project root) to the `cr.md`/`prd.md` this run implements. `RALPH.md` reads it at completion to close the loop — update the doc's `<implementation>` status and, if there's a sibling `idea.md`, mark it shipped. Leave it out only when converting from a standalone description with no backing CRD/PRD file (then completion just reports progress without touching any doc).

---

## Story Size: The Number One Rule

**Each story must be completable in ONE Ralph iteration (one context window).**

Ralph spawns a fresh agent instance per iteration (Claude Code by default, or Amp via `ralph.sh --tool amp`) with no memory of previous work. If a story is too big, the LLM runs out of context before finishing and produces broken code.

### Right-sized stories:
- Add a database column and migration
- Add a UI component to an existing page
- Update a server action with new logic
- Add a filter dropdown to a list

### Too big (split these):
- "Build the entire dashboard" - Split into: schema, queries, UI components, filters
- "Add authentication" - Split into: schema, middleware, login UI, session handling
- "Refactor the API" - Split into one story per endpoint or pattern

**Rule of thumb:** If you cannot describe the change in 2-3 sentences, it is too big.

---

## Story Ordering: Dependencies First

Stories execute in ascending `order` (lowest first). Earlier stories must not depend on later ones.

**Correct order:**
1. Schema/database changes (migrations)
2. Server actions / backend logic
3. UI components that use the backend
4. Dashboard/summary views that aggregate data

**Wrong order:**
1. UI component (depends on schema that does not exist yet)
2. Schema change

---

## Acceptance Criteria: Must Be Verifiable

Each criterion must be something Ralph can CHECK, not something vague.

### Good criteria (verifiable):
- "Add `status` column to tasks table with default 'pending'"
- "Filter dropdown has options: All, Active, Completed"
- "Clicking delete shows confirmation dialog"
- "Typecheck passes (`pnpm typecheck`)"
- "Tests pass (`pytest`)"

### Bad criteria (vague):
- "Works correctly"
- "User can do X easily"
- "Good UX"
- "Handles edge cases"

### Always include the project's own checks as the final criteria

Before writing any stories, find out which quality checks this project actually has: look at `package.json` scripts, `Makefile`/`justfile` targets, `pyproject.toml`, `Cargo.toml`, `go.mod`, and the CI config. Then name them concretely, using the commands the project really runs, for example:

```
"Typecheck passes (`pnpm typecheck`)"        // TypeScript project with a typecheck script
"Lint passes (`ruff check .`)"               // Python project using ruff
"`cargo clippy -- -D warnings` passes"       // Rust
"`go vet ./...` passes"                      // Go
```

Every story gets the checks that apply to the whole project (type checking, linting, building). If the project has none at all, use `"Project builds and runs"` and say so when you report the conversion.

For stories with testable logic, also include the test command:
```
"Tests pass (`<the project's test command>`)"
```

### For stories that change UI, also include:
```
"Verify in browser using available browser testing tools"
```

Frontend stories are NOT complete until visually verified. If browser testing tools are configured (e.g. via MCP), Ralph will use them to navigate to the page, interact with the UI, and confirm changes work — otherwise it notes in the progress log that manual verification is still needed (see RALPH.md's "Browser Testing" section).

---

## Conversion Rules

1. **Each user story becomes one JSON entry**
2. **IDs**: Sequential (US-001, US-002, etc.)
3. **`order`**: Sequential, starting at 1 — assign by dependency order, then document order (lowest `order` runs first)
4. **All stories**: `passes: false` and empty `notes`
5. **branchName**: Derive from feature name, kebab-case, prefixed with `ralph/`
6. **Always add**: the project's own quality checks (see above) to every story's acceptance criteria
7. **sourceDoc**: Path to the CRD/PRD file being converted, if one exists

---

## Splitting Large PRDs

If a PRD has big features, split them:

**Original:**
> "Add user notification system"

**Split into:**
1. US-001: Add notifications table to database
2. US-002: Create notification service for sending notifications
3. US-003: Add notification bell icon to header
4. US-004: Create notification dropdown panel
5. US-005: Add mark-as-read functionality
6. US-006: Add notification preferences page

Each is one focused change that can be completed and verified independently.

---

## Example

**Input PRD** (`docs/features/task-status/prd.md`):
```markdown
# Task Status Feature

Add ability to mark tasks with different statuses.

## Requirements
- Toggle between pending/in-progress/done on task list
- Filter list by status
- Show status badge on each task
- Persist status in database
```

**Output prd.json:**
```json
{
  "project": "TaskApp",
  "branchName": "ralph/task-status",
  "description": "Task Status Feature - Track task progress with status indicators",
  "sourceDoc": "docs/features/task-status/prd.md",
  "userStories": [
    {
      "id": "US-001",
      "title": "Add status field to tasks table",
      "description": "As a developer, I need to store task status in the database.",
      "acceptanceCriteria": [
        "Add status column: 'pending' | 'in_progress' | 'done' (default 'pending')",
        "Generate and run migration successfully",
        "Typecheck passes (`npm run typecheck`)"
      ],
      "order": 1,
      "passes": false,
      "notes": ""
    },
    {
      "id": "US-002",
      "title": "Display status badge on task cards",
      "description": "As a user, I want to see task status at a glance.",
      "acceptanceCriteria": [
        "Each task card shows colored status badge",
        "Badge colors: gray=pending, blue=in_progress, green=done",
        "Typecheck passes (`npm run typecheck`)",
        "Verify in browser using available browser testing tools"
      ],
      "order": 2,
      "passes": false,
      "notes": ""
    },
    {
      "id": "US-003",
      "title": "Add status toggle to task list rows",
      "description": "As a user, I want to change task status directly from the list.",
      "acceptanceCriteria": [
        "Each row has status dropdown or toggle",
        "Changing status saves immediately",
        "UI updates without page refresh",
        "Typecheck passes (`npm run typecheck`)",
        "Verify in browser using available browser testing tools"
      ],
      "order": 3,
      "passes": false,
      "notes": ""
    },
    {
      "id": "US-004",
      "title": "Filter tasks by status",
      "description": "As a user, I want to filter the list to see only certain statuses.",
      "acceptanceCriteria": [
        "Filter dropdown: All | Pending | In Progress | Done",
        "Filter persists in URL params",
        "Typecheck passes (`npm run typecheck`)",
        "Verify in browser using available browser testing tools"
      ],
      "order": 4,
      "passes": false,
      "notes": ""
    }
  ]
}
```

---

## Archiving Previous Runs

**Before writing a new prd.json, check if there is an existing one from a different feature:**

1. Read the current `prd.json` if it exists
2. Check if `branchName` differs from the new feature's branch name
3. If different AND `progress.txt` has content beyond the header:
   - Create archive folder: `archive/YYYY-MM-DD-feature-name/`
   - Copy current `prd.json` and `progress.txt` to archive
   - Reset `progress.txt` with fresh header

**The ralph.sh script handles this automatically** when you run it, but if you are manually updating prd.json between runs, archive first.

---

## Checklist Before Saving

Before writing prd.json, verify:

- [ ] **Previous run archived** (if prd.json exists with different branchName, archive it first)
- [ ] Each story is completable in one iteration (small enough)
- [ ] Stories are ordered by dependency (schema to backend to UI)
- [ ] Every story ends with the project's own quality checks, named by their real commands
- [ ] UI stories have "Verify in browser using available browser testing tools" as criterion
- [ ] Acceptance criteria are verifiable (not vague)
- [ ] No story depends on a later story
- [ ] `sourceDoc` set (if converting from a CRD/PRD file, not a standalone description)
- [ ] Source CRD/PRD's `<implementation>` block updated to `in-progress` with the branch name

---

## Completion (What Happens When Ralph Finishes)

When `bin/ralph.sh` sees every story pass, it doesn't just stop — see `RALPH.md`'s "Stop Condition": it updates `sourceDoc`'s `<implementation>` block to `complete`, marks a sibling `idea.md` as `shipped` if one exists, and (unless `RALPH_SKIP_PR=1` is set in the environment) pushes the branch and opens a PR with `gh`. `/ic:board` reads these same fields to show live progress across every CRD/PRD in the project — that's the payoff for setting `sourceDoc` correctly above.
