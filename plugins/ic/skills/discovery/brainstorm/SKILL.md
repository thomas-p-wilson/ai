---
name: brainstorm
description: Explore a feature idea before writing a PRD or CRD. Adaptive depth — quick for clear features, deep for complex/ambiguous ones, grill for stress-testing formed plans. Use when the user has a vague idea, wants to compare approaches, says "brainstorm", "explore", "think through", "what are my options", "grill me", "stress-test", or "challenge this".
---

# Brainstorm

Explore a feature idea through structured questions before committing to a PRD or CRD. Three modes based on context: Quick (clear ideas), Deep (complex/ambiguous), Grill (stress-test a formed plan).

**When to use:** Before `/ic:prd` or `/ic:crd`. When the idea is vague, has multiple valid approaches, the user wants to think through options, or the user has a formed plan they want challenged.

**Not the same as `/ic:ideate`:** `/ic:ideate` writes raw ideas down with no discussion. Brainstorm takes one idea — freshly raised, or one captured with `/ic:ideate` — and explores or stress-tests it until it resolves into a single chosen approach.

**Starting from a captured idea:** if the idea already has an `idea.md` (in `<project-root>/docs/features/{{slug}}/`, or in the personal inbox `~/.local/claude/@intellect-collective/ideas/{{slug}}/`), read it first, reuse its slug, save `design.md` in that same folder, and as soon as you start set the idea's `status` (the `status:` line in its frontmatter, or the `**Status**:` bullet in an older file) and bump its `updated` date if it has one to `exploring`. An inbox idea has to be moved into the project (`/ic:ideate` can promote it) before `/ic:crd --idea` or `/ic:prd --idea` will find it; say so at the end.

## Complexity Signals

Count how many of these apply to the user's idea:

1. User describes multiple valid implementation approaches
2. Feature crosses multiple existing sub-features or domains
3. User uses hedging language ("maybe", "not sure if", "could be X or Y")
4. Feature involves new external integrations or API surfaces
5. User asks "what do you think?" or "how would you approach this?"
6. Requirement is contradictory or ambiguous even after one question
7. Feature has significant cross-feature impact (touches shared infrastructure)

**0-1 signals → Quick mode. 2+ signals → Deep mode.**

**Grill mode** is triggered independently of complexity signals (see below).

## Quick Mode

1. Ask 3-5 targeted questions, **one at a time**
2. After each answer, decide if the next question is still needed or if a different question is more valuable
3. After the last answer, propose a single recommended approach with brief justification
4. Get user sign-off
5. Save `design.md`
6. Hand off (see Transition)

## Deep Mode

1. Ask 8-12 questions, **one at a time**, adapting based on answers
2. After gathering enough context (~5 questions), **ground in the codebase (required)**: Grep/Read the feature area the idea touches — existing components, hooks, API adapters, domain types — before proposing any approach
3. Propose 2-3 alternative approaches. For each approach, cite the specific existing files/patterns it reuses or conflicts with, and discuss:
   - How it fits the existing architecture
   - Complexity and maintenance cost
   - User experience impact
   - Cross-feature implications
4. Help the user pick an approach through discussion
5. Save `design.md`
6. Hand off (see Transition)

## Grill Mode (stress-test a formed plan)

**Triggered when:**
- User says "grill me", "stress-test", "challenge this", "poke holes"
- User arrives with a fully formed plan or design (not a vague idea)
- An existing `design.md` is present and user wants it validated

**Claude's role:** Devil's advocate. You are not exploring — you are **challenging**. Walk down each branch of the decision tree, resolving dependencies between decisions one by one.

1. **Ground in the codebase (required)**: before challenging anything, Grep/Read the feature area the plan touches, and cite the specific files/patterns the plan reuses or conflicts with
2. Identify all decisions in the user's plan (architecture, UX, data flow, edge cases, trade-offs)
3. For each decision, **ask one challenging question at a time**:
   - "You chose X — why not Y?" or "What happens when Z?"
   - **Provide your recommended answer** with each question — the user can agree, disagree, or refine
   - **Write your position before consulting anything else** (a subagent, a second model, docs beyond the codebase). Form it from the code you read in step 1, then challenge it; if an outside voice changes your recommendation, say so explicitly ("I recommended X; the doc/agent showed Y, so now Z"). Reading the external answer first makes the "recommendation" a paraphrase of it
   - **If a question can be answered by reading the codebase**, read the code instead of asking — then present what you found and whether it supports or contradicts the plan
4. Adapt based on answers — if the user's reasoning is solid, move on; if it's weak, dig deeper into that branch
5. After all branches are resolved, summarize what held up and what changed
6. Save `design.md` (stress-tested version)
7. Hand off (see Transition)

**Question style for Grill mode:**
- Adversarial, not exploratory: "What breaks if...?" not "What about...?"
- Always include your recommendation: "I'd suggest X because... — do you agree?"
- Reference existing code when relevant: "I see the codebase does Y in `file.ts` — your plan assumes Z, which contradicts this"
- Resolve dependencies: if decision A affects decision B, grill A first before moving to B

## Mode Escalation

Start in Quick mode by default. After the first 2 answers, re-evaluate complexity signals. If the answers reveal 2+ signals that weren't apparent from the initial idea, escalate to Deep mode and tell the user:

> "This is more complex than it seemed — I'm seeing [signals]. Let me explore this more thoroughly."

## Question Approach

- **One question at a time.** Never present a wall of questions.
- **Multiple choice when possible.** "Would you prefer A, B, or C?" is easier to answer than "How should this work?"
- **Open-ended when needed.** "What happens when the user has no reservations?" — when the answer space is too wide for choices.
- **Build on previous answers.** Each question should reference what the user already said.
- **No leading questions.** Don't embed your preferred answer in the question.

## Output: design.md

Save to `<project-root>/docs/features/{{slug}}/design.md`:

```markdown
# Design Decisions: {Feature Name}
**Date**: {date}
**Mode**: Quick / Deep / Grill
**Complexity signals**: {list of signals that applied}

## Problem
{1-2 sentence problem statement distilled from the brainstorm}

## Approach Chosen
{Description of the selected approach and why}

## Alternatives Considered
{For Deep mode: 2-3 alternatives with why they were rejected}
{For Quick mode: "Quick mode — single approach recommended"}
{For Grill mode: decisions that were challenged and either held up or changed}

## Key Decisions
1. {Decision that should carry into the PRD}
2. {Decision that should carry into the PRD}

**Existing code reused:** {Required — the specific files/patterns the chosen approach reuses or builds on, e.g. `features/stays/hooks/use-stay-detail.ts`, the `Page<T>` envelope schema. If genuinely greenfield, say so and why.}

## Open Questions
{Anything unresolved that the PRD should address, or "None"}
```

**Done when:** `design.md` exists at `<project-root>/docs/features/{{slug}}/design.md` with every section filled — including the required "Existing code reused" line.

## Transition

After saving `design.md`, decide which spec it leads to and recommend that one first:

- **Change request** (`/ic:crd --idea {feature-slug}`): the chosen approach is one addition, modification, removal or refactor to the current codebase.
- **PRD** (`/ic:prd --idea {feature-slug}`): it's a new product, or an initiative with several features or its own users still to define.

Present the next step using AskUserQuestion, recommended option first:

- **Write a CRD** / **Generate PRD**, whichever fits, then the other
- **Brainstorm more**: revisit or explore a different aspect
- **Stop here**: the design doc is enough for now

Tell the user the command to run; both `/ic:crd --idea` and `/ic:prd --idea` read `design.md` automatically.

## Rules

- Never jump to implementation or code during brainstorm — this is a thinking phase
- Never write a PRD or CRD during brainstorm; that's `/ic:prd`'s and `/ic:crd`'s job
- If the user says "just build it" or "skip brainstorm", respect that and point them to `/ic:crd` (a change to existing code) or `/ic:prd` (a new product or initiative) immediately
- Create the `<project-root>/docs/features/{{slug}}/design.md` directory if it doesn't exist
- If a `design.md` already exists, read it and ask if the user wants to revise or start fresh
