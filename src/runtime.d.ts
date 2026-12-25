// The globals the Workflow tool gives a workflow script. The workflow sources use them as free names and
// esbuild leaves them alone, so the built script picks them up from the runtime.

/** A JSON Schema for an agent's structured output, tagged with the TypeScript type it produces. */
type Schema<T> = { readonly type: 'object'; readonly properties: Record<string, unknown>; readonly required?: readonly string[] } & {
  /** Type-only: never set. Carries T from the schema to agent()'s return type. */
  readonly __output?: T
}

type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

interface AgentOptions {
  label?: string
  phase?: string
  model?: string
  effort?: Effort
  isolation?: 'worktree'
  agentType?: string
}

/** Spawns a subagent. With a schema it returns the validated object; null if the agent was skipped or died. */
declare function agent<T>(prompt: string, opts: AgentOptions & { schema: Schema<T> }): Promise<T | null>
declare function agent(prompt: string, opts?: AgentOptions): Promise<string | null>

/** Runs every thunk at once and waits for all of them; a thunk that throws resolves to null. */
// `| []` makes TypeScript infer an array literal argument as a tuple, so each result keeps its own type.
declare function parallel<T extends readonly (() => Promise<unknown>)[] | []>(
  thunks: T,
): Promise<{ -readonly [K in keyof T]: Awaited<ReturnType<T[K]>> | null }>

declare function pipeline<I>(items: readonly I[], ...stages: ((prev: any, item: I, index: number) => unknown)[]): Promise<unknown[]>
declare function phase(title: string): void
declare function log(message: string): void
declare function workflow(nameOrRef: string | { scriptPath: string }, args?: unknown): Promise<unknown>

/** The Workflow call's `args`, verbatim: validate before use. */
declare const args: unknown

declare const budget: { total: number | null; spent(): number; remaining(): number }

/** The `meta` block every workflow script starts with. */
interface WorkflowMeta {
  name: string
  description: string
  whenToUse?: string
  phases?: { title: string; detail?: string; model?: string }[]
}
