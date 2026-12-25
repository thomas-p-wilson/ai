// Run with: node --test tests/factory-workflow/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scenario, byTicket, SHA } from './harness.mjs'

const repo = { name: 'o/r', defaultBranch: 'main' }
const one = (extra = {}) => ({ tickets: [7], config: {}, repo, ...extra })

async function single(o, args = one()) {
  const r = await scenario(args, o)
  assert.equal(r.results.length, 1)
  return { ...r, result: r.results[0] }
}

// --- The happy path ------------------------------------------------------------

test('a clean ticket is implemented, reviewed, merged and cleaned up', async () => {
  const { result, order } = await single()
  assert.equal(result.outcome, 'merged')
  assert.equal(result.pr, 107)
  assert.equal(result.worktreeKept, false)
  assert.deepEqual(result.reasons, [])
  for (const step of ['implement #7', 'correctness #7', 'security #7', 'verify comments #7', 'ci #7', 'verdict #7', 'merge #7', 'clean up #7']) {
    assert.ok(order.includes(step), `${step} ran`)
  }
  assert.ok(!order.includes('escalate #7'))
})

test('the merge is pinned to the commit the verdict judged', async () => {
  const { prompts } = await single()
  const merge = prompts['merge #7'][0]
  assert.ok(merge.includes(`expected_head_sha=${SHA(7)}`))
  assert.ok(merge.includes('--match-head-commit'))
  assert.ok(!merge.includes('--add-label'), "the merge agent doesn't label; escalate() does")
})

test('the CI time limit reaches the CI and verdict prompts', async () => {
  let { prompts } = await single()
  assert.ok(prompts['ci #7'][0].includes('60 minutes'))
  assert.ok(prompts['verdict #7'][0].includes('60 minutes'))
  ;({ prompts } = await single({}, one({ config: { ci: { timeoutMinutes: 90 } } })))
  assert.ok(prompts['ci #7'][0].includes('90 minutes'))
})

// --- Review --------------------------------------------------------------------

const lensesRun = order => ['correctness', 'security', 'performance', 'tests', 'conventions'].filter(k => order.includes(`${k} #7`))

test('three lenses run by default, with performance and conventions folded into correctness and tests', async () => {
  const { order, prompts } = await single()
  assert.deepEqual(lensesRun(order), ['correctness', 'security', 'tests'])
  assert.match(prompts['correctness #7'][0], /Also cover performance: N\+1 queries/)
  assert.match(prompts['tests #7'][0], /Also cover project conventions/)
  assert.doesNotMatch(prompts['security #7'][0], /Also cover/)
})

test('a folded lens turned back on runs on its own and leaves its host lens alone', async () => {
  const config = { review: { lenses: [{ key: 'performance', enabled: true }, { key: 'conventions', append: 'ADRs for decisions.' }] } }
  const { result, order, prompts } = await single({}, one({ config }))
  assert.equal(result.outcome, 'merged')
  assert.deepEqual(lensesRun(order), ['correctness', 'security', 'performance', 'tests', 'conventions'])
  assert.doesNotMatch(prompts['correctness #7'][0], /Also cover/)
  assert.doesNotMatch(prompts['tests #7'][0], /Also cover/)
  assert.match(prompts['conventions #7'][0], /ADRs for decisions\./)
})

test('a folded lens disabled outright is not folded either', async () => {
  const config = { review: { lenses: [{ key: 'performance', enabled: false }] } }
  const { order, prompts } = await single({}, one({ config }))
  assert.deepEqual(lensesRun(order), ['correctness', 'security', 'tests'])
  assert.doesNotMatch(prompts['correctness #7'][0], /performance/i)
})

test('enabled: true is only for built-in lenses', async () => {
  const config = { review: { lenses: [{ key: 'accessibility', enabled: true }] } }
  await assert.rejects(scenario(one({ config })), /review\.lenses\[0\] needs focus, append, enabled: false$/m)
})

test('nits alone never start a fix round', async () => {
  const { result, order } = await single({ severity: 'nit' })
  assert.equal(result.outcome, 'merged')
  assert.ok(!order.some(l => l.startsWith('fix #')), 'no fix agent')
  assert.ok(order.includes('ci #7'), 'CI is still awaited')
})

test('a should-fix finding starts a fix round that leaves the nits', async () => {
  const { prompts } = await single()
  assert.match(prompts['fix #7'][0], /blocking and should-fix findings.*leave the nits/s)
})

test('scripted gh steps run on the lean gh-runner agent; the judging and coding agents keep their own', async () => {
  const { opts } = await single()
  for (const step of ['head #7', 'verify comments #7', 'ci #7', 'escalation facts #7', 'merge #7', 'clean up #7']) {
    assert.equal(opts[step][0].agentType, 'ic:gh-runner', step)
  }
  assert.equal(opts['implement #7'][0].agentType, 'ic:ticket-implementer')
  assert.equal(opts['correctness #7'][0].agentType, 'ic:pr-reviewer')
  assert.equal(opts['verdict #7'][0].agentType, 'ic:pr-verdict')
  const blocked = await single({ block: [7] })
  assert.equal(blocked.opts['escalate #7'][0].agentType, 'ic:gh-runner')
})

test('a lens that fails to post once is re-run and the ticket still merges', async () => {
  const { result, order } = await single({ lensFails: { security: 1 } })
  assert.equal(result.outcome, 'merged')
  assert.equal(order.filter(l => l === 'security #7').length, 2)
  assert.equal(order.filter(l => l === 'correctness #7').length, 1, 'lenses that posted are not re-run')
})

test('a lens that never posts escalates', async () => {
  const { result, order } = await single({ lensFails: { security: 5 } })
  assert.equal(result.outcome, 'needs-human')
  assert.match(result.reasons.join(), /never posted: security/)
  assert.ok(order.includes('escalate #7'))
})

test("a marker for an older head doesn't count as posted", async () => {
  const { result } = await single({ staleSecurity: true }, one({ tickets: [1] }))
  assert.equal(result.outcome, 'needs-human')
  assert.match(result.reasons.join(), /never posted: security/)
})

// --- Stops and escalations -----------------------------------------------------

for (const [name, o, reason] of [
  ['CI that never finishes', { ciStuck: true }, /CI did not finish.*still pending/],
  ['a fix agent that stops', { fixStop: true }, /SEC-1/],
  ['a merge that fails', { mergeFail: true }, /approving review/],
  ['a verdict that names no head', { noHead: true }, /did not report which commit/],
  ['an implementer that stops after opening a PR', { implStop: [7], implStopPr: true, implWorktree: true }, /DB credentials/],
  ['an escalation rule match', { files: ['.github/workflows/ci.yml'] }, /Escalation \(ci\)/],
]) {
  test(`${name} escalates with the reason, keeping the worktree`, async () => {
    const { result, prompts } = await single(o)
    assert.equal(result.outcome, 'needs-human')
    assert.match(result.reasons.join(' | '), reason)
    assert.equal(result.worktreeKept, true)
    assert.match(prompts['escalate #7'][0], reason, 'the escalation comment carries the reason')
  })
}

test('the fix agent is not asked to label the PR itself', async () => {
  const { prompts } = await single({ fixStop: true })
  assert.ok(!prompts['fix #7'][0].includes('label the PR'))
})

test('an implementer that stops before a PR is not escalated', async () => {
  const { result, order } = await single({ implStop: [7], implWorktree: true })
  assert.equal(result.outcome, 'stopped')
  assert.equal(result.pr, null)
  assert.equal(result.worktreeKept, true)
  assert.ok(!order.includes('escalate #7'))
})

test('an unreadable head stops without reviewing', async () => {
  const { result, order } = await single({ headFail: true }, one({ tickets: [1] }))
  assert.equal(result.outcome, 'stopped')
  assert.ok(!order.some(l => l.startsWith('correctness')))
})

test('a closed PR stops', async () => {
  const { result } = await single({ closed: [1] }, one({ tickets: [1], resume: { 1: 9 } }))
  assert.equal(result.outcome, 'stopped')
  assert.match(result.summary, /closed/)
})

test('CI that stays red after the fix rounds escalates; a flaky first run is fixed', async () => {
  const r = await scenario({ tickets: [1, 2], repo, config: {} }, { ciFails: { 1: 2, 2: 3 } })
  const t = byTicket(r.results)
  assert.equal(t[1].outcome, 'merged')
  assert.equal(t[2].outcome, 'needs-human')
  assert.match(t[2].reasons.join(), /CI still failing after 3 CI runs/)
})

// --- Merge conflicts -----------------------------------------------------------

test('a merge conflict is resolved, reviewed again and merged', async () => {
  const { result, order, prompts } = await single({ conflicts: { 7: 1 } })
  assert.equal(result.outcome, 'merged')
  const resolve = order.indexOf('resolve conflicts #7')
  assert.ok(resolve > order.indexOf('merge #7'), 'resolved after the merge hit the conflict')
  for (const step of ['correctness #7', 'verdict #7', 'merge #7']) {
    assert.equal(order.filter(l => l === step).length, 2, `${step} ran again`)
    assert.ok(order.lastIndexOf(step) > resolve)
  }
  assert.match(prompts['resolve conflicts #7'][0], /merge conflict between base and head/)
  assert.match(prompts['merge #7'][0], /outcome "conflict"/)
  assert.ok(!order.includes('escalate #7'))
})

test("CI that doesn't run because the PR conflicts is resolved, not escalated", async () => {
  const { result, order } = await single({ ciConflict: { 7: 1 } })
  assert.equal(result.outcome, 'merged')
  assert.ok(order.indexOf('resolve conflicts #7') < order.indexOf('verdict #7'), 'the stale head never reached the verdict')
})

test('a conflict agent that stops escalates with its reason', async () => {
  const { result, prompts } = await single({ conflicts: { 7: 1 }, conflictStop: true })
  assert.equal(result.outcome, 'needs-human')
  assert.match(result.reasons.join(), /conflicts with main.*retry policy/)
  assert.match(prompts['escalate #7'][0], /retry policy/)
})

test('conflicts that keep coming back escalate after two rounds', async () => {
  const { result, order } = await single({ conflicts: { 7: 9 } })
  assert.equal(result.outcome, 'needs-human')
  assert.match(result.reasons.join(), /still conflicts with main after 2 rounds/)
  assert.deepEqual(order.filter(l => l.startsWith('resolve conflicts')), ['resolve conflicts #7', 'resolve conflicts #7 (2)'])
  assert.equal(order.filter(l => l === 'merge #7').length, 3)
})

test('a resumed PR is told to resolve conflicts before review', async () => {
  const { prompts } = await single({}, one({ resume: { 7: 88 } }))
  assert.match(prompts['resume #7'][0], /merge conflicts with main, resolve them/)
})

test("a dependent ticket waits for a blocker's conflict to be resolved and merged", async () => {
  const r = await scenario({ tickets: [1, 2], repo, config: {}, after: { 2: [1] } }, { conflicts: { 1: 1 } })
  assert.ok(r.results.every(x => x.outcome === 'merged'))
  assert.ok(r.order.lastIndexOf('merge #1') < r.order.indexOf('implement #2'))
})

// --- Waived escalations (--waive) ---------------------------------------------

test('a waived escalation rule no longer stops the merge, and is recorded', async () => {
  const files = ['package.json', 'src/a.ts']
  let { result } = await single({ files })
  assert.equal(result.outcome, 'needs-human', 'without --waive, dependencies escalate')
  let prompts
  ;({ result, prompts } = await single({ files }, one({ escalation: { waive: ['dependencies'] } })))
  assert.equal(result.outcome, 'merged')
  assert.deepEqual(result.waived, ['dependencies: changes package.json'])
  assert.match(prompts['merge #7'][0], /pipeline-waived[\s\S]*dependencies: changes package\.json/)
})

test('a waiver covers only the rules named', async () => {
  const { result, prompts } = await single(
    { files: ['package.json', 'db/migrations/001.sql'] },
    one({ escalation: { waive: ['dependencies'] } }),
  )
  assert.equal(result.outcome, 'needs-human')
  assert.match(result.reasons.join(), /Escalation \(migrations\)/)
  assert.doesNotMatch(result.reasons.join(), /Escalation \(dependencies\)/)
  assert.deepEqual(result.waived, ['dependencies: changes package.json'])
  assert.match(prompts['escalate #7'][0], /Escalations waived for this run[\s\S]*package\.json/)
})

test('with merging off, the ready comment lists the waived escalations', async () => {
  const { result, prompts } = await single(
    { files: ['package.json'] },
    one({ config: { merge: { enabled: false } }, escalation: { waive: ['dependencies'] } }),
  )
  assert.equal(result.outcome, 'ready')
  assert.match(prompts['mark ready #7'][0], /Escalations waived for this run[\s\S]*package\.json/)
})

test('a clean run reports no waivers', async () => {
  const { result, prompts } = await single({}, one({ escalation: { waive: ['dependencies'] } }))
  assert.deepEqual(result.waived, [])
  assert.ok(!prompts['merge #7'][0].includes('pipeline-waived'))
})

test('--waive all waives every waivable rule, but never ci', async () => {
  const files = ['package.json', 'db/migrations/001.sql', '.github/workflows/ci.yml']
  const { result, logs } = await single({ files }, one({ escalation: { waive: ['all'] } }))
  assert.equal(result.outcome, 'needs-human')
  assert.deepEqual(
    result.reasons.filter(r => r.startsWith('Escalation')),
    ['Escalation (ci): changes .github/workflows/ci.yml'],
  )
  assert.deepEqual(result.waived, ['dependencies: changes package.json', 'migrations: changes db/migrations/001.sql'])
  assert.match(logs[0], /waived for this run: every escalation rule that can be waived \(not ci, escalation-check, escalation-command\)/)
})

test('--waive all covers rules a repo adds, and lets the PR merge', async () => {
  const config = { escalation: { rules: [{ name: 'auth', paths: ['src/auth/**'] }] } }
  const { result } = await single({ files: ['src/auth/login.ts', 'package.json'] }, one({ config, escalation: { waive: ['all'] } }))
  assert.equal(result.outcome, 'merged')
  assert.deepEqual(result.waived, ['dependencies: changes package.json', 'auth: changes src/auth/login.ts'])
})

test('--waive all still escalates a failed escalation check', async () => {
  const { result } = await single({ files: [] }, one({ escalation: { waive: ['all'] } }))
  assert.equal(result.outcome, 'needs-human')
  assert.match(result.reasons.join(), /Escalation \(escalation-check\)/)
})

test('with an escalation command, a rule name only it reports can be waived', async () => {
  const config = { escalation: { command: 'check {pr}' } }
  const { result } = await single({}, one({ config, escalation: { waive: ['new-dependency'] } }))
  // The fake facts agent doesn't run the command, so the PR still escalates for that, which can't be waived.
  assert.equal(result.outcome, 'needs-human')
  assert.match(result.reasons.join(), /Escalation \(escalation-command\)/)
})

// --- Ordering ------------------------------------------------------------------

test('a dependent ticket starts only after the one it waits for merges', async () => {
  const r = await scenario({ tickets: [3, 1, 2], repo, config: {}, after: { 3: [1] } })
  assert.ok(r.results.every(x => x.outcome === 'merged'))
  assert.ok(r.order.indexOf('merge #1') < r.order.indexOf('implement #3'))
  assert.deepEqual(byTicket(r.results)[3].waitedFor, [], 'waitedFor lists only blockers that failed')
})

test("a ticket whose blocker didn't merge is not started, transitively", async () => {
  const r = await scenario({ tickets: [1, 2, 3], repo, config: {}, after: { 2: [1], 3: [2] } }, { block: [1] })
  const t = byTicket(r.results)
  assert.equal(t[1].outcome, 'needs-human')
  for (const n of [2, 3]) {
    assert.equal(t[n].outcome, 'stopped')
    assert.match(t[n].summary, /Not started/)
    assert.equal(t[n].worktreeKept, false)
    assert.ok(!r.order.includes(`implement #${n}`))
  }
})

test('with merging off, the PR is marked ready and dependents wait', async () => {
  const r = await scenario({ tickets: [1, 2], repo, config: { merge: { enabled: false } }, after: { 2: [1] } })
  const t = byTicket(r.results)
  assert.equal(t[1].outcome, 'ready')
  assert.ok(r.order.includes('mark ready #1') && !r.order.includes('merge #1'))
  assert.equal(t[2].outcome, 'stopped')
})

test('a resumed ticket starts at review on its existing PR', async () => {
  const r = await scenario({ tickets: [5, 6], repo, config: {}, resume: { 5: 88 } })
  const t = byTicket(r.results)
  assert.equal(t[5].pr, 88)
  assert.equal(t[5].resumed, true)
  assert.ok(r.order.includes('resume #5') && !r.order.includes('implement #5'))
  assert.ok(r.prompts['security #5'][0].includes(`@${SHA(5)} -->`), 'reviewers mark the head they reviewed')
})

test('at most concurrency.localChecks agents run local checks at once', async () => {
  let r = await scenario({ tickets: [1, 2, 3, 4, 5], repo, config: {} })
  assert.ok(r.results.every(x => x.outcome === 'merged'))
  assert.equal(r.maxLocal, 2)
  r = await scenario({ tickets: [1, 2, 3, 4], repo, config: { concurrency: { localChecks: 1 } } })
  assert.equal(r.maxLocal, 1)
})

// --- Argument and config validation ------------------------------------------

for (const [name, args, message] of [
  ['no repo', { tickets: [1], config: {} }, /needs args\.repo/],
  ['"all" alongside named rules', { tickets: [1], repo, config: {}, escalation: { waive: ['all', 'dependencies'] } }, /don't name others with it/],
  ['an escalation rule called "all"', { tickets: [1], repo, config: { escalation: { rules: [{ name: 'all', paths: ['x'] }] } } }, /"all" is reserved/],
  ['tickets that are not a list', { tickets: '12', repo, config: {} }, /expects args \{ tickets/],
  ['waiving the ci rule after tickets.json overrides it', { tickets: [1], repo, config: { escalation: { rules: [{ name: 'ci', paths: ['ci/**'] }] } }, escalation: { waive: ['ci'] } }, /"ci" can't be waived/],
  ['a ticket listed twice', { tickets: [1, 1], repo, config: {} }, /listed twice/],
  ['a dependency cycle', { tickets: [1, 2, 3], repo, config: {}, after: { 1: [3], 2: [1], 3: [2] } }, /loop/],
  ['a dependency outside the run', { tickets: [1, 2], repo, config: {}, after: { 1: [9] } }, /isn't in this run/],
  ['waiving the ci rule', { tickets: [1], repo, config: {}, escalation: { waive: ['ci'] } }, /"ci" can't be waived/],
  ['waiving a failed escalation check', { tickets: [1], repo, config: {}, escalation: { waive: ['escalation-check'] } }, /can't be waived/],
  ['waiving an unknown rule', { tickets: [1], repo, config: {}, escalation: { waive: ['deps'] } }, /"deps" isn't an escalation rule/],
  ['waiving a disabled rule', { tickets: [1], repo, config: { escalation: { rules: [{ name: 'migrations', enabled: false }] } }, escalation: { waive: ['migrations'] } }, /isn't an escalation rule/],
  ['a waiver list that is not an array', { tickets: [1], repo, config: {}, escalation: { waive: 'dependencies' } }, /must be an array of rule names/],
  ['a CI time limit out of range', { tickets: [1], repo, config: { ci: { timeoutMinutes: 2 } } }, /timeoutMinutes must be a whole number from 5 to 1440/],
]) {
  test(`rejects ${name}`, async () => {
    await assert.rejects(scenario(args), message)
  })
}

test('an unknown config section is logged and ignored', async () => {
  const r = await scenario({ tickets: [1], repo, config: { nonsense: {} } })
  assert.equal(r.results[0].outcome, 'merged')
  assert.ok(r.logs.some(l => l.includes('ignoring unknown section "nonsense"')))
})
