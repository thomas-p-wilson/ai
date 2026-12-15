export type Phase = 'Implement' | 'Review' | 'Fix' | 'Verdict' | 'Merge'

export type AgentStatus = 'running' | 'done' | 'failed'

/** One `agent()` call of a factory run, as its `agent.spawn` named it. */
export type AgentRow = {
  index: number
  agentId?: string
  ticket: string
  step: string
  phase: Phase
  status: AgentStatus
}

/** One Workflow run, keyed in `runs` by its `wf_` run id. */
export type Run = {
  runId: string
  toolUseId: string
  agents: AgentRow[]
}

declare module 'claude-code' {
  interface PluginState {
    ic: {
      runs: Shaped<Record<string, Run>>
      selected: string | null
      /** Each factory Workflow call's tickets, in order, keyed by its tool_use_id. */
      plans: Shaped<Record<string, string[]>>
    }
  }
}
