// Running agents: rate-limit retries, the local-checks limiter and the merge queue.

import { CFG } from './config'
import { RATE_LIMIT_NOTE } from './prompts'

export const RATE_LIMIT_ATTEMPTS = 3

/** Runs an agent, re-running it while it reports being rate limited. Returns the last result. */
export async function withRetry<T extends { rateLimited?: boolean }>(
  prompt: string,
  opts: AgentOptions & { label: string; schema: Schema<T> },
): Promise<T | null> {
  let result: T | null = null
  for (let attempt = 1; attempt <= RATE_LIMIT_ATTEMPTS; attempt++) {
    result = await agent(prompt + RATE_LIMIT_NOTE, opts)
    if (!result?.rateLimited) return result
    log(`${opts.label}: rate limited (attempt ${attempt}/${RATE_LIMIT_ATTEMPTS})`)
  }
  return result
}

// Merges run one at a time so each PR is updated onto a default branch that includes the previous merge.
let mergeQueue: Promise<unknown> = Promise.resolve()
export const serialised = <T>(fn: () => Promise<T>): Promise<T> => {
  const run = mergeQueue.then(fn, fn)
  mergeQueue = run.catch(() => {})
  return run
}

/**
 * Limits how many agents that run local commands (installs, tests, git hooks, teardown) run at once.
 * Everything else (reviews, CI waits, verdicts, merges) only talks to GitHub and runs unlimited,
 * up to the runtime's own agent cap. Waiters are served by priority, then in the order they asked,
 * so tickets start in the order given and in-flight PRs are finished before new tickets start.
 */
export const PRIORITY = { implement: 1, fix: 2, cleanup: 3 } as const
export const local = (() => {
  let active = 0
  let seq = 0
  const waiting: { priority: number; seq: number; resolve: () => void }[] = []
  const next = () => {
    while (active < CFG.localChecks && waiting.length > 0) {
      waiting.sort((a, b) => b.priority - a.priority || a.seq - b.seq)
      active++
      waiting.shift()!.resolve()
    }
  }
  return async <T>(priority: number, fn: () => Promise<T>): Promise<T> => {
    await new Promise<void>(resolve => {
      waiting.push({ priority, seq: seq++, resolve })
      next()
    })
    try {
      return await fn()
    } finally {
      active--
      next()
    }
  }
})()
