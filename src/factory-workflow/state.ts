// One ticket's state as it moves through the stages, and how tickets wait for each other.

import { tickets } from './run-args'
import type { Finding, VerdictResult } from './schemas'

export type Outcome = 'merged' | 'ready' | 'needs-human' | 'stopped'

export interface TicketState {
  ticket: number
  pr: number | null
  /** Set by stop(): later stages are skipped. */
  done?: boolean
  outcome?: Outcome
  summary?: string
  reasons?: string[]
  /** Report-only fields carried on a stopped state. */
  waitedFor?: number[]
  worktree?: boolean
  worktreeKept?: boolean
  // Implement
  implementation?: string
  resumed?: boolean
  // Review
  findings?: Finding[]
  missingLenses?: string[]
  reviewedHead?: string
  // Fix
  fix?: string
  ciFailed?: string[]
  /** What GitHub said about a merge conflict; the ticket goes back through conflict resolution. */
  conflict?: string
  // Verdict
  waived?: string[]
  merge?: boolean
  verdict?: VerdictResult
  judgedHead?: string
}

export type Stage = (state: TicketState) => Promise<TicketState>

/** Stops this ticket's pipeline; later stages are skipped. `extra` carries report-only fields such as waitedFor. */
export const stop = (
  ticket: number,
  pr: number | null,
  outcome: Outcome,
  summary: string,
  reasons: string[] = [],
  extra: Partial<TicketState> = {},
): TicketState => ({ done: true, ticket, pr, outcome, summary, reasons, ...extra })

/**
 * Each ticket's outcome, for the tickets that wait on it (args.after). Settled with 'merged' as soon as the merge
 * lands (before cleanup), and otherwise with the final outcome when the ticket's chain ends, however it ends.
 */
export const finished: Record<number, Promise<Outcome>> = {}
export const settle: Record<number, (outcome: Outcome) => void> = {}
for (const n of tickets) finished[n] = new Promise(resolve => (settle[n] = resolve))
