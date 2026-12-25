// 4. Verdict: the agent judges CI, findings, criteria and post-review commits; escalation is matched here, in code

import { RATE_LIMIT_ATTEMPTS, withRetry } from '../agents'
import { CFG, isWaived } from '../config'
import { escalationsFrom, gate } from '../gate'
import { ciWait, code, fill, modelFor, NS, projectSection, ROOT_NOTE, RUNNER, worktree } from '../prompts'
import { REPO } from '../run-args'
import { FACTS_SCHEMA, VERDICT_SCHEMA } from '../schemas'
import type { TicketState } from '../state'

export async function verdict(state: TicketState): Promise<TicketState> {
  if (state.ciFailed) return { ...state, merge: false, reasons: state.ciFailed }
  const { ticket, pr, reviewedHead } = state
  const missingLenses = state.missingLenses ?? []
  const missingNote =
    missingLenses.length > 0
      ? `\n\nThese review lenses failed to post and count as unreviewed: ${missingLenses.join(', ')}. Decide block.`
      : ''
  const commandStep = CFG.escalation.command
    ? `4. From the worktree ${worktree(ticket)} (${ROOT_NOTE}), run ${code(fill(CFG.escalation.command, { pr, issue: ticket }))}. ` +
      'If it exits 0 and prints JSON with an "escalations" array, return that array exactly in command.escalations with ok true. ' +
      'Otherwise set ok false, escalations [] and put the exit code and last lines of output in error.'
    : '4. No escalation command is configured: return command as null.'
  const [decision, facts] = await parallel([
    () =>
      withRetry(
        `PR #${pr} closes issue #${ticket}. Decide whether it can be merged without a human, following your instructions. ` +
          `Escalation rules are checked separately; ignore them.\n\n` +
          `The pipeline reviews covered head ${reviewedHead}: their marker lines end ${code(`@${reviewedHead} -->`)}, and ` +
          `pipeline review comments with any other head are from earlier rounds. Commits after ${reviewedHead} were never ` +
          `reviewed: review that diff yourself, as described under "Commits after the review".${missingNote}\n\n` +
          `Waiting for CI: ${ciWait(pr!)}\n\n` +
          `${projectSection(ticket, { readOnly: true })}`,
        { agentType: `${NS}pr-verdict`, ...modelFor('verdict'), phase: 'Verdict', label: `verdict #${ticket}`, schema: VERDICT_SCHEMA },
      ),
    () =>
      withRetry(
        'Collect facts; do not judge them. Copy every value verbatim.\n' +
          `1. files: gh api repos/${REPO}/pulls/${pr}/files --paginate --jq '.[].filename'\n` +
          `2. prLabels: gh api repos/${REPO}/issues/${pr} --jq '.labels[].name'\n` +
          `3. issueLabels: gh api repos/${REPO}/issues/${ticket} --jq '.labels[].name'\n` +
          commandStep,
        { agentType: RUNNER, ...modelFor('verdict'), effort: 'low', phase: 'Verdict', label: `escalation facts #${ticket}`, schema: FACTS_SCHEMA },
      ),
  ])
  const matched = escalationsFrom(facts)
  const escalations = matched.filter(e => !isWaived(e.rule))
  const waived = matched.filter(e => isWaived(e.rule)).map(e => `${e.rule}: ${e.reason}`)
  if (waived.length) log(`#${ticket}: escalation waived for this run: ${waived.join('; ')}`)
  if (!decision) return { ...state, waived, merge: false, reasons: ['The verdict agent failed before reporting.', ...escalations.map(e => `Escalation (${e.rule}): ${e.reason}`)] }
  if (decision.rateLimited) log(`#${ticket}: verdict still rate limited after ${RATE_LIMIT_ATTEMPTS} attempts`)
  const { merge, reasons } = gate(decision, escalations)
  if (missingLenses.length > 0) reasons.push(`Review lenses that never posted: ${missingLenses.join(', ')}`)
  return { ...state, waived, merge: merge && missingLenses.length === 0, reasons, verdict: decision, judgedHead: decision.head }
}
