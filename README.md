# ai

A Claude Code plugin marketplace, **intellect-collective**, with one plugin, **ic**. The plugin has:
- skills for the feature pipeline, daily briefs, ticket work and test audits;
- eight subagents;
- the `factory-workflow` workflow;
- a hooks module that draws a live card under each factory run.

The repo also ships Ralph, an autonomous agent loop (`bin/ralph.sh`).

```
.claude-plugin/marketplace.json     the marketplace: lists the plugins below
plugins/ic/
  .claude-plugin/plugin.json        the plugin manifest (lists every skill folder)
  skills/<category>/.../<skill>/    one SKILL.md per skill, grouped by category
  agents/<agent>.md                 one file per subagent
  workflows/<workflow>.js           multi-agent workflows (ic:factory-workflow), built from src/
  hooks/register.tsx, hooks/model.ts the factory card (a function-hooks module)
  types/index.d.ts, tests/          the card's state contract and its tests
src/<workflow>/                     a workflow's TypeScript sources (escalation rules in src/factory-workflow/escalations/)
bin/build-workflows.mjs             bundles src/ into plugins/ic/workflows/*.js
bin/ralph.sh, bin/RALPH.md          the Ralph loop and its prompt
```

Plugin skills are namespaced by the plugin: every skill is invoked as `/ic:<name>` (`/ic:prd`, `/ic:standup`, …) and every agent is `ic:<name>`.

## At a glance

| Command | What it does |
|---|---|
| `/ic:ideate` | Jot down an idea for later, in the project or in a personal inbox. |
| `/ic:brainstorm` | Explore one idea until it settles into an approach, then start a CRD or PRD. |
| `/ic:prd` | Write a Product Requirements Document for a new product or initiative. |
| `/ic:crd` | Scope one change to the current codebase as a Change Request Document. |
| `/ic:ralph-prep` | Turn a PRD or CRD into `prd.json` and set up a Ralph run. |
| `ralph` | Run Ralph: build the `prd.json` stories one commit at a time, then open a PR. |
| `/ic:build` | Design, build and test one change while you watch (architect, critic, developer, tester). |
| `/ic:factory` | Implement, review and merge tickets unattended. |
| `/ic:triage` | List the board's tickets that are ready to pick up, and recommend a batch for factory. |
| `/ic:standup` | Plan your day from your tickets, their PRs and your incidents. |
| `/ic:pulse` | Brief on what's happening around your services and team. |
| `/ic:board` | Show every PRD, CRD and idea in flight, with Ralph's progress. |
| `/ic:test-audit` | Find and remove low-value tests, with evidence. |

## Install

Requirements: Claude Code (`claude`), `git`, `jq`, `timeout` (on macOS, `gtimeout` from coreutils), and the GitHub CLI `gh`, logged in with the `project` scope (`gh auth refresh -s project`).

```
curl -fsSL https://raw.githubusercontent.com/thomas-p-wilson/ai/master/install.sh | bash
```

The script:
- clones the repo over HTTPS to `~/.local/share/ai-skills`, or reuses the checkout if you run `./install.sh` from one;
- adds the repo as a local marketplace and installs the `ic` plugin;
- creates the personal config directory `~/.local/claude/@intellect-collective/`;
- installs a `ralph` command in `~/.local/bin`, unless a `ralph` that isn't its own is already there;
- checks the requirements above and says what's missing.

It's safe to re-run. `./install.sh --uninstall` (or `curl … | bash -s -- --uninstall`) removes the plugin, the marketplace and the `ralph` wrapper. It keeps your config and the checkout.

Because the marketplace is a local folder, the plugin loads in place from `plugins/ic/`. After you edit a skill or pull the repo, start a new session (or run `/reload-plugins`) and the change is live.

To install just the plugin by hand, without Ralph:

```
claude plugin marketplace add thomas-p-wilson/ai
claude plugin install ic@intellect-collective
```

This installs a copy fetched from GitHub rather than a checkout, so a `git pull` doesn't update it. To update it, refresh the marketplace and then the plugin, and start a new session:

```
claude plugin marketplace update intellect-collective
claude plugin update ic@intellect-collective
```

## Personal config

Skills that need to know who you are keep their config in `~/.local/claude/@intellect-collective/<skill>/`, never in this repo. Each such skill ships a `config.example.json` showing the format.

## Skills

### Discovery — `plugins/ic/skills/discovery/`

- **ideate** — Zero-friction capture of any idea you're not ready to work on yet, one per file:
  - `<project-root>/docs/features/{{slug}}/idea.md` for ideas about the current repo;
  - a personal inbox at `~/.local/claude/@intellect-collective/ideas/{{slug}}/idea.md` for ideas with no project yet.

  It checks for duplicates, lists both places, promotes inbox ideas into a project, and shelves them. Each later skill (`brainstorm`, `prd`/`crd --idea`, Ralph) sets the idea's status itself when it starts on it.
- **brainstorm** — Explores one idea (from `ideate`, or raised fresh) until it resolves into a chosen approach, grounded in the code (via `PROJECT.md` when there is one). Adaptive depth:
  - Quick, for clear ideas;
  - Deep, for ambiguous or complex ones;
  - Grill, to stress-test a formed plan or an existing CRD/PRD, whose gaps go into its TBD list.

  It asks multiple-choice questions as clickable options, and only as many as change the answer. It writes `design.md`, then starts `crd` or `prd` for you, or shelves the idea if it isn't worth building.

### Specification — `plugins/ic/skills/specification/`

`prd` and `crd` answer different questions. `prd` is product-level: *what should we build, for whom, and why*. It's for a new product, or an initiative with its own problem, users and several features. `crd` is code-level: *what exactly changes in this codebase*. It's for one addition, modification, removal or refactor, mapped against the existing code. Each one offers to hand off to the other when a request turns out to be the wrong shape.

- **prd** — Turns an idea or `design.md` into a full Product Requirements Document:
  - the problem and users;
  - the stack (for an existing product, read from crd's `PROJECT.md` map);
  - MoSCoW features, with acceptance criteria Claude drafts for you to confirm;
  - an explicit out-of-scope list, feature dependencies, and external dependencies.

  It saves after every phase, so `--resume` can pick up an interrupted session; open items keep it `draft`. Outside a repo it offers to create the project (`git init`) or keep the PRD in your ideas inbox. It writes `<project-root>/docs/features/{{slug}}/prd.md` plus one file per feature. Then it hands off to Ralph, to one CRD per feature, or to GitHub issues for `/ic:factory`.
- **crd** — Scopes one change to the current codebase as a Change Request Document:
  - its type and priority;
  - an impact analysis: files, features, breaking changes, and a Small/Medium/Large scope;
  - requirements for every change type, including removals and refactors;
  - acceptance criteria Claude drafts for you to confirm.

  Open questions go in a `<tbd>` list that keeps the CRD `draft` until they're settled (`--resume <slug>`). It keeps a `PROJECT.md` map of the codebase at the project root, built with parallel subagents and refreshed from git history. `--context` refreshes the map on its own; `--context rebuild` starts it over. `--idea <slug>` starts from a `design.md` or `idea.md`. It writes `<project-root>/docs/features/{{slug}}/cr.md`. Then it hands off to Ralph (`ralph-prep`), or files GitHub issues for `/ic:factory` in repos with a `.claude/tickets.json`.

### Execution — `plugins/ic/skills/execution/`

- **ralph-prep** — Converts a `prd.md` or `cr.md` (reading every PRD feature file) into `prd.json`, Ralph's task list. The stories are:
  - small, dependency-ordered and independently verifiable;
  - traced back to the requirements and criteria each covers (`sources`), with a check that every must/should criterion lands in a story;
  - each ended with the project's real check commands (taken from `.claude/tickets.json` when present).

  Then it sets up the run. It creates `ralph/<slug>` from the default branch, in a new worktree by default or by switching this checkout. It commits `prd.json`, a fresh `progress.txt` and the source doc's `<implementation>` marked `in-progress`, so `ralph` can start straight away. See [Ralph](#ralph) below.
- **build** — Designs, builds and tests one change while you watch: `/ic:build <task>`, `--crd <slug>` or `--issue <N>`.
  1. `ic:architect` proposes a design with a test plan and its open questions, which you answer before the critic sees it.
  2. `ic:critic` challenges it for up to three rounds, with numbered objections, each blocking or should-fix and backed by evidence. Objections still open after that are shown to you.
  3. You approve the design. Nothing is written until you do.
  4. `ic:developer` builds it on a new `build/<slug>` branch (never the default branch), and stops if the design turns out to be wrong.
  5. `ic:tester` drives the test plan's flows through the running app and returns a PASS, FAIL or PARTIAL verdict, with up to two fix rounds on failure.

  It never pushes unless you ask.
- **factory** — Implements, reviews and merges the given tickets autonomously (`/ic:factory 190 204`) via the `ic:factory-workflow` workflow. It's user-invoked only, since it merges.
  - **The pipeline:** one per ticket, each in its own worktree. Claim → implement → one adversarial reviewer per lens (`correctness`, `security` and `tests` by default) → fix (skipped when the reviews found only nits) → wait for CI, re-fixing on failure → verdict, which also reviews any commits made after the review → a serialised merge of exactly the commit the verdict judged → cleanup. A merge conflict sends the ticket back through review once the implementer has resolved it.
  - **Escalation:** whatever stage stops a PR (the implementer, a fix, a conflict it couldn't resolve, CI that never finishes, the verdict, a failed merge), the PR gets a `needs-human` label and one comment listing why.
  - **Retries and limits:** a review lens that fails to post is re-run once. Every CI wait has a time limit (`ci.timeoutMinutes`, default 60).
  - **Batches:** any number of tickets can go in one run, and they start in order. A ticket blocked by another in the run waits for it to merge. Tickets that touch the same files run side by side; merges are serialised and each branch is updated first. A PR that conflicts with the default branch (at merge, or because CI won't run on it) goes back to the implementer to resolve, then through review again; one that still conflicts after two rounds goes to you. A ticket that already has an open PR (from an earlier run, or a `needs-human` PR you've dealt with) is picked up at review instead of being implemented again.
  - **Concurrency:** at most `concurrency.localChecks` (default 2) agents run local installs, tests or git hooks at once; `--local-checks N` overrides it per run. Reviews, CI waits and merges run alongside them.
  - **Waiving escalation:** `--waive dependencies,migrations` lets PRs matching those escalation rules merge without you for that run only, and `--waive all` does it for every rule that can be waived. Each waiver is still recorded in a PR comment and the run's report. `ci` and failed escalation checks can't be waived, even by `all`.
  - **The card:** under each run's Workflow row, a card lists every ticket, in implementation order, with five dots for its phase (implement, review, fix, verdict, merge), its current step, and merged, ready or needs human once it ends. A ticket that hasn't started yet shows five grey dots. **Details ›** (or `/factory-card`) opens a pane with every agent of the run. It follows the run's agents as they start and finish, and reads each one's ticket and step from its label (`implement #12`), so it needs a Claude Code version with function hooks.
  - **Config:** everything repo-specific comes from a committed `.claude/tickets.json` in the target repo: commands, conventions, worktree layout, worktree hooks (e.g. dropping a per-worktree test database before removal), the board (a GitHub Project, the repo's own board script, or none), eligibility rules, review lenses, escalation rules (matched in workflow code, not by an agent), merge method or label-only mode, models, the local-checks cap and the CI time limit. The repo and default branch are looked up. With no config it drafts one and stops. Reference: `plugins/ic/skills/execution/factory/config.md`; example: `tickets.example.json` next to it.

### Operations — `plugins/ic/skills/operations/`

`pulse` and `standup` split the morning between them. Anything assigned to you or written by you is `standup`'s; anything about the services or team as a whole is `pulse`'s.

- **pulse** — Outward-facing brief: what's happening around your services and team.
  - It pulls GitHub (team PR flow, default-branch CI, Dependabot/code/secret-scanning alerts), Jira, PagerDuty and Dynatrace.
  - It always shows what's broken now (open incidents, problems, high vulns, failing CI), and limits "what changed" to the time since your last brief.
  - It connects the dots ("this alert lines up with last night's PR"), reorders by role (developer/lead/QA/manager/PM), and calls out changes in areas you've marked with `/ic:pulse focus <area>` or asked about recently.
  - It's read-only against every service and keeps a small local journal.

  The first run sets up a per-project config at `~/.local/claude/@intellect-collective/pulse/{project}/config.json` (format: `plugins/ic/skills/operations/pulse/config.example.json`), plus a repo registry shared across projects, `pulse/repos.json` (format: `repos.example.json`, with per-repo PagerDuty/Dynatrace/Jira IDs). The project is picked from the repo you're in.
- **standup** — Run with `/ic:standup` or ask "what should I work on today".
  - It pulls your outstanding tickets (Jira, GitHub Issues, Trello, Linear, GitLab) and any incidents assigned to you, and pairs each ticket with its open and closed PRs.
  - It flags anything stalled 3+ business days, counting only human activity.
  - It orders a plan for today: your incidents → due/sprint risk → unblocking others → tracker priority → cheap wins → deep work. Factory PRs that need your decision (`needs-human`) or just a merge (`ready-to-merge`) go near the top, quoting the pipeline's reasons.
  - It ends with hand-offs: `/ic:factory` lines for eligible GitHub issues in repos with a `.claude/tickets.json` (you start those), and other low-risk tasks Claude could run unattended, at most two at a time, never including human communication or merges.

  Read-only. The first run asks a few setup questions and writes `~/.local/claude/@intellect-collective/standup/config.json` (format: `plugins/ic/skills/operations/standup/config.example.json`). A `.claude/standup.json` in the current project overrides it field by field.
- **board** — Read-only snapshot of every `docs/features/*` artifact in flight (ideas, designs, PRDs, CRDs) in one table, with Ralph's progress (read from the Ralph branch when the run is in another worktree) and the PR's state (open, merged, closed). Finished items are hidden unless you pass `--all`, rows are ordered by last commit, and inbox ideas get a one-line count. It's the cross-pipeline view that `ideate`'s list, `prd --resume` and `crd --list` don't give you, since each covers only its own artifact type.
- **triage** — Lists the tickets on the project board that are ready to pick up (scoped, prioritized, unblocked) and what finishing them would unblock. It flags tickets that would collide with each other or with open PRs (by their "Affected files"), and recommends a batch in the order `/ic:factory` should run it. It reads the whole repo in a few bulk calls, including GitHub's native "blocked by" links, sub-issues and issue types; priority can come from labels or a project field. Read-only. It uses the same `.claude/tickets.json` (board and eligibility sections), or an eligibility script the config names.

### Engineering — `plugins/ic/skills/engineering/`

- **test-audit** (`engineering/audit/tests/`) — Finds low-value tests: ones that re-assert the source, duplicate stronger coverage, are coupled to implementation, or keep test-only production code alive.
  - It proves each one redundant by breaking the code it covers in a throwaway worktree.
  - It removes or consolidates them in small batches you approve first, validated with the project's own test commands.
  - It uses test timings to tackle slow low-value tests first, and any dead-code tool the project already has.
  - It keeps a personal ledger across rounds (`~/.local/claude/@intellect-collective/test-audit/`), so kept tests aren't re-judged.
  - It can file planned batches as issues for `/ic:factory`.

## Ralph

`bin/ralph.sh` (`ralph` once installed) isn't a skill: it's a shell script that runs an agent in a loop to build a `prd.json` that `ralph-prep` set up. `bin/RALPH.md` is the agent's prompt.

```
ralph [N] [--tool claude|amp] [--iteration-timeout MIN] [--prompt FILE]
```

- **Where it runs:** only on `prd.json`'s branch, never the default branch, and only with a clean tree.
- **Each iteration** is a fresh agent instance that picks the next `passes: false` story and ends in one of three ways:
  - it finishes the story as one conventional commit, `<type>(<story id>): <title>`, with the code, `prd.json` and `progress.txt` together;
  - it reverts its code and records an attempt, `chore(<id>): attempt: …`. The next iteration retries the story with its notes; two attempts in a row stop the run.
  - it records a blocker, `chore(<id>): blocked: …`, which stops the run.
- **Checks:** the script checks every iteration rather than trusting the agent:
  - the branch and a clean tree;
  - signed commits, if `commit.gpgsign` is on (test-signed once at startup);
  - `prd.json` itself: exactly the next story newly passing, and no story rewritten, reopened, added or removed.
- **Limits:** each iteration has a time limit (`--iteration-timeout`, default 60 minutes). The default iteration limit is the open stories plus 3; `ralph <N>` overrides it.
- **Close-out:** when every story passes, the agent:
  - flips the source doc's `<implementation>` to `complete`;
  - marks a sibling `idea.md` `shipped`;
  - pushes the branch and opens a PR (unless `RALPH_SKIP_PR=1`).

  The script then moves `prd.json` and `progress.txt` into `docs/features/<slug>/ralph/` in a last commit and pushes it. It checks the close-out happened, and prints the commands for anything missed.

`ralph --help` lists every option.

## Agents

Subagent roles in `plugins/ic/agents/`, available as `ic:architect`, `ic:critic`, `ic:developer`, `ic:tester`, `ic:ticket-implementer`, `ic:pr-reviewer`, `ic:pr-verdict` and `ic:gh-runner`. They take their input from the prompt and work in any project, using its own conventions and commands.

`/ic:build` runs these four in order:

- **architect** — Explores the codebase (starting from `PROJECT.md` and any CRD or PRD it's given) and returns a concrete design proposal: approach, files, key decisions, risks, a test plan (unit tests, end-to-end flows, and which shows each acceptance criterion), and open questions, each with the assumption it designed on. Read-only; writes no code.
- **critic** — Verifies a proposal against the code. It returns either `APPROVED`, with any small changes to apply (the full proposal stands), or numbered objections (`O1`, `O2`…), each `blocking` or `should-fix` and citing its evidence. It's given earlier rounds' objections so it doesn't repeat them, and raises only blocking ones on the final round.
- **developer** — Implements an agreed design on a feature branch (never the default branch), adds the tests the design's test plan names, runs the project's own test/type/lint commands, and commits using the repo's normal git config (no bypassing signing or hooks). Never pushes. Stops with `BLOCKED` if the design turns out to be wrong, instead of working around it.
- **tester** — Starts or finds the running app, drives the changed flows through their real interfaces (HTTP, CLI, UI) with test credentials, validates the resulting state at every layer, and opens its report with `VERDICT: PASS`, `FAIL` or `PARTIAL`. Never edits code or commits; removes the test data it created, and lists what it couldn't.

The other four are the `factory-workflow` workflow's roles, and their descriptions tell Claude not to use them for anything else. The workflow puts the repo's commands, conventions and board steps in their prompts:

- **ticket-implementer** — Works in one of five modes:
  - implement: claims one issue (assigns it), reads it and any design document it links, implements it in its worktree and opens a PR;
  - resume: picks up an existing PR and its worktree, resolving any merge conflicts with the default branch first;
  - fix: fixes or declines every blocking and should-fix review finding, leaving nits for a human reader;
  - CI: fixes the failing checks the workflow reports;
  - conflict: merges the default branch into the PR's branch (never a rebase or force-push) and resolves the conflicts so both sides' changes survive, or stops when that means choosing one design over the other.

  It pushes and returns; the workflow waits for CI. It commits with the repo's normal git config.
- **pr-reviewer** — Reviews a PR through one lens, read-only (no local test runs), and posts one marked comment (`<!-- pipeline-review:<lens> @<head sha> -->`), which the workflow verifies for the head it reviewed. Re-run, it edits its comment rather than posting a second.
- **gh-runner** — Runs the workflow's scripted `gh` and `git` steps (reading a PR's head, waiting for CI, listing comments and labels, merging, labelling, removing a worktree) with Bash alone and Sonnet, so those steps don't carry every tool in your session.
- **pr-verdict** — Judges CI, how findings were resolved, and acceptance criteria. It reviews any commits pushed after the reviews, and names the commit it judged, which is the only one the workflow will merge. The workflow's own gate has the final say, and it checks escalation rules itself.

## Usage ordering

```
Idea:
  ideate → brainstorm ─┬─ one change to this codebase   → crd
                       └─ new product / initiative       → prd

Change to existing code:
  crd (builds/refreshes PROJECT.md, impact analysis) → cr.md ─┬─→ ralph-prep → prd.json → ralph → PR
                                                              ├─→ GitHub issues → factory → merged PRs
                                                              └─→ build --crd <slug> → branch

New product / initiative:
  prd → prd.md ─┬─→ ralph-prep → prd.json → ralph → PR
                ├─→ one crd per feature
                └─→ GitHub issues → factory → merged PRs

Tickets on a project board:
  triage → factory → merged PRs
  standup → /ic:factory lines for eligible issues → factory → merged PRs

One change, designed and built while you watch:
  build (a task, --crd <slug> or --issue <N>) → architect ⇄ critic → you approve → developer → tester → branch

Anytime:
  pulse (what's happening around you: incidents, vulns, team)
  standup (your tickets ↔ PRs → plan for today)
  board (read-only status across everything above)
  test-audit (prune low-value tests)
```

## Development

- **Add a skill:** create `plugins/ic/skills/<category>/<skill>/SKILL.md`. Then add its folder to the `skills` list in `plugins/ic/.claude-plugin/plugin.json`, since nested category folders are only found through that list.
- **Add an agent:** drop `plugins/ic/agents/<agent>.md` in; agents are found automatically.
- **Add a workflow:** drop `plugins/ic/workflows/<name>.js` in; it's found automatically as `ic:<name>`. Inside it, refer to the plugin's agents as `ic:<agent>`.
- **Change the factory workflow:** edit its TypeScript sources in `src/factory-workflow/` (each default escalation rule is its own file in `escalations/`, implementing the `Escalation` interface), then `npm ci` once and `npm run build`. The build bundles them into the single script the Workflow tool runs, `plugins/ic/workflows/factory-workflow.js`, which is committed so installs need no build step. Never edit that file by hand.
- **Validate:** `claude plugin validate plugins/ic` checks the manifests and lists every skill and agent it finds.
- **Test:** `tests/run.sh` runs every check: static checks (including that every skill is in `plugin.json` and the table above, that the workflow sources typecheck, and that the committed workflow matches them), and the factory-workflow, hooks (`claude plugin test plugins/ic`, the factory card), `ralph.sh` and `install.sh` suites, all against fakes. CI runs it on every push and PR.
- **Release:** bump `version` in `plugin.json` and move `CHANGELOG.md`'s "Unreleased" entries under it. Installs from GitHub only update when the version changes. `CLAUDE.md` has the full rules for working on the repo.
- **Try it:** with the local install, run `/reload-plugins` (or start a new session) to pick up changes. A session that started before a change keeps the old skills and agents.
- **Document it:** add the skill to the [At a glance](#at-a-glance) table and its section above, and to the plugin `description` in both `plugin.json` and `.claude-plugin/marketplace.json` if it's a new area.
