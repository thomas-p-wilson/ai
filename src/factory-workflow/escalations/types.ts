/**
 * One escalation rule: a PR that matches it never merges without a human. The defaults live one per file beside this
 * one and are listed in ./index.ts; a repo's .claude/tickets.json can override, disable or add rules by name.
 */
export interface Escalation {
  /** Shown in the reasons a PR escalates, and the name `/ic:factory --waive` waives it by. */
  readonly name: string
  /** Changed-file globs. `**` spans folders, `*` and `?` don't; a glob without a slash matches at any depth. */
  readonly paths?: readonly string[]
  /** PR or issue labels that trigger the rule. */
  readonly labels?: readonly string[]
  /** False when `--waive` may never waive the rule (`--waive all` included). Defaults to true. */
  readonly waivable?: boolean
}

/** An escalation rule as the workflow uses it, after tickets.json is applied. */
export interface ResolvedEscalation {
  name: string
  paths: string[]
  labels: string[]
}

/** One reason a PR has to go to a human. */
export interface EscalationMatch {
  rule: string
  reason: string
}
