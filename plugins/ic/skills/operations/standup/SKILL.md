---
name: standup
description: Personal standup plan. Reads the user's outstanding tickets (Jira, GitHub Issues, Trello, Linear, GitLab), pairs each with its open and closed pull requests, flags stalled work, and works out what to do today, plus what Claude could do unattended. Use when the user types /ic:standup or asks "what should I work on today" (or similar: "what's on my plate", "plan my day").
---

# /ic:standup

One report: every ticket you own, paired with its PRs, ordered into a plan for today. The skill is **read-only** against every tracker and repo. The only file it writes is its own config during setup.

**Not the same as `/ic:pulse`:** that one looks outward at services and the team (incidents, vulns, team PR flow, what moved). `/ic:standup` is your own work queue: ticket ↔ PR pairing and a plan for the day. The rule: anything assigned to you or written by you belongs here; anything about the services or team as a whole belongs in `/ic:pulse`.

## 1. Configuration

Two layers, merged:

1. **Personal config:** `~/.local/claude/@intellect-collective/standup/config.json`. It holds who you are and where your work lives. See `config.example.json` in this skill's base directory (the directory this SKILL.md lives in, shown when the skill loads) for the format. It lives outside the skills repo, so it never gets committed.
2. **Project override:** `.claude/standup.json` in the current working directory, if present. It uses the same shape, and any field it sets overrides the personal config. Objects merge key by key; scalars and arrays replace. Use it for project-specific Jira projects, repos, sprint boards or teammates.

**If the personal config is missing, run setup before anything else.** Pre-fill anything the project override already provides and ask only for the rest:

- Detect what you can first, and confirm it rather than asking: `gh api user --jq .login` for the GitHub handle; the Atlassian connector's current user for the Jira account; `glab api user` for GitLab.
- Use AskUserQuestion for the choice-shaped questions, in one call:
  - Which trackers hold your tickets? (multiSelect: Jira, GitHub Issues, Trello, Linear, GitLab Issues)
  - Your role? (developer, lead, QA, manager)
  - Does your team run sprints? (yes, and Jira knows them / yes, tracked elsewhere / no)
  - Are you ever on call in PagerDuty? (yes / no). Yes enables `sources.pagerduty`.
- Then ask in one plain message for the free-text fields the chosen trackers need: Jira site and project keys, GitHub orgs or repos (blank means "search everywhere I'm involved"), Trello board IDs and which lists mean done, Linear team, your timezone, public holidays to skip, and teammates' names and handles (so the report can say "Dana" instead of "druiz"). Wait for the answer.
- Write `~/.local/claude/@intellect-collective/standup/config.json` (create the directory if needed), tell the user its path in one line, then continue to step 2. Never store tokens or passwords in it. Credentials come from the tools' own logins (`gh auth`, connectors) or environment variables (`TRELLO_KEY`, `TRELLO_TOKEN`).

"Today" and business days use `prefs.timezone`. A business day is Monday to Friday, excluding `prefs.holidays`.

## 2. Gather

Use parallel subagents, one per configured source. A source that's unavailable (no connector, not logged in, 403) is **not** an error: record it for the Uncertain section and continue with the rest.

- **Tickets:** everything assigned to the user that isn't done, plus anything they own that moved to done in the last `prefs.closedLookbackDays` days (default 14), because a ticket can still be open while its PR is merged. Capture: key/number, title, URL, status, priority, due date, sprint and sprint end, story points/estimate, blockers and "is blocked by" links, assignee, last status change, last comment (author, date, text), labels.
  - Jira via the Atlassian connector, e.g. `assignee = currentUser() AND (statusCategory != Done OR resolved >= -14d)` within the configured projects.
  - GitHub Issues via `gh search issues --assignee @me` (scoped to the configured orgs/repos when set).
  - Trello cards where the user is a member, on the configured boards. "Done" means a card in one of the configured done lists.
  - Linear and GitLab equivalents when configured.
- **Pull requests:** `gh search prs --author @me --state open`, plus the user's PRs closed or merged within the lookback window, plus `gh search prs --review-requested @me --state open`. For each one capture: title, URL, branch, base, body, draft state, mergeable state, CI check results, review decision, unresolved review threads (who said what, on which file), last commit date, and who else is waiting on it (a teammate's PR based on this branch; a ticket assigned to someone else that this ticket blocks).
- **Incidents assigned to the user** (only when `sources.pagerduty` is enabled): via the PagerDuty connector, whether the user is on call today, and any open incident assigned to or acknowledged by them. Service-wide incidents that aren't theirs are `/ic:pulse`'s business, not this report's.
- **Pairing:** link PRs to tickets by, in order of confidence: an explicit tracker link (Jira development panel, GitHub "closes #N" / linked issues, a Trello attachment), a ticket key in the branch name, then a key in the PR title or body. A PR that matches no ticket goes to **Unlinked PRs**. A PR whose candidate matches conflict, or that matches only loosely, goes to **Uncertain**. Never pick one.

## 3. Analyse

**Stalled:** an in-flight item (ticket in progress or in review, or an open PR, including reviews requested of the user) with no movement for **3 or more business days**. Movement means a status change, a comment, a commit pushed, or a review submitted. A ticket counts as moved if its linked PR moved. Not-started backlog tickets are never stalled; they go to Later.

**Do today ordering.** Every item placed in Do today gets a tier, and the list is sorted by tier, then by tracker priority, then oldest first:

0. Open incidents assigned to the user. These go above everything else. If the user is on call, note it at the top of Do today, so deep work can be interrupted.
1. Overdue or due today, and sprint-end risk: only when sprints are configured, any ticket in the active sprint that isn't done when the sprint ends within 2 business days.
2. Unblocking other people: reviews the user owes, the user's PR blocking a teammate's work, a PR that's approved and green and only needs merging, a ticket someone else is blocked on.
3. Tracker priority: urgent/critical, then high.
4. Cheap wins, batched into one line: merged-but-open tickets, small fixes, trivial review responses. Point to Housekeeping rather than repeating it.
5. Deep work last: the remaining item that needs the longest uninterrupted block.

Not everything belongs in Do today. Leave in-progress low-priority work and not-started tickets in **Later / not started** unless they fall in tier 0–3.

**Effort and risk** come from evidence: diff size, story points, labels, the ticket's own description. When placement depends on an estimate you made rather than read, say so in Uncertain.

## 4. Report

Print only the report. No preamble, no title line, no closing summary. Use exactly these nine headings, in exactly this order. Print every heading even when its section is empty, and write `None` under any empty one.

```
## Stalled
## Unlinked PRs
## Uncertain
## Do today
## Housekeeping
## Reviews I owe
## Waiting on others
## Later / not started
## Factory recommendations
```

What goes where:

- **Stalled:** item, days since last movement, what the last movement was, and the specific next move.
- **Unlinked PRs:** the user's open and recently closed PRs with no ticket, each with why none matched.
- **Uncertain:** every unavailable source, ambiguous ticket↔PR match, missing field (no due date when sprint risk depends on one, unreadable CI), and inference that affected placement. These go here and nowhere else. Don't hedge inline in other sections, and don't guess.
- **Do today:** numbered, in tier order. One line each: link, then the concrete action. A reviewer's comment gets the reviewer's name and what the comment is about.
- **Housekeeping:** tracker and PR hygiene the user must do: tickets to transition because their PR merged, PRs closed but ticket still in progress, stale branches of merged PRs, PRs missing a ticket key.
- **Reviews I owe:** every open review request: link, author, age, and `→ Do today #N` if it's scheduled there.
- **Waiting on others:** the user's items blocked on someone: who, on what, since when.
- **Later / not started:** the remainder, highest priority first.
- **Factory recommendations:** see below.

Rules for every line:

- Every ticket and PR is a clickable markdown link: `[BEAN-412](https://site.atlassian.net/browse/BEAN-412)`, `[org/repo#123](https://github.com/org/repo/pull/123)`.
- Actions are specific: "reply to Dana's question about the null-handling in `validator.ts`", never "address feedback"; "re-run the flaky `e2e-checkout` job", never "fix CI". If you can't be specific because the comment or log wasn't readable, the item goes in Uncertain.
- Each item appears in exactly one of Do today, Housekeeping, Waiting on others, or Later. Stalled, Unlinked PRs, Uncertain and Reviews I owe cut across the others and may reference the same item.
- Keep it concise: one line per item, two at most.

## 5. Factory recommendations

The "factory" is Claude running unattended against work from this report. Recommend only items that are **low priority, low effort, or low risk, and that Claude can finish without talking to a human.**

Eligible, for example:
- Fixing a failing lint, format or unit-test check on the user's own PR
- Rebasing the user's PR onto its base branch and resolving trivial conflicts
- Small, well-specified code changes, config changes, dependency bumps or doc updates
- Adding missing tests for code already written
- Adversarial code review (`/code-review`) of the user's own PRs or others' PRs, and addressing automated PR feedback (Copilot, linters, PR-plan bots)
- Adding a missing ticket key to a PR title or description, when the ticket is unambiguous
- Minor rewording of a PR description
- Implementing, committing and opening a PR for a low-priority ticket

Never recommend:
- Any human communication: tracker comments, status transitions on a person's behalf, replies to reviewers or teammates, Teams/Slack/email messages, review-nudge pings, approvals. The human always owns these. When an item needs both code and a message, recommend only the code part and leave the message in Do today.
- Merging, deploying, or force-pushing to a shared branch
- Anything touching production data
- Anything touching secrets, database grants or system access
- High-priority or GA-blocking work that needs judgement or design decisions

Format each as a ready-to-run task: `F1.`, `F2.`, …, each a self-contained instruction a fresh agent could run as written. Give the repo, the branch or PR link, what to do, and how to know it's done. For example:

```
F1. In org/api, on PR [org/api#231](…) (branch feat/BEAN-412-validator): fix the failing `eslint` check, commit, push to the same branch. Done when the lint check passes. Do not merge.
F2. Run /code-review on [org/web#88](…) and post nothing. Report findings back.
```

If nothing qualifies, print `None.` **Do not start any of them.** This skill stays read-only.

## 6. Close

After the report, end with exactly one question:

> Start on Do today #1, launch the factory recommendations, or launch all factory recommendations and work through Do today?

If the user's answer launches factory tasks, run each one as its own isolated background agent or session in its own worktree, never merging or force-pushing. Report each one's result when it finishes. Until the user answers, take no action.

## Guardrails

- **Read-only.** Never comment, transition, assign, label, approve, push or merge while building the report, however obvious the fix.
- Never invent a ticket, PR, person, comment or date. Anything missing goes in Uncertain.
- Never write credentials into either config file.
