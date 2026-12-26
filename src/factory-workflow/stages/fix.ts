// 3. Fix: address findings and push (local checks), then wait for CI (GitHub only); repeat on CI failure

import { local, PRIORITY, withRetry } from '../agents'
import { boardSection, ciWait, code, modelFor, NS, projectSection, RUNNER } from '../prompts'
import { BASE, REPO } from '../run-args'
import { CI_SCHEMA, FIX_SCHEMA } from '../schemas'
import { stop, type TicketState } from '../state'

export const CI_ATTEMPTS = 3

export async function fix(state: TicketState): Promise<TicketState> {
  const { ticket, pr, reviewedHead } = state
  const prNo = pr!
  const tail =
    `\n\n${projectSection(ticket)}\n\n${boardSection(ticket, ['add'])}\n\n` +
    `Push your fixes and return; don't wait for CI, the workflow does. If you stop, say why in your summary, as a sentence a human can act on: the workflow labels the PR and posts your reason for a human.`
  const opts = { agentType: `${NS}ticket-implementer`, ...modelFor('fix'), phase: 'Fix' }
  const summaries: string[] = []
  // Nits stay in the review comments for a human reader; they never start a fix round on their own. With nothing above a
  // nit and every lens posted, there's nothing to answer: go straight to CI.
  const actionable = (state.findings ?? []).filter(f => f.severity !== 'nit').length
  let prompt: string | null =
    actionable === 0 && (state.missingLenses ?? []).length === 0
      ? null
      : `Fix mode. Issue #${ticket}, PR #${pr}. The pipeline reviewers have posted their comments on head ${reviewedHead}: ` +
        `the ones whose marker line ends ${code(`@${reviewedHead} -->`)}. Pipeline review comments with any other head are from ` +
        `earlier rounds; ignore them. Address their blocking and should-fix findings, following your instructions; leave ` +
        `the nits.${tail}`
  for (let round = 1; round <= CI_ATTEMPTS; round++) {
    if (prompt) {
      const p = prompt
      const result = await local(PRIORITY.fix, () =>
        agent(p, { ...opts, label: round === 1 ? `fix #${ticket}` : `ci fix #${ticket} (${round})`, schema: FIX_SCHEMA }),
      )
      if (!result || result.outcome === 'stopped') {
        return stop(ticket, pr, 'needs-human', result?.summary ?? 'The fix agent failed before reporting.')
      }
      summaries.push(result.summary)
    }
    const ci = await withRetry(
      `Wait for CI on PR #${pr} in ${REPO}'s current head and report the result. Change nothing.\n` +
        `1. ${ciWait(prNo)}\n` +
        `2. If every check passed (skipped counts as passed), return green true and no failures.\n` +
        `3. If no check appeared, or checks were still pending at the time limit, return green false and stuck true, with each ` +
        `pending check (or "no checks") as a failure. Then run gh api repos/${REPO}/pulls/${pr} --jq .mergeable_state ` +
        `(if it prints unknown, wait 10 seconds and run it again, up to 3 times) and set conflicting true only if it printed dirty.\n` +
        `4. Otherwise return green false and, for each failing check, its name and a short summary of why it failed: ` +
        `read gh run view <run-id> --repo ${REPO} --log-failed and quote the decisive lines (error, failing test, file:line).`,
      { agentType: RUNNER, ...modelFor('fix'), effort: 'low', phase: 'Fix', label: `ci #${ticket}${round > 1 ? ` (${round})` : ''}`, schema: CI_SCHEMA },
    )
    // If CI couldn't be read, carry on: the verdict checks CI itself and blocks unless it is green.
    if (!ci || ci.rateLimited || ci.green) return { ...state, fix: summaries.join(' ') }
    if (ci.stuck && ci.conflicting) {
      // GitHub doesn't run pull_request checks on a PR that conflicts with its base: resolve the conflict, not the code.
      log(`#${ticket}: CI didn't run because PR #${pr} conflicts with ${BASE}`)
      return { ...state, conflict: `CI didn't run on PR #${pr} because it has merge conflicts with ${BASE}.` }
    }
    if (ci.stuck) {
      // No checks, or checks that never finish: a code fix won't help.
      const why = ci.failures.map(f => `${f.name}: ${f.summary}`).join('; ') || 'no checks finished'
      log(`#${ticket}: CI never finished (${why})`)
      return { ...state, fix: summaries.join(' '), ciFailed: [`CI did not finish on the PR's head: ${why}`] }
    }
    const failing = ci.failures.map(f => `- ${f.name}: ${f.summary}`).join('\n') || '- (no failure details were reported)'
    log(`#${ticket}: CI failed (${ci.failures.map(f => f.name).join(', ') || 'unknown'}), round ${round}/${CI_ATTEMPTS}`)
    if (round === CI_ATTEMPTS) {
      return { ...state, ciFailed: ci.failures.map(f => `CI still failing after ${CI_ATTEMPTS} CI runs with fixes between them: ${f.name}: ${f.summary}`) }
    }
    prompt =
      `CI mode. Issue #${ticket}, PR #${pr}. These checks failed on the PR's current head:\n${failing}\n` +
      `Reproduce each failure locally where you can, fix it, and push, following your instructions. If a failure is ` +
      `outside this PR (flaky infrastructure, an unrelated broken test on ${BASE}), stop instead.${tail}`
  }
  throw new Error('unreachable: the last CI round always returns')
}
