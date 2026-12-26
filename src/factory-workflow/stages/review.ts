// 2. Review: every lens in parallel, while CI runs, each marking its comment with the head it reviewed

import { withRetry } from '../agents'
import { CFG, type Lens } from '../config'
import { SHA } from '../gate'
import { code, modelFor, NS, projectSection, RUNNER } from '../prompts'
import { REPO } from '../run-args'
import { HEAD_SCHEMA, MARKERS_SCHEMA, REVIEW_SCHEMA, type ReviewResult } from '../schemas'
import { stop, type TicketState } from '../state'

const marker = (lens: string, sha: string) => `<!-- pipeline-review:${lens} @${sha} -->`

export async function review(state: TicketState): Promise<TicketState> {
  const { ticket, pr } = state
  const head = await withRetry(
    `Run exactly this and nothing else:\n` +
      `gh api repos/${REPO}/pulls/${pr} --jq '.head.sha + " " + .state'\n` +
      `Return the two words it printed, verbatim, as sha and state. If it exits non-zero, return sha "" and state "".`,
    { agentType: RUNNER, ...modelFor('review'), effort: 'low', phase: 'Review', label: `head #${ticket}`, schema: HEAD_SCHEMA },
  )
  if (!head || head.rateLimited || !SHA.test(head.sha)) {
    return stop(ticket, pr, 'stopped', `Could not read PR #${pr}'s head commit, so it wasn't reviewed. Re-run /ic:factory ${ticket} to pick it up.`)
  }
  if (head.state !== 'open') return stop(ticket, pr, 'stopped', `PR #${pr} is ${head.state || 'not open'}; nothing to review.`)
  const sha = head.sha

  const reviewLens = (lens: Lens) =>
    withRetry(
      `Lens: ${lens.key}. ${lens.focus}\n\nReview PR #${pr}, which closes issue #${ticket}, at head ${sha}. ` +
        `Your comment's marker line is exactly ${code(marker(lens.key, sha))}. ` +
        `Post your comment, then return your findings.\n\n${projectSection(ticket, { readOnly: true })}`,
      { agentType: `${NS}pr-reviewer`, ...modelFor('review'), phase: 'Review', label: `${lens.key} #${ticket}`, schema: REVIEW_SCHEMA },
    )
  // Never trust a reviewer's `posted` flag: confirm each lens's marker comment for this head is on the PR.
  // Markers from earlier runs carry an older head, so they don't count.
  const listMarkers = () =>
    withRetry(
      `Run exactly this and nothing else:\n` +
        `gh api repos/${REPO}/issues/${pr}/comments --paginate --jq '.[].body | capture("<!-- pipeline-review:(?<k>[a-z0-9-]+) @(?<s>[0-9a-f]{40}) -->"; "g") | .k + "@" + .s'\n` +
        `Return every line it printed, verbatim, in markers (none is a valid answer when it exits 0). ` +
        `If it exits non-zero, set checked to false; never guess.`,
      { agentType: RUNNER, ...modelFor('review'), effort: 'low', phase: 'Review', label: `verify comments #${ticket}`, schema: MARKERS_SCHEMA },
    )
  const allKeys = CFG.lenses.map(l => l.key)
  const byLens: Record<string, ReviewResult> = {}
  let toRun = allKeys
  let missing = allKeys
  // A lens that didn't post gets one more run; a reviewer that already posted for this head edits its comment instead.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const out = await parallel(toRun.map(k => () => reviewLens(CFG.lenses.find(l => l.key === k)!)))
    toRun.forEach((k, i) => {
      const r = out[i]
      if (r) byLens[k] = r
    })
    const check = await listMarkers()
    const valid = !!check && check.checked !== false && !check.rateLimited && Array.isArray(check.markers)
    const found = valid
      ? check.markers
          .map(m => /^([a-z0-9-]+)@([0-9a-f]{40})$/.exec(m.trim()))
          .filter((m): m is RegExpExecArray => !!m && m[2] === sha)
          .map(m => m[1])
      : []
    missing = allKeys.filter(k => !byLens[k]?.posted || !found.includes(k))
    if (!valid) {
      // Re-running reviewers wouldn't help when the comments can't be listed.
      log(`#${ticket}: could not list the PR's comments, so every lens counts as unposted`)
      break
    }
    const falseClaims = missing.filter(k => byLens[k]?.posted)
    if (falseClaims.length) log(`#${ticket}: reviewers claimed posted but no marker comment for ${sha.slice(0, 7)} found for: ${falseClaims.join(', ')}`)
    if (missing.length === 0 || attempt === 2) break
    log(`#${ticket}: no review for ${sha.slice(0, 7)} from ${missing.join(', ')}; running ${missing.length === 1 ? 'it' : 'them'} again`)
    toRun = missing
  }
  const findings = allKeys.filter(k => byLens[k]).flatMap(k => byLens[k]!.findings)
  const count = (s: string) => findings.filter(f => f.severity === s).length
  log(`#${ticket}: ${count('blocking')} blocking, ${count('should-fix')} should-fix, ${count('nit')} nit`)
  return { ...state, findings, missingLenses: missing, reviewedHead: sha }
}
