// 1. Implement, or pick up the PR a previous run (or a human) left

import { local, PRIORITY } from '../agents'
import { CFG } from '../config'
import { boardSection, code, escalationSummary, modelFor, NS, projectSection } from '../prompts'
import { AFTER, BASE, RESUME } from '../run-args'
import { IMPLEMENT_SCHEMA } from '../schemas'
import { finished, stop, type TicketState } from '../state'

export async function implement(n: number): Promise<TicketState> {
  const deps = AFTER[n] ?? []
  if (deps.length > 0) {
    log(`#${n}: waiting for ${deps.map(d => `#${d}`).join(', ')} to merge`)
    const outcomes = await Promise.all(deps.map(d => finished[d]))
    const failed = deps.map((d, i) => ({ d, outcome: outcomes[i] })).filter(x => x.outcome !== 'merged')
    if (failed.length > 0) {
      const which = failed.map(x => `#${x.d} (${x.outcome})`).join(', ')
      log(`#${n}: not started, because ${which} didn't merge`)
      return stop(n, null, 'stopped', `Not started: it waits for ${which}, which didn't merge. Nothing was changed for this ticket.`, [], {
        waitedFor: failed.map(x => x.d),
      })
    }
  }

  const resumePr = RESUME[n]
  const impl = await local(PRIORITY.implement, () =>
    agent(
      resumePr
        ? `Resume mode. Issue #${n}, PR #${resumePr}. Pick up the existing PR, following your instructions. ` +
            `If it has merge conflicts with ${BASE}, resolve them as in conflict mode before you return. ` +
            `Remove these labels from the PR if it has them: ${code(CFG.merge.humanLabel)}, ${code(CFG.merge.readyLabel)}.\n\n` +
            `${projectSection(n, { withSetup: true })}\n\n${boardSection(n, ['review', 'show'])}\n\nIf you stop, say why in your summary, as a sentence a human can act on: the workflow labels the PR and posts your reason for a human.`
        : `Implement mode. Issue #${n}. Implement the issue and open a PR, following your instructions.\n\n` +
            `${projectSection(n, { withSetup: true })}\n\n${escalationSummary()}\n\n` +
            `${boardSection(n, ['start', 'review', 'ready', 'add', 'show'])}\n\n` +
            `If you stop, say why in your summary, as a sentence a human can act on: the workflow labels the PR and posts your reason for a human.`,
      {
        agentType: `${NS}ticket-implementer`,
        ...modelFor('implement'),
        phase: 'Implement',
        label: resumePr ? `resume #${n}` : `implement #${n}`,
        schema: IMPLEMENT_SCHEMA,
      },
    ),
  )
  if (!impl) {
    return stop(n, resumePr ?? null, 'stopped', `The ${resumePr ? 'resume' : 'implementer'} agent failed before reporting; its worktree may exist.`, [], {
      worktree: true,
    })
  }
  if (impl.outcome !== 'pr_opened' || !impl.pr) {
    return stop(n, impl.pr, impl.pr ? 'needs-human' : 'stopped', impl.summary, [], { worktree: impl.worktree ?? impl.pr != null })
  }
  log(resumePr ? `#${n}: picked up PR #${impl.pr}` : `#${n}: PR #${impl.pr} opened`)
  return { ticket: n, pr: impl.pr, implementation: impl.summary, resumed: !!resumePr }
}
