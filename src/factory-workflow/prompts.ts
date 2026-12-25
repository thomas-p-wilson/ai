// Shared pieces of the agents' prompts.

import { CFG, type BoardAction, type ModelStage } from './config'
import { BASE, REPO } from './run-args'

export const NS = 'ic:'

/** The lean, Bash-only agent for the workflow's scripted gh and git steps. */
export const RUNNER = `${NS}gh-runner`

export const fill = (template: string, vars: Record<string, string | number | null | undefined>): string =>
  template.replace(/\{(\w+)\}/g, (match, k: string) => (k in vars ? String(vars[k]) : match))
export const code = (s: string): string => '`' + s + '`'
export const bullets = (items: readonly string[]): string => items.map(s => `- ${s}`).join('\n')

export const ROOT_NOTE = 'ROOT is the main checkout: `ROOT="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"`.'
const worktreeRel = (n: number) => `${CFG.worktrees.dir}/${fill(CFG.worktrees.name, { issue: n })}`
export const worktree = (n: number): string => `"$ROOT/${worktreeRel(n)}"`

export const modelFor = (stage: ModelStage): { model?: string } => {
  const m = CFG.models[stage] ?? CFG.models.default
  return m ? { model: m } : {}
}

/** How to move a card, given once per prompt; the steps then just name the action. */
export function boardSection(n: number, actions: readonly BoardAction[]): string {
  const b = CFG.board
  if (b.type === 'none') return '## Board\n\nThis repo has no project board: skip every board step.'
  if (b.type === 'commands') {
    const lines = actions
      .filter(a => b.commands[a])
      .map(a => `- ${a}: ${code(fill(b.commands[a]!, { issue: a === 'add' ? '<new issue>' : n }))}`)
    const skipped = actions.filter(a => !b.commands[a])
    return (
      '## Board\n\nRun these from the worktree when a step names the action:\n' +
      (lines.length ? lines.join('\n') : '- (none configured)') +
      (skipped.length ? `\nNo command is configured for: ${skipped.join(', ')}. Skip those steps.` : '')
    )
  }
  const col: Record<'start' | 'review' | 'ready' | 'done', string> = { start: b.columns.inProgress, review: b.columns.review, ready: b.columns.ready, done: b.columns.done }
  const p = `${b.number} --owner ${b.owner}`
  return (
    `## Board\n\nGitHub Project ${b.owner}/${b.number}, single-select field "${b.statusField}". ` +
    'To move an issue to a column: find its item in ' + code(`gh project item-list ${p} --format json --limit 1000`) +
    ' (add it first with ' + code(`gh project item-add ${p} --url https://github.com/${REPO}/issues/<N>`) + ' if it is missing), ' +
    'get the field and option IDs from ' + code(`gh project field-list ${p} --format json`) +
    ' and the project ID from ' + code(`gh project view ${p} --format json`) + ', then run ' +
    code('gh project item-edit --id <item> --project-id <project> --field-id <field> --single-select-option-id <option>') + '.\n' +
    actions
      .map(a => {
        if (a === 'add') return `- add: add the new issue to the project with gh project item-add (no column change).`
        if (a === 'show') return `- show: report issue #${n}'s "${b.statusField}" value from gh project item-list.`
        return `- ${a}: move issue #${n} to "${col[a]}".`
      })
      .join('\n')
  )
}

export function projectSection(n: number, { withSetup = false, readOnly = false }: { withSetup?: boolean; readOnly?: boolean } = {}): string {
  const cmd = (label: string, c: string | null, fallback: string) => `- ${label}: ${c ? code(c) : fallback}`
  const lines = [
    `- Repository: ${REPO}. Pass ${code(`--repo ${REPO}`)} to gh when you aren't in the worktree.`,
    `- Default branch: ${BASE}`,
    `- Worktree: ${worktree(n)}. ${ROOT_NOTE} Start every command with ${code(`cd ${worktree(n)} && …`)}; never run git or build commands in $ROOT itself.`,
  ]
  if (readOnly) {
    lines.push(
      '- Read only: run no tests, builds, installs, linters or git hooks. Only a limited number of agents may run local checks ' +
        'at once, and CI runs them for this PR anyway. Read code and use gh.',
    )
  } else {
    lines.push(
      cmd('Test command (before each commit)', CFG.commands.test, "not configured: find the project's unit test command"),
      cmd('Other checks (before pushing)', CFG.commands.check, "not configured: run the project's lint and type checks if it has them"),
    )
  }
  if (withSetup) {
    lines.push(`- Branch name: ${code(fill(CFG.worktrees.branch, { issue: n }))} ({type} is fix, feat, chore, docs, perf, refactor, test or ci; {slug} is a few words from the title)`)
    const setup = [CFG.commands.setup, ...CFG.hooks.afterWorktreeCreate.map(h => fill(h, { issue: n }))].filter((s): s is string => !!s)
    lines.push(
      setup.length
        ? `- Setup, in the new worktree, in this order (stop if any fails):\n${setup.map(s => `  - ${code(s)}`).join('\n')}`
        : "- Setup: not configured: install the project's dependencies the way its README says.",
    )
  }
  const conv: string[] = []
  if (CFG.conventions.docs.length) conv.push(`Read the parts of these that apply to what you touch: ${CFG.conventions.docs.map(code).join(', ')}`)
  conv.push(...CFG.conventions.rules)
  return `## Project\n\n${lines.join('\n')}\n\n## Conventions\n\n${bullets(conv)}`
}

/** Tells an implementer up front which changes will send its PR to a human. */
export function escalationSummary(): string {
  const parts = CFG.escalation.rules.map(r =>
    [r.paths.length ? `${r.name} (${r.paths.join(', ')})` : '', r.labels.length ? `${r.name} (labels: ${r.labels.join(', ')})` : '']
      .filter(Boolean)
      .join('; '),
  )
  if (CFG.escalation.command) parts.push(`anything ${code(CFG.escalation.command)} flags`)
  return parts.length ? `Changes matching these escalation rules always go to a human. Make them only when the issue needs them: ${parts.join('; ')}.` : ''
}

export const RATE_LIMIT_NOTE =
  '\n\nRate limits: if a gh command fails with a rate-limit error, run `gh api rate_limit`, wait until the reset time, ' +
  'then retry. Prefer REST (`gh api repos/...`) over GraphQL-backed gh subcommands (`gh pr view`, `gh issue view`, ' +
  '`gh pr checks`) when GraphQL is exhausted. Never report something you could not check as failed: if a limit still blocks ' +
  'you after waiting, set rateLimited to true.'

const CI_WAIT_TEMPLATE =
  `gh pr checks <PR> --repo ${REPO} --watch --interval 30 (Bash timeout 600000; repeat while pending). Run it in the foreground: ` +
  'never with run_in_background, and never wait on it with a sleep/pgrep loop (pgrep -f matches the loop\'s own shell, so the loop never ends). ' +
  `Limits: note the time first (date +%s). If gh reports no checks on the current head, check again every 30 seconds; after 5 minutes ` +
  `with none, stop: no checks counts as not green ("no CI checks ran on the current head"), never as passed. If checks are still pending ` +
  `${CFG.ci.timeoutMinutes} minutes after you started, stop waiting: each pending check counts as not green ("still pending after ` +
  `${CFG.ci.timeoutMinutes} minutes").`

/** How to wait for CI on a PR, with its time limits. */
export const ciWait = (pr: number): string => CI_WAIT_TEMPLATE.replace('<PR>', String(pr))
