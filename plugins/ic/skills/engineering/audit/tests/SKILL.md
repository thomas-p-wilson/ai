---
name: test-audit
description: Audit a test suite for low-value tests (tests that re-assert the source, duplicate stronger coverage, are coupled to implementation details, or only exist to keep test-only production code alive), prove each one redundant by deliberately breaking the code it covers, and remove or consolidate them in small batches the user approves. Use when the user asks to "audit the tests", "prune/clean up tests", "find useless or redundant tests", "the test suite is slow/brittle", or wants to remove test-only seams from production code.
---

# Test Audit

Focused sweeps of tests that re-assert the source, duplicate stronger proof, couple behavior to implementation, or keep test-only production seams alive. Optimize for confidence, not deletion count. Treat broad audits as a series of small, coherent batches (one PR each), not one sweeping change.

## Value bar

A test earns its maintenance cost by protecting behavior, a credible regression, or an independently meaningful contract. A test that has to change for a behavior-preserving refactor is suspect, but not automatically deletable.

Before judging a candidate, read the whole test and the production code it covers: its entry point, callers, callees, sibling implementations, overlapping tests, how CI runs it, and its git history. Read the project's `CLAUDE.md` / `AGENTS.md` / contributing docs first for testing conventions. When a test claims to cover behavior that comes from a dependency, read the dependency's source or types rather than assuming.

## The ledger

Keep a personal record of the audit across rounds at `~/.local/claude/@intellect-collective/test-audit/<owner>-<repo>.md`. The repo name comes from `gh repo view --json nameWithOwner`, or from the folder name when there's no remote. Create it on the first run. It holds:

- **Kept:** tests judged and kept, each with its file, name, reason and the commit at which it was judged.
- **Done:** batches landed, each with its PR link.
- **Planned:** follow-up batches, each with its scope and candidates.

It lives outside the repo and is never committed. Read it at the start of every round. Skip tests already listed as **Kept**, unless the test or the code it covers has changed since the commit recorded (`git log <commit>..HEAD -- <files>`). Pick up **Planned** batches before searching for new ones.

## 1. Discover (read-only)

Report evidence before editing anything. Work out the project's layout from its own structure (packages, apps, plugins, scripts, tooling). For a broad scope, split discovery into parallel lanes along those boundaries, plus one sweep across everything for the patterns below.

**Find the slow tests.** Run the suite once with the test runner's timing report, using the project's own test command plus its duration flag. Examples: `vitest --reporter=verbose`, `jest --verbose`, `pytest --durations=50`, `go test -v` (per-test times), `cargo nextest` (per-test times). Use the timings to decide which batches come first: a low-value test that's also slow is the best one to remove. Being slow is never a reason to delete a test that earns its place.

**Find test-only production code with the tools the project already has.** If it has a dead-code tool configured or installed (`knip`, `ts-prune`, `vulture`, `deadcode`, `cargo machete`, or a lint rule for unused exports), run that first. Then search by hand for what it can't see. Never install a tool to do this.

Prefer a few high-confidence candidates over a large speculative inventory. Look for:

- tests with no meaningful assertions (coverage probes, "doesn't throw" with nothing else checked);
- self-comparisons: asserting a value equals itself, or a copy of the implementation's own output;
- copied fixtures, inventories, manifests or export lists that must be edited in lockstep with the source;
- tests that grep the source text, imports or exact strings;
- tests of private helpers or call shapes that are already covered at a real public boundary;
- several tests invoking the same contract the same way;
- per-module replays of a shared helper's own tests;
- tests whose only purpose is keeping a test-only export, global, flag or wrapper alive;
- production code whose only callers are tests.

## 2. Decide what stays

Keep a test when it independently enforces a contract someone outside the module relies on: a public API, SDK or plugin interface, wire protocol, config format, migration, storage format, security boundary, platform behavior, default value, generated cross-language output, package/release shape, or an architecture rule. Also keep:

- call-ordering assertions when the order is observable behavior;
- regression tests with a credible failure mode (check the history for the bug they came from);
- source inspection when it really is the cheapest independent guard.

Being static or slow is not a reason to delete. A test that looks like the implementation may still be the only independent statement of the contract; prove otherwise before removing it.

## 3. Prove it, and record the evidence

**Prove redundancy by breaking the code.** For every candidate whose case is "a stronger test already covers this":

1. **Make a throwaway worktree:** `git worktree add <scratch dir>/audit-<n> HEAD`, outside the repo (the session's scratch or temp directory). All deliberate breakage happens there, never in the real checkout.
2. **Break the code the candidate covers** with one or two small changes. Flip a condition, remove a line, return a constant, or swap an argument. Choose changes that hit what the candidate claims to protect.
3. **Run the candidate and the stronger test** against each change, using the project's focused test command.
4. **Read the result:**
   - The stronger test fails on every change the candidate catches: the candidate is **redundant**.
   - The candidate catches a change the stronger test misses: it **stays**, and goes in the ledger with that change as the reason.
   - Neither fails: the code isn't really covered. Say so. Removing the candidate loses nothing, but the gap is a finding of its own.
5. **Remove the worktree** (`git worktree remove --force <path>`). Confirm the real checkout is untouched (`git status`).

Candidates that don't claim overlap don't need this step: no assertions, self-comparisons, tests that only keep a seam alive. Their evidence is the reading itself.

**Record every field per candidate.** A missing field means the candidate isn't ready:

- exact test name and file;
- what failure it can actually detect;
- the proof from the deliberate breakage: which changes it ran, and which tests failed on each (or why the step doesn't apply);
- non-test callers of the code or seam it covers;
- the stronger test that still covers it, or why no coverage is needed;
- relevant history: why the test or seam was added;
- what production or test-support code deleting it unlocks;
- its run time, from the timing report;
- risk, and the focused command that validates the change.

## 4. Get approval for the batch

Pick one coherent batch around a single module or boundary. Present it as one table, with one row per candidate:

| Column | Holds |
|---|---|
| Test | the test's name and file |
| Verdict | delete, consolidate or move |
| Proof | the breakage result, in one line |
| Unlocks | the production or test-support code it frees |
| Time saved | from the timing report |

Under the table, list the candidates judged and kept, each with its reason in a line. Ask whether to go ahead with this batch, as a whole or with rows dropped. **Don't edit anything until the user says so.** Then record the kept tests in the ledger, whatever they decide about the batch.

## 5. Edit

Make exactly the approved changes. Delete obsolete test-only exports, globals, wrappers and dead production paths outright instead of leaving aliases. Move retained regression tests next to the code that owns the behavior. Collapse repeated package or dependency assertions into one generic contract test.

Prefer a net reduction in production code. Don't add replacement tests that restate the same implementation, and don't turn uncertain candidates into "cleanup" to pad the count.

## 6. Validate

Use the project's own commands (from `package.json` scripts, `Makefile`, `justfile`, `pyproject.toml`, CI config, or its docs). Don't edit files while a test watcher is running in the same checkout.

1. Run the smallest relevant tests: the affected module's tests and its siblings.
2. Where you removed a source-grep or snapshot-style assertion, run whatever script or build step owns the real contract (codegen, a dry-run, the packaging step).
3. Run the formatter and linter on changed files, then `git diff --check`.
4. Run the gate CI would run for the changed paths (or the full suite if the project has no narrower gate).
5. Check `git diff --numstat` and report production/tooling lines separately from test and test-support lines.
6. Review your own diff once more before handing off (`/code-review` if available).

## 7. Land and continue

Commit, push or open a PR only when the user has said to. The PR description carries the batch's evidence table and the proof for each row, so reviewers see why each test went. Land one coherent batch at a time. After it merges:

1. record it under **Done** in the ledger;
2. update from the default branch;
3. rerun read-only discovery for the next high-confidence batch.

**Filing the planned batches for `/ic:factory`.** In a repo with a `.claude/tickets.json`, offer to file the **Planned** batches as GitHub issues, one per batch. Each issue holds:

- the scope and the candidate tests;
- the evidence gathered so far;
- `- [ ]` acceptance criteria, one per candidate, e.g. "breaking `<function>` by `<change>` still fails `<stronger test>` after `<candidate>` is removed", plus "the CI gate passes";
- an `## Affected files` section.

The factory's tests reviewer then checks each deletion independently. Show the drafted issues and ask before filing anything, since it creates them on GitHub. Record the issue links under **Planned** in the ledger.

## Handoff

Report:

- the root cause and the low-value categories removed;
- production simplifications;
- candidates you kept after looking (false positives) and why they still earn their place;
- the slowest tests that earn their place. Making those faster is separate work, outside this audit;
- which validation you actually ran, focused and full;
- production versus test line counts, and the test time saved;
- PR and merge state, if any;
- named follow-up batches, and whether they were filed as issues;
- where the ledger is.
