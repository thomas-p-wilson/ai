import { ci } from './ci'
import { dependencies } from './dependencies'
import { migrations } from './migrations'
import type { Escalation, EscalationMatch, ResolvedEscalation } from './types'

export type { Escalation, EscalationMatch, ResolvedEscalation } from './types'

/** The rules every repo starts with, in the order they're reported. Add a new default here and in its own file. */
export const DEFAULT_ESCALATIONS: readonly Escalation[] = [ci, dependencies, migrations]

/** Rules the workflow raises itself when it couldn't check a PR. They always stop the merge. */
export const CHECK_RULES = ['escalation-check', 'escalation-command'] as const

/** Names `--waive` may never waive: the defaults marked unwaivable, and the workflow's own check failures. */
export const NEVER_WAIVED: readonly string[] = [...DEFAULT_ESCALATIONS.filter(e => e.waivable === false).map(e => e.name), ...CHECK_RULES]

/** `--waive all` waives every rule that can be waived, so no rule may be called this. */
export const WAIVE_ALL = 'all'

export function globToRegExp(glob: string): RegExp {
  const g = glob.includes('/') ? glob.replace(/^\//, '') : `**/${glob}`
  let re = ''
  for (let i = 0; i < g.length; i++) {
    const ch = g[i]!
    if (ch === '*' && g[i + 1] === '*') {
      if (g[i + 2] === '/') {
        re += '(?:.*/)?'
        i += 2
      } else {
        re += '.*'
        i += 1
      }
    } else if (ch === '*') re += '[^/]*'
    else if (ch === '?') re += '[^/]'
    else re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${re}$`)
}

/** Compiles the rules once; the returned function lists every rule a PR's changed files and labels match. */
export function escalationMatcher(rules: readonly ResolvedEscalation[]): (files: readonly string[], labels: readonly string[]) => EscalationMatch[] {
  const compiled = rules.map(r => ({ ...r, regexps: r.paths.map(p => ({ p, re: globToRegExp(p) })) }))
  return (files, labels) => {
    const out: EscalationMatch[] = []
    for (const r of compiled) {
      const hitFiles = files.filter(f => r.regexps.some(x => x.re.test(f)))
      const hitLabels = labels.filter(l => r.labels.includes(l))
      if (hitFiles.length) out.push({ rule: r.name, reason: `changes ${hitFiles.slice(0, 5).join(', ')}${hitFiles.length > 5 ? ` and ${hitFiles.length - 5} more` : ''}` })
      if (hitLabels.length) out.push({ rule: r.name, reason: `labelled ${hitLabels.join(', ')}` })
    }
    return out
  }
}
