---
name: pulse
description: Outward-facing situational brief. What's happening around the user's services and team: production incidents and alerts, security vulnerabilities, urgent or unassigned tickets, team PR flow and sprint health, with the dots connected across sources. Use when the user asks "what's going on", "anything on fire", "what changed overnight", "how's the team doing", or wants an overview of incidents, alerts, vulns or team status across repos and boards. Read-only. Not for the user's own work queue; that's /ic:standup.
---

# /ic:pulse

What's happening around you, prioritized, with the dots connected.

**Not the same as `/ic:standup`:** `/ic:pulse` looks outward at the services, repos and team you're part of. `/ic:standup` covers your own tickets and PRs and plans your day. The rule: anything assigned to you or written by you belongs to `/ic:standup`; anything about the services or team as a whole belongs here. So this skill doesn't list your review requests, your PRs, your CI or your tickets.

## Setup

- If `~/.local/claude/@intellect-collective/pulse` directory does not exist, create it
- If no `{{project}}` argument supplied, use AskUserQuestion to determine which project to examine. Determine projects by listing directories in `~/.local/claude/@intellect-collective/pulse`
- If no project directories exist yet, or the selected project has no `config.json`: tell the user to create `~/.local/claude/@intellect-collective/pulse/{{project}}/config.json`, point them at `config.example.json` (next to this skill file) for the format, and stop — don't guess at repos/handles/role
- Read `~/.local/claude/@intellect-collective/pulse/{{project}}/config.json` (repos + jiraProject + sources + identity + role + roster + basic prefs — see `config.example.json` for the exact shape)
- Read `~/.local/claude/@intellect-collective/pulse/repos.json` — a registry **shared across all projects**, keyed by `org/repo`, holding each repo's `pagerdutyServiceIds` / `dynatraceServiceIds` / `jiraBoards` (see `repos.example.json`). If it doesn't exist yet, treat it as `{}` rather than erroring. Resolve every name in the project's `repos` list against this registry; a repo with no matching entry (or a missing field) simply has nothing to fetch/correlate on that axis — not an error
- Read `~/.local/claude/@intellect-collective/pulse/{{project}}/journal.json` (current focus, recent inquiries). If it doesn't exist yet, treat it as empty (`{"lastInquiry": null, "focus": []}`) — it's populated as the user interacts, not part of initial setup
- **Freshness window:** since last inquiry. If no previous inquiry, then since previous Monday 09:00 local

## Gather (parallel subagents, one per source; a missing/failing source is reported as "unavailable", never an error)

- **GitHub, per repo in the project's `repos` list** (`gh`): PRs merged in window (for
  correlation); all open PRs with their age, last activity and review state (for team
  flow); issues created in window; `gh api /repos/{{repo}}/dependabot/alerts?state=open`
  and code-scanning alerts (403 → "no access, skipping").
- **Jira** (Atlassian MCP): JQL `project = {{jiraProject}} AND (priority in (Highest, High) OR updated >= <window>) ORDER BY priority` — note new, moved, unassigned-urgent. Plus the active sprint's burndown when the board has sprints.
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
3. P1/P2 Jira movement; unassigned urgents
4. Team flow: PRs waiting on any review for longer than one day; PRs idle >2 days across the squad/team
5. Team health: sprint/burndown risk; roster/adoption status. Add a one-line "team pulse"
6. Everything else — collapse to a two-line "Also happening"

Incidents and alerts appear here even when they're assigned to the user. `/ic:standup`
schedules the user's own response to them; this brief shows the wider picture.

**Role lens (from the profile `Role`; default = developer if unset).** Same
sweep, different emphasis and an added role section:

- **developer** - lead with:
  * Incidents and problems on services in the project's repos
  * Vulns in those repos
  * Recent merges that line up with an alert or a new bug
- **lead** - lead with:
  * Team flow (PRs waiting on review, idle PRs)
  * Team health
  * Incidents
  * Vulns
- **QA** — lead with:
  * PRs in-testing / ready for QA
  * Defect (Bug/Defects) intake
  * Release-candidate readiness
  * Failing/flaky tests on the default branch
  * Coverage gaps.
- **manager** — lead with:
  * Team health
  * Incidents
  * Vulns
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

`# Pulse — <date> (window: <since>)` then tier sections, correlations
called out with ⚡, "Also happening" last. Whole brief under ~40 lines. Close
with one line pointing to `/ic:standup` for planning the user's own day. Don't
recommend a personal first move here.

## Guardrails

- **Strictly read-only.** Never ack, comment, assign, transition, or label — even
  if the fix is obvious. Recommend; act only on explicit follow-up.
- Personalization (incl. the role lens) reorders and reframes; the underlying
  facts are identical for every squad member. Never let the role lens
  drop a tier — a manager still sees a critical vuln, just lower in their view.
