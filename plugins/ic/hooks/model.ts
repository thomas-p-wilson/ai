import type { AgentRow, AgentStatus, Phase, Run } from '../types'

export const PHASES: readonly Phase[] = ['Implement', 'Review', 'Fix', 'Verdict', 'Merge']

/** The factory's own agents, whatever namespace the plugin is installed under. */
const FACTORY_AGENTS = /(^|:)(ticket-implementer|pr-reviewer|pr-verdict)$/

/**
 * A factory agent's label is `<step> #<ticket>[ (<round>)]` ("implement #12",
 * "ci fix #12 (2)"). The engine hands it over as the spawn's description; when
 * it doesn't, the first `#N` in the prompt and the agent type stand in.
 */
export function parseLabel(
  description: string,
  prompt: string,
  subagentType: string,
): { ticket: string; step: string } {
  const m = /^(.*?)\s*#(\d+)\s*(.*)$/.exec(description.trim())
  if (m) {
    const step = `${m[1] ?? ''} ${m[3] ?? ''}`.trim()
    return { ticket: m[2] ?? '?', step: step || 'agent' }
  }
  const t = /#(\d+)/.exec(prompt)
  const step = description.trim() || subagentType.replace(/^.*:/, '') || 'agent'
  return { ticket: t?.[1] ?? '?', step }
}

export function phaseOf(step: string, subagentType: string): Phase {
  const s = step.toLowerCase()
  if (/^(implement|resume)\b/.test(s) || /ticket-implementer$/.test(subagentType)) {
    return /^(fix|ci|resolve conflicts)\b/.test(s) ? 'Fix' : 'Implement'
  }
  if (/^(fix|ci|resolve conflicts)\b/.test(s)) return 'Fix'
  if (/^(verdict|escalation facts)\b/.test(s) || /pr-verdict$/.test(subagentType)) return 'Verdict'
  if (/^(merge|mark ready|escalate|clean up)\b/.test(s)) return 'Merge'
  return 'Review'
}

export function isFactoryAgent(subagentType: string): boolean {
  return FACTORY_AGENTS.test(subagentType)
}

export type TicketView = {
  ticket: string
  phase: Phase
  running: number
  done: number
  failed: number
  outcome?: 'merged' | 'ready' | 'needs human'
  current: string
  /** No agent has started for it yet. */
  queued?: boolean
}

/** The run's tickets as the Workflow call listed them (`args.tickets`), in the order they start. */
export function plannedTickets(input: unknown): string[] {
  let args = (input as { args?: unknown } | null)?.args
  if (typeof args === 'string') {
    try {
      args = JSON.parse(args)
    } catch {
      return []
    }
  }
  const list = Array.isArray(args) ? args : (args as { tickets?: unknown } | null)?.tickets
  return Array.isArray(list) ? list.map(t => String(t)).filter(t => /^\d+$/.test(t)) : []
}

/**
 * Every ticket: the planned ones in their implementation order (those with no
 * agent yet queued), then any others in the order their first agent started.
 */
export function ticketsOf(run: Run | undefined, planned: readonly string[] = []): TicketView[] {
  const byTicket = new Map<string, AgentRow[]>(planned.map(t => [t, []]))
  for (const a of run?.agents ?? []) {
    const list = byTicket.get(a.ticket) ?? []
    list.push(a)
    byTicket.set(a.ticket, list)
  }
  return [...byTicket.entries()].map(([ticket, agents]): TicketView => {
    if (agents.length === 0) {
      return { ticket, phase: 'Implement', running: 0, done: 0, failed: 0, current: 'queued', queued: true }
    }
    const latest = agents.reduce((a, b) => (b.index > a.index ? b : a))
    const count = (s: AgentStatus) => agents.filter(a => a.status === s).length
    const doneStep = (re: RegExp) => agents.some(a => a.status === 'done' && re.test(a.step))
    const outcome = agents.some(a => /^escalate\b/.test(a.step))
      ? 'needs human'
      : doneStep(/^mark ready\b/)
        ? 'ready'
        : doneStep(/^merge\b/)
          ? 'merged'
          : undefined
    const running = agents.filter(a => a.status === 'running')
    return {
      ticket,
      phase: latest.phase,
      running: running.length,
      done: count('done'),
      failed: count('failed'),
      outcome,
      current: (running[running.length - 1] ?? latest).step,
    }
  })
}

/** Five marks, one per phase: past ones full, the current one ringed while it runs. */
export function dots(t: TicketView): string {
  if (t.queued) return PHASES.map(() => '○').join('')
  const at = PHASES.indexOf(t.phase)
  const finished = t.outcome !== undefined && t.running === 0
  return PHASES.map((_, i) =>
    i < at || (i === at && (finished || t.running === 0)) ? '●' : i === at ? '◉' : '○',
  ).join('')
}

export function runTotals(run: Run): { agents: number; running: number; failed: number } {
  return {
    agents: run.agents.length,
    running: run.agents.filter(a => a.status === 'running').length,
    failed: run.agents.filter(a => a.status === 'failed').length,
  }
}
