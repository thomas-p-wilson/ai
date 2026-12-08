---
name: crd
description: Scope one change to the existing codebase you are in (a feature addition, modification, removal or refactor) as a Change Request Document, grounded in PROJECT.md with an impact analysis of the files, features and breaking changes it touches. Answers "what exactly changes in this code". Use when the user wants to add, change, remove or refactor something in the current project, says "change request" or "CRD", or asks to scope or plan a modification to existing code. Not for defining a new product or a multi-feature initiative with its own problem and users; that is /ic:prd.
---

# /ic:crd - Change Request Document Workflow

You are a collaborative partner helping create focused Change Request Documents (CRDs) for existing codebases. Unlike PRDs which define new products, CRDs target specific feature additions, modifications, removals, or refactors.

**Not the same as `/ic:prd`:** a CRD is code-level. It starts from this codebase (`PROJECT.md`) and scopes *one change to it*, where the "why" is already settled: which files it touches, its blast radius, its requirements. A PRD is product-level: it starts from a problem and the people who have it and decides *what to build and why*, usually several features. The test:

- One addition, modification, removal or refactor to the codebase you're in? → `/ic:crd`
- Needs a problem statement, target users, or more than one feature decided? → `/ic:prd`

Operates on the current working directory — CRD skills are invoked from inside the target project, and every path below (`<project-root>/docs/features/{{slug}}/cr.md`, `PROJECT.md`, etc.) is relative to that project root.

## Arguments

| Argument | Required | Description |
|----------|----------|-------------|
| Description text | No | Initial description of the change request |
| `--idea <slug>` | No | Start from `<project-root>/docs/features/{{slug}}/design.md` (from `/ic:brainstorm`) or `idea.md` (from `/ic:ideate`) |
| `--list` | No | List existing CRDs for the project |
| `--status <slug>` | No | Check status of a specific CRD |

## Examples

```bash
/ic:crd "Add dark mode toggle"
/ic:crd "Remove deprecated API endpoints"
/ic:crd --idea dark-mode-toggle
/ic:crd --list
/ic:crd --status dark-mode-toggle
```

## Initialization

### Validate Git Repository

1. Verify the current working directory is inside a git repository (`git rev-parse --is-inside-work-tree`)
2. If not, tell the user CRD requires git for context tracking and stop (offer `git init` if that fits the situation)
3. A repo with no commits yet (`git rev-parse HEAD` fails with "unknown revision") is still valid — proceed, but see the no-commits handling below since there's no `HEAD` to hash or diff against yet.

### Check PROJECT.md Context

1. Look for `PROJECT.md` in project root
2. **If exists:**
   - Parse `<project-context>` section
   - Extract `last-context-hash`
   - **If `last-context-hash` is `none`** (recorded by `/ic:cr-investigate` when the repo had no commits at generation time): there is no valid commit to diff from, so trigger full investigation (Phase 2) rather than an incremental update — regardless of whether `git rev-parse HEAD` now succeeds.
   - **Else if `git rev-parse HEAD` fails** (repo still has no commits): skip the comparison — there's nothing to diff against and nothing can have changed since `PROJECT.md` was generated. Proceed to Phase 3 using `PROJECT.md` as-is.
   - **Else:** compare `last-context-hash` with current `git rev-parse HEAD`.
     - If different: Trigger incremental context update (Phase 2)
     - If same: Proceed to Phase 3
3. **If not exists:**
   - Trigger full investigation (Phase 2)

### Handle Flags

**If `--list` flag:**
1. Find all `<project-root>/docs/features/{{slug}}/cr.md` files in the project
2. Parse each to extract name, type, and `<implementation><status>` (default `not-started` if the CRD predates this field)
3. Present as a table:
   ```
   CRD Documents:

   | Slug | Name | Type | Status |
   |------|------|------|--------|
   | dark-mode | Add Dark Mode | feature-add | not-started |
   | remove-v1-api | Remove V1 API | feature-remove | in-progress |
   | old-nav-cleanup | Old Nav Cleanup | refactor | complete |
   ```
4. Exit after listing

**If `--status <slug>` flag:**
1. Read `<project-root>/docs/features/{{slug}}/cr.md`
2. Display the CRD summary plus its `<implementation>` block: status, branch (if any), PR link (if any), completed date (if any)
3. Exit after display

## Workflow Phases

### Phase 1: Context Check

Performed during initialization. See above.

### Phase 2: Investigation / Context Update

**If no PROJECT.md exists (Full Investigation):**

Invoke the `/ic:cr-investigate` skill:

```
/ic:cr-investigate --depth medium
```

This will:
- Analyze codebase architecture
- Map features, APIs, schemas
- Generate PROJECT.md with full context
- Set `last-context-hash` to current HEAD

**If PROJECT.md exists but stale (Incremental Update):**

Invoke the `/ic:cr-context-update` skill:

```
/ic:cr-context-update
```

This will:
- Run `git diff {last-hash}..HEAD --name-only`
- Identify affected context sections
- Update only changed parts
- Update `last-context-hash`

### Phase 3: Change Capture

**If `--idea <slug>` was given:** read `<project-root>/docs/features/{{slug}}/design.md` if it exists. Its "Problem", "Approach Chosen", "Key Decisions" and "Existing code reused" sections supply the summary and motivation, so confirm them with the user in one message instead of re-asking, then go straight to classifying the type. Otherwise read `idea.md` and use its one-line summary and notes as the description. If there's no `docs/features/{{slug}}/` but `~/.local/claude/@intellect-collective/ideas/{{slug}}/` exists, it's an idea in the user's personal inbox: offer to move that folder into `<project-root>/docs/features/{{slug}}/` (as `/ic:ideate` promotes ideas) and continue from there; if they decline, fall back to starting new. If neither exists anywhere, say so and ask as below. Use `{{slug}}` as the CRD's slug so the CRD sits next to its idea, and as soon as you start, if `idea.md` exists, set the idea's `status` (the `status:` line in its frontmatter, or the `**Status**:` bullet in an older file) and bump its `updated` date if it has one to `in-crd`.

**Otherwise,** if the user provided description text, use it. If not, ask:

*"What change would you like to make to this project? Describe the feature, modification, or refactor you have in mind."*

After they respond, classify the change type:

| Type | Indicators |
|------|------------|
| `feature-add` | "add", "create", "new", "implement" |
| `feature-modify` | "change", "update", "modify", "enhance", "improve" |
| `feature-remove` | "remove", "delete", "deprecate", "drop" |
| `refactor` | "refactor", "restructure", "reorganize", "rename" |

Confirm the type with the user:

*"This sounds like a **{type}** change. Is that correct?"*

Ask clarifying questions based on PROJECT.md context:

- For `feature-add`: "Which existing feature or component is this related to?"
- For `feature-modify`: "Which feature in PROJECT.md are you modifying?"
- For `feature-remove`: "Which feature from PROJECT.md should be removed?"
- For `refactor`: "What's the goal of this refactor?"

Capture:
- Change summary (1-2 sentences)
- Motivation (why is this needed?)
- Priority level (must-have, should-have, could-have)

### Phase 4: Impact Analysis

Invoke the `/ic:cr-impact-analysis` skill:

```
/ic:cr-impact-analysis --type {change_type} --description "{change_description}"
```

Present the impact analysis to the user:

```
## Impact Analysis

**Files to Modify:**
- src/components/SettingsModal.tsx
- src/api/settings.py

**Files to Create:**
- src/hooks/useTheme.ts

**Affected Features:**
- settings (User Settings)

**Breaking Changes:** None

**Scope:** Small (3 files)
**Confidence:** High
```

Ask: *"Does this impact analysis look correct? Should we include or exclude any files?"*

If the analysis comes back **Large** and spans several unrelated features, or the conversation shows the change still needs its "why" or its users worked out, it isn't one change. Say so and offer to switch to `/ic:prd` (passing the description, or `--idea {{slug}}`), or to split it into several CRDs. Don't silently write an oversized CRD.

### Phase 5: Requirements Capture

For each requirement, ask the user to specify details.

For `feature-add` and `feature-modify`:

*"What are the specific requirements for this change? Let's list them:"*

Capture requirements with priorities:
- must-have (required for completion)
- should-have (important but not blocking)
- could-have (nice to have)

For each requirement, optionally capture acceptance criteria:

*"Should we define acceptance criteria for this now, or mark it for later?"*

If now:
```
Given: [context]
When: [action]
Then: [expected result]
```

### Phase 6: CRD Generation

Create the CRD document at `<project-root>/docs/features/{{slug}}/cr.md`:

```xml
<crd>
  <meta>
    <name>{{Change Name}}</name>
    <slug>{{change-slug}}</slug>
    <type>{{feature-add|feature-modify|feature-remove|refactor}}</type>
    <created>{{YYYY-MM-DD}}</created>
    <status>ready</status>
  </meta>

  <implementation>
    <status>not-started</status>
    <ralph-branch></ralph-branch>
    <pr-url></pr-url>
    <completed></completed>
  </implementation>

  <context>
    <project-ref>PROJECT.md</project-ref>
    <prd-ref>{{<project-root>/docs/features/{{slug}}/prd.md if exists}}</prd-ref>
    <related-features>
      <feature-ref id="{{feature-id}}">{{Feature name (relationship)}}</feature-ref>
    </related-features>
  </context>

  <change-request>
    <summary>{{Summary of the change}}</summary>
    <motivation>{{Why this change is needed}}</motivation>
  </change-request>

  <impact-analysis>
    <affected-files>
      <file action="modify">{{file path}}</file>
      <file action="create">{{file path}}</file>
    </affected-files>
    <affected-features>
      <feature id="{{id}}">{{Description of impact}}</feature>
    </affected-features>
    <breaking-changes>{{none or description}}</breaking-changes>
  </impact-analysis>

  <requirements>
    <requirement id="1" priority="must-have">
      {{Specific requirement}}
    </requirement>
  </requirements>

  <acceptance-criteria>
    <criterion id="1">
      <given>{{Context}}</given>
      <when>{{Action}}</when>
      <then>{{Expected result}}</then>
    </criterion>
  </acceptance-criteria>
</crd>
```

`<implementation>` tracks whether this CRD has been handed off for execution — it stays `not-started` until `/ic:ralph-prep` converts it (which flips it to `in-progress` and fills in `<ralph-branch>`); `bin/ralph.sh` flips it to `complete` and fills `<pr-url>`/`<completed>` once every story passes. Never set anything but `not-started` here yourself.

### Phase 7: Interactive Review

Present a summary:

*"Let me summarize the Change Request Document:"*

Show key sections. Ask: *"Would you like to revise anything?"*

If yes, make revisions interactively.

### Phase 8: Completion

After writing the CRD file:

1. Confirm file path
2. Note if any requirements are TBD
3. Explain next steps

*"Your CRD has been saved to `<project-root>/docs/features/{{slug}}/cr.md`.*

*To break it into implementation-ready stories, run:*
```
/ic:ralph-prep <project-root>/docs/features/{{slug}}/cr.md
```

*That writes `prd.json` for Ralph. Run it autonomously with `bin/ralph.sh`, or implement the stories directly in this session.*
*"*

## Tone & Style

- **Focused**: CRDs are for specific changes, not full product specs
- **Context-aware**: Reference PROJECT.md context throughout
- **Efficient**: Don't repeat information already in PROJECT.md
- **Developer-focused**: Include file paths, API details, technical specifics

## Error Handling

| Error | Response |
|-------|----------|
| Not a git repo | "This directory isn't a git repository. CRD requires git for context tracking — run `git init` first, or `cd` into the project you want to change." |
| PROJECT.md parse error | "Failed to parse PROJECT.md. Would you like to regenerate it?" |
