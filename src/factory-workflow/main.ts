// Entry point. The build renders meta.ts as the script's `export const meta`, inlines this module and everything it
// imports, and ends the script with `return await main()`.

import { CFG, describeWaivers } from './config'
import { BASE, REPO, RESUME, tickets } from './run-args'
import { escalate } from './stages/escalate'
import { finish } from './stages/finish'
import { fix } from './stages/fix'
import { implement } from './stages/implement'
import { resolveConflicts } from './stages/resolve-conflicts'
import { review } from './stages/review'
import { verdict } from './stages/verdict'
import { settle, stop, type Stage, type TicketState } from './state'

/** How many times one ticket's merge conflicts are resolved (each followed by a fresh review) before it goes to a human. */
const CONFLICT_ROUNDS = 2

const STAGES: readonly Stage[] = [review, fix, verdict, finish]

/** One ticket's whole chain. Tickets run alongside each other; the local-checks limiter and args.after order them. */
async function runTicket(n: number): Promise<TicketState> {
  let state: TicketState | null = null
  try {
    state = await implement(n)
    for (let round = 1; !state.done; round++) {
      for (const stage of STAGES) {
        if (state.done || state.conflict) break
        // stop() builds a fresh state, so carry the verdict's waived escalations through to the comment and result.
        const { waived }: TicketState = state
        state = await stage(state)
        if (waived && !state.waived) state = { ...state, waived }
      }
      if (!state.conflict) break
      if (round > CONFLICT_ROUNDS) {
        state = stop(n, state.pr, 'needs-human', `PR #${state.pr} still conflicts with ${BASE} after ${CONFLICT_ROUNDS} rounds of resolving it: ${state.conflict}`)
        break
      }
      state = await resolveConflicts(state, round)
    }
    if (state.outcome === 'needs-human' && state.pr) state = await escalate(state)
    return state
  } finally {
    // A promise settles once, so this is a no-op for a ticket that already settled as merged.
    settle[n]!(state?.done ? state.outcome! : 'stopped')
  }
}

export interface TicketResult {
  ticket: number
  pr: number | null
  outcome: string | undefined
  summary: string | undefined
  reasons: string[]
  resumed: boolean
  waitedFor: number[]
  waived: string[]
  worktreeKept: boolean
}

export async function main(): Promise<{ results: TicketResult[] }> {
  log(
    `${REPO} → ${BASE}. Lenses: ${CFG.lenses.map(l => l.key).join(', ')}. Board: ${CFG.board.type}. ` +
      `Merge: ${CFG.merge.enabled ? CFG.merge.method : `off (label ${CFG.merge.readyLabel})`}. ` +
      `Local checks: at most ${CFG.localChecks} at once; tickets start in order ${tickets.map(t => `#${t}`).join(', ')}.` +
      (describeWaivers() ? ` Escalation rules waived for this run: ${describeWaivers()}.` : ''),
  )

  const results = await parallel(tickets.map(n => () => runTicket(n)))

  return {
    results: results.map((r, i): TicketResult => {
      if (r) {
        return {
          ticket: r.ticket,
          pr: r.pr,
          outcome: r.outcome,
          summary: r.summary,
          reasons: r.reasons ?? [],
          resumed: !!RESUME[r.ticket],
          waitedFor: r.waitedFor ?? [],
          waived: r.waived ?? [],
          worktreeKept: r.outcome === 'merged' ? !!r.worktreeKept : (r.worktree ?? r.pr != null),
        }
      }
      const t = tickets[i]!
      const s = stop(t, RESUME[t] ?? null, 'stopped', 'The pipeline crashed for this ticket.')
      return { ...s, outcome: s.outcome, summary: s.summary, reasons: s.reasons ?? [], resumed: !!RESUME[t], waitedFor: [], waived: [], worktreeKept: true }
    }),
  }
}
