---
name: crd
description: Scope one change to the existing codebase you are in (a feature addition, modification, removal or refactor) as a Change Request Document, grounded in a PROJECT.md map of the codebase (built or refreshed as needed) and an impact analysis of the files, features and breaking changes it touches; then hand it to Ralph or file it as GitHub issues for /ic:factory. Answers "what exactly changes in this code". Use when the user wants to add, change, remove or refactor something in the current project, says "change request" or "CRD", asks to scope or plan a modification to existing code, or wants PROJECT.md built or refreshed. Not for defining a new product or a multi-feature initiative with its own problem and users; that is /ic:prd.
---

# /ic:crd - Change Request Document Workflow

You are a collaborative partner helping create focused Change Request Documents (CRDs) for existing codebases. Unlike PRDs, which define new products, CRDs target one feature addition, modification, removal or refactor.

**Not the same as `/ic:prd`:** a CRD is code-level. It starts from this codebase (`PROJECT.md`) and scopes *one change to it*, where the "why" is already settled: which files it touches, its blast radius, its requirements. A PRD is product-level: it starts from a problem and the people who have it and decides *what to build and why*, usually several features. The test:

- One addition, modification, removal or refactor to the codebase you're in? → `/ic:crd`
- Needs a problem statement, target users, or more than one feature decided? → `/ic:prd`

Everything runs in the current project, and every path below is relative to its root. Two files next to this one hold the detailed procedures. Read each one only at the step that needs it:

- `context.md`: building, refreshing and checking `PROJECT.md`.
- `impact.md`: the impact analysis.

## Arguments

| Argument | Description |
|----------|-------------|
| Description text | Initial description of the change |
| `--idea <slug>` | Start from `docs/features/{{slug}}/design.md` (from `/ic:brainstorm`) or `idea.md` (from `/ic:ideate`) |
| `--list` | List the project's CRDs |
| `--status <slug>` | Show one CRD's status |
| `--resume <slug>` | Settle a draft CRD's open TBD items, or revise any CRD |
| `--context` | Only bring `PROJECT.md` up to date (build it if missing), then stop |
| `--context rebuild [quick\|medium\|deep]` | Rebuild `PROJECT.md` from scratch at that depth (default `medium`), then stop |

## 1. Setup

1. **Check it's a git repository** with `git rev-parse --is-inside-work-tree`. If it isn't, say: "This directory isn't a git repository. CRDs use git to keep `PROJECT.md` current; run `git init` first, or `cd` into the project you want to change." Then stop. A repo with no commits yet is fine.
2. **`--list`:** find every `docs/features/*/cr.md`, and show one table: slug, name, type, priority, document status (`draft` or `ready`), and implementation status (default `not-started` if the block is missing). Then stop.
3. **`--status <slug>`:** show that CRD's summary, its open TBD items, and its `<implementation>` block: status, Ralph branch, PR link, issue links, completed date. Then stop.
4. **`--resume <slug>`:** read `docs/features/{{slug}}/cr.md`. Bring `PROJECT.md` up to date (item 5 below) and re-run the impact analysis if the code has moved since the CRD was written. Then go through its `<tbd>` items one at a time, or take the user's revisions. Write the changes back in the format of section 5, keeping `<meta><status>` in step with `<tbd>`. Then continue with section 7, Hand off.
5. **Bring `PROJECT.md` up to date**, following "Is it current?" in `context.md`. That builds it, refreshes it, or confirms it's current. With `--context` or `--context rebuild`, report the result and stop.

## 2. Capture the change

**With `--idea <slug>`:**

- **`design.md` exists:** read it. Its "Problem", "Approach Chosen", "Key Decisions" and "Existing code reused" sections supply the summary and motivation, so confirm them with the user in one message instead of re-asking.
- **Only `idea.md` exists:** use its one-line summary and notes as the description.
- **The folder is in the user's personal inbox instead:** that's `~/.local/claude/@intellect-collective/ideas/{{slug}}/` with no `docs/features/{{slug}}/`. Offer to move the folder into `docs/features/{{slug}}/`, the way `/ic:ideate` promotes ideas, and continue from there. If they decline, start new.
- **Nothing exists anywhere:** say so and ask as below.

Use `{{slug}}` as the CRD's slug, so the CRD sits next to its idea. As soon as you start, if `idea.md` exists, set its `status` to `in-crd` and bump `updated` if it has one. In an older file, the status is the `**Status**:` bullet.

**Otherwise:** use the description text the user gave. If there is none, ask: *"What change would you like to make to this project? Describe the feature, modification, or refactor you have in mind."*

**Classify the type:**

| Type | Indicators |
|------|------------|
| `feature-add` | "add", "create", "new", "implement" |
| `feature-modify` | "change", "update", "modify", "enhance", "improve" |
| `feature-remove` | "remove", "delete", "deprecate", "drop" |
| `refactor` | "refactor", "restructure", "reorganize", "rename" |

Only ask the user to confirm the type when the wording is ambiguous (mixed indicators, or none). Otherwise state it in your next message ("Treating this as a **feature-modify**…"), where they can correct it.

**Ask what `PROJECT.md` can't answer:**

- `feature-add`: which existing feature or component it relates to.
- `feature-modify` and `feature-remove`: which feature in `PROJECT.md` it's about.
- `refactor`: the goal of the refactor.

**Capture:**

- a summary (1–2 sentences);
- the motivation (why it's needed);
- the priority (must-have, should-have or could-have).

## 3. Impact analysis

Follow `impact.md` and show the result. Ask: *"Does this impact analysis look right? Should we include or exclude any files?"*

If the scope is **Large** and spans several unrelated features, or the conversation shows the change still needs its "why" or its users worked out, it isn't one change. Say so, and offer either to switch to `/ic:prd` (passing the description, or `--idea {{slug}}`) or to split it into several CRDs. Don't silently write an oversized CRD. A change that is Large only because of a breaking change can stay one CRD, but the breaking change must be covered by a requirement.

## 4. Requirements

Every type needs requirements, because each one becomes a story in `/ic:ralph-prep` or a checklist in an issue. Draft them from everything gathered so far, then have the user confirm or edit them. Don't make the user dictate them.

| Type | Requirements cover |
|---|---|
| `feature-add` | the new behaviour, piece by piece |
| `feature-modify` | the behaviour that changes, and what must stay the same |
| `feature-remove` | what goes (code, routes, schema, config, docs); what must keep working; how each consumer from the impact analysis migrates or is told; data cleanup or migration, if any |
| `refactor` | the end state (structure, names, boundaries); that behaviour doesn't change; that existing tests pass unchanged, unless the refactor moves them |

Give each requirement a priority: must-have, should-have or could-have. Each breaking change from the impact analysis needs a requirement that handles it.

**Acceptance criteria.** Draft at least one criterion, in given/when/then form, for every must-have requirement, and for the others where they're cheap to state. Base them on the requirements and the impact analysis: concrete inputs, observable results, named endpoints or files. Show them with the requirements, and let the user confirm or edit them.

**TBD items.** If the user wants to leave something open (a requirement, a criterion, a decision), record it in `<tbd>` rather than skipping it. The CRD is `draft` while `<tbd>` has items, and `ready` once it's empty.

## 5. Write the CRD

Write `docs/features/{{slug}}/cr.md`:

```xml
<crd>
  <meta>
    <name>{{Change Name}}</name>
    <slug>{{change-slug}}</slug>
    <type>{{feature-add|feature-modify|feature-remove|refactor}}</type>
    <priority>{{must-have|should-have|could-have}}</priority>
    <created>{{YYYY-MM-DD}}</created>
    <status>{{draft|ready}}</status>
  </meta>

  <implementation>
    <status>not-started</status>
    <ralph-branch></ralph-branch>
    <pr-url></pr-url>
    <issues></issues>
    <completed></completed>
  </implementation>

  <context>
    <project-ref>PROJECT.md</project-ref>
    <prd-ref>{{docs/features/{{slug}}/prd.md, if it exists}}</prd-ref>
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
      <file action="delete">{{file path}}</file>
    </affected-files>
    <affected-features>
      <feature id="{{id}}">{{Description of impact}}</feature>
    </affected-features>
    <breaking-changes>{{none, or each change with its consumers}}</breaking-changes>
    <scope>{{Small|Medium|Large}}</scope>
    <confidence>{{High|Medium|Low}}</confidence>
  </impact-analysis>

  <requirements>
    <requirement id="1" priority="must-have">{{Specific requirement}}</requirement>
  </requirements>

  <acceptance-criteria>
    <criterion id="1" requirement="1">
      <given>{{Context}}</given>
      <when>{{Action}}</when>
      <then>{{Expected result}}</then>
    </criterion>
  </acceptance-criteria>

  <tbd>
    <item>{{Anything left open; remove the block when there's nothing}}</item>
  </tbd>
</crd>
```

**The `<implementation>` block** tracks handoff, not the document.

- **What you set:** `not-started` only, plus `<issues>` and the status `filed` if you file issues (step 7).
- **What other tools set:**
  - `/ic:ralph-prep` sets `in-progress` and fills `<ralph-branch>`;
  - `bin/ralph.sh` sets `complete` and fills `<pr-url>` and `<completed>`.

## 6. Review

Summarize the CRD (type, priority, scope, requirements, criteria, open TBD items) and ask: *"Would you like to revise anything?"* Make the revisions, and keep `<meta><status>` in step with `<tbd>`.

## 7. Hand off

1. **Confirm** the file path, and any open TBD items.
2. **If it's `draft`,** say the open items should be settled first. Offer to settle them now, or later with `/ic:crd --resume {{slug}}`.
3. **If it's `ready`, offer the routes that apply**, with AskUserQuestion:
   - **Ralph** (default): `/ic:ralph-prep docs/features/{{slug}}/cr.md` writes `prd.json`. Then run `bin/ralph.sh`, or implement the stories in this session.
   - **File as GitHub issues for `/ic:factory`**: only when the repo has a `.claude/tickets.json` and a GitHub remote.
   - **Stop here.**

**Filing issues.** This creates something on GitHub, so show the drafted issue text and ask before filing anything.

- **How many issues:** one, or one per independent group of requirements when the CRD is Medium or Large and the groups don't depend on each other. Each issue must be implementable on its own.
- **What each issue body holds:**
  - the summary and motivation;
  - its requirements;
  - its acceptance criteria as `- [ ]` items (given/when/then on one line each);
  - an `## Affected files` section listing its paths, which `/ic:triage` uses to spot overlaps;
  - `Depends on #N` lines between issues that need them;
  - a link to `docs/features/{{slug}}/cr.md`.
- **Labels:** carry over any the config's eligibility rules need, such as a ready label or a priority label mapped from the CRD's priority.
- **After filing:** record the issue links in `<implementation><issues>` (one `<issue>` element each) and set `<implementation><status>` to `filed`. Tell the user to run `/ic:triage` or `/ic:factory <numbers>`.

## Tone & style

- **Focused:** CRDs are for specific changes, not full product specs.
- **Context-aware:** refer to `PROJECT.md` throughout, and don't repeat what it already says.
- **Developer-focused:** include file paths, API details and technical specifics.
