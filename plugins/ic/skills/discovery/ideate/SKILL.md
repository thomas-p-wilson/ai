---
name: ideate
description: Capture a big, ambitious idea into a running backlog with no interrogation — for open-ended "someday" dreams, not scoped feature requests. Use when the user is thinking out loud about a big idea, wants to jot something down for later, says "add this to my list", "future idea", "someday I want to", "big idea", "note this down", or rattles off several aspirational ideas in one go.
---

# Ideate

Capture ambitious ideas fast, with minimal friction. This is purely divergent — the goal is a growing list, not a decision. No interrogation, no modes, no forced structure beyond enough to find the idea again later.

**Not the same as `/ic:brainstorm`:** ideate captures raw ideas into a list, nothing more. `/ic:brainstorm` explores ONE idea in depth — pulled off this list, or raised standalone — and ends in a single decided approach (`design.md`). ideate never explores, narrows, evaluates, or challenges. It only writes things down.

## When to use

- User is thinking out loud about a big/ambitious idea ("someday I want...", "big idea:", "wouldn't it be cool if...")
- User wants to log one or several ideas in one sitting without discussing any of them yet
- User asks to see, revisit, or promote items from the idea list

## Capture flow

1. Ask at most **three** clarifying questions, and only if the idea is too vague to find again later (e.g. just "improve onboarding" → "what's the one-line version of what changes?"). Otherwise skip straight to recording.
2. Never ask about scope, feasibility, priority, or approach — that's `/ic:brainstorm`/`/ic:prd`/`/ic:crd`'s job, not ideate's.
3. Add each idea to `<project-root>/docs/features/{{slug}}/idea.md` as a new entry:

```markdown
## {Idea Name}
- **Slug**: {idea-slug}
- **Captured**: {date}
- **One-liner**: {1 sentence}
- **Status**: raw
- **Notes**: {anything else the user said, kept close to their own words}
```

4. Confirm capture in one line: *"Added to the idea list: {Idea Name}."* Don't summarize or restate the whole list unless asked.
5. If the user rattles off several ideas in one message, capture all of them as separate entries.

## Listing / revisiting

- If the user asks to see the list, read `<project-root>/docs/features/*/idea.md` and present a compact table: Name | Status | Captured.
- Statuses: `raw` (just captured) → `exploring` (sent to `/ic:brainstorm`) → `in-prd` (sent to `/ic:prd`) or `in-crd` (sent to `/ic:crd`) → `shipped` / `shelved`.
- When an idea moves to `/ic:brainstorm`, `/ic:prd` or `/ic:crd`, update its status in place — don't duplicate the entry.

## Handoff

When the user wants to act on an idea (not just log it), ask which they want via AskUserQuestion:

- **Explore it first** — hand off to `/ic:brainstorm` (mark status `exploring`)
- **Go straight to a CRD** — it's one change to the current codebase: hand off to `/ic:crd --idea {slug}` (mark status `in-crd`)
- **Go straight to a PRD** — it's a new product or multi-feature initiative: hand off to `/ic:prd --idea {slug}` (mark status `in-prd`)
- **Just keep it on the list** — no handoff, stays `raw`

## Rules

- Never write `design.md`, a PRD or a CRD from here — that's `/ic:brainstorm`/`/ic:prd`/`/ic:crd`'s job
- Never evaluate, rank, or critique an idea during capture
- Create `<project-root>/docs/features/{{slug}}` if it doesn't exist
