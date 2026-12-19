import { local, PRIORITY } from '../agents'
import { escalationSummary, modelFor, NS, projectSection } from '../prompts'
import { BASE } from '../run-args'
import { FIX_SCHEMA } from '../schemas'
import { stop, type TicketState } from '../state'

/**
 * A PR that conflicts with the default branch: the implementer merges the default branch in, resolves the conflicts and
 * pushes. The merge commit changes the PR, so the ticket goes back through review, fix and verdict before merging.
 */
export async function resolveConflicts(state: TicketState, round: number): Promise<TicketState> {
  const { ticket, pr, conflict } = state
  const result = await local(PRIORITY.fix, () =>
    agent(
      `Conflict mode. Issue #${ticket}, PR #${pr}. The PR can't merge because it conflicts with ${BASE}. What GitHub reported: ` +
        `${conflict}\nMerge ${BASE} into the PR's branch, resolve the conflicts, and push, following your instructions.\n\n` +
        `${projectSection(ticket, { withSetup: true })}\n\n${escalationSummary()}\n\n` +
        `Push and return; don't wait for CI, the workflow does. If you stop, say why in your summary, as a sentence a human can ` +
        `act on: the workflow labels the PR and posts your reason for a human.`,
      {
        agentType: `${NS}ticket-implementer`,
        ...modelFor('fix'),
        phase: 'Fix',
        label: round === 1 ? `resolve conflicts #${ticket}` : `resolve conflicts #${ticket} (${round})`,
        schema: FIX_SCHEMA,
      },
    ),
  )
  if (!result || result.outcome === 'stopped') {
    return stop(ticket, pr, 'needs-human', `PR #${pr} conflicts with ${BASE}. ${result?.summary ?? 'The conflict agent failed before reporting.'}`)
  }
  log(`#${ticket}: merged ${BASE} into PR #${pr} and resolved the conflicts; reviewing it again`)
  // A fresh state: the earlier review, fix and verdict were for a head that no longer is the PR's.
  return { ticket, pr, implementation: state.implementation, resumed: state.resumed }
}
