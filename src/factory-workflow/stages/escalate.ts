import { withRetry } from '../agents'
import { CFG } from '../config'
import { modelFor, RUNNER } from '../prompts'
import { REPO } from '../run-args'
import { ESCALATE_SCHEMA } from '../schemas'
import type { TicketState } from '../state'
import { waivedNote } from './finish'

/**
 * Every needs-human outcome with a PR ends here, whichever stage stopped: label the PR and post the reasons in one
 * <!-- pipeline-verdict --> comment, which /ic:standup quotes as the decisions the user owes.
 */
export async function escalate(state: TicketState): Promise<TicketState> {
  const { ticket, pr } = state
  const reasons = state.reasons?.length ? state.reasons : [state.summary ?? '']
  const done = await withRetry(
    `PR #${pr} (issue #${ticket}) in ${REPO} must not merge without a human. Do exactly this, nothing else:\n` +
      `1. gh pr edit ${pr} --repo ${REPO} --add-label ${CFG.merge.humanLabel}\n` +
      `2. Post one PR comment (gh pr comment ${pr} --repo ${REPO} --body-file <file>) starting with "<!-- pipeline-verdict -->", ` +
      `a "### Needs human review" heading, and these reasons as a bulleted list, then one line on what decision is needed:\n` +
      reasons.map(r => `- ${r}`).join('\n') +
      waivedNote(state) +
      `\nDo not change code, merge, or move the board card.`,
    { agentType: RUNNER, ...modelFor('merge'), effort: 'low', phase: 'Merge', label: `escalate #${ticket}`, schema: ESCALATE_SCHEMA },
  )
  const ok = done && done.labelled && done.commented
  if (!ok) log(`#${ticket}: labelling or commenting PR #${pr} for a human may have failed`)
  return { ...state, reasons, summary: ok ? state.summary : `${state.summary} Labelling or commenting PR #${pr} may have failed; check it.` }
}
