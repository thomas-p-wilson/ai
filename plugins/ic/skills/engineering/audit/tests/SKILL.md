---
name: test-audit
description: Audit a test suite for low-value tests (tests that re-assert the source, duplicate stronger coverage, are coupled to implementation details, or only exist to keep test-only production code alive) and remove or consolidate them with evidence. Use when the user asks to "audit the tests", "prune/clean up tests", "find useless or redundant tests", "the test suite is slow/brittle", or wants to remove test-only seams from production code.
---

# Test Audit

Focused sweeps of tests that re-assert the source, duplicate stronger proof, couple behavior to implementation, or keep test-only production seams alive. Optimize for confidence, not deletion count. Treat broad audits as a series of small, coherent batches (one PR each), not one sweeping change.

## Value bar

A test earns its maintenance cost by protecting behavior, a credible regression, or an independently meaningful contract. A test that has to change for a behavior-preserving refactor is suspect, but not automatically deletable.

Before judging a candidate, read the whole test and the production code it covers: its entry point, callers, callees, sibling implementations, overlapping tests, how CI runs it, and its git history. Read the project's `CLAUDE.md` / `AGENTS.md` / contributing docs first for testing conventions. When a test claims to cover behavior that comes from a dependency, read the dependency's source or types rather than assuming.

## 1. Discover (read-only)

Report evidence before editing anything. Work out the project's layout from its own structure (packages, apps, plugins, scripts, tooling) and, for a broad scope, split discovery into parallel lanes along those boundaries plus one cross-cutting pattern sweep.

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

## 3. Record evidence per candidate

Write down every field before editing. A missing field means the candidate isn't ready:

- exact test name and file;
- what failure it can actually detect;
- non-test callers of the code or seam it covers;
- the stronger test that still covers it, or why no coverage is needed;
- relevant history: why the test or seam was added;
- what production or test-support code deleting it unlocks;
- risk, and the focused command that validates the change.

## 4. Edit

Pick one coherent batch around a single module or boundary. Delete obsolete test-only exports, globals, wrappers and dead production paths outright instead of leaving aliases. Move retained regression tests next to the code that owns the behavior. Collapse repeated package or dependency assertions into one generic contract test.

Prefer a net reduction in production code. Don't add replacement tests that restate the same implementation, and don't turn uncertain candidates into "cleanup" to pad the count.

## 5. Validate

Use the project's own commands (from `package.json` scripts, `Makefile`, `justfile`, `pyproject.toml`, CI config, or its docs). Don't edit files while a test watcher is running in the same checkout.

1. Run the smallest relevant tests: the affected module's tests and its siblings.
2. Where you removed a source-grep or snapshot-style assertion, run whatever script or build step owns the real contract (codegen, a dry-run, the packaging step).
3. Run the formatter and linter on changed files, then `git diff --check`.
4. Run the gate CI would run for the changed paths (or the full suite if the project has no narrower gate).
5. Check `git diff --numstat` and report production/tooling lines separately from test and test-support lines.
6. Review your own diff once more before handing off (`/code-review` if available).

## 6. Land and continue

Commit, push or open a PR only when the user has said to. Land one coherent batch at a time; after it merges, update from the default branch and rerun read-only discovery for the next high-confidence batch.

## Handoff

Report:

- the root cause and the low-value categories removed;
- production simplifications;
- candidates you kept after looking (false positives) and why they still earn their place;
- which validation you actually ran, focused and full;
- production versus test line counts;
- PR and merge state, if any;
- named follow-up batches.
