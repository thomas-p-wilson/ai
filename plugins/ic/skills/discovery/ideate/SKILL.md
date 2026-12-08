---
name: ideate
description: Write down an idea you're not ready to work on yet, big or small, with no questions about scope, one idea per file, either in the current project or in a personal inbox for ideas that belong nowhere yet. Also lists, promotes and shelves captured ideas. Use when the user thinks out loud about an idea, says "note this down", "add this to my list", "idea:", "future idea", "someday I want to", "we should eventually…", rattles off several ideas at once, or asks to see, move or shelve their ideas.
---

# Ideate

Capture ideas fast, with minimal friction. This is purely divergent: the goal is to get the idea written down where it can be found again, not to decide anything. No interrogation, no modes.

**Not the same as `/ic:brainstorm`:** ideate only writes ideas down. `/ic:brainstorm` explores **one** idea in depth, whether captured here first or raised fresh, and ends in a single chosen approach (`design.md`). ideate never explores, narrows, evaluates or challenges.

## Where ideas live

One idea per folder, always as `{slug}/idea.md`, in one of two places:

| Home | Path | Use for |
|---|---|---|
| **Project** | `<repo root>/docs/features/{slug}/idea.md` | Ideas about the repo you're in. `/ic:prd --idea`, `/ic:crd --idea`, `/ic:board` and Ralph all find them here. |
| **Inbox** | `~/.local/claude/@intellect-collective/ideas/{slug}/idea.md` | Ideas that don't belong to the current repo: a new product, another project, something with no home yet. |

Pick the home without asking when it's clear:

- **Not inside a git repo** (`git rev-parse --show-toplevel` fails): inbox.
- **About this repo's product, code or users**: project.
- **Clearly about something else**, such as a new product or another named project: inbox.

When it isn't clear, ask one question: "Is this for {repo name}, or should it go in your personal inbox?" For several ideas at once, decide each separately but ask at most once, listing the unclear ones together.

## The idea file

```markdown
---
title: Offline mode for the field app
status: raw
captured: 2026-12-08
updated: 2026-12-08
---

{One sentence: what the idea is.}

## Notes

{Everything else the user said, kept close to their own words.}
```

- **`status`** is one of:
  - `raw`: just captured;
  - `exploring`: being brainstormed;
  - `in-prd` or `in-crd`: being specified;
  - `shipped`;
  - `shelved`.
- **`updated`** changes whenever the file does.
- **Older files** use bullets instead (`- **Status**: raw`, `- **One-liner**: …`). Read them the same way. When you edit one, rewrite it in this format, keeping every note.

**Who sets the status.** Each skill sets the status when it starts on an idea, so it's right however the user got there:

| Skill | Sets |
|---|---|
| `/ic:brainstorm` | `exploring` |
| `/ic:prd --idea` | `in-prd` |
| `/ic:crd --idea` | `in-crd` |
| Ralph, when the work is done | `shipped` |

ideate itself only writes `raw` and `shelved`, and `raw` again when un-shelving.

## Capture

1. **Make it findable.** Ask a clarifying question only if the idea is too vague to recognise later (e.g. just "improve onboarding" → "what's the one-line version of what changes?"). Ask no more than three, and usually none.
2. **Stay out of the details.** Never ask about scope, feasibility, priority or approach. That's `/ic:brainstorm`'s, `/ic:prd`'s and `/ic:crd`'s job.
3. **Pick the home** (see above).
4. **Check for duplicates** in both homes. Compare the new slug, and roughly the title and one-liner, with existing ideas.
   - If it's clearly the same idea, add the new material under its `## Notes` as a dated line (`- 2026-12-08: …`), bump `updated`, and say *"Added to an existing idea: {title}."*
   - If it's only related, capture it separately and mention the related one in its notes.
5. **Pick a slug.** It's kebab-case, at most five words, taken from the title.
   - If `{slug}/` already exists in the chosen home and holds anything other than this idea's `idea.md` (a `design.md`, `prd.md` or `cr.md` from other work), choose a different slug. Never write an idea into another item's folder.
6. **Write `{slug}/idea.md`** with `status: raw`. Create the folders as needed.
7. **Confirm in one line**: *"Captured: {title} ({project | inbox})."* Don't restate the idea or list the others unless asked.

If the user rattles off several ideas in one message, capture each one separately, then confirm them all in one short list.

## Listing

"Show my ideas" (or similar):

- Read `idea.md` in both homes: `<repo root>/docs/features/*/idea.md` (when in a repo) and `~/.local/claude/@intellect-collective/ideas/*/idea.md`.
- Show one compact table, newest `updated` first: **Title | Slug | Where | Status | Captured**. "Where" is `project` or `inbox`.
- Hide `shipped` and `shelved` ideas unless the user asks for all of them or for those statuses. Say how many were hidden.
- If the user names a status or a word ("my inbox ideas", "ideas about billing"), filter by it.

## Moving, shelving, acting

- **Promote**: move an inbox idea into the current repo. Move the whole folder from the inbox to `<repo root>/docs/features/{slug}/`, using the same slug collision rule as capture (rename if taken), and bump `updated`. Do this when the user asks, or before handing an inbox idea to `/ic:prd` or `/ic:crd`, which only look in the project. Ask first if the current repo might not be the right one.
- **Shelve / un-shelve**: set `status` to `shelved`, or back to `raw`, and bump `updated`. Never delete an idea unless the user explicitly asks.
- **Act on it**: ask which next step the user wants with AskUserQuestion:
  - **Explore it first**: `/ic:brainstorm` on this idea.
  - **Go straight to a CRD**: it's one change to this codebase. Run `/ic:crd --idea {slug}`.
  - **Go straight to a PRD**: it's a new product or a multi-feature initiative. Run `/ic:prd --idea {slug}`.
  - **Leave it for now**: change nothing.

  The receiving skill sets the status, so don't set it here.

## Rules

- Never write `design.md`, a PRD or a CRD from here. Those belong to `/ic:brainstorm`, `/ic:prd` and `/ic:crd`.
- Never evaluate, rank or critique an idea while capturing it.
- Never put two ideas in one `idea.md`.
