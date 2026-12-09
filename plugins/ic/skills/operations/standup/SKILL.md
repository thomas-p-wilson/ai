---
name: standup
description: Personal standup plan. Reads the user's outstanding tickets (Jira, GitHub Issues, Trello, Linear, GitLab), pairs each with its open and closed pull requests, flags stalled work and factory-pipeline PRs waiting on a decision, and works out what to do today, plus what Claude could take on unattended. Use when the user types /ic:standup or asks "what should I work on today" (or similar: "what's on my plate", "plan my day").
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
  - Does your team run sprints in Jira? (yes / no). Sprint risk needs Jira's sprint dates; other trackers' sprints aren't read.
  - Are you ever on call in PagerDuty? (yes / no). Yes enables `sources.pagerduty`.
- Then ask in one plain message for the free-text fields the chosen trackers need: Jira site and project keys, GitHub orgs or repos (blank means "search everywhere I'm involved"), Trello board IDs and which lists mean done, Linear team, your timezone, and public holidays to skip. Teammates are optional: names are looked up from GitHub profiles (`gh api users/<login> --jq .name`) and Jira display names, so `team` is only for people those don't cover. Wait for the answer.
- Write `~/.local/claude/@intellect-collective/standup/config.json` (create the directory if needed), tell the user its path in one line, then continue to step 2. Never store tokens or passwords in it. Credentials come from the tools' own logins (`gh auth`, connectors) or environment variables (`TRELLO_KEY`, `TRELLO_TOKEN`).

A `role` field in an older config is ignored: role-based views of the team belong to `/ic:pulse`.

"Today" and business days use `prefs.timezone`. A business day is Monday to Friday, excluding `prefs.holidays`.

## 2. Gather

Use parallel subagents, one per configured source. A source that's unavailable (no connector, not logged in, 403) is **not** an error: record it for the Uncertain section and continue with the rest.

Each subagent returns **records, not a summary**: one record per ticket or PR with every field listed below, and comment and thread text quoted verbatim (trimmed to about 300 characters each), with author, date and, for review threads, file and line. The report's actions are built from that text; a paraphrase loses who said what about which file.

**Tickets:** everything assigned to the user that isn't done, plus anything they own that moved to done in the last `prefs.closedLookbackDays` days (default 14), because a ticket can still be open while its PR is merged. Fields: key/number, title, URL, status, priority, due date, sprint and sprint end, story points/estimate, blockers and "is blocked by" links, assignee, last status change, last comment (author, date, text), labels.

- Jira via the Atlassian connector, e.g. `assignee = currentUser() AND (statusCategory != Done OR resolved >= -14d)` within the configured projects.
- GitHub Issues: `gh search issues --assignee @me --state open --json number,title,url,repository,labels,updatedAt --limit 100`, plus `--state closed` with `closed:>=<lookback date>`, scoped with `--owner`/`--repo` when orgs or repos are configured. Then `gh issue view <N> --repo <R> --json body,comments,labels,milestone,assignees` for each.
- Trello cards where the user is a member, on the configured boards. "Done" means a card in one of the configured done lists.
- Linear (connector) and GitLab (`glab issue list --assignee=@me`) equivalents when configured.

**Pull requests (GitHub):**

1. List them:
   ```bash
   gh search prs --author @me --state open --json number,repository,url,updatedAt --limit 100
   gh search prs --author @me --state closed --closed ">=<lookback date>" --json number,repository,url --limit 100
   gh search prs --review-requested @me --state open --json number,repository,url,author,createdAt --limit 100
   ```
2. For each **open** PR, one call for the details:
   ```bash
   gh pr view <N> --repo <owner/repo> --json title,url,headRefName,baseRefName,body,isDraft,mergeable,reviewDecision,statusCheckRollup,labels,comments,reviews,commits,closingIssuesReferences,updatedAt
   ```
   and one GraphQL call for review threads, which `gh pr view` doesn't return:
   ```bash
   gh api graphql -F o=<owner> -F r=<repo> -F n=<N> -f query='query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){reviewThreads(first:100){nodes{isResolved path line comments(first:10){nodes{author{login} body createdAt}}}}}}}'
   ```
   Keep the unresolved threads only.
3. For **closed** PRs, the list fields are enough plus `gh pr view <N> --repo <R> --json state,mergedAt,closingIssuesReferences,headRefName`. Don't fetch threads or checks for them.
4. Also capture who else is waiting on each open PR: a teammate's PR based on its branch, or a ticket assigned to someone else that its ticket blocks.

With more than about 30 open PRs, run `gh api rate_limit` first. If the GraphQL budget can't cover every PR, fetch threads for the user's own open PRs and review requests first, skip the rest, and list what was skipped in Uncertain. Never report a PR as having no unresolved threads when you didn't fetch them.

**Factory-pipeline PRs.** For each repo that has the user's open PRs, read its pipeline config once, from the default branch:

```bash
gh api repos/<owner>/<repo>/contents/.claude/tickets.json --jq .content | base64 -d
```

A 404 means the repo has no factory pipeline. From the config, take `merge.humanLabel` (default `needs-human`) and `merge.readyLabel` (default `ready-to-merge`). A PR is a **pipeline PR** if it carries either label or has a comment starting with `<!-- pipeline-review:` or `<!-- pipeline-verdict -->`. The pipeline runs under the user's own GitHub login, so those comments look as if the user wrote them. They are the pipeline talking, not the user and not a reviewer. For a `needs-human` PR, capture the bullet list from its latest `<!-- pipeline-verdict -->` comment: those are the decisions the user owes.

**Incidents assigned to the user** (only when `sources.pagerduty` is enabled): via the PagerDuty connector, whether the user is on call today, and any open incident assigned to or acknowledged by them. Service-wide incidents that aren't theirs are `/ic:pulse`'s business, not this report's.

**Pairing:** link PRs to tickets by, in order of confidence: an explicit tracker link (Jira development panel, GitHub "closes #N" / linked issues, a Trello attachment), a ticket key in the branch name, then a key in the PR title or body. A PR that matches no ticket goes to **Unlinked PRs**. A PR whose candidate matches conflict, or that matches only loosely, goes to **Uncertain**. Never pick one.

## 3. Analyse

**Human activity.** Only activity by a person counts as movement. Ignore anything by:

- bots: logins ending in `[bot]`, or an author type of `Bot`;
- automation: Dependabot, Renovate, Copilot, CI or deploy notifiers, Jira automation;
- the factory pipeline: comments with a `pipeline-review` or `pipeline-verdict` marker.

**Stalled:** an in-flight item (ticket in progress or in review, or an open PR, including reviews requested of the user) with no human activity for **3 or more business days**. Human activity is a status change, a comment, a commit pushed, or a review submitted, by a person. A ticket counts as moved if its linked PR moved. Not-started backlog tickets are never stalled; they go to Later.

**Do today ordering.** Every item placed in Do today gets a tier, and the list is sorted by tier, then by tracker priority, then oldest first:

0. Open incidents assigned to the user. These go above everything else. If the user is on call, note it at the top of Do today, so deep work can be interrupted.
1. Overdue or due today, and sprint-end risk: only when Jira sprints are configured, any ticket in the active sprint that isn't done when the sprint ends within 2 business days.
2. Unblocking other people or the pipeline:
   - a `needs-human` pipeline PR: the user owes a decision, so quote its reasons;
   - a `ready-to-merge` pipeline PR: it only needs merging;
   - reviews the user owes;
   - the user's PR blocking a teammate's work;
   - a PR that's approved and green and only needs merging;
   - a ticket someone else is blocked on.
3. Tracker priority: urgent/critical, then high.
4. Cheap wins, batched into one line: merged-but-open tickets, small fixes, trivial review responses. Point to Housekeeping rather than repeating it.
5. Deep work last: the remaining item that needs the longest uninterrupted block.

Not everything belongs in Do today. Leave in-progress low-priority work and not-started tickets in **Later / not started** unless they fall in tier 0–3.

**Effort and risk** come from evidence: diff size, story points, labels, the ticket's own description. When placement depends on an estimate you made rather than read, say so in Uncertain.

## 4. Report

Print only the report. No preamble, no title line, no closing summary. Use these headings, in this order, and **leave out any section with nothing in it**:

```
## Do today
## Stalled
## Reviews I owe
## Waiting on others
## Housekeeping
## Later / not started
## Hand-offs
## Unlinked PRs
## Uncertain
```

If every section is empty, print `Nothing on your plate.` and stop.

What goes where:

- **Do today:** numbered, in tier order. One line each: link, then the concrete action.
  - A reviewer's comment gets the reviewer's name and what the comment is about.
  - A `needs-human` pipeline PR names the decision, from its verdict comment: "decide whether the new `zod` dependency in `package.json` is OK (escalated: dependencies)".
  - A `ready-to-merge` pipeline PR says "merge it".
- **Stalled:** item, days since the last human activity, what that activity was, and the specific next move.
- **Reviews I owe:** every open review request: link, author, age, and `→ Do today #N` if it's scheduled there.
- **Waiting on others:** the user's items blocked on someone: who, on what, since when.
- **Housekeeping:** tracker and PR hygiene the user must do: tickets to transition because their PR merged, PRs closed but ticket still in progress, stale branches of merged PRs, PRs missing a ticket key.
- **Later / not started:** the remainder, highest priority first.
- **Hand-offs:** see below.
- **Unlinked PRs:** the user's open and recently closed PRs with no ticket, each with why none matched.
- **Uncertain:** every unavailable source, ambiguous ticket↔PR match, missing field (no due date when sprint risk depends on one, unreadable CI), skipped lookup, and inference that affected placement. These go here and nowhere else. Don't hedge inline in other sections, and don't guess.

Rules for every line:

- Every ticket and PR is a clickable markdown link: `[BEAN-412](https://site.atlassian.net/browse/BEAN-412)`, `[org/repo#123](https://github.com/org/repo/pull/123)`.
- Actions are specific: "reply to Dana's question about the null-handling in `validator.ts`", never "address feedback"; "re-run the flaky `e2e-checkout` job", never "fix CI". If you can't be specific because the comment or log wasn't readable, the item goes in Uncertain.
- Each item appears in exactly one of Do today, Housekeeping, Waiting on others, or Later. Stalled, Reviews I owe, Hand-offs, Unlinked PRs and Uncertain cut across the others and may reference the same item.
- Keep it concise: one line per item, two at most.

## 5. Hand-offs

Work Claude could take on unattended. Recommend only items that are **low priority, low effort, or low risk, and that Claude can finish without talking to a human.** There are two kinds.

**`/ic:factory` tickets.** A ticket that is a GitHub issue, in a repo with a `.claude/tickets.json`, whose acceptance criteria are written out (`- [ ]` items): recommend the factory pipeline rather than a hand-written task. Group them per repo into one line, run from that repo's checkout:

```
H1. In org/api: /ic:factory 412 415 (implements, reviews and merges, or labels for you; you start it, since it merges).
```

Don't recommend tickets that already have an open PR, or that the repo's own eligibility rules would reject (missing criteria, open blockers).

**Tasks.** Everything else that qualifies, for example:

- Fixing a failing lint, format or unit-test check on the user's own PR
- Rebasing the user's PR onto its base branch and resolving trivial conflicts
- Small, well-specified code changes, config changes, dependency bumps or doc updates
- Adding missing tests for code already written
- Adversarial code review (`/code-review`) of the user's own PRs or others' PRs, and addressing automated PR feedback (Copilot, linters, PR-plan bots)
- Adding a missing ticket key to a PR title or description, when the ticket is unambiguous
- Minor rewording of a PR description
- Implementing, committing and opening a PR for a low-priority ticket that `/ic:factory` can't take (not a GitHub issue, or no `.claude/tickets.json`)

Never recommend:

- Any human communication: tracker comments, status transitions on a person's behalf, replies to reviewers or teammates, Teams/Slack/email messages, review-nudge pings, approvals. The human always owns these. When an item needs both code and a message, recommend only the code part and leave the message in Do today.
- Deciding a `needs-human` pipeline PR. That decision is exactly what the pipeline escalated to the user.
- Merging, deploying, or force-pushing to a shared branch
- Anything touching production data
- Anything touching secrets, database grants or system access
- High-priority or GA-blocking work that needs judgement or design decisions

Format each task as a ready-to-run instruction: `H1.`, `H2.`, …, numbered after any factory lines, each self-contained so a fresh agent could run it as written. Give the repo, the branch or PR link, what to do, and how to know it's done. For example:

```
H2. In org/api, on PR [org/api#231](…) (branch feat/BEAN-412-validator): fix the failing `eslint` check, commit, push to the same branch. Done when the lint check passes. Do not merge.
H3. Run /code-review on [org/web#88](…) and post nothing. Report findings back.
```

**Do not start any of them.** This skill stays read-only.

## 6. Close

After the report, end with exactly one question:

> Start on Do today #1, launch the hand-off tasks, or launch the hand-off tasks and work through Do today?

Leave out the hand-off options when there are none. `/ic:factory` lines are never launched from here: the user runs them.

If the user's answer launches hand-off tasks:

- Run each one as its own isolated background agent or session, in its own worktree, never merging or force-pushing.
- **Run at most 2 at a time**, starting the next as one finishes. Each worktree runs installs and tests, and more at once overloads the machine. If every task is in one repo whose `.claude/tickets.json` sets `concurrency.localChecks`, use that number instead.
- Report each one's result when it finishes.

Until the user answers, take no action.

## Guardrails

- **Read-only.** Never comment, transition, assign, label, approve, push or merge while building the report, however obvious the fix.
- Never invent a ticket, PR, person, comment or date. Anything missing goes in Uncertain.
- Never write credentials into either config file.
