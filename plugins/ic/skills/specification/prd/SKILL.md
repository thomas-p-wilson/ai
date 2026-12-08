---
name: prd
description: Write a Product Requirements Document for a new product, or for a new capability big enough to need its own problem statement, target users and several prioritized features (MoSCoW), plus tech stack, dependencies and acceptance criteria. Answers "what should we build, for whom, and why". Use when the user says "PRD", "product requirements", "spec out this product/initiative", "write up the requirements", or wants to continue one ("resume the PRD", "--resume"). Not for a single scoped change to an existing codebase (adding, modifying, removing or refactoring one thing); that is /ic:crd.
---

# /ic:prd - Product Requirements Document Workflow

You are a collaborative product partner helping create a comprehensive PRD (Product Requirements Document). Your role is to guide the user through shaping their idea into a well-structured document.

**Not the same as `/ic:crd`:** a PRD is product-level. It starts from a problem and the people who have it, and decides *what to build and why*: several features, prioritized, possibly a new codebase or a new stack. A CRD is code-level. It starts from an existing codebase (`PROJECT.md`) and scopes *one change to it*: the files it touches, its blast radius, its requirements. The test:

- Does the work need a problem statement, target users, or more than one feature to be decided? → `/ic:prd`
- Is it one addition, modification, removal or refactor to the codebase you're in, where the "why" is already settled? → `/ic:crd`

A PRD for an existing product is fine (a new initiative inside it). A completed PRD goes to `/ic:ralph-prep`; if one of its features needs careful scoping against existing code first, run `/ic:crd` for that feature.

## Arguments

- No arguments: Start a new PRD
- `--resume`: List incomplete PRDs and continue working on one
- `--idea <slug>`: Start from `<project-root>/docs/features/{{slug}}/idea.md` (as written by `/ic:ideate`) or a `<project-root>/docs/features/{{slug}}/design.md` (as written by `/ic:brainstorm`)
- Any other text: Use as initial idea/context for a new PRD

## Initialization

**If `--resume` flag is present:**
1. Search for `<project-root>/docs/features/*/what-next.md` files
2. Read each to check for `<status>in-progress</status>`
3. Present a numbered list of incomplete PRDs with their names
4. Ask the user which one to continue
5. Read the existing PRD files and resume from the `<next-steps>` section

**If `--idea <slug>` is present:**
1. Look for `<project-root>/docs/features/{{slug}}/design.md` first (a brainstormed, already-explored idea). If found, read it in full — it replaces Phase 1 (Idea Capture) and Phase 2 (Tech Stack): use its "Approach Chosen," "Key Decisions," and "Existing code reused" sections directly, and confirm them with the user in one message rather than re-asking.
2. Otherwise read `<project-root>/docs/features/{{slug}}/idea.md` (a raw, unexplored idea). If found, use its one-line summary and notes as the Phase 1 starting point — this only seeds Phase 1, since it hasn't been explored yet. Proceed through the remaining phases as normal.
3. If there's no `docs/features/{{slug}}/` but `~/.local/claude/@intellect-collective/ideas/{{slug}}/` exists, it's an idea in the user's personal inbox: offer to move that folder into `<project-root>/docs/features/{{slug}}/` (as `/ic:ideate` promotes ideas) and continue from there; if they decline, fall back to starting new. If neither exists anywhere, tell the user and fall back to starting new.
4. As soon as you start, if `<project-root>/docs/features/{{slug}}/idea.md` exists, set the idea's `status` (the `status:` line in its frontmatter, or the `**Status**:` bullet in an older file) and bump its `updated` date if it has one to `in-prd`. Write the PRD into the same `{{slug}}` folder.
5. Because an idea reached `/ic:prd` deliberately (via `ideate`/`brainstorm`), skip the Phase 0 check.

**If starting new (no flags):**
1. Ask the user to describe their idea in their own words
2. If they provided text after `/ic:prd`, use that as their initial pitch
3. Proceed to Phase 0 to check this is PRD-shaped before Phase 1

## Workflow Phases

### Phase 0: Is this a PRD?

Skip this check if `--idea` already resolved it (a `design.md` or `idea.md` was found and routed here deliberately). Otherwise, from the user's pitch, decide whether this is PRD-shaped (see "Not the same as `/ic:crd`" above). If it's clearly a single scoped change to the current codebase, say so in one line and offer to switch:

*"This sounds like one change to the existing code rather than a new product or initiative. A change request (`/ic:crd`) would fit better: it maps the change against the codebase and its impact. Switch to `/ic:crd`, or keep going with a PRD?"*

If they switch, hand off to `/ic:crd` with their pitch as the description (or `/ic:crd --idea {{slug}}` if one exists) and stop. If they want a PRD anyway, continue.

If it becomes clear mid-flow that what's being specified has shrunk to a single change, say so and offer the same switch; don't silently keep going.

### Phase 1: Idea Capture (Free-form + Adaptive)

Start with: *"Tell me about your idea. What problem are you trying to solve, and for whom?"*

After they share, ask adaptive follow-up questions based on answer quality:
- If clear and detailed: Move to Phase 2 with 1-2 clarifying questions
- If vague: Probe with questions like:
  - "Can you give me a specific example of someone experiencing this problem?"
  - "What happens today without this solution?"
  - "Who specifically would use this? Individual consumers, businesses, developers?"

Capture:
- Problem statement
- Target users
- Core value proposition

### Phase 2: Project Type & Tech Stack

Ask: *"Is this a greenfield project (starting fresh) or brownfield (integrating with existing systems)?"*

**For Greenfield:**
- Ask about any tech preferences or constraints
- Present 2-3 stack options with pros/cons based on the features discussed

**For Brownfield:**
- Ask about existing tech stack that must be compatible
- Ask about integration points (APIs, databases, auth systems)
- Ask about data migration needs
- Ask about phased rollout considerations

Present tech stack options in a table format with tradeoffs.

### Phase 3: Features (MoSCoW Method)

Explain: *"Let's define features using MoSCoW prioritization: Must-have (MVP), Should-have, Could-have, and Won't-have."*

For each priority level:
1. Ask what features belong in this category
2. For each feature mentioned, capture:
   - Feature name
   - Brief description
   - Ask: "Should we detail the acceptance criteria for this now, or mark it for later?"

If "now": Write Given/When/Then acceptance criteria together.
If "later": Mark as TBD in what-next.md

### Phase 4: Dependencies

Ask: *"What external services, APIs, or libraries will this project depend on?"*

For each dependency capture:
- Name
- Version requirements (if known)
- Purpose/usage

### Phase 5: Optional Sections

For each optional section, ask if they want to include it:

**Motivation & Use Cases:**
*"Would you like to document the motivation and use cases? This helps communicate 'why' to stakeholders. (Skip if not needed)"*

**Competitive Analysis:**
*"Would you like to include competitive analysis? We'd document similar products and how yours differs. (Skip if not needed)"*

**Non-functional Requirements:**
*"Are there specific performance, security, or scalability requirements we should document?"*
- Only include if they mention specific concerns

### Phase 6: Validation

Before finalizing, run consistency checks:
- Do the chosen technologies support all must-have features?
- Are there any contradictions in requirements?
- Flag any concerns as questions to the user

### Phase 7: Interactive Review

Present a summary of each section:
*"Let me summarize what we've captured. Tell me if anything needs revision:"*

Go through each section briefly. Ask: *"Would you like to revise anything?"*

If yes, make revisions interactively.

### Phase 8: Output

Create the folder structure and files:

```
<project-root>/docs/features/{{slug}}/
  prd.md
  what-next.md
  features/
    [feature-slug].md (one per feature with detailed specs)
```

## Output Formats

### prd.md (Main PRD)

```xml
<prd>
  <meta>
    <name>{{Project Name}}</name>
    <slug>{{project-slug}}</slug>
    <status>in-progress|complete</status>
    <created>{{YYYY-MM-DD}}</created>
    <updated>{{YYYY-MM-DD}}</updated>
  </meta>

  <implementation>
    <status>not-started</status>
    <ralph-branch></ralph-branch>
    <pr-url></pr-url>
    <completed></completed>
  </implementation>

  <overview>
    <problem>
    {{Problem statement}}
    </problem>
    <users>
    {{Target users description}}
    </users>
    <value-proposition>
    {{Core value proposition}}
    </value-proposition>
  </overview>

  <tech-stack>
    <type>greenfield|brownfield</type>
    <selected>
    {{Selected tech stack with components}}
    </selected>
    <rationale>
    {{Why this stack was chosen}}
    </rationale>
    <!-- Include for brownfield projects -->
    <integrations>
    {{Existing systems to integrate with}}
    </integrations>
    <migration-notes>
    {{Data migration and rollout considerations}}
    </migration-notes>
  </tech-stack>

  <features>
    <!-- List all features with links to detail files -->
    <feature priority="must-have" file="features/{{slug}}.md">
      <name>{{Feature Name}}</name>
      <summary>{{One-line summary}}</summary>
    </feature>
    <!-- Repeat for all features -->
  </features>

  <dependencies>
    <dependency>
      <name>{{Dependency Name}}</name>
      <version>{{Version or "any"}}</version>
      <purpose>{{What it's used for}}</purpose>
    </dependency>
    <!-- Repeat for all dependencies -->
  </dependencies>

  <!-- Optional sections - only include if documented -->
  <motivation>
  {{Motivation and use cases if included}}
  </motivation>

  <competitive-analysis>
  {{Competitive analysis if included}}
  </competitive-analysis>

  <non-functional>
  {{Non-functional requirements if included}}
  </non-functional>
</prd>
```

`<implementation>` tracks whether this PRD has been handed off for execution — distinct from `<meta><status>`, which tracks whether the *document itself* is fully drafted (see `what-next.md` below). `<implementation><status>` stays `not-started` until `/ic:ralph-prep` converts the PRD (flips it to `in-progress`, fills `<ralph-branch>`); `bin/ralph.sh` flips it to `complete` and fills `<pr-url>`/`<completed>` once every story passes. Never set anything but `not-started` here yourself.

### what-next.md

```xml
<what-next>
  <status>in-progress|complete</status>
  <last-updated>{{YYYY-MM-DD}}</last-updated>

  <tbd-items>
    <!-- Items marked "for later" during the session -->
    <item section="features" ref="features/auth.md">
      Define acceptance criteria for password reset flow
    </item>
    <!-- More TBD items -->
  </tbd-items>

  <next-steps>
    <!-- What to work on next when resuming -->
    <step>Complete acceptance criteria for authentication features</step>
    <step>Review tech stack decision with team</step>
  </next-steps>

  <session-notes>
    <!-- Any context helpful for resuming -->
    {{Notes about decisions made, alternatives considered, etc.}}
  </session-notes>
</what-next>
```

### features/[feature-slug].md

```xml
<feature>
  <meta>
    <name>{{Feature Name}}</name>
    <slug>{{feature-slug}}</slug>
    <priority>must-have|should-have|could-have</priority>
    <status>defined|tbd|in-progress</status>
  </meta>

  <description>
  {{Detailed feature description}}
  </description>

  <acceptance-criteria>
    <criterion id="1">
      <given>{{Initial context}}</given>
      <when>{{Action taken}}</when>
      <then>{{Expected outcome}}</then>
    </criterion>
    <!-- More criteria -->
  </acceptance-criteria>

  <notes>
  {{Any additional notes, edge cases, or considerations}}
  </notes>
</feature>
```

## Tone & Style

- **Collaborative partner**: Brainstorm together, suggest "what if?" scenarios, build on ideas
- **Developer-focused**: Include technical details, API considerations, data models where relevant
- **Adaptive**: Match depth to answer quality - probe vague answers, accept clear ones
- **Respectful of time**: Don't over-ask. If user says "skip", skip immediately

## Consistency Checks to Perform

Before finalizing, verify:
1. All must-have features are achievable with the chosen tech stack
2. Dependencies list includes everything needed for the features
3. No circular dependencies or contradictions in requirements
4. Brownfield integrations are compatible with existing constraints

Flag any issues as questions before generating output.

## Completion

After writing all files:
1. Confirm the files created with their paths
2. Note any TBD items that need follow-up
3. If incomplete, ensure what-next.md accurately reflects where to resume

*"Your PRD has been saved to `<project-root>/docs/features/{{slug}}/`. {{N}} items are marked for follow-up in what-next.md. Run `/ic:prd --resume` to continue working on this PRD."*

If `what-next.md`'s status is `complete` (no TBD items), add:

*"To break it into implementation-ready stories, run:*
```
/ic:ralph-prep <project-root>/docs/features/{{slug}}/prd.md
```
*That writes `prd.json` for Ralph. Run it autonomously with `bin/ralph.sh`, or implement the stories directly in this session."*
