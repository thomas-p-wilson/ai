// The merge gate and escalation matching, decided in code rather than trusted to an agent.

import { CFG } from './config'
import { escalationMatcher, type EscalationMatch } from './escalations'
import type { FactsResult, VerdictResult } from './schemas'

export const SHA = /^[0-9a-f]{40}$/

const matchEscalations = escalationMatcher(CFG.escalation.rules)

/**
 * The merge gate, enforced here rather than trusted to the verdict agent:
 * a `merge` decision only stands if every condition behind it holds.
 */
export function gate(verdict: VerdictResult, escalations: readonly EscalationMatch[]): { merge: boolean; reasons: string[] } {
  // `reasons` explains a block. On `merge` the agent sometimes fills it with passing notes, so ignore it there.
  const reasons = verdict.decision === 'merge' ? [] : [...verdict.reasons]
  if (verdict.rateLimited) reasons.push('The verdict agent was rate limited and could not finish its checks.')
  if (verdict.decision === 'block' && reasons.length === 0) reasons.push('The verdict agent decided block without a reason.')
  if (!SHA.test(verdict.head ?? '')) reasons.push('The verdict agent did not report which commit it judged, so the merge could not be pinned to it.')
  if (!verdict.ciGreen) reasons.push('CI is not green.')
  for (const e of escalations) reasons.push(`Escalation (${e.rule}): ${e.reason}`)
  for (const f of verdict.unresolvedBlocking) reasons.push(`Unresolved blocking finding: ${f}`)
  for (const c of verdict.acceptanceCriteria.filter(c => !c.met)) reasons.push(`Acceptance criterion not met: ${c.criterion}`)
  if (verdict.acceptanceCriteria.length === 0) reasons.push('No acceptance criteria were checked.')
  const merge = verdict.decision === 'merge' && reasons.length === 0
  return { merge, reasons: [...new Set(reasons)] }
}

/** Turns the facts agent's report into escalations; anything it couldn't establish escalates. */
export function escalationsFrom(facts: FactsResult | null): EscalationMatch[] {
  if (!facts) return [{ rule: 'escalation-check', reason: 'The escalation check failed before reporting.' }]
  if (facts.rateLimited) return [{ rule: 'escalation-check', reason: 'Rate limited while listing changed files and labels.' }]
  const out = matchEscalations(facts.files, [...facts.prLabels, ...facts.issueLabels])
  if (CFG.escalation.command) {
    if (!facts.command) out.push({ rule: 'escalation-command', reason: 'The escalation command was not run.' })
    else if (!facts.command.ok) out.push({ rule: 'escalation-command', reason: `The escalation command failed: ${facts.command.error ?? 'no output'}` })
    else out.push(...facts.command.escalations)
  }
  if (facts.files.length === 0) out.push({ rule: 'escalation-check', reason: 'No changed files were listed for the PR.' })
  return out
}
