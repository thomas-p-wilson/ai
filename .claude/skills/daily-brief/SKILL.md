---
name: daily-brief
description: Jarvis-style morning brief. Use when the user starts their day, asks what's going on, or wants an overview of PRs, issues/tickets, vulns, alerts/incidents, etc across repos/boards/etc. Read-only; prioritized and cross-correlated, never a firehose.
---

# /daily-brief

One brief at logon: everything that moved, prioritized, with the dots connected.

## Setup

- If `~/.local/claude/skills/daily-brief` directory does not exist, create it
- If no `{{project}}` argument supplied, use AskUserQuestion to determine which project to examine. Determine projects by listing directories in `~/.local/claude/skills/daily-brief`
- If no project directories exist yet, or the selected project has no `config.json`: tell the user to create `~/.local/claude/skills/daily-brief/{{project}}/config.json`, point them at `config.example.json` (next to this skill file) for the format, and stop — don't guess at repos/handles/role
- Read `~/.local/claude/skills/daily-brief/{{project}}/config.json` (repos + jiraProject + sources + identity + role + roster + basic prefs — see `config.example.json` for the exact shape)
- Read `~/.local/claude/skills/daily-brief/repos.json` — a registry **shared across all projects**, keyed by `org/repo`, holding each repo's `pagerdutyServiceIds` / `dynatraceServiceIds` / `jiraBoards` (see `repos.example.json`). If it doesn't exist yet, treat it as `{}` rather than erroring. Resolve every name in the project's `repos` list against this registry; a repo with no matching entry (or a missing field) simply has nothing to fetch/correlate on that axis — not an error
- Read `~/.local/claude/skills/daily-brief/{{project}}/journal.json` (current focus, recent inquiries). If it doesn't exist yet, treat it as empty (`{"lastInquiry": null, "focus": []}`) — it's populated as the user interacts, not part of initial setup
- **Freshness window:** since last inquiry. If no previous inquiry, then since previous Monday 09:00 local

## Gather (parallel subagents, one per source; a missing/failing source is reported as "unavailable", never an error)

- **GitHub, per repo in the project's `repos` list** (`gh`): open PRs + review-requested
  for the user's handle; issues created in window; `gh api /repos/{{repo}}/dependabot/alerts?state=open`
  and code-scanning alerts (403 → "no access, skipping").
- **Jira** (Atlassian MCP): JQL `project = {{jiraProject}} AND (priority in (Highest, High) OR updated >= <window>) ORDER BY priority` — note new, moved, unassigned-urgent.
- **PagerDuty** (MCP; scope = the union of `pagerdutyServiceIds` across the project's
  repos, resolved via `repos.json`): incidents in window. No repo in the project has
  any PagerDuty service IDs → skip with "PagerDuty: no services configured", not an error.
- **Dynatrace** (if `sources.dynatrace.managementZone` set): open problems in that
  management zone; no access configured → one line "Dynatrace: not configured".

## Synthesize — the value is triage + correlation, not aggregation

Base priority tiers (the **role lens** below reorders/emphasizes these — it never
removes a tier or hides a fact; the data is identical for every role, only the
framing differs, and the full un-curated view is always one ask away):

1. Prod alerts / open incidents
2. New vulns severity ≥ high
3. PRs waiting on **the user's** review; the user's PRs with new activity
4. PRs waiting on **any** review for longer than one day
5. P1/P2 Jira movement; unassigned urgents
6. Team health: PRs idle >2 days across the squad/team; sprint/burndown risk; unassigned urgents; open incidents; roster/adoption status. Add a one-line "team pulse"
7. Everything else — collapse to a two-line "Also happening"

**Role lens (from the profile `Role`; default = developer if unset).** Same
sweep, different emphasis and an added role section:

- **developer** - lead with:
  * PRs blocked on your review
  * Your PRs with new activity
  * CI red on your branches
  * Vulns in areas you own
  * Your Jira tickets.
- **lead** - lead with:
  * Team health
  * PRs waiting on your review
  * PRs waiting on any review
  * Your PRs with new activity
  * CI red on your branches
  * Vulns in areas you own
  * Your Jira tickets
- **QA** — lead with:
  * PRs in-testing / ready for QA
  * Defect (Bug/Defects) intake
  * Release-candidate readiness
  * Failing/flaky tests
  * Coverage gaps.
- **manager** — lead with:
  * Team health
  * Vulns in areas you own
- **PM** — lead with:
  * Delivery: Jira movement, blockers to delivery, stakeholder-relevant flow changes; least code detail.

**Correlate across sources** using `repos.json` as the join key: a PagerDuty
incident's service ID or a Dynatrace problem's entity ID matches a repo's
`pagerdutyServiceIds`/`dynatraceServiceIds` → that repo; a Jira ticket's board
matches a repo's `jiraBoards` → that repo. Chain repo ↔ merge in window ↔ alert
↔ ticket ("problem in X at 2am; X merged PR #N yesterday; looks related to
BEAN-nnn"). Label correlations as correlations, not conclusions.

**Journal awareness:** flag changes touching areas the user recently inquired
about or listed as current focus ("the flow you asked about Tuesday changed last
night in PR #N").

**Roster nudge (managers):** if the profile role is manager and the project
config has `roster` with members with `onboarding` ≠ `complete`, add one line
("2 teammates invited but not yet onboarded") to the "Also happening" section.

## Output

`# Morning brief — <date> (window: <since>)` then tier sections, correlations
called out with ⚡, "Also happening" last, and a closing **Suggested first move**
one-liner. Whole brief under ~40 lines.

## Guardrails

- **Strictly read-only.** Never ack, comment, assign, transition, or label — even
  if the fix is obvious. Recommend; act only on explicit follow-up.
- Personalization (incl. the role lens) reorders and reframes; the underlying
  facts are identical for every squad member. Never let the role lens
  drop a tier — a manager still sees a critical vuln, just lower in their view.