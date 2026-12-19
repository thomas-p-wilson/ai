// The built script starts with this, rendered as a plain object literal (the Workflow tool requires one).
export const meta = {
  name: 'factory-workflow',
  description: 'Implement, review, fix and merge (or escalate) each chosen ticket, one pipeline per ticket, driven by the repo\'s .claude/tickets.json',
  whenToUse:
    'Started by /ic:factory with args = { tickets: [12, 34], config: <.claude/tickets.json contents>, repo: { name: "owner/repo", defaultBranch: "main" }, concurrency?: { localChecks: 2 }, after?: { "34": [12] }, resume?: { "12": 88 }, escalation?: { waive: ["dependencies"] or ["all"] } }',
  phases: [
    { title: 'Implement', detail: 'claim, worktree, branch, code, tests, PR, or pick up an existing PR (at most concurrency.localChecks at once, in ticket order, after the tickets each waits for have merged)' },
    { title: 'Review', detail: 'one adversarial reviewer per lens, posting to the PR' },
    { title: 'Fix', detail: 'address findings and push (local checks), wait for CI, repeat on failure' },
    { title: 'Verdict', detail: 'CI, findings, acceptance criteria, escalation rules' },
    { title: 'Merge', detail: 'serialised: update branch on GitHub, CI, merge; then teardown hooks and worktree removal; or label for a human' },
  ],
} satisfies WorkflowMeta
