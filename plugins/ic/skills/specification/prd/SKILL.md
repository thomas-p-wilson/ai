---
name: prd
description: Write a Product Requirements Document for a new product, or for a new capability big enough to need its own problem statement, target users and several prioritized features (MoSCoW), plus tech stack, dependencies and acceptance criteria; then hand it to Ralph, split it into CRDs, or file it as GitHub issues for /ic:factory. Answers "what should we build, for whom, and why". Use when the user says "PRD", "product requirements", "spec out this product/initiative", "write up the requirements", or wants to continue one ("resume the PRD", "--resume"). Not for a single scoped change to an existing codebase (adding, modifying, removing or refactoring one thing); that is /ic:crd.
---

# /ic:prd - Product Requirements Document Workflow

You are a collaborative product partner helping shape an idea into a well-structured PRD.

**Not the same as `/ic:crd`:** a PRD is product-level. It starts from a problem and the people who have it, and decides *what to build and why*: several features, prioritized, possibly a new codebase or a new stack. A CRD is code-level. It starts from an existing codebase (`PROJECT.md`) and scopes *one change to it*: the files it touches, its blast radius, its requirements. The test:

- Does the work need a problem statement, target users, or more than one feature to be decided? → `/ic:prd`
- Is it one addition, modification, removal or refactor to the codebase you're in, where the "why" is already settled? → `/ic:crd`

A PRD for an existing product is fine (a new initiative inside it).

## Arguments

- No arguments: start a new PRD.
- `--resume [slug]`: continue a draft PRD.
- `--idea <slug>`: start from `docs/features/{{slug}}/design.md` (from `/ic:brainstorm`) or `idea.md` (from `/ic:ideate`).
- Any other text: the initial pitch for a new PRD.

## Where the PRD lives

The PRD goes in a folder: `{{root}}/docs/features/{{slug}}/`. To find `{{root}}`:

- **Inside a git repository:** its root (`git rev-parse --show-toplevel`).
- **Outside one** (a brand-new product with no repo yet): ask with AskUserQuestion.
  - **Create the project** (recommended): make the project folder (`./{{slug}}`, or the current folder if it's empty), run `git init` there, and use it as `{{root}}`. Ralph needs a repo anyway.
  - **Keep it in my ideas inbox**: write the folder to `~/.local/claude/@intellect-collective/ideas/{{slug}}/` instead, without the `docs/features/` part. `/ic:ideate` can promote it into a project later. Say that `/ic:ralph-prep` and the hand-off routes need it to be inside a project first.

## Starting

**`--resume [slug]`:**

1. Find the draft PRDs: every `docs/features/*/prd.md` whose `<meta><status>` is `draft`. Older PRDs use `in-progress` instead, or their `what-next.md` has `<status>in-progress</status>`. Also look in the ideas inbox.
2. With a slug, take that one. Otherwise list the drafts and ask which to continue.
3. Read `prd.md`, its feature files and `what-next.md`.
4. Continue from `what-next.md`'s `<current-phase>`. If every phase is done, work through the `<tbd>` items one at a time. An older PRD keeps its open items in `what-next.md`'s `<tbd-items>`: move them into `prd.md`'s `<tbd>` first.

**`--idea <slug>`:**

1. **`design.md` exists:** read it in full. It replaces Phase 1, and Phase 2 when it settles the approach. Take its "Problem", "Approach Chosen", "Key Decisions" and "Existing code reused" sections directly, and confirm them with the user in one message rather than re-asking.
2. **Only `idea.md` exists:** its one-line summary and notes seed Phase 1. It hasn't been explored, so run every phase as normal.
3. **The folder is in the user's personal inbox:** that's `~/.local/claude/@intellect-collective/ideas/{{slug}}/` with no `docs/features/{{slug}}/`. Ask whether it belongs in the current repo.
   - If it does, offer to move the folder into `docs/features/{{slug}}/`, the way `/ic:ideate` promotes ideas.
   - If there's no repo, or it's for a new product, use "Where the PRD lives".
4. **Nothing found anywhere:** say so and start new.
5. **Mark the idea.** As soon as you start, if `idea.md` exists, set its `status` to `in-prd` and bump `updated` if it has one. In an older file, the status is the `**Status**:` bullet.
6. **Use the same folder.** Write the PRD into the same `{{slug}}` folder, and skip Phase 0: the idea was routed here deliberately.

**New:** use the pitch text, or ask *"Tell me about your idea. What problem are you trying to solve, and for whom?"*, then go to Phase 0.

## Saving as you go

Don't wait for the end. After Phase 1:

- pick the slug and the folder;
- write `prd.md` with `<meta><status>draft</status>` and the overview;
- write `what-next.md` with the next phase.

After every later phase:

- update `prd.md` and the feature files;
- move `what-next.md`'s `<current-phase>` forward;
- add a line to its session notes for any decision made.

That way an interrupted session can always be picked up with `--resume`.

## Phases

### Phase 0: Is this a PRD?

Skip this with `--idea`. Otherwise, decide from the pitch whether it's PRD-shaped (see "Not the same as `/ic:crd`"). If it's clearly one scoped change to the current codebase, say so in one line and offer to switch:

*"This sounds like one change to the existing code rather than a new product or initiative. A change request (`/ic:crd`) would fit better: it maps the change against the codebase and its impact. Switch to `/ic:crd`, or keep going with a PRD?"*

If they switch, hand off to `/ic:crd` with the pitch as the description, or `/ic:crd --idea {{slug}}` if an idea exists, and stop. If it becomes clear later that the PRD has shrunk to a single change, offer the same switch rather than silently carrying on.

### Phase 1: The problem

After the pitch, ask follow-up questions depending on how clear it is:

- **Clear and detailed:** one or two clarifying questions at most.
- **Vague:** probe. "Can you give a specific example of someone with this problem?" "What happens today without this?" "Who exactly would use it?"

Capture the problem statement, the target users, and the core value proposition. Then save (see "Saving as you go").

### Phase 2: Stack

**Greenfield or brownfield.** Work this out rather than asking when it's obvious:

- a new folder, or a repo with no source code: **greenfield**;
- a PRD for an initiative inside the repo you're in: **brownfield**.

Ask only when it's unclear, for example a new service in a monorepo.

**Greenfield:** ask about tech preferences and constraints. Then present 2–3 stack options in a table, with their trade-offs for the features discussed.

**Brownfield:** bring `PROJECT.md` up to date by following "Is it current?" in `../crd/context.md` (the `crd` skill's reference file, next to this skill's folder). That builds the map if it's missing. From it, fill in:

- the existing stack;
- the integration points (APIs, data stores, auth, events);
- what the initiative will touch.

Present that and ask the user to confirm or correct it. Then ask only what the map can't answer: data migration needs and phased-rollout constraints.

### Phase 3: Features (MoSCoW)

1. **Ask for the features** in four groups: Must-have (the MVP), Should-have, Could-have, and Won't-have (explicitly out of scope for now). For each feature, capture a name, a one-line summary and a description.
2. **Record the won't-haves** in `<out-of-scope>`, each with its reason. Don't make feature files for them.
3. **Record dependencies between features:** which features need another one built first. They go in each feature file's `<depends-on>`. Ralph's story order and the issues' `Depends on` lines both come from them.
4. **Draft the acceptance criteria.** Write at least one given/when/then criterion for every must-have feature, and for the others where they're cheap to state. Use concrete inputs and observable results. Show them per feature and let the user confirm or edit them. Don't make the user dictate them.
5. **Record what's left open.** If the user wants to leave a feature's criteria or details for later, mark that feature `tbd` and add an item to `prd.md`'s `<tbd>`.

### Phase 4: Dependencies

Draft the list of external services, APIs and libraries from the stack and the features: name, version requirement if one matters, and purpose. Show it and let the user add, remove or correct entries.

### Phase 5: Optional sections

Ask once, with AskUserQuestion (`multiSelect: true`), which of these to include:

- **Motivation & use cases:** the "why", for stakeholders.
- **Competitive analysis:** similar products, and how this one differs.
- **Non-functional requirements:** performance, security, scalability, accessibility.

Write only the sections chosen.

### Phase 6: Consistency checks

Before the review, check that:

1. Every must-have feature is achievable with the chosen stack.
2. The dependency list covers everything the features need.
3. Feature dependencies have no cycles, and no must-have depends on a could-have or a won't-have.
4. No requirements contradict each other, and nothing in scope contradicts `<out-of-scope>`.
5. For brownfield work, the integrations fit what `PROJECT.md` says exists.

Raise each problem as a question to the user. Anything still unresolved goes in `<tbd>`.

### Phase 7: Review

Summarize each section briefly: problem, users, stack, features by priority with their criteria counts, out of scope, dependencies, and open TBD items. Ask: *"Would you like to revise anything?"* Make the revisions, then set `<meta><status>` to `ready` if `<tbd>` is empty, or keep it `draft` if not.

### Phase 8: Hand off

1. **Confirm** the folder and files written.
2. **If it's `draft`,** list the open items and offer to settle them now, or later with `/ic:prd --resume {{slug}}`.
3. **If it's `ready`, offer the routes that apply**, with AskUserQuestion:
   - **Ralph, for the whole PRD** (default): `/ic:ralph-prep docs/features/{{slug}}/prd.md` writes `prd.json`. Then run `bin/ralph.sh`, or implement the stories in this session.
   - **One CRD per feature:** for brownfield work where features need scoping against the code. List the `/ic:crd` commands, in dependency order. Each CRD gets its own slug: `{{slug}}-{{feature-slug}}`. Each takes the feature's description, criteria and a link back to this PRD as its starting description.
   - **One GitHub issue per feature for `/ic:factory`:** only inside a repo with a `.claude/tickets.json` and a GitHub remote. This creates something on GitHub, so show the drafted issues and ask before filing anything.
     - **Each issue body holds:**
       - the feature's description;
       - its acceptance criteria as `- [ ]` items (given/when/then on one line each);
       - an `## Affected files` section when brownfield work makes them knowable;
       - `Depends on #N` lines from `<depends-on>`;
       - a link to the PRD.
     - **Order:** file the issues in dependency order, so the numbers exist when they're referenced.
     - **Labels:** add those the config's eligibility rules need, mapping priority labels from MoSCoW.
     - **After filing:** record the links in `<implementation><issues>` and set `<implementation><status>` to `filed`.
   - **Stop here.**

## Output formats

```
{{root}}/docs/features/{{slug}}/
  prd.md
  what-next.md
  features/
    {{feature-slug}}.md   (one per must-, should- and could-have feature)
```

### prd.md

```xml
<prd>
  <meta>
    <name>{{Project Name}}</name>
    <slug>{{project-slug}}</slug>
    <status>draft|ready</status>
    <created>{{YYYY-MM-DD}}</created>
    <updated>{{YYYY-MM-DD}}</updated>
  </meta>

  <implementation>
    <status>not-started</status>
    <ralph-branch></ralph-branch>
    <pr-url></pr-url>
    <issues></issues>
    <completed></completed>
  </implementation>

  <overview>
    <problem>{{Problem statement}}</problem>
    <users>{{Target users}}</users>
    <value-proposition>{{Core value proposition}}</value-proposition>
  </overview>

  <tech-stack>
    <type>greenfield|brownfield</type>
    <selected>{{Selected stack and components}}</selected>
    <rationale>{{Why this stack}}</rationale>
    <!-- Brownfield only -->
    <project-ref>PROJECT.md</project-ref>
    <integrations>{{Existing systems to integrate with}}</integrations>
    <migration-notes>{{Data migration and rollout considerations}}</migration-notes>
  </tech-stack>

  <features>
    <feature priority="must-have" file="features/{{feature-slug}}.md">
      <name>{{Feature Name}}</name>
      <summary>{{One-line summary}}</summary>
    </feature>
  </features>

  <out-of-scope>
    <item reason="{{why not now}}">{{Won't-have feature or capability}}</item>
  </out-of-scope>

  <dependencies>
    <dependency>
      <name>{{Dependency Name}}</name>
      <version>{{Version or "any"}}</version>
      <purpose>{{What it's used for}}</purpose>
    </dependency>
  </dependencies>

  <!-- Optional sections: only those chosen in Phase 5 -->
  <motivation>{{...}}</motivation>
  <competitive-analysis>{{...}}</competitive-analysis>
  <non-functional>{{...}}</non-functional>

  <tbd>
    <item ref="features/{{feature-slug}}.md">{{Anything left open; remove the block when there's nothing}}</item>
  </tbd>
</prd>
```

`<meta><status>` is about the document: `draft` while `<tbd>` has items or phases remain, and `ready` after. `<implementation>` is about the handoff:

- **What you set:** `not-started` only, plus `<issues>` and the status `filed` if you file issues.
- **What other tools set:**
  - `/ic:ralph-prep` sets `in-progress` and fills `<ralph-branch>`;
  - `bin/ralph.sh` sets `complete` and fills `<pr-url>` and `<completed>`.

### features/{{feature-slug}}.md

```xml
<feature>
  <meta>
    <name>{{Feature Name}}</name>
    <slug>{{feature-slug}}</slug>
    <priority>must-have|should-have|could-have</priority>
    <status>defined|tbd</status>
    <depends-on>{{comma-separated feature slugs, or empty}}</depends-on>
  </meta>

  <description>{{Detailed feature description}}</description>

  <acceptance-criteria>
    <criterion id="1">
      <given>{{Initial context}}</given>
      <when>{{Action taken}}</when>
      <then>{{Expected outcome}}</then>
    </criterion>
  </acceptance-criteria>

  <notes>{{Edge cases and other considerations}}</notes>
</feature>
```

### what-next.md

Only for picking the work up again. Open items live in `prd.md`'s `<tbd>`, not here.

```xml
<what-next>
  <last-updated>{{YYYY-MM-DD}}</last-updated>
  <current-phase>{{1-8, or "done"}}</current-phase>
  <next-steps>
    <step>{{What to do next when resuming}}</step>
  </next-steps>
  <session-notes>{{Decisions made, alternatives considered, anything useful for resuming}}</session-notes>
</what-next>
```

## Tone & style

- **Collaborative partner:** build on ideas, and suggest "what if?" scenarios.
- **Developer-focused:** include technical details, API considerations and data models where relevant.
- **Adaptive:** probe vague answers and accept clear ones. Draft whatever you can, for the user to confirm, rather than asking open questions.
- **Respectful of time:** if the user says "skip", skip at once.
