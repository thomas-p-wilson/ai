// The repo's .claude/tickets.json, with defaults applied. Reference: skills/execution/factory/config.md in the plugin.

import { DEFAULT_ESCALATIONS, NEVER_WAIVED, WAIVE_ALL, type ResolvedEscalation } from './escalations'
import { ARGS, isObj } from './run-args'

export interface Lens {
  key: string
  focus: string
}

interface BuiltInLens extends Lens {
  /**
   * An optional lens: off by default, and its focus is reviewed by this lens instead, so its concerns still get a
   * reviewer without paying for one of their own. A repo turns it back on with `enabled: true`, `focus` or `append`.
   */
  foldInto?: string
}

/**
 * The built-in lenses. Three run by default; performance and conventions rarely found anything blocking on their own
 * (none and 1% of reviews respectively, against 7% for correctness), so they ride along with correctness and tests.
 */
export const BUILT_IN_LENSES: readonly BuiltInLens[] = [
  {
    key: 'correctness',
    focus:
      'Correctness and fitness for purpose: does the change do what the issue asks, is every acceptance criterion met, are edge cases and error paths handled, and is this the right approach for this codebase?',
  },
  {
    key: 'security',
    focus:
      'Security: authentication and authorisation (including any tenant or account isolation), injection, SSRF, path traversal, secrets, unsafe output (XSS, unescaped HTML), and data exposure in responses and logs.',
  },
  {
    key: 'performance',
    focus:
      'Performance: N+1 queries, missing indexes for new query shapes, unbounded result sets, work in hot paths or loops, blocking I/O, memory growth, and frontend bundle or render cost.',
    foldInto: 'correctness',
  },
  {
    key: 'tests',
    focus:
      'Test coverage and quality: is every changed behaviour and important branch tested, would the tests fail if the change were reverted, are they meaningful rather than coverage padding, and are mocks hiding real behaviour?',
  },
  {
    key: 'conventions',
    focus:
      'Project conventions: the docs and rules listed under Conventions, documentation updated where behaviour changed, out-of-scope problems filed as new issues rather than fixed inline, and untagged TODOs.',
    foldInto: 'tests',
  },
]

/**
 * Applies the repo's review.lenses entries to the built-in lenses. An optional lens that is neither turned on nor
 * disabled has its focus appended to the lens it folds into (when that lens runs).
 */
function resolveLenses(entries: unknown[], errors: string[]): Lens[] {
  type Working = Lens & { on: boolean; disabled: boolean; foldInto?: string }
  const lenses: Working[] = BUILT_IN_LENSES.map(l => ({ ...l, on: !l.foldInto, disabled: false }))
  for (const [i, o] of entries.entries()) {
    const path = `review.lenses[${i}]`
    if (!isObj(o) || typeof o.key !== 'string' || !/^[a-z0-9-]+$/.test(o.key)) {
      errors.push(`${path} needs a key of lowercase letters, digits and dashes`)
      continue
    }
    const key = o.key
    const lens = lenses.find(l => l.key === key)
    if (o.enabled === false) {
      if (lens) Object.assign(lens, { on: false, disabled: true })
    } else if (typeof o.focus === 'string' && o.focus.trim()) {
      if (lens) Object.assign(lens, { focus: o.focus, on: true, disabled: false })
      else lenses.push({ key, focus: o.focus, on: true, disabled: false })
    } else if (typeof o.append === 'string' && o.append.trim()) {
      if (lens) Object.assign(lens, { focus: `${lens.focus} ${o.append}`, on: true, disabled: false })
      else errors.push(`${path} appends to "${key}", which isn't a lens; use focus to add a new one`)
    } else if (o.enabled === true && lens) {
      Object.assign(lens, { on: true, disabled: false })
    } else {
      errors.push(`${path} needs focus, append, enabled: false${lens ? ' or enabled: true' : ''}`)
    }
  }
  for (const l of lenses) {
    const host = l.foldInto && !l.on && !l.disabled ? lenses.find(h => h.key === l.foldInto && h.on) : undefined
    if (host) host.focus = `${host.focus} Also cover ${l.focus.charAt(0).toLowerCase()}${l.focus.slice(1)}`
  }
  return lenses.filter(l => l.on).map(({ key, focus }) => ({ key, focus }))
}

const KNOWN_SECTIONS = ['$schema', 'commands', 'conventions', 'worktrees', 'hooks', 'board', 'eligibility', 'review', 'escalation', 'merge', 'models', 'concurrency', 'ci']
const MODEL_STAGES = ['default', 'implement', 'review', 'fix', 'verdict', 'merge'] as const
export type ModelStage = (typeof MODEL_STAGES)[number]
const BOARD_ACTIONS = ['start', 'review', 'ready', 'done', 'add', 'show'] as const
export type BoardAction = (typeof BOARD_ACTIONS)[number]

export type Board =
  | { type: 'none' }
  | { type: 'commands'; commands: Partial<Record<BoardAction, string | null>> }
  | {
      type: 'github-project'
      owner: string | null
      number: number
      statusField: string
      columns: { ready: string; inProgress: string; review: string; done: string }
    }

export interface Config {
  commands: { setup: string | null; test: string | null; check: string | null }
  conventions: { docs: string[]; rules: string[] }
  worktrees: { dir: string; name: string; branch: string }
  hooks: { afterWorktreeCreate: string[]; beforeWorktreeRemove: string[] }
  board: Board
  lenses: Lens[]
  escalation: { rules: ResolvedEscalation[]; command: string | null }
  merge: { enabled: boolean; method: string; deleteBranch: boolean; humanLabel: string; readyLabel: string }
  models: Partial<Record<ModelStage, string | null>>
  localChecks: number
  ci: { timeoutMinutes: number }
}

const includes = <T extends string>(list: readonly T[], v: string): v is T => (list as readonly string[]).includes(v)

/** Applies defaults to the repo's .claude/tickets.json and rejects anything malformed. */
function resolveConfig(raw: unknown): Config {
  const errors: string[] = []
  const obj = (v: unknown, path: string): Record<string, unknown> => {
    if (v === undefined || v === null) return {}
    if (!isObj(v)) errors.push(`${path} must be an object`)
    return isObj(v) ? v : {}
  }
  function str(v: unknown, path: string): string | null
  function str(v: unknown, path: string, def: string): string
  function str(v: unknown, path: string, def: string | null = null): string | null {
    if (v === undefined || v === null) return def
    if (typeof v !== 'string' || !v.trim()) errors.push(`${path} must be a non-empty string`)
    return typeof v === 'string' && v.trim() ? v : def
  }
  const strs = (v: unknown, path: string, def: string[] = []): string[] => {
    if (v === undefined || v === null) return def
    const ok = Array.isArray(v) && v.every(s => typeof s === 'string' && s.trim())
    if (!ok) errors.push(`${path} must be an array of non-empty strings`)
    return ok ? (v as string[]) : def
  }
  const bool = (v: unknown, path: string, def: boolean): boolean => {
    if (v === undefined || v === null) return def
    if (typeof v !== 'boolean') errors.push(`${path} must be true or false`)
    return typeof v === 'boolean' ? v : def
  }
  /** A list section: its entries, or none (and an error) when it isn't an array. */
  const list = (v: unknown, path: string): unknown[] => (Array.isArray(v) ? v : v == null ? [] : (errors.push(`${path} must be an array`), []))

  const root = obj(raw, 'config')
  for (const k of Object.keys(root)) if (!KNOWN_SECTIONS.includes(k)) log(`tickets.json: ignoring unknown section "${k}"`)

  const c = obj(root.commands, 'commands')
  const commands = { setup: str(c.setup, 'commands.setup'), test: str(c.test, 'commands.test'), check: str(c.check, 'commands.check') }

  const conv = obj(root.conventions, 'conventions')
  const conventions = { docs: strs(conv.docs, 'conventions.docs', ['CLAUDE.md']), rules: strs(conv.rules, 'conventions.rules') }

  const w = obj(root.worktrees, 'worktrees')
  const worktrees = {
    dir: str(w.dir, 'worktrees.dir', '.worktrees').replace(/\/+$/, ''),
    name: str(w.name, 'worktrees.name', 'issue-{issue}'),
    branch: str(w.branch, 'worktrees.branch', '{type}/issue-{issue}-{slug}'),
  }
  if (!worktrees.name.includes('{issue}')) errors.push('worktrees.name must contain {issue}')
  if (!worktrees.branch.includes('{issue}')) errors.push('worktrees.branch must contain {issue}')
  if (worktrees.dir.startsWith('/') || worktrees.dir.split('/').includes('..')) errors.push('worktrees.dir must be a path inside the repo')

  const h = obj(root.hooks, 'hooks')
  const hooks = {
    afterWorktreeCreate: strs(h.afterWorktreeCreate, 'hooks.afterWorktreeCreate'),
    beforeWorktreeRemove: strs(h.beforeWorktreeRemove, 'hooks.beforeWorktreeRemove'),
  }

  const b = obj(root.board, 'board')
  const boardType = str(b.type, 'board.type', 'none')
  let board: Board = { type: 'none' }
  if (boardType === 'github-project') {
    const owner = str(b.owner, 'board.owner')
    if (!owner) errors.push('board.owner is required for a github-project board')
    if (typeof b.number !== 'number' || !Number.isInteger(b.number) || b.number <= 0) errors.push('board.number must be the project number for a github-project board')
    const cols = obj(b.columns, 'board.columns')
    board = {
      type: 'github-project',
      owner,
      number: b.number as number,
      statusField: str(b.statusField, 'board.statusField', 'Status'),
      columns: {
        ready: str(cols.ready, 'board.columns.ready', 'Ready'),
        inProgress: str(cols.inProgress, 'board.columns.inProgress', 'In progress'),
        review: str(cols.review, 'board.columns.review', 'In review'),
        done: str(cols.done, 'board.columns.done', 'Done'),
      },
    }
  } else if (boardType === 'commands') {
    const cmds = obj(b.commands, 'board.commands')
    const commandsOut: Partial<Record<BoardAction, string | null>> = {}
    for (const [action, cmd] of Object.entries(cmds)) {
      if (!includes(BOARD_ACTIONS, action)) errors.push(`board.commands.${action} is not a board action`)
      else commandsOut[action] = str(cmd, `board.commands.${action}`)
    }
    board = { type: 'commands', commands: commandsOut }
  } else if (boardType !== 'none') {
    errors.push(`board.type must be github-project, commands or none, not "${boardType}"`)
  }

  const r = obj(root.review, 'review')
  const lenses = resolveLenses(list(r.lenses, 'review.lenses'), errors)
  if (lenses.length === 0) errors.push('review.lenses removes every lens; at least one must remain')

  const e = obj(root.escalation, 'escalation')
  const rules: ResolvedEscalation[] = DEFAULT_ESCALATIONS.map(x => ({ name: x.name, paths: [...(x.paths ?? [])], labels: [...(x.labels ?? [])] }))
  for (const [i, o] of list(e.rules, 'escalation.rules').entries()) {
    const path = `escalation.rules[${i}]`
    if (!isObj(o) || typeof o.name !== 'string' || !o.name.trim()) {
      errors.push(`${path} needs a name`)
      continue
    }
    const name = o.name
    if (name === WAIVE_ALL) {
      errors.push(`${path}: "${WAIVE_ALL}" is reserved (--waive ${WAIVE_ALL} waives every rule); pick another name`)
      continue
    }
    const at = rules.findIndex(x => x.name === name)
    if (o.enabled === false) {
      if (at >= 0) rules.splice(at, 1)
      continue
    }
    const rule = { name, paths: strs(o.paths, `${path}.paths`), labels: strs(o.labels, `${path}.labels`) }
    if (rule.paths.length === 0 && rule.labels.length === 0) errors.push(`${path} needs paths, labels or enabled: false`)
    else if (at >= 0) rules[at] = rule
    else rules.push(rule)
  }
  const escalation = { rules, command: str(e.command, 'escalation.command') }

  const m = obj(root.merge, 'merge')
  const merge = {
    enabled: bool(m.enabled, 'merge.enabled', true),
    method: str(m.method, 'merge.method', 'squash'),
    deleteBranch: bool(m.deleteBranch, 'merge.deleteBranch', true),
    humanLabel: str(m.humanLabel, 'merge.humanLabel', 'needs-human'),
    readyLabel: str(m.readyLabel, 'merge.readyLabel', 'ready-to-merge'),
  }
  if (!['squash', 'merge', 'rebase'].includes(merge.method)) errors.push('merge.method must be squash, merge or rebase')

  const mo = obj(root.models, 'models')
  const models: Partial<Record<ModelStage, string | null>> = {}
  for (const [k, v] of Object.entries(mo)) {
    if (!includes(MODEL_STAGES, k)) errors.push(`models.${k} is not one of ${MODEL_STAGES.join(', ')}`)
    else models[k] = str(v, `models.${k}`)
  }

  // How many agents that run local commands (installs, tests, git hooks, teardown) may run at once.
  // args.concurrency.localChecks (from /ic:factory --local-checks N) overrides the repo's value.
  const cc = obj(root.concurrency, 'concurrency')
  const localChecks = ARGS.concurrency?.localChecks ?? cc.localChecks ?? 2
  if (typeof localChecks !== 'number' || !Number.isInteger(localChecks) || localChecks < 1 || localChecks > 16) {
    errors.push(`concurrency.localChecks (or --local-checks) must be a whole number from 1 to 16, not ${JSON.stringify(localChecks)}`)
  }

  // How long any CI wait may last before the pending checks count as failed.
  const ciCfg = obj(root.ci, 'ci')
  const timeoutMinutes = ciCfg.timeoutMinutes ?? 60
  if (typeof timeoutMinutes !== 'number' || !Number.isInteger(timeoutMinutes) || timeoutMinutes < 5 || timeoutMinutes > 1440) {
    errors.push(`ci.timeoutMinutes must be a whole number from 5 to 1440, not ${JSON.stringify(timeoutMinutes)}`)
  }

  if (errors.length > 0) throw new Error(`.claude/tickets.json is invalid:\n- ${errors.join('\n- ')}`)
  return {
    commands, conventions, worktrees, hooks, board, lenses, escalation, merge, models,
    localChecks: localChecks as number,
    ci: { timeoutMinutes: timeoutMinutes as number },
  }
}

export const CFG = resolveConfig(ARGS.config)

/** The escalation rules waived for this run. */
export interface Waivers {
  /** `--waive all`: every rule except the unwaivable ones, including any the escalation command reports. */
  all: boolean
  /** The rules named, when not `all`. */
  rules: string[]
}

/**
 * args.escalation.waive (from /ic:factory --waive): escalation rules waived for this run, by name, or ["all"]. A waived
 * match doesn't stop the merge, but it is still reported. Rules that mean "the check couldn't run", and unwaivable
 * rules such as ci (a PR that edits CI can make its own checks pass), can't be waived, even by "all".
 */
function resolveWaivers(): Waivers {
  const raw = ARGS.escalation?.waive
  if (raw == null) return { all: false, rules: [] }
  const errors: string[] = []
  if (!Array.isArray(raw) || raw.some(x => typeof x !== 'string' || !x.trim())) errors.push(`escalation.waive must be an array of rule names, or ["${WAIVE_ALL}"]`)
  else if (raw.includes(WAIVE_ALL)) {
    if (raw.length > 1) errors.push(`escalation.waive: "${WAIVE_ALL}" already waives every rule it can; don't name others with it`)
  } else {
    const known = CFG.escalation.rules.map(r => r.name)
    for (const name of raw as string[]) {
      if (NEVER_WAIVED.includes(name)) errors.push(`escalation.waive: "${name}" can't be waived`)
      // With an escalation command, any rule name it reports can be waived, so unknown names are allowed.
      else if (!known.includes(name) && !CFG.escalation.command) {
        errors.push(`escalation.waive: "${name}" isn't an escalation rule (rules: ${known.join(', ') || 'none'})`)
      }
    }
  }
  if (errors.length > 0) throw new Error(`factory-workflow args are invalid:\n- ${errors.join('\n- ')}`)
  const names = raw as string[]
  return names.includes(WAIVE_ALL) ? { all: true, rules: [] } : { all: false, rules: [...new Set(names)] }
}

export const WAIVERS = resolveWaivers()

/** Whether a match for this rule is waived for this run. */
export const isWaived = (rule: string): boolean => (WAIVERS.all ? !NEVER_WAIVED.includes(rule) : WAIVERS.rules.includes(rule))

/** The waivers in a sentence for the run's opening log line, or '' when nothing is waived. */
export function describeWaivers(): string {
  if (WAIVERS.all) return `every escalation rule that can be waived (not ${NEVER_WAIVED.join(', ')})`
  return WAIVERS.rules.join(', ')
}
