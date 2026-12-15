import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { AgentRow, Run } from '../types'
import { PHASES, dots, isFactoryAgent, parseLabel, phaseOf, plannedTickets, runTotals, ticketsOf } from './model'

const PANE = 'factory-card'
// Change the tag when Run or AgentRow change shape: what an earlier version
// stored outlives a reload, and the tag declines it.
const runs = atom({ plugin: 'ic', key: 'runs' } as const, {}, { shape: 'runs-1' })
const selected = atom({ plugin: 'ic', key: 'selected' } as const, null)
const plans = atom({ plugin: 'ic', key: 'plans' } as const, {}, { shape: 'plans-1' })

const MAX_RUNS = 20

function isFactoryCall(input: unknown, output: unknown): boolean {
  const name = (input as { name?: unknown } | null)?.name
  const wfName = (output as { workflowName?: unknown } | null)?.workflowName
  return [name, wfName].some(n => typeof n === 'string' && /(^|:)factory-workflow$/.test(n))
}

function setAgent(list: Record<string, Run>, runId: string, fn: (a: AgentRow) => AgentRow, match: (a: AgentRow) => boolean) {
  const run = list[runId]
  if (!run) return list
  return { ...list, [runId]: { ...run, agents: run.agents.map(a => (match(a) ? fn(a) : a)) } }
}

export const register: Register = on => {
  // A factory run's tickets, in order, so the card can list the ones not started yet.
  on('tool.call', { tool: 'Workflow' }, async ($, e, next) => {
    if (isFactoryCall(e, undefined)) {
      const tickets = plannedTickets(e)
      if (tickets.length > 0) {
        await update($, plans, list => {
          const kept = Object.entries({ ...list, [e.tool_use_id]: tickets })
          return Object.fromEntries(kept.slice(-MAX_RUNS))
        })
      }
    }
    return next(e)
  })

  // Every agent a workflow script starts: name it by its label and note it running.
  on('agent.spawn', async ($, e, next) => {
    const wf = e.workflow
    if (!wf || !wf.runId) return next(e)

    const { ticket, step } = parseLabel(e.description, e.prompt, e.subagentType)
    const row: AgentRow = {
      index: wf.agentIndex,
      ticket,
      step,
      phase: phaseOf(step, e.subagentType),
      status: 'running',
    }
    await update($, runs, list => {
      const run = list[wf.runId] ?? { runId: wf.runId, toolUseId: e.tool_use_id, agents: [] }
      // A resume restarts the count: a row at the same place is the same call again.
      const agents = [...run.agents.filter(a => a.index !== row.index), row]
      const kept = Object.values({ ...list, [wf.runId]: { ...run, toolUseId: run.toolUseId || e.tool_use_id, agents } })
      return Object.fromEntries(kept.slice(-MAX_RUNS).map(r => [r.runId, r]))
    })

    const started = await next(e)
    const status = started.deny !== undefined ? 'failed' : 'running'
    await update($, runs, list =>
      setAgent(list, wf.runId, a => ({ ...a, agentId: started.agentId, status }), a => a.index === row.index),
    )
    return started
  })

  // A subagent's turn ending is its agent() call settling.
  on('turn.complete', async ($, e, next) => {
    const id = e.agentId
    if (id) {
      const status = e.reason === 'answer' ? 'done' : 'failed'
      await update($, runs, list => {
        let out = list
        for (const run of Object.values(list)) {
          if (run.agents.some(a => a.agentId === id)) {
            out = setAgent(out, run.runId, a => ({ ...a, status }), a => a.agentId === id)
          }
        }
        return out
      })
    }
    return next(e)
  })

  on('command.run', { command: 'factory-card' }, async $ => {
    await $.ui.open({ id: PANE, title: 'Factory run' })
    return { text: 'Factory run pane opened.' }
  })

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'factory-card',
      description: 'Show the latest ic:factory-workflow run, agent by agent, in a pane',
    })
    return next(e)
  })

  // The card, under the Workflow call's own row.
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    if (e.props.tool !== 'Workflow') return next(e)

    const all = await read($, runs)
    const outRunId = (e.props.output as { runId?: unknown } | undefined)?.runId
    const run =
      Object.values(all).find(r => r.toolUseId === e.props.tool_use_id) ??
      (typeof outRunId === 'string' ? all[outRunId] : undefined)
    const isFactory =
      isFactoryCall(e.props.input, e.props.output) || (run?.agents.some(a => a.step === 'implement' || a.phase === 'Implement') ?? false)
    if (!isFactory || e.props.isExpanded) return next(e)

    const row = await next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    const planned = plannedTickets(e.props.input)
    const tickets = ticketsOf(run, planned.length > 0 ? planned : (await read($, plans))[e.props.tool_use_id])

    if (tickets.length === 0) {
      return (
        <Box flexDirection="column">
          {row}
          <Text dimColor>  factory: waiting for the first agent…</Text>
        </Box>
      )
    }

    const t = run ? runTotals(run) : { agents: 0, running: 0, failed: 0 }
    const runId = run?.runId

    return (
      <Box flexDirection="column">
        {row}
        <Box flexDirection="column" borderStyle="round" borderDimColor paddingX={1}>
          <Text>
            <Text bold>Factory</Text>
            <Text dimColor>
              {' '}· {tickets.length} ticket{tickets.length === 1 ? '' : 's'} · {t.agents} agents
              {t.running ? ` · ${t.running} running` : t.agents ? ' · idle' : ' · starting'}
              {t.failed ? ` · ${t.failed} failed` : ''}
            </Text>
          </Text>
          {tickets.map(k =>
            k.queued ? (
              <Text>
                <Text bold>#{k.ticket}</Text> <Text dimColor>{dots(k)}</Text>
              </Text>
            ) : (
            <Text>
              <Text bold>#{k.ticket}</Text>{' '}
              <Text color={k.outcome === 'needs human' ? 'warning' : k.outcome ? 'success' : 'claude'}>{dots(k)}</Text>{' '}
              {k.outcome ?? k.phase}
              <Text dimColor>
                {k.outcome ? '' : ` · ${k.current}`}
                {k.failed ? ` · ${k.failed} failed` : ''}
              </Text>
            </Text>
            ),
          )}
          {runId && (
          <Box>
            <Button
              key={`open-${runId}`}
              label="Details ›"
              dimColor
              onPress={async () => {
                await update($, selected, () => runId)
                await $.ui.open({ id: PANE, title: 'Factory run' })
              }}
            />
          </Box>
          )}
        </Box>
      </Box>
    )
  })

  // The detail: every agent of the chosen run (or the latest), grouped by ticket.
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const all = await read($, runs)
    const pick = await read($, selected)
    const list = Object.values(all)
    const run = (pick ? all[pick] : undefined) ?? list[list.length - 1]

    if (!run) {
      return <Text dimColor>No factory run in this session yet.</Text>
    }

    const tickets = ticketsOf(run, (await read($, plans))[run.toolUseId])
    return (
      <Box flexDirection="column">
        <Text dimColor>{run.runId} · phases: {PHASES.join(' → ')}</Text>
        {tickets.map(k => (
          <Box flexDirection="column" marginTop={1}>
            <Text>
              <Text bold>#{k.ticket}</Text> {dots(k)} {k.queued ? '' : (k.outcome ?? k.phase)}
            </Text>
            {run.agents
              .filter(a => a.ticket === k.ticket)
              .sort((a, b) => a.index - b.index)
              .map(a => (
                <Text dimColor={a.status === 'done'} color={a.status === 'failed' ? 'error' : undefined}>
                  {'  '}
                  {a.status === 'running' ? '◉' : a.status === 'done' ? '✓' : '✗'} {a.phase.padEnd(9)} {a.step}
                </Text>
              ))}
          </Box>
        ))}
      </Box>
    )
  })
}
