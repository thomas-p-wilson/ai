# ai

Claude Code skills. Each subdirectory under `.claude/skills/` is one skill (a `SKILL.md` plus any supporting files); Claude Code reads a skill's frontmatter `description` to decide when to trigger it.

## Install

```
curl -fsSL https://raw.githubusercontent.com/thomas-p-wilson/ai/master/install.sh | bash
```

Symlinks every skill in `.claude/skills/` into `~/.claude/skills/` (so they trigger from any project) and installs a `ralph` command on `PATH`. Safe to re-run. Run locally as `./install.sh` from a checkout to skip the clone.

## Skills

### Feature pipeline — new features/products

Run in order; each stage hands off to the next.

1. **ideate** — Zero-friction capture of a raw idea into `<project-root>/docs/features/{{slug}}/idea.md`. No exploration, no scoping, just get it written down.
2. **brainstorm** — Explores one idea (from `ideate`, or raised fresh) until it resolves into a chosen approach. Adaptive depth: Quick (clear ideas), Deep (ambiguous/complex), Grill (stress-test an already-formed plan). Writes `design.md`.
3. **prd** — Turns an idea or `design.md` into a full Product Requirements Document: problem/users, tech stack, MoSCoW features, dependencies, acceptance criteria. Writes `<project-root>/docs/features/{{slug}}/prd.md`.

### Change pipeline — modifications to an existing codebase

`crd` drives the flow; the other three are invoked automatically as sub-steps and can also be run standalone.

4. **crd** — Scopes a specific addition, modification, removal, or refactor to an existing project (not a new product — see `prd`). Writes `<project-root>/docs/features/{{slug}}/cr.md`.
5. **cr-investigate** — First-run only: maps the codebase (stack, architecture, features, APIs, schemas) into `PROJECT.md`. Called by `crd` when no `PROJECT.md` exists.
6. **cr-context-update** — Refreshes a stale `PROJECT.md` by diffing since its last recorded commit, instead of re-investigating from scratch. Called by `crd` when `PROJECT.md` is behind `HEAD`.
7. **cr-impact-analysis** — Given a change type and description, estimates blast radius: files touched, affected features, breaking changes, scope, confidence. Called by `crd` after the change is captured.

### Implementation

A finished `prd.md` or `cr.md` can be handed to Ralph, a simple autonomous-agent loop, to actually build it.

8. **ralph-prep** — Converts a `prd.md`/`cr.md` into `prd.json` (Ralph's task list): small, dependency-ordered, independently-verifiable user stories. Also stamps the source doc's `<implementation>` block `in-progress` and points `prd.json`'s `sourceDoc` back at it, so progress can be tracked.
9. **bin/ralph.sh** — Not a skill; a shell script that runs Ralph in a loop (`bin/RALPH.md` is its prompt). Each iteration is a fresh agent instance that picks the next `passes: false` story, implements it, and commits it (code, `prd.json` and `progress.txt` as one commit). The script enforces that: after every iteration it requires a `feat: <story id> - ...` commit, signed if `commit.gpgsign` is on, and a clean tree, and it exits otherwise; with signing on it also test-signs once at startup. On completion it closes the loop: flips the source doc's `<implementation>` to `complete`, marks a sibling `idea.md` `shipped`, and (unless `RALPH_SKIP_PR=1`) pushes the branch and opens a PR.

### Standalone

- **daily-brief** — Jarvis-style morning brief: pulls GitHub/Jira/PagerDuty/Dynatrace, prioritizes and cross-correlates ("this alert lines up with last night's PR"), reframes by role (developer/lead/QA/manager/PM). Strictly read-only. Needs a one-time per-project config at `~/.local/claude/skills/daily-brief/{project}/config.json` (see `.claude/skills/daily-brief/config.example.json` for the format) plus a repo registry shared across all projects at `~/.local/claude/skills/daily-brief/repos.json` (see `.claude/skills/daily-brief/repos.example.json` — per-repo PagerDuty/Dynatrace/Jira IDs, referenced by name from each project's `repos` list).
- **board** — Read-only snapshot of every `docs/features/*` artifact in flight (ideas, designs, PRDs, CRDs) plus live Ralph progress, in one table — the cross-pipeline view that `ideate`'s list, `prd --resume`, and `crd --list` don't give you, since each only covers its own artifact type.

## Usage ordering

```
New feature/product:
  ideate → brainstorm → prd ──────────────────┐
                                               │
Change to existing code:                      │
  crd ─┬─ (no PROJECT.md)      → cr-investigate      ─┐
       ├─ (stale PROJECT.md)   → cr-context-update   ─┼→ cr-impact-analysis → CRD written ─┐
       └─ (current PROJECT.md) ────────────────────────┘                                   │
                                               │                                             │
                                               └───────────────────┬─────────────────────────┘
                                                                    ▼
                                                  ralph-prep → prd.json → bin/ralph.sh → PR

Anytime:
  daily-brief (independent of the above)
  board (read-only status across everything above)
```
