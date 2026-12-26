# Changelog

Changes to the `ic` plugin, Ralph (`bin/ralph.sh`) and `install.sh`. Versions are the plugin's `version` in `plugins/ic/.claude-plugin/plugin.json`.

## Unreleased

## 3.1.0 — 2026-12-25

### Changed

Factory runs should use roughly a third fewer tokens (an estimate from past runs, not yet measured on a new one). In 30 recent runs (237 tickets), the factory's agents started with ~52k tokens of tool definitions they never used, five reviewers per ticket found few blocking problems outside three lenses, and nits drove fix rounds.

- Factory: three review lenses run by default instead of five: `correctness`, `security` and `tests`. `performance` is now checked by the `correctness` reviewer and `conventions` by the `tests` reviewer. Turn either back on as its own lens with `{ "key": "performance", "enabled": true }` (or by giving it `focus` or `append`) in `review.lenses`. Its checks then leave the lens that covered them. `enabled: false` still removes it entirely.
- Factory: nits no longer start a fix round. The fix agent addresses blocking and should-fix findings and leaves nits on the PR for a human reader. When a review finds only nits, the ticket goes straight to CI.
- Factory: the scripted `gh` steps (reading the PR's head, listing review comments, waiting for CI, collecting escalation facts, merging, labelling, cleaning up) run on a new Bash-only `gh-runner` agent that defaults to Sonnet, instead of a general-purpose agent carrying every tool in your session. A `models` key for their stage still overrides the model.
- Factory: `ticket-implementer` is limited to `Bash`, `Read`, `Edit`, `Write`, `Grep` and `Glob`, so it no longer carries the session's browser, MCP and other tools through every turn.

## 3.0.0 — 2026-12-18

### Changed

- **Breaking:** Factory: `--allow` is now `--waive` (and the workflow's `escalation.allow` arg is now `escalation.waive`). `--allow` no longer works.
- Factory workflow: written in TypeScript under `src/factory-workflow/` and bundled into the same single `plugins/ic/workflows/factory-workflow.js` by `npm run build` (esbuild). Each default escalation rule (`ci`, `dependencies`, `migrations`) is now its own file implementing an `Escalation` interface, and which rules `--waive` can't waive comes from the rule (`waivable: false`) instead of a hard-coded list. The workflow behaves the same. `tests/run.sh static` now typechecks the sources and fails if the committed script is stale; CI runs `npm ci` first. Arguments where `tickets` isn't a list now get the usual "expects args" error.

### Added

- Factory: `--waive all` waives every escalation rule that can be waived for the run: the defaults, the repo's own rules and anything the escalation command reports. `ci` and failed escalation checks still go to a human. A rule in `tickets.json` can no longer be named `all`.

## 2.2.0 — 2026-12-15

### Changed

- Factory: tickets that touch the same files now run side by side without asking. The start-up summary lists the overlaps. Real blockers still wait for each other.
- Factory: a PR that conflicts with the default branch no longer goes straight to a human. When the merge hits a conflict, or CI doesn't run because of one, the ticket-implementer merges the default branch into the PR's branch in a new conflict mode, resolves the conflicts, runs the checks and pushes; the PR is then reviewed, fixed and judged again before merging. It goes to a human if the agent stops (the two sides need a design decision) or the PR still conflicts after two rounds. Resume mode resolves conflicts too, so re-running `/ic:factory` on a conflicting PR now fixes it instead of escalating it again.
- Factory card: lists every ticket of the run in implementation order from the start, with five grey dots for those that haven't started yet. The Details pane does the same.

## 2.1.0 — 2026-12-09

### Added

- Factory: `--allow <rules>` waives escalation rules for one run, so matching PRs can merge without you. Waived matches are still listed in a PR comment and the run's report. `ci` and failed escalation checks can't be waived.
- Factory: a live card under each `ic:factory-workflow` run showing every ticket's phase, current step and outcome, with **Details ›** (or `/factory-card`) opening a pane of every agent in the run. It's the plugin's first hooks module (`plugins/ic/hooks/`), tested by a new `hooks` suite in `tests/run.sh`.

## 2.0.0 — 2026-12-09

The first release since the repo became a plugin marketplace. It renames or removes some commands and changes Ralph's commit format, so it's a major version.

### Breaking

- The `work-tickets` workflow is now `ic:factory-workflow`.
- `cr-investigate`, `cr-context-update` and `cr-impact-analysis` are folded into `/ic:crd`: use `--context` (refresh `PROJECT.md`) and `--context rebuild` instead.
- Ralph's commits are conventional: `<type>(<story id>): <title>` for a finished story, `chore(<id>): attempt: …` and `chore(<id>): blocked: …` for one that didn't pass. It runs only on `prd.json`'s branch, and archives `prd.json` and `progress.txt` to `docs/features/<slug>/ralph/` when it finishes. Its non-git mode and the old branch-change archiving are gone.

### Added

- `/ic:build`: the architect, critic, developer and tester agents design, build and test one change while you watch.
- Factory: chains dependent tickets (`after`), resumes tickets that already have a PR, and caps agents running local checks (`concurrency.localChecks`, `--local-checks`).
- Factory: every stopped PR gets a `needs-human` label and one comment with the reasons; review lenses that fail to post are re-run once; CI waits have a limit (`ci.timeoutMinutes`); the merge is pinned to the commit the verdict judged.
- Ralph: checks every iteration (branch, clean tree, signing, `prd.json` changes), retries a failed story once, has a per-iteration time limit (`--iteration-timeout`), and checks the close-out (doc marked complete, branch pushed, PR open).
- `install.sh --uninstall` and `--help`; a dependency check (`claude`, `git`, `jq`, `timeout`, `gh` and its `project` scope).
- `brainstorm` can shelve an idea; `prd` saves after every phase (`--resume`); `crd` can file its change as GitHub issues for factory.
- Tests for the factory workflow, Ralph and the installer (`tests/run.sh`), run in CI.

### Changed

- `ideate` adds a personal inbox for ideas with no project yet, a status header on each idea, and promoting or shelving ideas; each later skill sets the idea's status when it starts on it.
- `ralph-prep` creates the run's branch (in a worktree by default) and commits the run's files.
- `triage` reads the repo in bulk and recommends a batch for factory; `standup` surfaces factory PRs that need you; `pulse` shows what's still broken, not just what changed; `test-audit` proves each test redundant before removing it and waits for approval.
- `install.sh` clones over HTTPS and leaves a `ralph` it didn't install alone.

### Fixed

- `board` reads CRD types correctly and finds Ralph runs and PRs in other worktrees.

## 1.0.0 — 2026-12-08

- The repo becomes the `intellect-collective` marketplace with one plugin, `ic`.
