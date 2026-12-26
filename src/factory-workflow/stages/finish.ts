// 5. Merge (serialised), mark ready, or escalate

import { local, PRIORITY, RATE_LIMIT_ATTEMPTS, serialised, withRetry } from '../agents'
import { CFG } from '../config'
import { boardSection, ciWait, code, fill, modelFor, ROOT_NOTE, RUNNER, worktree } from '../prompts'
import { BASE, REPO } from '../run-args'
import { CLEANUP_SCHEMA, FINISH_SCHEMA } from '../schemas'
import { settle, stop, type TicketState } from '../state'

/** For a PR comment: escalation matches waived for this run, which are worth recording even when they stopped nothing. */
export function waivedNote(state: TicketState): string {
  if (!state.waived?.length) return ''
  return `\nAlso add a short "Escalations waived for this run" list (these matched but were waived with --waive):\n` + state.waived.map(w => `- ${w}`).join('\n')
}

/** After a merge: teardown hooks (local, so limited) then worktree removal. Returns a line for the summary. */
async function cleanup(ticket: number, pr: number): Promise<string> {
  const teardown = CFG.hooks.beforeWorktreeRemove.map(h => fill(h, { issue: ticket, pr }))
  const run = () =>
    agent(
      `PR #${pr} (issue #${ticket}) has merged. Clean up its worktree ${worktree(ticket)}; ${ROOT_NOTE}\n` +
        (teardown.length
          ? `1. From inside the worktree, run each teardown command in order. If one fails, record it in hookFailures and carry on:\n` +
            teardown.map(t => `   - ${code(t)}`).join('\n') +
            '\n2. '
          : '1. ') +
        `Remove the worktree: git -C "$ROOT" worktree remove ${worktree(ticket)}. If git refuses because of modified or ` +
        `untracked files, list them in the summary and leave the worktree; never use --force. ` +
        `Never run other git commands in $ROOT's own checkout.`,
      { agentType: RUNNER, ...modelFor('merge'), effort: 'low', phase: 'Merge', label: `clean up #${ticket}`, schema: CLEANUP_SCHEMA },
    )
  const clean = teardown.length ? await local(PRIORITY.cleanup, run) : await run()
  if (!clean) return 'Cleanup failed before reporting; the worktree may still exist.'
  const failures = clean.hookFailures.length ? ` Teardown failures: ${clean.hookFailures.join('; ')}.` : ''
  return `${clean.removed ? 'Worktree removed.' : 'Worktree kept.'}${failures} ${clean.summary}`.trim()
}

export async function finish(state: TicketState): Promise<TicketState> {
  const { ticket } = state
  const pr = state.pr!
  const ghRepo = `--repo ${REPO}`

  // The workflow's own escalation step (in runTicket) labels the PR and posts the reasons.
  if (!state.merge) return stop(ticket, pr, 'needs-human', 'The verdict found reasons a human must decide.', state.reasons)

  if (!CFG.merge.enabled) {
    const done = await agent(
      `PR #${pr} (issue #${ticket}) in ${REPO} passed every pipeline check. Merging is turned off for this repo, so do exactly this:\n` +
        `1. gh pr edit ${pr} ${ghRepo} --add-label ${CFG.merge.readyLabel}\n` +
        `2. Post one PR comment starting with "<!-- pipeline-verdict -->" and a "### Ready to merge" heading, saying CI is green, ` +
        `every review lens posted, no blocking finding is unresolved and every acceptance criterion is met.` +
        waivedNote(state) +
        '\n' +
        `Do not merge, change code or move the board card. Return outcome "ready".`,
      { agentType: RUNNER, ...modelFor('merge'), phase: 'Merge', label: `mark ready #${ticket}`, schema: FINISH_SCHEMA },
    )
    return stop(ticket, pr, 'ready', done?.summary ?? 'Marked ready; labelling may have failed.')
  }

  const judged = state.judgedHead
  const needsHuman = `return outcome "needs-human" with the reason in summary (don't label or comment: the workflow does)`
  const steps = [
    `Check the head: gh api repos/${REPO}/pulls/${pr} --jq .head.sha. The verdict approved ${judged}. If the head is anything ` +
      `else, ${needsHuman}: new commits arrived after the verdict (say the new head).`,
    `Update the branch if it is behind ${BASE}: gh api -X PUT repos/${REPO}/pulls/${pr}/update-branch -f expected_head_sha=${judged} ` +
      `(HTTP 202 means accepted; it can take a few seconds to show up in gh pr view ${pr} ${ghRepo} --json headRefOid). ` +
      `If it fails with HTTP 422 because of a merge conflict (the message says so, or gh api repos/${REPO}/pulls/${pr} --jq ` +
      `.mergeable_state prints dirty), return outcome "conflict" with GitHub's message in summary, and change nothing: the ` +
      `workflow resolves it. If it fails any other way (the head moved, anything else) that is not a rate limit, ${needsHuman}. ` +
      `After an update, confirm GitHub made the new head: gh api repos/${REPO}/commits/<new head> --jq '[.parents[].sha]' must ` +
      `include ${judged}; if it doesn't, ${needsHuman}. If the branch is not behind, skip this step.`,
    `Wait for CI on the current head: ${ciWait(pr)} If any check fails or isn't green, ${needsHuman}, naming the check.`,
    `gh pr merge ${pr} ${ghRepo} --${CFG.merge.method} --match-head-commit <the current head>${CFG.merge.deleteBranch ? ' --delete-branch' : ''}. ` +
      `The current head is ${judged}, or the update commit you confirmed in step 2. Never use --admin or --auto. If the merge fails ` +
      `because of a merge conflict, return outcome "conflict" as in step 2. If it fails for any other reason that is not a rate ` +
      `limit (branch protection needs an approval, the head moved, anything else), ${needsHuman}, quoting gh's error.`,
    `gh issue view ${ticket} ${ghRepo} --json state: if it is still open, close it with a comment linking PR #${pr}.`,
  ]
  if (state.waived?.length) {
    steps.push(
      `Once it has merged, post one PR comment starting with "<!-- pipeline-waived -->" and a "### Merged with escalations waived" ` +
        `heading, saying these escalation rules matched but were waived for this run, as a bulleted list:\n` +
        state.waived.map(w => `   - ${w}`).join('\n'),
    )
  }
  const b = CFG.board
  if (b.type === 'commands' && b.commands.done) steps.push(`Board: run ${code(fill(b.commands.done, { issue: ticket }))} from the worktree.`)
  if (b.type === 'commands' && b.commands.show) steps.push(`Board: run ${code(fill(b.commands.show, { issue: ticket }))} and report the card's status.`)
  if (b.type === 'github-project') steps.push(`Board: if issue #${ticket} isn't already in "${b.columns.done}", move it there (see Board below), then report its status.`)
  const result = await serialised(async (): Promise<TicketState> => {
    const done = await withRetry(
      `Merge PR #${pr} (issue #${ticket}) in ${REPO}. Don't rebase or push from the local worktree: GitHub updates the branch ` +
        `server-side and CI runs the same checks. Run gh and git commands from ${worktree(ticket)}; ${ROOT_NOTE}\n` +
        steps.map((s, i) => `${i + 1}. ${s}`).join('\n') +
        `\nReturn outcome "merged" only if gh pr view ${pr} ${ghRepo} --json state reports MERGED.` +
        (b.type === 'github-project' ? `\n\n${boardSection(ticket, ['done', 'show'])}` : ''),
      { agentType: RUNNER, ...modelFor('merge'), phase: 'Merge', label: `merge #${ticket}`, schema: FINISH_SCHEMA },
    )
    if (!done) return stop(ticket, pr, 'needs-human', 'The merge agent failed before reporting; check whether the PR merged.')
    if (done.outcome === 'conflict') {
      log(`#${ticket}: PR #${pr} conflicts with ${BASE}`)
      return { ...state, conflict: done.summary }
    }
    if (done.rateLimited && done.outcome !== 'merged') {
      return stop(ticket, pr, 'needs-human', `Still rate limited after ${RATE_LIMIT_ATTEMPTS} attempts; the PR was not merged. Re-run the merge later. ${done.summary}`)
    }
    log(`#${ticket}: ${done.outcome}`)
    return stop(ticket, pr, done.outcome, done.summary, done.outcome === 'needs-human' ? [done.summary] : [])
  })
  if (result.outcome !== 'merged') return result
  // Tickets waiting on this one can start now; cleanup runs outside the merge queue, so the next merge doesn't wait for it.
  settle[ticket]!('merged')
  const clean = await cleanup(ticket, pr)
  return { ...result, summary: `${result.summary} ${clean}`, worktreeKept: !/^Worktree removed\./.test(clean) }
}
