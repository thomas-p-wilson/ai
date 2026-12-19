// The Workflow call's args (from /ic:factory), checked before anything runs.

/** args as /ic:factory passes them; every field still needs checking. */
export interface RawArgs {
  tickets?: unknown
  config?: unknown
  repo?: { name?: unknown; defaultBranch?: unknown }
  concurrency?: { localChecks?: unknown }
  after?: unknown
  resume?: unknown
  escalation?: { waive?: unknown }
}

export const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/** args, or {} when it isn't an object (a bare array of tickets is accepted too, below). */
export const ARGS: RawArgs = isObj(args) ? (args as RawArgs) : {}

const rawTickets: unknown = Array.isArray(args) ? args : (ARGS.tickets ?? [])
export const tickets: number[] = (Array.isArray(rawTickets) ? rawTickets : []).map(Number)
if (tickets.length === 0 || tickets.some(n => !Number.isInteger(n) || n <= 0)) {
  throw new Error(`factory-workflow expects args { tickets: [<issue numbers>], config, repo }, got tickets ${JSON.stringify(ARGS.tickets ?? args)}`)
}
const repoName = ARGS.repo?.name
const defaultBranch = ARGS.repo?.defaultBranch
if (typeof repoName !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(repoName) || typeof defaultBranch !== 'string' || !defaultBranch) {
  throw new Error('factory-workflow needs args.repo = { name: "owner/repo", defaultBranch: "<branch>" } (from gh repo view --json nameWithOwner,defaultBranchRef)')
}
export const REPO: string = repoName
export const BASE: string = defaultBranch
if (new Set(tickets).size !== tickets.length) throw new Error(`factory-workflow: a ticket is listed twice in ${JSON.stringify(tickets)}`)

/**
 * args.after = { "<ticket>": [<tickets in this run it waits for>] }: a ticket starts only once those have merged.
 * args.resume = { "<ticket>": <open PR number> }: the ticket already has a PR, so the pipeline starts at review.
 */
function resolveRunArgs(): { after: Record<number, number[]>; resume: Record<number, number> } {
  const errors: string[] = []
  const inRun = (k: string) => tickets.includes(Number(k))
  const after: Record<number, number[]> = {}
  if (ARGS.after != null) {
    if (!isObj(ARGS.after)) errors.push('after must be an object of { "<ticket>": [<tickets>] }')
    else {
      for (const [k, v] of Object.entries(ARGS.after)) {
        const n = Number(k)
        if (!inRun(k)) errors.push(`after: #${k} isn't a ticket in this run`)
        else if (!Array.isArray(v) || v.some(x => !Number.isInteger(Number(x)))) errors.push(`after.${k} must be an array of ticket numbers`)
        else {
          const deps = [...new Set(v.map(Number))]
          for (const d of deps) {
            if (d === n) errors.push(`after: #${n} can't wait for itself`)
            else if (!tickets.includes(d)) errors.push(`after: #${n} waits for #${d}, which isn't in this run`)
          }
          after[n] = deps.filter(d => d !== n && tickets.includes(d))
        }
      }
      // Reject cycles: they would wait forever.
      const state: Record<number, 'visiting' | 'done'> = {}
      const visit = (n: number, path: number[]): void => {
        if (state[n] === 'done') return
        if (state[n] === 'visiting') {
          errors.push(`after: tickets wait for each other in a loop: ${[...path, n].map(t => `#${t}`).join(' → ')}`)
          return
        }
        state[n] = 'visiting'
        for (const d of after[n] ?? []) visit(d, [...path, n])
        state[n] = 'done'
      }
      for (const n of tickets) visit(n, [])
    }
  }
  const resume: Record<number, number> = {}
  if (ARGS.resume != null) {
    if (!isObj(ARGS.resume)) errors.push('resume must be an object of { "<ticket>": <PR number> }')
    else {
      for (const [k, v] of Object.entries(ARGS.resume)) {
        if (!inRun(k)) errors.push(`resume: #${k} isn't a ticket in this run`)
        else if (typeof v !== 'number' || !Number.isInteger(v) || v <= 0) errors.push(`resume.${k} must be a PR number`)
        else resume[Number(k)] = v
      }
    }
  }
  if (errors.length > 0) throw new Error(`factory-workflow args are invalid:\n- ${[...new Set(errors)].join('\n- ')}`)
  return { after, resume }
}

const resolved = resolveRunArgs()
export const AFTER = resolved.after
export const RESUME = resolved.resume
