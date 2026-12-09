# ai

A Claude Code plugin marketplace, **intellect-collective**, with one plugin, **ic**: skills for the feature pipeline, daily briefs, ticket work and test audits, plus seven subagents and the `factory-workflow` workflow. It also ships Ralph, an autonomous agent loop (`bin/ralph.sh`).

```
.claude-plugin/marketplace.json     the marketplace: lists the plugins below
plugins/ic/
  .claude-plugin/plugin.json        the plugin manifest (lists every skill folder)
  skills/<category>/.../<skill>/    one SKILL.md per skill, grouped by category
  agents/<agent>.md                 one file per subagent
  workflows/<workflow>.js           multi-agent workflows (ic:factory-workflow)
bin/ralph.sh, bin/RALPH.md          the Ralph loop and its prompt
```

Plugin skills are namespaced by the plugin, so every skill is invoked as `/ic:<name>` (`/ic:prd`, `/ic:standup`, …) and every agent is `ic:<name>`.

## Install

```
curl -fsSL https://raw.githubusercontent.com/thomas-p-wilson/ai/master/install.sh | bash
```

This clones the repo over HTTPS (or reuses the checkout, if you run `./install.sh` from one), adds it as a local marketplace, installs the `ic` plugin, creates the personal config directory `~/.local/claude/@intellect-collective/`, and installs a `ralph` command on `PATH` (unless a `ralph` that isn't its own is already there). It ends by checking the tools the skills need: `git`, `jq`, `timeout`, and `gh` with its login and `project` scope. Safe to re-run. `./install.sh --uninstall` (or `curl … | bash -s -- --uninstall`) removes the plugin, the marketplace and the `ralph` wrapper, and keeps your config and the checkout. Because the marketplace is a local folder, the plugin loads in place from `plugins/ic/`: after you edit a skill or pull the repo, start a new session (or run `/reload-plugins`) and the change is live.

To install just the plugin by hand, without Ralph:

```
claude plugin marketplace add thomas-p-wilson/ai
claude plugin install ic@intellect-collective
```

### Adding a skill or agent

- **Skill:** create `plugins/ic/skills/<category>/<skill>/SKILL.md`, then add its folder to the `skills` list in `plugins/ic/.claude-plugin/plugin.json` (nested category folders are only found through that list).
- **Agent:** drop `plugins/ic/agents/<agent>.md` in; agents are found automatically.
- **Workflow:** drop `plugins/ic/workflows/<name>.js` in; it's found automatically as `ic:<name>`. Inside it, refer to the plugin's agents as `ic:<agent>`.
- Check with `claude plugin validate plugins/ic`, which lists every skill and agent it finds.

## Personal config

Skills that need to know who you are keep their config in `~/.local/claude/@intellect-collective/<skill>/`, never in this repo. Each such skill ships a `config.example.json` showing the format.

## Skills

### Discovery — `plugins/ic/skills/discovery/`

1. **ideate** — Zero-friction capture of any idea you're not ready to work on yet, one per file: `<project-root>/docs/features/{{slug}}/idea.md` for ideas about the current repo, or a personal inbox at `~/.local/claude/@intellect-collective/ideas/{{slug}}/idea.md` for ideas with no project yet. Checks for duplicates, lists both places, promotes inbox ideas into a project, and shelves them. Each later skill (`brainstorm`, `prd`/`crd --idea`, Ralph) sets the idea's status itself when it starts on it.
2. **brainstorm** — Explores one idea (from `ideate`, or raised fresh) until it resolves into a chosen approach, grounded in the code (via `PROJECT.md` when there is one). Adaptive depth: Quick (clear ideas), Deep (ambiguous/complex), Grill (stress-test a formed plan, or an existing CRD/PRD, whose gaps go into its TBD list). Asks multiple-choice questions as clickable options, and only as many as change the answer. Writes `design.md`, then starts `crd` or `prd` for you, or shelves the idea if it isn't worth building.

### Specification — `plugins/ic/skills/specification/`

`prd` and `crd` answer different questions. **prd** is product-level: *what should we build, for whom, and why* — a new product or an initiative with its own problem, users and several features. **crd** is code-level: *what exactly changes in this codebase* — one addition, modification, removal or refactor, mapped against the existing code. Each one offers to hand off to the other when a request turns out to be the wrong shape.

3. **prd** — Turns an idea or `design.md` into a full Product Requirements Document: problem and users, stack (for an existing product, read from crd's `PROJECT.md` map), MoSCoW features with acceptance criteria Claude drafts for you to confirm, an explicit out-of-scope list, feature dependencies, and external dependencies. Saves after every phase, so `--resume` can pick up an interrupted session; open items keep it `draft`. Outside a repo it offers to create the project (`git init`) or keep the PRD in your ideas inbox. Writes `<project-root>/docs/features/{{slug}}/prd.md` plus one file per feature, then hands off to Ralph, to one CRD per feature, or to GitHub issues for `/ic:factory`.
4. **crd** — Scopes one change to the current codebase as a Change Request Document: type, priority, an impact analysis (files, features, breaking changes; Small/Medium/Large scope), requirements for every change type including removals and refactors, and acceptance criteria Claude drafts for you to confirm. Open questions go in a `<tbd>` list that keeps the CRD `draft` until settled (`--resume <slug>`). It keeps a `PROJECT.md` map of the codebase at the project root, built with parallel subagents and refreshed from git history (`--context` refreshes it on its own, `--context rebuild` starts over). Accepts `--idea <slug>` to start from a `design.md`/`idea.md`. Writes `<project-root>/docs/features/{{slug}}/cr.md`, then hands off to Ralph (`ralph-prep`), or files GitHub issues for `/ic:factory` in repos with a `.claude/tickets.json`.

### Execution — `plugins/ic/skills/execution/`

A finished `prd.md` or `cr.md` can be handed to Ralph, a simple autonomous-agent loop, to actually build it.

5. **ralph-prep** — Converts a `prd.md`/`cr.md` (reading every PRD feature file) into `prd.json`, Ralph's task list: small, dependency-ordered, independently verifiable stories, each tracing back to the requirements and criteria it covers (`sources`), with a coverage check that every must/should criterion lands in a story, and each ending with the project's real check commands (taken from `.claude/tickets.json` when present). Then it sets up the run: creates `ralph/<slug>` from the default branch (in a new worktree by default, or by switching this checkout), and commits `prd.json`, a fresh `progress.txt` and the source doc's `<implementation>` marked `in-progress`, so `ralph` can start straight away.
6. **bin/ralph.sh** (`ralph` once installed) — Not a skill; a shell script that runs Ralph in a loop (`bin/RALPH.md` is its prompt, for `--tool claude` or `amp`). It starts only on `prd.json`'s branch, never the default branch, with a clean tree. Each iteration is a fresh agent instance that picks the next `passes: false` story and either finishes it as one conventional commit, `<type>(<story id>): <title>` (code, `prd.json` and `progress.txt` together), or reverts its code and records an attempt (`chore(<id>): attempt: …`, retried with its notes; two in a row stop the run) or a blocker (`chore(<id>): blocked: …`, stops the run). The script checks every iteration rather than trusting the agent: the branch, a clean tree, signed commits if `commit.gpgsign` is on (test-signed once at startup), and `prd.json` itself (exactly the next story newly passing; no story rewritten, reopened, added or removed). Each iteration has a time limit (`--iteration-timeout`, default 60 minutes), and the default iteration limit is the open stories plus 3 (`ralph <N>` overrides it). On completion the agent flips the source doc's `<implementation>` to `complete`, marks a sibling `idea.md` `shipped`, pushes the branch and opens a PR (unless `RALPH_SKIP_PR=1`); the script then moves `prd.json` and `progress.txt` into `docs/features/<slug>/ralph/` in a last commit, pushes it, and checks the close-out happened, printing the commands for anything missed.
7. **build** — Designs, builds and tests one change while you watch (`/ic:build <task>`, `--crd <slug>` or `--issue <N>`). `ic:architect` proposes a design with its open questions (asked before the critic sees it) and a test plan; `ic:critic` challenges it for up to three rounds with numbered objections, each blocking or should-fix and backed by evidence, and objections still open after that are shown to you. Nothing is written until you approve the design. Then `ic:developer` builds it on a new `build/<slug>` branch (never the default branch) and stops if the design turns out to be wrong, and `ic:tester` drives the test plan's flows through the running app and returns a PASS, FAIL or PARTIAL verdict, with up to two fix rounds on failure. Never pushes unless you ask.
8. **factory** — Implements, reviews and merges the given tickets autonomously (`/ic:factory 190 204`) via the `ic:factory-workflow` workflow: one pipeline per ticket, each in its own worktree (claim → implement → one adversarial reviewer per lens → fix → wait for CI, re-fixing on failure → verdict, which also reviews any commits made after the review → serialised merge of exactly the commit the verdict judged → cleanup). Whatever stage stops a PR (the implementer, a fix, CI that never finishes, the verdict, a failed merge), it gets a `needs-human` label and one comment listing why. A review lens that fails to post is re-run once, and every CI wait has a time limit (`ci.timeoutMinutes`, default 60). Any number of tickets can go in one run. A ticket blocked by, or overlapping, another in the run waits for it to merge. A ticket that already has an open PR (from an earlier run, or a `needs-human` PR you've dealt with) is picked up at review instead of being implemented again. They start in order, and at most `concurrency.localChecks` (default 2) agents run local installs, tests or git hooks at once. Reviews, CI waits and merges run alongside them. User-invoked only, since it merges. Everything repo-specific comes from a committed `.claude/tickets.json` in the target repo: commands, conventions, worktree layout, worktree hooks (e.g. dropping a per-worktree test database before removal), the board (a GitHub Project, the repo's own board script, or none), eligibility rules, review lenses, escalation rules (matched in workflow code, not by an agent), merge method or label-only mode, models, and the local-checks cap (`--local-checks N` overrides it per run). The repo and default branch are looked up. With no config it drafts one and stops. Reference: `plugins/ic/skills/execution/factory/config.md`; example: `tickets.example.json` next to it.

### Operations — `plugins/ic/skills/operations/`

`pulse` and `standup` split the morning between them: anything assigned to you or written by you is `standup`'s; anything about the services or team as a whole is `pulse`'s.

- **pulse** — Outward-facing brief: what's happening around your services and team. Pulls GitHub (team PR flow, default-branch CI, Dependabot/code/secret-scanning alerts), Jira, PagerDuty and Dynatrace; always shows what's broken now (open incidents, problems, high vulns, failing CI) and limits "what changed" to the time since your last brief. Connects the dots ("this alert lines up with last night's PR"), reorders by role (developer/lead/QA/manager/PM), and calls out changes in areas you've marked with `/ic:pulse focus <area>` or asked about recently. Read-only against every service; it keeps a small local journal. First run sets up a per-project config at `~/.local/claude/@intellect-collective/pulse/{project}/config.json` (format: `plugins/ic/skills/operations/pulse/config.example.json`) plus a repo registry shared across projects, `pulse/repos.json` (format: `repos.example.json` — per-repo PagerDuty/Dynatrace/Jira IDs). The project is picked from the repo you're in.
- **standup** — Run with `/ic:standup` or ask "what should I work on today". Pulls your outstanding tickets (Jira, GitHub Issues, Trello, Linear, GitLab) and any incidents assigned to you, pairs each ticket with its open and closed PRs, flags anything stalled 3+ business days, and orders a plan for today: your incidents → due/sprint risk → unblocking others → tracker priority → cheap wins → deep work. Puts factory-pipeline PRs that need your decision (`needs-human`) or just a merge (`ready-to-merge`) near the top, quoting the pipeline's reasons, and only counts human activity when flagging stalled work. Ends with hand-offs: `/ic:factory` lines for eligible GitHub issues in repos with a `.claude/tickets.json` (you start those), and other low-risk tasks Claude could run unattended, at most two at a time, never including human communication or merges. Read-only. First run asks a few setup questions and writes `~/.local/claude/@intellect-collective/standup/config.json` (format: `plugins/ic/skills/operations/standup/config.example.json`); a `.claude/standup.json` in the current project overrides it field by field.
- **board** — Read-only snapshot of every `docs/features/*` artifact in flight (ideas, designs, PRDs, CRDs) in one table, with Ralph's progress (read from the Ralph branch when the run is in another worktree) and the PR's state (open, merged, closed). Finished items are hidden unless you pass `--all`, rows are ordered by last commit, and inbox ideas get a one-line count. It's the cross-pipeline view that `ideate`'s list, `prd --resume` and `crd --list` don't give you, since each only covers its own artifact type.
- **triage** — Lists the tickets on the project board that are ready to pick up (scoped, prioritized, unblocked) and what finishing them would unblock, flags tickets that would collide with each other or with open PRs (by their "Affected files"), and recommends a batch in the order `/ic:factory` should run it. Reads the whole repo in a few bulk calls, including GitHub's native "blocked by" links, sub-issues and issue types; priority can come from labels or a project field. Read-only. Uses the same `.claude/tickets.json` (board and eligibility sections), or an eligibility script the config names.

### Engineering — `plugins/ic/skills/engineering/`

- **test-audit** (`engineering/audit/tests/`) — Finds low-value tests (re-asserting the source, duplicating stronger coverage, coupled to implementation, or keeping test-only production code alive), proves each redundant by breaking the code it covers in a throwaway worktree, and removes or consolidates them in small batches you approve first, validated with the project's own test commands. Uses test timings to tackle slow low-value tests first and any dead-code tool the project already has; keeps a personal ledger across rounds (`~/.local/claude/@intellect-collective/test-audit/`) so kept tests aren't re-judged; can file planned batches as issues for `/ic:factory`.

## Agents

Subagent roles in `plugins/ic/agents/`, available as `ic:architect`, `ic:critic`, `ic:developer`, `ic:tester`, `ic:ticket-implementer`, `ic:pr-reviewer` and `ic:pr-verdict`. They take their input from the prompt and work in any project, using its own conventions and commands.

- **architect** — Explores the codebase (starting from `PROJECT.md` and any CRD or PRD it's given) and returns a concrete design proposal: approach, files, key decisions, risks, a test plan (unit tests, end-to-end flows, and which shows each acceptance criterion), and open questions, each with the assumption it designed on. Read-only; writes no code.
- **critic** — Verifies a proposal against the code and returns either `APPROVED` with any small changes to apply (the full proposal stands) or numbered objections (`O1`, `O2`…), each `blocking` or `should-fix` and citing its evidence. It's given earlier rounds' objections so it doesn't repeat them, and raises only blocking ones on the final round.
- **developer** — Implements an agreed design on a feature branch (never the default branch), adds the tests the design's test plan names, runs the project's own test/type/lint commands, and commits using the repo's normal git config (no bypassing signing or hooks). Never pushes. Stops with `BLOCKED` if the design turns out to be wrong instead of working around it.
- **tester** — Starts or finds the running app, drives the changed flows through their real interfaces (HTTP, CLI, UI) with test credentials, validates the resulting state at every layer, and opens its report with `VERDICT: PASS`, `FAIL` or `PARTIAL`. Never edits code or commits; removes the test data it created, and lists what it couldn't.

`/ic:build` runs these four in order. The other three are the `factory-workflow` workflow's roles, and their descriptions tell Claude not to use them for anything else. The workflow puts the repo's commands, conventions and board steps in their prompts:

- **ticket-implementer** — Claims one issue (assigns it), reads it and any design document it links, implements it in its worktree and opens a PR; or (resume mode) picks up an existing PR and its worktree; or (fix mode) answers every review finding, or (CI mode) fixes the failing checks the workflow reports. It pushes and returns; the workflow waits for CI. Commits with the repo's normal git config.
- **pr-reviewer** — Reviews a PR through one lens, read-only (no local test runs), and posts one marked comment (`<!-- pipeline-review:<lens> @<head sha> -->`), which the workflow verifies for the head it reviewed. Re-run, it edits its comment rather than posting a second.
- **pr-verdict** — Judges CI, finding resolution and acceptance criteria, reviews any commits pushed after the reviews, and names the commit it judged, which is the only one the workflow will merge. The workflow's own gate has the final say, and it checks escalation rules itself.

## Usage ordering

```
Idea:
  ideate → brainstorm ─┬─ one change to this codebase   → crd
                       └─ new product / initiative       → prd

Change to existing code:
  crd (builds/refreshes PROJECT.md, impact analysis) → cr.md ─┬──────────────────────────┐
                                                              └→ GitHub issues → factory │
                                                                  → merged PRs           │
New product / initiative:                                                                │
  prd → prd.md ──────────────────────────────────────────────────────────────────────────┤
                                                                                         ▼
                                                     ralph-prep → prd.json → bin/ralph.sh → PR

Tickets on a project board:
  triage → factory → merged PRs

One change, designed and built while you watch:
  build (a task, a cr.md or an issue) → architect ⇄ critic → you approve → developer → tester → branch

Anytime:
  pulse (what's happening around you: incidents, vulns, team)
  standup (your tickets ↔ PRs → plan for today)
  board (read-only status across everything above)
  test-audit (prune low-value tests)
```
