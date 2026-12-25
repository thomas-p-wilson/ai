// Runs plugins/ic/workflows/factory-workflow.js with a fake agent() so the
// workflow's own control flow (ordering, retries, gating, escalation) can be
// tested without spawning agents or touching GitHub.
//
// The fake answers each agent by its label ("implement #7", "ci #7", ...).
// Options (`o`) make particular agents fail in particular ways.
import fs from 'node:fs'

const SRC = new URL('../../plugins/ic/workflows/factory-workflow.js', import.meta.url)
const src = fs.readFileSync(SRC, 'utf8').replace('export const meta', 'const meta')
const AsyncFn = Object.getPrototypeOf(async function () {}).constructor
const run = new AsyncFn('args', 'agent', 'pipeline', 'parallel', 'log', 'phase', src)

export const LENSES = ['correctness', 'security', 'performance', 'tests', 'conventions']
export const SHA = n => String(n).padStart(40, 'a')

const sleep = ms => new Promise(r => setTimeout(r, ms))
const parallel = thunks => Promise.all(thunks.map(t => t().catch(() => null)))
// Agents that run local installs, tests or hooks, and so count against concurrency.localChecks.
const HEAVY = /^(implement|resume|fix|ci fix|resolve conflicts)/

/**
 * Run the workflow once. Returns { results, order, prompts, opts, logs, maxLocal }:
 * order is every agent label in call order, prompts and opts map a label to its
 * prompts and agent options (in call order), and maxLocal is the most local-check agents seen at once.
 *
 * Options:
 *   implStop: [tickets]      implementer stops instead of opening a PR
 *   implStopPr: true         ...after opening a PR
 *   implWorktree: bool       ...leaving its worktree (default false)
 *   severity: 'nit'          every reviewer's one finding has this severity (default should-fix)
 *   lensFails: {lens: n}     that reviewer fails to post n times
 *   staleSecurity: true      only an old head's security marker is on the PR
 *   headFail: true           the PR head can't be read
 *   closed: [tickets]        the PR is closed
 *   ciFails: {ticket: n}     CI is red the first n times
 *   ciStuck: true            CI never finishes
 *   fixStop: true            the fix agent stops
 *   block: [tickets]         the verdict blocks
 *   noHead: true             the verdict names no head
 *   mergeFail: true          the merge agent can't merge
 *   conflicts: {ticket: n}   the merge hits a conflict the first n times
 *   ciConflict: {ticket: n}  CI doesn't run the first n times, because the PR conflicts
 *   conflictStop: true       the conflict agent stops
 */
export async function scenario(args, o = {}) {
  const order = [], prompts = {}, optsBy = {}, logs = [], posted = {}, ciRuns = {}, merges = {}, ciConflicts = {}
  let active = 0, maxLocal = 0
  const agent = async (prompt, opts) => {
    const l = opts.label
    order.push(l); (prompts[l] ??= []).push(prompt); (optsBy[l] ??= []).push(opts)
    const t = Number(l.match(/#(\d+)/)?.[1])
    const heavy = HEAVY.test(l)
    if (heavy) maxLocal = Math.max(maxLocal, ++active)
    try {
      await sleep(/^(implement|resume)/.test(l) ? 30 : heavy ? 15 : 5)
      if (/^(implement|resume)/.test(l)) {
        if (o.implStop?.includes(t)) return { outcome: 'stopped', pr: o.implStopPr ? 100 + t : null, branch: null, worktree: o.implWorktree ?? false, summary: 'Setup failed: needs DB credentials.' }
        return { outcome: 'pr_opened', pr: args.resume?.[t] ?? 100 + t, branch: 'b', worktree: true, summary: 'impl' }
      }
      if (l.startsWith('head')) return o.headFail ? { sha: 'oops', state: 'open' } : { sha: SHA(t), state: o.closed?.includes(t) ? 'closed' : 'open' }
      const lens = LENSES.find(k => l.startsWith(k + ' '))
      if (lens) {
        const key = `${t}:${lens}`
        posted[key] = (posted[key] ?? 0) + 1
        return { posted: posted[key] > (o.lensFails?.[lens] ?? 0), findings: [{ id: `${lens}-1`, severity: o.severity ?? 'should-fix', location: 'a:1', summary: 's' }] }
      }
      if (l.startsWith('verify comments')) {
        const live = LENSES.filter(k => (posted[`${t}:${k}`] ?? 0) > (o.lensFails?.[k] ?? 0))
          .filter(k => !(o.staleSecurity && k === 'security'))
        return { checked: true, markers: [...live.map(k => `${k}@${SHA(t)}`), 'security@' + 'b'.repeat(40)] }
      }
      if (l.startsWith('resolve conflicts')) return o.conflictStop ? { outcome: 'stopped', summary: 'Both sides rewrite the retry policy; pick one.' } : { outcome: 'pushed', summary: 'Resolved src/a.ts.' }
      if (/^(fix|ci fix)/.test(l)) return o.fixStop ? { outcome: 'stopped', summary: 'Finding SEC-1 needs a product decision.' } : { outcome: 'pushed', summary: l }
      if (l.startsWith('ci #')) {
        ciConflicts[t] = (ciConflicts[t] ?? 0) + 1
        if (ciConflicts[t] <= (o.ciConflict?.[t] ?? 0)) return { green: false, stuck: true, conflicting: true, failures: [{ name: 'no checks', summary: 'no CI checks ran on the current head' }] }
        if (o.ciStuck) return { green: false, stuck: true, failures: [{ name: 'deploy-preview', summary: 'still pending after 60 minutes' }] }
        ciRuns[t] = (ciRuns[t] ?? 0) + 1
        return ciRuns[t] <= (o.ciFails?.[t] ?? 0) ? { green: false, failures: [{ name: 'unit', summary: 'boom' }] } : { green: true, failures: [] }
      }
      if (l.startsWith('verdict')) {
        const block = o.block?.includes(t)
        return { decision: block ? 'block' : 'merge', head: o.noHead ? '' : SHA(t), ciGreen: true, unresolvedBlocking: block ? ['X'] : [], unresolvedShouldFix: [], acceptanceCriteria: [{ criterion: 'a', met: true, evidence: 'x' }], reasons: block ? ['bad'] : [] }
      }
      if (l.startsWith('escalation facts')) return { files: o.files ?? ['src/a.ts'], prLabels: [], issueLabels: [], command: null }
      if (l.startsWith('merge')) {
        merges[t] = (merges[t] ?? 0) + 1
        if (merges[t] <= (o.conflicts?.[t] ?? 0)) return { outcome: 'conflict', summary: 'HTTP 422: merge conflict between base and head' }
      }
      if (l.startsWith('merge')) return o.mergeFail ? { outcome: 'needs-human', summary: 'Branch protection requires an approving review.' } : { outcome: 'merged', summary: 'merged.' }
      if (l.startsWith('mark ready')) return { outcome: 'ready', summary: 'Labelled ready-to-merge.' }
      if (l.startsWith('clean up')) return { removed: true, hookFailures: [], summary: 'done' }
      if (l.startsWith('escalate')) return { labelled: true, commented: true }
      throw new Error('fake agent: unknown label ' + l)
    } finally {
      if (heavy) active--
    }
  }
  const out = await run(args, agent, null, parallel, m => logs.push(m), () => {})
  return { results: out.results, order, prompts, opts: optsBy, logs, maxLocal }
}

export const byTicket = results => Object.fromEntries(results.map(r => [r.ticket, r]))
