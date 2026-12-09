---
name: pulse
description: Outward-facing situational brief. What's happening around the user's services and team: production incidents and alerts, security vulnerabilities, failing default-branch CI, urgent or unassigned tickets, team PR flow and sprint health, with the dots connected across sources. Use when the user asks "what's going on", "anything on fire", "what changed overnight", "how's the team doing", or wants an overview of incidents, alerts, vulns or team status across repos and boards. Read-only. Not for the user's own work queue; that's /ic:standup.
---

# /ic:pulse

What's happening around you, prioritized, with the dots connected.

**Not the same as `/ic:standup`:** `/ic:pulse` looks outward at the services, repos and team you're part of. `/ic:standup` covers your own tickets and PRs and plans your day. The rule: anything assigned to you or written by you belongs to `/ic:standup`; anything about the services or team as a whole belongs here. So this skill doesn't list your review requests, your PRs or your tickets.

## Arguments

- `<project>`: which configured project to brief on. Optional; see "Choosing the project".
- `focus <area>` / `unfocus <area>`: add or remove a standing focus area (a service, feature or path, in the user's words) in the journal, confirm in one line, and stop.
- Anything else: a question about one area ("what's going on with checkout?"). Run the brief as usual, lead with that area, and record it as a recent topic.

## Files

Everything lives in `~/.local/claude/@intellect-collective/pulse/`. Create the directory if it's missing.

| File | Holds | Format |
|---|---|---|
| `{project}/config.json` | the project's repos, Jira project, sources, role, QA label | `config.example.json` next to this skill |
| `repos.json` | a registry **shared across all projects**, keyed by `org/repo`: `pagerdutyServiceIds`, `dynatraceServiceIds`, `jiraBoards` | `repos.example.json` next to this skill |
| `{project}/journal.json` | when the last brief ran, standing focus areas, recent topics | below |

Missing `repos.json` means `{}`. A repo with no entry, or a missing field, simply has nothing to fetch or correlate on that axis; that isn't an error.

Identity and timezone fall back to the standup config (`~/.local/claude/@intellect-collective/standup/config.json`: `identity`, `prefs.timezone`) when the project config doesn't set them. Detect the GitHub login with `gh api user --jq .login` if neither has it.

### The journal

```json
{
  "lastInquiry": "2026-12-08T09:12:00-05:00",
  "focus": [{ "area": "billing webhooks", "since": "2026-12-01" }],
  "recentTopics": [{ "topic": "checkout latency", "at": "2026-12-07" }]
}
```

`pulse` keeps this file up to date. It's local state, not an action on any service, so writing it doesn't break the read-only rule.

- **After every brief:** set `lastInquiry` to now.
- **When the user asks about an area:** in the arguments or in a follow-up question about the brief, add it to `recentTopics`. Keep at most 10 topics, drop any older than 14 days, and don't add duplicates.
- **On `focus` and `unfocus`:** add or remove the area in `focus`. Focus areas stay until removed.

A missing journal means `{"lastInquiry": null, "focus": [], "recentTopics": []}`.

## Setup

**Choosing the project.** With a `<project>` argument, use it. Otherwise:

1. Get the current repo with `gh repo view --json nameWithOwner`, if you're in one.
2. Use the project whose `repos` list contains it. If exactly one matches, go on.
3. Otherwise ask. Use AskUserQuestion with up to four projects, most recently briefed first (by `lastInquiry`). If there are more, ask in a sentence and list them all.

**No config for the chosen project, or no projects at all: set one up before anything else.** Work out what you can and ask only for the rest.

- **Detect first, and confirm rather than ask:**
  - **Repos:** start with the current repo.
  - **Jira project:** the connector's projects that match the repo name.
  - **PagerDuty services:** the connector's services whose names match a repo.
  - **Identity and timezone:** from the standup config.
- **Ask with AskUserQuestion, in one call:**
  - Role: developer, lead, QA, manager or PM.
  - Is Dynatrace in use? Yes means asking for the management zone.
- **Ask in one plain message:**
  - the project name (default: the repo name);
  - any other repos;
  - the Jira project key, if none was detected;
  - for QA, the label that marks a PR ready for testing.
- **Write the files.** Write `{project}/config.json`. Add the confirmed PagerDuty, Dynatrace and Jira IDs to `repos.json`, merging per repo and never removing other entries.
- **Hand over.** Tell the user both paths in one line, then go on.

Never store tokens or passwords in either file.

## Window

`since` is `lastInquiry` from the journal. If there's none, use the previous Monday at 09:00 in the user's timezone.

The window only limits **what changed**:

- merges;
- new issues;
- Jira movement;
- newly opened alerts and problems;
- default-branch CI runs.

**What's broken now is always shown, however old:**

- open incidents;
- open Dynatrace problems;
- open high or critical vulnerabilities;
- workflows currently failing on the default branch.

An incident opened last week and still open belongs in the brief.

## Gather

Use parallel subagents, one per source. A missing or failing source is reported as unavailable, never as an error, and never as "nothing found". Each subagent returns records with the fields below, not a summary.

**GitHub**, for each repo in the project's `repos`:

```bash
# Team flow: open PRs
gh pr list --repo <R> --state open --limit 100 \
  --json number,title,url,author,isDraft,createdAt,updatedAt,reviewRequests,reviews,labels,comments
# Merged in the window, for correlation (fetch a PR's files only when correlating it)
gh pr list --repo <R> --state merged --search "merged:>=<since date>" --limit 100 --json number,title,url,author,mergedAt
# Issues opened in the window
gh issue list --repo <R> --state all --search "created:>=<since date>" --limit 100 --json number,title,url,author,labels,createdAt
# Default-branch CI: latest runs per workflow
gh run list --repo <R> --branch <default branch> --limit 50 \
  --json workflowName,displayTitle,url,status,conclusion,createdAt,headSha,attempt
# Security alerts (403 or 404: "no access" for that repo)
gh api "repos/<R>/dependabot/alerts?state=open&per_page=100"
gh api "repos/<R>/code-scanning/alerts?state=open&per_page=100"
gh api "repos/<R>/secret-scanning/alerts?state=open&per_page=100"
```

Get the default branch from `gh repo view <R> --json defaultBranchRef`. From the runs:

- **Currently failing:** the latest completed run of the workflow failed.
- **Flaky:** the workflow failed and then passed on the same commit (`headSha`) within the window.

**Jira** (Atlassian connector): `project = <jiraProject> AND (priority in (Highest, High) OR updated >= "<since>") ORDER BY priority`. Note what's new, what moved, and urgent tickets with no assignee. When the board runs sprints, also get the active sprint's dates and its remaining versus completed work.

**PagerDuty** (connector): incidents on the union of `pagerdutyServiceIds` across the project's repos. Fetch everything still open, plus anything opened or resolved in the window. If no repo has any service IDs, the line is "PagerDuty: no services configured".

**Dynatrace** (when `sources.dynatrace.managementZone` is set): problems in that management zone that are still open, plus any opened in the window. When the zone isn't set, the line is "Dynatrace: not configured".

## Synthesize: triage and correlation, not aggregation

**Human activity**, as in `/ic:standup`, is the only thing that counts as movement:

- **Bots don't count:** logins ending in `[bot]`, or an author type of `Bot`.
- **Automation doesn't count:** Dependabot, Renovate, Copilot, CI or deploy notifiers, Jira automation.
- **Factory-pipeline comments don't count:** those with a `pipeline-review` or `pipeline-verdict` marker.

**Team flow:**

- **What counts:**
  - ignore drafts and bot-authored PRs, such as Dependabot's;
  - leave the user's own PRs out of every list (they belong to `/ic:standup`), but include them in totals.
- **What to show:**
  - PRs waiting on a review for more than one business day;
  - PRs with no human activity for more than two business days;
  - teammates' factory-pipeline PRs labelled `needs-human` (the repo's `.claude/tickets.json` names the label; default `needs-human`). They're blocked on a person's decision.

**Base priority tiers.** The role lens below reorders these and adds emphasis, but never removes a tier or hides a fact:

1. Open incidents and production problems, including ones assigned to the user. `/ic:standup` schedules the user's own response; this brief shows the wider picture.
2. Open vulnerabilities of high or critical severity, and any open secret-scanning alert.
3. Default-branch CI that's failing now, then flaky workflows.
4. Movement on P1 and P2 Jira tickets, and urgent tickets with no assignee.
5. Team flow (as defined above).
6. Team health: sprint risk (remaining work against the days left), and a one-line "team pulse".
7. Everything else, collapsed into a two-line "Also happening".

**Role lens.** Read `role` from the project config, defaulting to `developer`. Same sweep, different emphasis:

- **developer:** lead with
  - incidents and problems on the project's services;
  - default-branch CI;
  - vulns;
  - recent merges that line up with an alert or a new bug.
- **lead:** lead with
  - team flow;
  - team health;
  - incidents;
  - vulns.
- **QA:** lead with
  - PRs carrying `qa.readyLabel`, oldest first;
  - bugs and defects opened in the window;
  - failing and flaky default-branch CI.

  With no `qa.readyLabel` set, say so in one line instead of guessing which PRs are ready.
- **manager:** lead with
  - team health;
  - incidents;
  - vulns.
- **PM:** lead with delivery: Jira movement, anything blocking delivery, and changes in flow a stakeholder would care about. Keep code detail to a minimum.

**Correlate across sources.** `repos.json` is the join key:

- A PagerDuty incident's service ID or a Dynatrace problem's entity ID matches a repo's `pagerdutyServiceIds` or `dynatraceServiceIds`, which gives the repo.
- A Jira ticket's board matches a repo's `jiraBoards`.

Chain them: repo ↔ a merge in the window before the alert started ↔ the alert ↔ the ticket. For example, "problem in X at 2am; X merged PR #N at 6pm yesterday; looks related to BEAN-123". A merge after the alert started can't have caused it. Label correlations as correlations, not conclusions.

**Journal awareness.** Call out anything that touches a `focus` area or a `recentTopics` entry, saying which: "the billing webhooks you're focused on changed last night in PR #N" or "checkout, which you asked about Tuesday, has a new incident".

## Output

`# Pulse — <date> (changes since <since>)`, then the tier sections in the role's order, with correlations marked ⚡ and focus or topic hits marked 🔎. "Also happening" goes last. Leave out empty tiers. Put unavailable sources on one final line. Keep the whole brief under about 40 lines.

Close with one line pointing to `/ic:standup` for planning the user's own day. Don't recommend a personal first move here. Then update the journal.

## Guardrails

- **Read-only against every service.** Never ack, comment, assign, transition or label, even when the fix is obvious. Recommend; act only on explicit follow-up. The only files it writes are its own config during setup, `repos.json` during setup, and the journal.
- The role lens reorders and reframes; the underlying facts are the same for every member of the team. Never let it drop a tier: a manager still sees a critical vuln, just lower down.
- Never invent an incident, alert, PR, person or date. Anything that couldn't be read goes on the unavailable line.
