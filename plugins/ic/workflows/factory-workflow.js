export const meta = {
  name: 'factory-workflow',
  description: 'Implement, review, fix and merge (or escalate) each chosen ticket, one pipeline per ticket, driven by the repo\'s .claude/tickets.json',
  whenToUse:
    'Started by /ic:factory with args = { tickets: [12, 34], config: <.claude/tickets.json contents>, repo: { name: "owner/repo", defaultBranch: "main" }, concurrency?: { localChecks: 2 }, after?: { "34": [12] }, resume?: { "12": 88 }, escalation?: { allow: ["dependencies"] } }',
  phases: [
    { title: 'Implement', detail: 'claim, worktree, branch, code, tests, PR, or pick up an existing PR (at most concurrency.localChecks at once, in ticket order, after the tickets each waits for have merged)' },
    { title: 'Review', detail: 'one adversarial reviewer per lens, posting to the PR' },
    { title: 'Fix', detail: 'address findings and push (local checks), wait for CI, repeat on failure' },
    { title: 'Verdict', detail: 'CI, findings, acceptance criteria, escalation rules' },
    { title: 'Merge', detail: 'serialised: update branch on GitHub, CI, merge; then teardown hooks and worktree removal; or label for a human' },
  ],
}

// Config reference: skills/execution/factory/config.md in this plugin. Agents: agents/*.md.

const NS = 'ic:'

// ---------------------------------------------------------------------------
// Args and config
// ---------------------------------------------------------------------------

const tickets = (Array.isArray(args) ? args : (args?.tickets ?? [])).map(Number)
if (tickets.length === 0 || tickets.some(n => !Number.isInteger(n) || n <= 0)) {
  throw new Error(`factory-workflow expects args { tickets: [<issue numbers>], config, repo }, got tickets ${JSON.stringify(args?.tickets ?? args)}`)
}
const REPO = args?.repo?.name
const BASE = args?.repo?.defaultBranch
if (typeof REPO !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(REPO) || typeof BASE !== 'string' || !BASE) {
  throw new Error('factory-workflow needs args.repo = { name: "owner/repo", defaultBranch: "<branch>" } (from gh repo view --json nameWithOwner,defaultBranchRef)')
}
if (new Set(tickets).size !== tickets.length) throw new Error(`factory-workflow: a ticket is listed twice in ${JSON.stringify(tickets)}`)

/**
 * args.after = { "<ticket>": [<tickets in this run it waits for>] }: a ticket starts only once those have merged.
 * args.resume = { "<ticket>": <open PR number> }: the ticket already has a PR, so the pipeline starts at review.
 */
function resolveRunArgs() {
  const errors = []
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)
  const inRun = k => tickets.includes(Number(k))
  const after = {}
  if (args?.after != null) {
    if (!isObj(args.after)) errors.push('after must be an object of { "<ticket>": [<tickets>] }')
    else {
      for (const [k, v] of Object.entries(args.after)) {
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
      const state = {}
      const visit = (n, path) => {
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
  const resume = {}
  if (args?.resume != null) {
    if (!isObj(args.resume)) errors.push('resume must be an object of { "<ticket>": <PR number> }')
    else {
      for (const [k, v] of Object.entries(args.resume)) {
        if (!inRun(k)) errors.push(`resume: #${k} isn't a ticket in this run`)
        else if (!Number.isInteger(v) || v <= 0) errors.push(`resume.${k} must be a PR number`)
        else resume[Number(k)] = v
      }
    }
  }
  if (errors.length > 0) throw new Error(`factory-workflow args are invalid:\n- ${[...new Set(errors)].join('\n- ')}`)
  return { after, resume }
}
const { after: AFTER, resume: RESUME } = resolveRunArgs()

const DEFAULT_LENSES = [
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
  },
]

const DEFAULT_ESCALATION_RULES = [
  { name: 'ci', paths: ['.github/workflows/**', '.gitlab-ci.yml', '.circleci/**', 'Jenkinsfile', 'azure-pipelines.yml'] },
  {
    name: 'dependencies',
    paths: [
      'package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock*',
      'go.mod', 'go.sum', 'Cargo.toml', 'Cargo.lock',
      'requirements*.txt', 'pyproject.toml', 'poetry.lock', 'uv.lock', 'Pipfile*',
      'Gemfile*', 'composer.*', 'pom.xml', 'build.gradle*',
    ],
  },
  { name: 'migrations', paths: ['**/migrations/**', '**/migrate/**'] },
]

const KNOWN_SECTIONS = ['$schema', 'commands', 'conventions', 'worktrees', 'hooks', 'board', 'eligibility', 'review', 'escalation', 'merge', 'models', 'concurrency', 'ci']
const MODEL_STAGES = ['default', 'implement', 'review', 'fix', 'verdict', 'merge']

/** Applies defaults to the repo's .claude/tickets.json and rejects anything malformed. */
function resolveConfig(raw) {
  const errors = []
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)
  const obj = (v, path) => {
    if (v === undefined || v === null) return {}
    if (!isObj(v)) errors.push(`${path} must be an object`)
    return isObj(v) ? v : {}
  }
  const str = (v, path, def = null) => {
    if (v === undefined || v === null) return def
    if (typeof v !== 'string' || !v.trim()) errors.push(`${path} must be a non-empty string`)
    return typeof v === 'string' && v.trim() ? v : def
  }
  const strs = (v, path, def = []) => {
    if (v === undefined || v === null) return def
    const ok = Array.isArray(v) && v.every(s => typeof s === 'string' && s.trim())
    if (!ok) errors.push(`${path} must be an array of non-empty strings`)
    return ok ? v : def
  }
  const bool = (v, path, def) => {
    if (v === undefined || v === null) return def
    if (typeof v !== 'boolean') errors.push(`${path} must be true or false`)
    return typeof v === 'boolean' ? v : def
  }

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
  let board = { type: 'none' }
  if (boardType === 'github-project') {
    const owner = str(b.owner, 'board.owner')
    if (!owner) errors.push('board.owner is required for a github-project board')
    if (!Number.isInteger(b.number) || b.number <= 0) errors.push('board.number must be the project number for a github-project board')
    const cols = obj(b.columns, 'board.columns')
    board = {
      type: 'github-project',
      owner,
      number: b.number,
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
    const commandsOut = {}
    for (const [action, cmd] of Object.entries(cmds)) {
      if (!['start', 'review', 'ready', 'done', 'add', 'show'].includes(action)) errors.push(`board.commands.${action} is not a board action`)
      else commandsOut[action] = str(cmd, `board.commands.${action}`)
    }
    board = { type: 'commands', commands: commandsOut }
  } else if (boardType !== 'none') {
    errors.push(`board.type must be github-project, commands or none, not "${boardType}"`)
  }

  const r = obj(root.review, 'review')
  const lenses = DEFAULT_LENSES.map(l => ({ ...l }))
  for (const [i, o] of (Array.isArray(r.lenses) ? r.lenses : r.lenses == null ? [] : (errors.push('review.lenses must be an array'), [])).entries()) {
    const path = `review.lenses[${i}]`
    if (!isObj(o) || typeof o.key !== 'string' || !/^[a-z0-9-]+$/.test(o.key)) {
      errors.push(`${path} needs a key of lowercase letters, digits and dashes`)
      continue
    }
    const at = lenses.findIndex(l => l.key === o.key)
    if (o.enabled === false) {
      if (at >= 0) lenses.splice(at, 1)
    } else if (typeof o.focus === 'string' && o.focus.trim()) {
      if (at >= 0) lenses[at] = { key: o.key, focus: o.focus }
      else lenses.push({ key: o.key, focus: o.focus })
    } else if (typeof o.append === 'string' && o.append.trim()) {
      if (at >= 0) lenses[at] = { key: o.key, focus: `${lenses[at].focus} ${o.append}` }
      else errors.push(`${path} appends to "${o.key}", which isn't a lens; use focus to add a new one`)
    } else {
      errors.push(`${path} needs focus, append or enabled: false`)
    }
  }
  if (lenses.length === 0) errors.push('review.lenses removes every lens; at least one must remain')

  const e = obj(root.escalation, 'escalation')
  const rules = DEFAULT_ESCALATION_RULES.map(x => ({ paths: [], labels: [], ...x }))
  for (const [i, o] of (Array.isArray(e.rules) ? e.rules : e.rules == null ? [] : (errors.push('escalation.rules must be an array'), [])).entries()) {
    const path = `escalation.rules[${i}]`
    if (!isObj(o) || typeof o.name !== 'string' || !o.name.trim()) {
      errors.push(`${path} needs a name`)
      continue
    }
    const at = rules.findIndex(x => x.name === o.name)
    if (o.enabled === false) {
      if (at >= 0) rules.splice(at, 1)
      continue
    }
    const rule = { name: o.name, paths: strs(o.paths, `${path}.paths`), labels: strs(o.labels, `${path}.labels`) }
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
  const models = {}
  for (const [k, v] of Object.entries(mo)) {
    if (!MODEL_STAGES.includes(k)) errors.push(`models.${k} is not one of ${MODEL_STAGES.join(', ')}`)
    else models[k] = str(v, `models.${k}`)
  }

  // How many agents that run local commands (installs, tests, git hooks, teardown) may run at once.
  // args.concurrency.localChecks (from /ic:factory --local-checks N) overrides the repo's value.
  const cc = obj(root.concurrency, 'concurrency')
  const localChecks = args?.concurrency?.localChecks ?? cc.localChecks ?? 2
  if (!Number.isInteger(localChecks) || localChecks < 1 || localChecks > 16) {
    errors.push(`concurrency.localChecks (or --local-checks) must be a whole number from 1 to 16, not ${JSON.stringify(localChecks)}`)
  }

  // How long any CI wait may last before the pending checks count as failed.
  const ciCfg = obj(root.ci, 'ci')
  const ci = { timeoutMinutes: ciCfg.timeoutMinutes ?? 60 }
  if (!Number.isInteger(ci.timeoutMinutes) || ci.timeoutMinutes < 5 || ci.timeoutMinutes > 1440) {
    errors.push(`ci.timeoutMinutes must be a whole number from 5 to 1440, not ${JSON.stringify(ci.timeoutMinutes)}`)
  }

  if (errors.length > 0) throw new Error(`.claude/tickets.json is invalid:\n- ${errors.join('\n- ')}`)
  return { commands, conventions, worktrees, hooks, board, lenses, escalation, merge, models, localChecks, ci }
}

const CFG = resolveConfig(args?.config)

/**
 * args.escalation.allow (from /ic:factory --allow): escalation rules waived for this run. A waived match doesn't stop
 * the merge, but it is still reported. Rules that mean "the check couldn't run", and the ci rule (a PR that edits CI
 * can make its own checks pass), can't be waived.
 */
const NEVER_WAIVED = ['ci', 'escalation-check', 'escalation-command']
function resolveAllow() {
  const raw = args?.escalation?.allow
  if (raw == null) return []
  const errors = []
  if (!Array.isArray(raw) || raw.some(x => typeof x !== 'string' || !x.trim())) errors.push('escalation.allow must be an array of rule names')
  else {
    const known = CFG.escalation.rules.map(r => r.name)
    for (const name of raw) {
      if (NEVER_WAIVED.includes(name)) errors.push(`escalation.allow: "${name}" can't be waived`)
      // With an escalation command, any rule name it reports can be waived, so unknown names are allowed.
      else if (!known.includes(name) && !CFG.escalation.command) {
        errors.push(`escalation.allow: "${name}" isn't an escalation rule (rules: ${known.join(', ') || 'none'})`)
      }
    }
  }
  if (errors.length > 0) throw new Error(`factory-workflow args are invalid:\n- ${errors.join('\n- ')}`)
  return [...new Set(raw)]
}
const ALLOW = resolveAllow()

// ---------------------------------------------------------------------------
// Prompt building
// ---------------------------------------------------------------------------

const fill = (template, vars) => template.replace(/\{(\w+)\}/g, (match, k) => (k in vars ? String(vars[k]) : match))
const code = s => '`' + s + '`'
const bullets = items => items.map(s => `- ${s}`).join('\n')

const ROOT_NOTE = 'ROOT is the main checkout: `ROOT="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"`.'
const worktreeRel = n => `${CFG.worktrees.dir}/${fill(CFG.worktrees.name, { issue: n })}`
const worktree = n => `"$ROOT/${worktreeRel(n)}"`

const modelFor = stage => {
  const m = CFG.models[stage] ?? CFG.models.default
  return m ? { model: m } : {}
}

/** How to move a card, given once per prompt; the steps then just name the action. */
function boardSection(n, actions) {
  const b = CFG.board
  if (b.type === 'none') return '## Board\n\nThis repo has no project board: skip every board step.'
  if (b.type === 'commands') {
    const lines = actions
      .filter(a => b.commands[a])
      .map(a => `- ${a}: ${code(fill(b.commands[a], { issue: a === 'add' ? '<new issue>' : n }))}`)
    const skipped = actions.filter(a => !b.commands[a])
    return (
      '## Board\n\nRun these from the worktree when a step names the action:\n' +
      (lines.length ? lines.join('\n') : '- (none configured)') +
      (skipped.length ? `\nNo command is configured for: ${skipped.join(', ')}. Skip those steps.` : '')
    )
  }
  const col = { start: b.columns.inProgress, review: b.columns.review, ready: b.columns.ready, done: b.columns.done }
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

function projectSection(n, { withSetup = false, readOnly = false } = {}) {
  const cmd = (label, c, fallback) => `- ${label}: ${c ? code(c) : fallback}`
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
    const setup = [CFG.commands.setup, ...CFG.hooks.afterWorktreeCreate.map(h => fill(h, { issue: n }))].filter(Boolean)
    lines.push(
      setup.length
        ? `- Setup, in the new worktree, in this order (stop if any fails):\n${setup.map(s => `  - ${code(s)}`).join('\n')}`
        : "- Setup: not configured: install the project's dependencies the way its README says.",
    )
  }
  const conv = []
  if (CFG.conventions.docs.length) conv.push(`Read the parts of these that apply to what you touch: ${CFG.conventions.docs.map(code).join(', ')}`)
  conv.push(...CFG.conventions.rules)
  return `## Project\n\n${lines.join('\n')}\n\n## Conventions\n\n${bullets(conv)}`
}

function escalationSummary() {
  const parts = CFG.escalation.rules.map(r =>
    [r.paths.length ? `${r.name} (${r.paths.join(', ')})` : '', r.labels.length ? `${r.name} (labels: ${r.labels.join(', ')})` : '']
      .filter(Boolean)
      .join('; '),
  )
  if (CFG.escalation.command) parts.push(`anything ${code(CFG.escalation.command)} flags`)
  return parts.length ? `Changes matching these escalation rules always go to a human. Make them only when the issue needs them: ${parts.join('; ')}.` : ''
}

// ---------------------------------------------------------------------------
// Escalation matching (in code, not by an agent)
// ---------------------------------------------------------------------------

function globToRegExp(glob) {
  const g = glob.includes('/') ? glob.replace(/^\//, '') : `**/${glob}`
  let re = ''
  for (let i = 0; i < g.length; i++) {
    const ch = g[i]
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

const RULE_MATCHERS = CFG.escalation.rules.map(r => ({ ...r, regexps: r.paths.map(p => ({ p, re: globToRegExp(p) })) }))

function matchEscalations(files, labels) {
  const out = []
  for (const r of RULE_MATCHERS) {
    const hitFiles = files.filter(f => r.regexps.some(x => x.re.test(f)))
    const hitLabels = labels.filter(l => r.labels.includes(l))
    if (hitFiles.length) out.push({ rule: r.name, reason: `changes ${hitFiles.slice(0, 5).join(', ')}${hitFiles.length > 5 ? ` and ${hitFiles.length - 5} more` : ''}` })
    if (hitLabels.length) out.push({ rule: r.name, reason: `labelled ${hitLabels.join(', ')}` })
  }
  return out
}

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const RATE_LIMITED = {
  type: 'boolean',
  description:
    'True when a GitHub API rate limit stopped you from completing or checking something, even after waiting and retrying. Never report a check you could not run as failed.',
}

const IMPLEMENT_SCHEMA = {
  type: 'object',
  properties: {
    outcome: { type: 'string', enum: ['pr_opened', 'stopped'], description: 'pr_opened also covers a picked-up PR in resume mode' },
    pr: { type: ['integer', 'null'], description: 'PR number, when one was opened' },
    branch: { type: ['string', 'null'] },
    worktree: { type: 'boolean', description: "The ticket's worktree exists when you return" },
    summary: { type: 'string', description: 'What was done, or where and why it stopped' },
  },
  required: ['outcome', 'pr', 'branch', 'worktree', 'summary'],
}

const REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    posted: { type: 'boolean', description: 'The review comment was posted to the PR' },
    rateLimited: RATE_LIMITED,
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          severity: { type: 'string', enum: ['blocking', 'should-fix', 'nit'] },
          location: { type: 'string' },
          summary: { type: 'string' },
        },
        required: ['id', 'severity', 'location', 'summary'],
      },
    },
  },
  required: ['posted', 'findings'],
}

const HEAD_SCHEMA = {
  type: 'object',
  properties: {
    sha: { type: 'string', description: "The PR's head commit SHA, verbatim (40 hex characters)" },
    state: { type: 'string', description: 'The PR state, verbatim (open or closed)' },
    rateLimited: RATE_LIMITED,
  },
  required: ['sha', 'state'],
}

const MARKERS_SCHEMA = {
  type: 'object',
  properties: {
    checked: { type: 'boolean', description: 'The command ran successfully' },
    markers: { type: 'array', items: { type: 'string' }, description: 'Every line the command printed, verbatim' },
    rateLimited: RATE_LIMITED,
  },
  required: ['checked', 'markers'],
}

const FIX_SCHEMA = {
  type: 'object',
  properties: {
    outcome: { type: 'string', enum: ['pushed', 'stopped'] },
    summary: { type: 'string' },
  },
  required: ['outcome', 'summary'],
}

const CI_SCHEMA = {
  type: 'object',
  properties: {
    green: { type: 'boolean', description: 'Every check on the current head passed (skipped counts as passed)' },
    stuck: {
      type: 'boolean',
      description: 'True when no check ever appeared on the current head, or checks were still pending at the time limit. Not true for a check that failed.',
    },
    conflicting: {
      type: 'boolean',
      description: "Only when stuck: true when the PR has merge conflicts with its base (mergeable_state is dirty), which stops CI from running",
    },
    failures: {
      type: 'array',
      items: {
        type: 'object',
        properties: { name: { type: 'string' }, summary: { type: 'string', description: 'Why it failed, from the logs' } },
        required: ['name', 'summary'],
      },
    },
    rateLimited: RATE_LIMITED,
  },
  required: ['green', 'failures'],
}

const CLEANUP_SCHEMA = {
  type: 'object',
  properties: {
    removed: { type: 'boolean', description: 'The worktree no longer exists' },
    hookFailures: { type: 'array', items: { type: 'string' }, description: 'Each teardown command that failed, with why' },
    summary: { type: 'string' },
  },
  required: ['removed', 'hookFailures', 'summary'],
}

const FACTS_SCHEMA = {
  type: 'object',
  properties: {
    files: { type: 'array', items: { type: 'string' }, description: 'Every changed file path, verbatim' },
    prLabels: { type: 'array', items: { type: 'string' } },
    issueLabels: { type: 'array', items: { type: 'string' } },
    command: {
      type: ['object', 'null'],
      description: 'Only when an escalation command was given; null otherwise',
      properties: {
        ok: { type: 'boolean', description: 'It exited 0 and printed JSON with an escalations array' },
        escalations: {
          type: 'array',
          items: { type: 'object', properties: { rule: { type: 'string' }, reason: { type: 'string' } }, required: ['rule', 'reason'] },
        },
        error: { type: 'string', description: 'When not ok: the exit code and the last lines of output' },
      },
      required: ['ok', 'escalations'],
    },
    rateLimited: RATE_LIMITED,
  },
  required: ['files', 'prLabels', 'issueLabels', 'command'],
}

const VERDICT_SCHEMA = {
  type: 'object',
  properties: {
    decision: { type: 'string', enum: ['merge', 'block'] },
    head: { type: 'string', description: "The PR head commit SHA you judged (40 hex characters), read before you started and confirmed unchanged at the end" },
    ciGreen: { type: 'boolean' },
    unresolvedBlocking: { type: 'array', items: { type: 'string' }, description: 'IDs and one-line summaries' },
    unresolvedShouldFix: { type: 'array', items: { type: 'string' } },
    acceptanceCriteria: {
      type: 'array',
      items: {
        type: 'object',
        properties: { criterion: { type: 'string' }, met: { type: 'boolean' }, evidence: { type: 'string' } },
        required: ['criterion', 'met', 'evidence'],
      },
    },
    reasons: {
      type: 'array',
      items: { type: 'string' },
      description: 'Why it must not merge. MUST be empty when decision is merge: put passing notes nowhere.',
    },
    rateLimited: RATE_LIMITED,
  },
  required: ['decision', 'head', 'ciGreen', 'unresolvedBlocking', 'unresolvedShouldFix', 'acceptanceCriteria', 'reasons'],
}

const ESCALATE_SCHEMA = {
  type: 'object',
  properties: {
    labelled: { type: 'boolean', description: 'The label is on the PR' },
    commented: { type: 'boolean', description: 'The comment was posted' },
    rateLimited: RATE_LIMITED,
  },
  required: ['labelled', 'commented'],
}

const FINISH_SCHEMA = {
  type: 'object',
  properties: {
    outcome: { type: 'string', enum: ['merged', 'ready', 'needs-human', 'conflict'] },
    summary: {
      type: 'string',
      description: 'What happened; for needs-human, why it could not merge, as a sentence a human can act on; for conflict, what GitHub reported',
    },
    rateLimited: {
      type: 'boolean',
      description:
        'True when a rate limit stopped the merge before anything was merged or labelled. The workflow retries; do not label for a human because of it.',
    },
  },
  required: ['outcome', 'summary'],
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const RATE_LIMIT_NOTE =
  '\n\nRate limits: if a gh command fails with a rate-limit error, run `gh api rate_limit`, wait until the reset time, ' +
  'then retry. Prefer REST (`gh api repos/...`) over GraphQL-backed gh subcommands (`gh pr view`, `gh issue view`, ' +
  '`gh pr checks`) when GraphQL is exhausted. Never report something you could not check as failed: if a limit still blocks ' +
  'you after waiting, set rateLimited to true.'

const CI_WAIT =
  `gh pr checks <PR> --repo ${REPO} --watch --interval 30 (Bash timeout 600000; repeat while pending). Run it in the foreground: ` +
  'never with run_in_background, and never wait on it with a sleep/pgrep loop (pgrep -f matches the loop\'s own shell, so the loop never ends). ' +
  `Limits: note the time first (date +%s). If gh reports no checks on the current head, check again every 30 seconds; after 5 minutes ` +
  `with none, stop: no checks counts as not green ("no CI checks ran on the current head"), never as passed. If checks are still pending ` +
  `${CFG.ci.timeoutMinutes} minutes after you started, stop waiting: each pending check counts as not green ("still pending after ` +
  `${CFG.ci.timeoutMinutes} minutes").`

const RATE_LIMIT_ATTEMPTS = 3

/** Runs an agent, re-running it while it reports being rate limited. Returns the last result. */
async function withRetry(prompt, opts) {
  let result
  for (let attempt = 1; attempt <= RATE_LIMIT_ATTEMPTS; attempt++) {
    result = await agent(prompt + RATE_LIMIT_NOTE, opts)
    if (!result?.rateLimited) return result
    log(`${opts.label}: rate limited (attempt ${attempt}/${RATE_LIMIT_ATTEMPTS})`)
  }
  return result
}

/** Stops this ticket's pipeline; later stages are skipped. `extra` carries report-only fields such as waitedFor. */
const stop = (ticket, pr, outcome, summary, reasons = [], extra = {}) => ({ done: true, ticket, pr, outcome, summary, reasons, ...extra })

const SHA = /^[0-9a-f]{40}$/
const marker = (lens, sha) => `<!-- pipeline-review:${lens} @${sha} -->`

// Merges run one at a time so each PR is updated onto a default branch that includes the previous merge.
let mergeQueue = Promise.resolve()
const serialised = fn => {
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
const PRIORITY = { implement: 1, fix: 2, cleanup: 3 }
const local = (() => {
  let active = 0
  let seq = 0
  const waiting = []
  const next = () => {
    while (active < CFG.localChecks && waiting.length > 0) {
      waiting.sort((a, b) => b.priority - a.priority || a.seq - b.seq)
      active++
      waiting.shift().resolve()
    }
  }
  return async (priority, fn) => {
    await new Promise(resolve => {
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

/**
 * The merge gate, enforced here rather than trusted to the verdict agent:
 * a `merge` decision only stands if every condition behind it holds.
 */
function gate(verdict, escalations) {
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
function escalationsFrom(facts) {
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

log(
  `${REPO} → ${BASE}. Lenses: ${CFG.lenses.map(l => l.key).join(', ')}. Board: ${CFG.board.type}. ` +
    `Merge: ${CFG.merge.enabled ? CFG.merge.method : `off (label ${CFG.merge.readyLabel})`}. ` +
    `Local checks: at most ${CFG.localChecks} at once; tickets start in order ${tickets.map(t => `#${t}`).join(', ')}.` +
    (ALLOW.length ? ` Escalation rules waived for this run: ${ALLOW.join(', ')}.` : ''),
)

const CI_ATTEMPTS = 3
/** How many times one ticket's merge conflicts are resolved (each followed by a fresh review) before it goes to a human. */
const CONFLICT_ROUNDS = 2

/** After a merge: teardown hooks (local, so limited) then worktree removal. Returns a line for the summary. */
async function cleanup(ticket, pr) {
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
      { ...modelFor('merge'), effort: 'low', phase: 'Merge', label: `clean up #${ticket}`, schema: CLEANUP_SCHEMA },
    )
  const clean = teardown.length ? await local(PRIORITY.cleanup, run) : await run()
  if (!clean) return 'Cleanup failed before reporting; the worktree may still exist.'
  const failures = clean.hookFailures.length ? ` Teardown failures: ${clean.hookFailures.join('; ')}.` : ''
  return `${clean.removed ? 'Worktree removed.' : 'Worktree kept.'}${failures} ${clean.summary}`.trim()
}

// ---------------------------------------------------------------------------
// Pipeline
// ---------------------------------------------------------------------------

/**
 * Each ticket's outcome, for the tickets that wait on it (args.after). Settled with 'merged' as soon as the merge
 * lands (before cleanup), and otherwise with the final outcome when the ticket's chain ends, however it ends.
 */
const finished = {}
const settle = {}
for (const n of tickets) finished[n] = new Promise(resolve => (settle[n] = resolve))


// 1. Implement, or pick up the PR a previous run (or a human) left
async function implement(n) {
  const deps = AFTER[n] ?? []
  if (deps.length > 0) {
    log(`#${n}: waiting for ${deps.map(d => `#${d}`).join(', ')} to merge`)
    const outcomes = await Promise.all(deps.map(d => finished[d]))
    const failed = deps.map((d, i) => ({ d, outcome: outcomes[i] })).filter(x => x.outcome !== 'merged')
    if (failed.length > 0) {
      const which = failed.map(x => `#${x.d} (${x.outcome})`).join(', ')
      log(`#${n}: not started, because ${which} didn't merge`)
      return stop(n, null, 'stopped', `Not started: it waits for ${which}, which didn't merge. Nothing was changed for this ticket.`, [], {
        waitedFor: failed.map(x => x.d),
      })
    }
  }

  const resumePr = RESUME[n]
  const impl = await local(PRIORITY.implement, () =>
    agent(
      resumePr
        ? `Resume mode. Issue #${n}, PR #${resumePr}. Pick up the existing PR, following your instructions. ` +
            `If it has merge conflicts with ${BASE}, resolve them as in conflict mode before you return. ` +
            `Remove these labels from the PR if it has them: ${code(CFG.merge.humanLabel)}, ${code(CFG.merge.readyLabel)}.\n\n` +
            `${projectSection(n, { withSetup: true })}\n\n${boardSection(n, ['review', 'show'])}\n\nIf you stop, say why in your summary, as a sentence a human can act on: the workflow labels the PR and posts your reason for a human.`
        : `Implement mode. Issue #${n}. Implement the issue and open a PR, following your instructions.\n\n` +
            `${projectSection(n, { withSetup: true })}\n\n${escalationSummary()}\n\n` +
            `${boardSection(n, ['start', 'review', 'ready', 'add', 'show'])}\n\n` +
            `If you stop, say why in your summary, as a sentence a human can act on: the workflow labels the PR and posts your reason for a human.`,
      {
        agentType: `${NS}ticket-implementer`,
        ...modelFor('implement'),
        phase: 'Implement',
        label: resumePr ? `resume #${n}` : `implement #${n}`,
        schema: IMPLEMENT_SCHEMA,
      },
    ),
  )
  if (!impl) {
    return stop(n, resumePr ?? null, 'stopped', `The ${resumePr ? 'resume' : 'implementer'} agent failed before reporting; its worktree may exist.`, [], {
      worktree: true,
    })
  }
  if (impl.outcome !== 'pr_opened' || !impl.pr) {
    return stop(n, impl.pr, impl.pr ? 'needs-human' : 'stopped', impl.summary, [], { worktree: impl.worktree ?? impl.pr != null })
  }
  log(resumePr ? `#${n}: picked up PR #${impl.pr}` : `#${n}: PR #${impl.pr} opened`)
  return { ticket: n, pr: impl.pr, implementation: impl.summary, resumed: !!resumePr }
}

// 2. Review: every lens in parallel, while CI runs, each marking its comment with the head it reviewed
async function review(state) {
  const { ticket, pr } = state
  const head = await withRetry(
    `Run exactly this and nothing else:\n` +
      `gh api repos/${REPO}/pulls/${pr} --jq '.head.sha + " " + .state'\n` +
      `Return the two words it printed, verbatim, as sha and state. If it exits non-zero, return sha "" and state "".`,
    { ...modelFor('review'), effort: 'low', phase: 'Review', label: `head #${ticket}`, schema: HEAD_SCHEMA },
  )
  if (!head || head.rateLimited || !SHA.test(head.sha)) {
    return stop(ticket, pr, 'stopped', `Could not read PR #${pr}'s head commit, so it wasn't reviewed. Re-run /ic:factory ${ticket} to pick it up.`)
  }
  if (head.state !== 'open') return stop(ticket, pr, 'stopped', `PR #${pr} is ${head.state || 'not open'}; nothing to review.`)
  const sha = head.sha

  const reviewLens = lens =>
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
      { ...modelFor('review'), effort: 'low', phase: 'Review', label: `verify comments #${ticket}`, schema: MARKERS_SCHEMA },
    )
  const allKeys = CFG.lenses.map(l => l.key)
  const byLens = {}
  let toRun = allKeys
  let missing = allKeys
  // A lens that didn't post gets one more run; a reviewer that already posted for this head edits its comment instead.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const out = await parallel(toRun.map(k => () => reviewLens(CFG.lenses.find(l => l.key === k))))
    toRun.forEach((k, i) => {
      if (out[i]) byLens[k] = out[i]
    })
    const check = await listMarkers()
    const valid = !!check && check.checked !== false && !check.rateLimited && Array.isArray(check.markers)
    const found = valid
      ? check.markers
          .map(m => /^([a-z0-9-]+)@([0-9a-f]{40})$/.exec(m.trim()))
          .filter(m => m && m[2] === sha)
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
  const findings = allKeys.filter(k => byLens[k]).flatMap(k => byLens[k].findings)
  const count = s => findings.filter(f => f.severity === s).length
  log(`#${ticket}: ${count('blocking')} blocking, ${count('should-fix')} should-fix, ${count('nit')} nit`)
  return { ...state, findings, missingLenses: missing, reviewedHead: sha }
}

// 3. Fix: address findings and push (local checks), then wait for CI (GitHub only); repeat on CI failure
async function fix(state) {
  const { ticket, pr, reviewedHead } = state
  const tail =
    `\n\n${projectSection(ticket)}\n\n${boardSection(ticket, ['add'])}\n\n` +
    `Push your fixes and return; don't wait for CI, the workflow does. If you stop, say why in your summary, as a sentence a human can act on: the workflow labels the PR and posts your reason for a human.`
  const opts = { agentType: `${NS}ticket-implementer`, ...modelFor('fix'), phase: 'Fix' }
  const summaries = []
  // With no findings and every lens posted, there's nothing to answer: go straight to CI.
  let prompt =
    state.findings.length === 0 && state.missingLenses.length === 0
      ? null
      : `Fix mode. Issue #${ticket}, PR #${pr}. The pipeline reviewers have posted their comments on head ${reviewedHead}: ` +
        `the ones whose marker line ends ${code(`@${reviewedHead} -->`)}. Pipeline review comments with any other head are from ` +
        `earlier rounds; ignore them. Address the current ones, following your instructions.${tail}`
  for (let round = 1; round <= CI_ATTEMPTS; round++) {
    if (prompt) {
      const result = await local(PRIORITY.fix, () =>
        agent(prompt, { ...opts, label: round === 1 ? `fix #${ticket}` : `ci fix #${ticket} (${round})`, schema: FIX_SCHEMA }),
      )
      if (!result || result.outcome === 'stopped') {
        return stop(ticket, pr, 'needs-human', result?.summary ?? 'The fix agent failed before reporting.')
      }
      summaries.push(result.summary)
    }
    const ci = await withRetry(
      `Wait for CI on PR #${pr} in ${REPO}'s current head and report the result. Change nothing.\n` +
        `1. ${CI_WAIT.replace('<PR>', pr)}\n` +
        `2. If every check passed (skipped counts as passed), return green true and no failures.\n` +
        `3. If no check appeared, or checks were still pending at the time limit, return green false and stuck true, with each ` +
        `pending check (or "no checks") as a failure. Then run gh api repos/${REPO}/pulls/${pr} --jq .mergeable_state ` +
        `(if it prints unknown, wait 10 seconds and run it again, up to 3 times) and set conflicting true only if it printed dirty.\n` +
        `4. Otherwise return green false and, for each failing check, its name and a short summary of why it failed: ` +
        `read gh run view <run-id> --repo ${REPO} --log-failed and quote the decisive lines (error, failing test, file:line).`,
      { ...modelFor('fix'), effort: 'low', phase: 'Fix', label: `ci #${ticket}${round > 1 ? ` (${round})` : ''}`, schema: CI_SCHEMA },
    )
    // If CI couldn't be read, carry on: the verdict checks CI itself and blocks unless it is green.
    if (!ci || ci.rateLimited || ci.green) return { ...state, fix: summaries.join(' ') }
    if (ci.stuck && ci.conflicting) {
      // GitHub doesn't run pull_request checks on a PR that conflicts with its base: resolve the conflict, not the code.
      log(`#${ticket}: CI didn't run because PR #${pr} conflicts with ${BASE}`)
      return { ...state, conflict: `CI didn't run on PR #${pr} because it has merge conflicts with ${BASE}.` }
    }
    if (ci.stuck) {
      // No checks, or checks that never finish: a code fix won't help.
      const why = ci.failures.map(f => `${f.name}: ${f.summary}`).join('; ') || 'no checks finished'
      log(`#${ticket}: CI never finished (${why})`)
      return { ...state, fix: summaries.join(' '), ciFailed: [`CI did not finish on the PR's head: ${why}`] }
    }
    const failing = ci.failures.map(f => `- ${f.name}: ${f.summary}`).join('\n') || '- (no failure details were reported)'
    log(`#${ticket}: CI failed (${ci.failures.map(f => f.name).join(', ') || 'unknown'}), round ${round}/${CI_ATTEMPTS}`)
    if (round === CI_ATTEMPTS) {
      return { ...state, ciFailed: ci.failures.map(f => `CI still failing after ${CI_ATTEMPTS} CI runs with fixes between them: ${f.name}: ${f.summary}`) }
    }
    prompt =
      `CI mode. Issue #${ticket}, PR #${pr}. These checks failed on the PR's current head:\n${failing}\n` +
      `Reproduce each failure locally where you can, fix it, and push, following your instructions. If a failure is ` +
      `outside this PR (flaky infrastructure, an unrelated broken test on ${BASE}), stop instead.${tail}`
  }
}

// 4. Verdict: the agent judges CI, findings, criteria and post-review commits; escalation is matched here, in code
async function verdict(state) {
  if (state.ciFailed) return { ...state, merge: false, reasons: state.ciFailed }
  const { ticket, pr, reviewedHead } = state
  const missingNote =
    state.missingLenses.length > 0
      ? `\n\nThese review lenses failed to post and count as unreviewed: ${state.missingLenses.join(', ')}. Decide block.`
      : ''
  const commandStep = CFG.escalation.command
    ? `4. From the worktree ${worktree(ticket)} (${ROOT_NOTE}), run ${code(fill(CFG.escalation.command, { pr, issue: ticket }))}. ` +
      'If it exits 0 and prints JSON with an "escalations" array, return that array exactly in command.escalations with ok true. ' +
      'Otherwise set ok false, escalations [] and put the exit code and last lines of output in error.'
    : '4. No escalation command is configured: return command as null.'
  const [decision, facts] = await parallel([
    () =>
      withRetry(
        `PR #${pr} closes issue #${ticket}. Decide whether it can be merged without a human, following your instructions. ` +
          `Escalation rules are checked separately; ignore them.\n\n` +
          `The pipeline reviews covered head ${reviewedHead}: their marker lines end ${code(`@${reviewedHead} -->`)}, and ` +
          `pipeline review comments with any other head are from earlier rounds. Commits after ${reviewedHead} were never ` +
          `reviewed: review that diff yourself, as described under "Commits after the review".${missingNote}\n\n` +
          `Waiting for CI: ${CI_WAIT.replace('<PR>', pr)}\n\n` +
          `${projectSection(ticket, { readOnly: true })}`,
        { agentType: `${NS}pr-verdict`, ...modelFor('verdict'), phase: 'Verdict', label: `verdict #${ticket}`, schema: VERDICT_SCHEMA },
      ),
    () =>
      withRetry(
        'Collect facts; do not judge them. Copy every value verbatim.\n' +
          `1. files: gh api repos/${REPO}/pulls/${pr}/files --paginate --jq '.[].filename'\n` +
          `2. prLabels: gh api repos/${REPO}/issues/${pr} --jq '.labels[].name'\n` +
          `3. issueLabels: gh api repos/${REPO}/issues/${ticket} --jq '.labels[].name'\n` +
          commandStep,
        { ...modelFor('verdict'), effort: 'low', phase: 'Verdict', label: `escalation facts #${ticket}`, schema: FACTS_SCHEMA },
      ),
  ])
  const matched = escalationsFrom(facts)
  const escalations = matched.filter(e => !ALLOW.includes(e.rule))
  const waived = matched.filter(e => ALLOW.includes(e.rule)).map(e => `${e.rule}: ${e.reason}`)
  if (waived.length) log(`#${ticket}: escalation waived for this run: ${waived.join('; ')}`)
  if (!decision) return { ...state, waived, merge: false, reasons: ['The verdict agent failed before reporting.', ...escalations.map(e => `Escalation (${e.rule}): ${e.reason}`)] }
  if (decision.rateLimited) log(`#${ticket}: verdict still rate limited after ${RATE_LIMIT_ATTEMPTS} attempts`)
  const { merge, reasons } = gate(decision, escalations)
  if (state.missingLenses.length > 0) reasons.push(`Review lenses that never posted: ${state.missingLenses.join(', ')}`)
  return { ...state, waived, merge: merge && state.missingLenses.length === 0, reasons, verdict: decision, judgedHead: decision.head }
}

// 5. Merge (serialised), mark ready, or escalate
async function finish(state) {
  const { ticket, pr } = state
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
      { ...modelFor('merge'), phase: 'Merge', label: `mark ready #${ticket}`, schema: FINISH_SCHEMA },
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
    `Wait for CI on the current head: ${CI_WAIT.replace('<PR>', pr)} If any check fails or isn't green, ${needsHuman}, naming the check.`,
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
  const result = await serialised(async () => {
    const done = await withRetry(
      `Merge PR #${pr} (issue #${ticket}) in ${REPO}. Don't rebase or push from the local worktree: GitHub updates the branch ` +
        `server-side and CI runs the same checks. Run gh and git commands from ${worktree(ticket)}; ${ROOT_NOTE}\n` +
        steps.map((s, i) => `${i + 1}. ${s}`).join('\n') +
        `\nReturn outcome "merged" only if gh pr view ${pr} ${ghRepo} --json state reports MERGED.` +
        (b.type === 'github-project' ? `\n\n${boardSection(ticket, ['done', 'show'])}` : ''),
      { ...modelFor('merge'), phase: 'Merge', label: `merge #${ticket}`, schema: FINISH_SCHEMA },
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
  settle[ticket]('merged')
  const clean = await cleanup(ticket, pr)
  return { ...result, summary: `${result.summary} ${clean}`, worktreeKept: !/^Worktree removed\./.test(clean) }
}

/** For a PR comment: escalation matches waived for this run, which are worth recording even when they stopped nothing. */
function waivedNote(state) {
  if (!state.waived?.length) return ''
  return `\nAlso add a short "Escalations waived for this run" list (these matched but were waived with --allow):\n` + state.waived.map(w => `- ${w}`).join('\n')
}

/**
 * Every needs-human outcome with a PR ends here, whichever stage stopped: label the PR and post the reasons in one
 * <!-- pipeline-verdict --> comment, which /ic:standup quotes as the decisions the user owes.
 */
async function escalate(state) {
  const { ticket, pr } = state
  const reasons = state.reasons?.length ? state.reasons : [state.summary]
  const done = await withRetry(
    `PR #${pr} (issue #${ticket}) in ${REPO} must not merge without a human. Do exactly this, nothing else:\n` +
      `1. gh pr edit ${pr} --repo ${REPO} --add-label ${CFG.merge.humanLabel}\n` +
      `2. Post one PR comment (gh pr comment ${pr} --repo ${REPO} --body-file <file>) starting with "<!-- pipeline-verdict -->", ` +
      `a "### Needs human review" heading, and these reasons as a bulleted list, then one line on what decision is needed:\n` +
      reasons.map(r => `- ${r}`).join('\n') +
      waivedNote(state) +
      `\nDo not change code, merge, or move the board card.`,
    { ...modelFor('merge'), effort: 'low', phase: 'Merge', label: `escalate #${ticket}`, schema: ESCALATE_SCHEMA },
  )
  const ok = done && done.labelled && done.commented
  if (!ok) log(`#${ticket}: labelling or commenting PR #${pr} for a human may have failed`)
  return { ...state, reasons, summary: ok ? state.summary : `${state.summary} Labelling or commenting PR #${pr} may have failed; check it.` }
}

/**
 * A PR that conflicts with the default branch: the implementer merges the default branch in, resolves the conflicts and
 * pushes. The merge commit changes the PR, so the ticket goes back through review, fix and verdict before merging.
 */
async function resolveConflicts(state, round) {
  const { ticket, pr, conflict } = state
  const result = await local(PRIORITY.fix, () =>
    agent(
      `Conflict mode. Issue #${ticket}, PR #${pr}. The PR can't merge because it conflicts with ${BASE}. What GitHub reported: ` +
        `${conflict}\nMerge ${BASE} into the PR's branch, resolve the conflicts, and push, following your instructions.\n\n` +
        `${projectSection(ticket, { withSetup: true })}\n\n${escalationSummary()}\n\n` +
        `Push and return; don't wait for CI, the workflow does. If you stop, say why in your summary, as a sentence a human can ` +
        `act on: the workflow labels the PR and posts your reason for a human.`,
      {
        agentType: `${NS}ticket-implementer`,
        ...modelFor('fix'),
        phase: 'Fix',
        label: round === 1 ? `resolve conflicts #${ticket}` : `resolve conflicts #${ticket} (${round})`,
        schema: FIX_SCHEMA,
      },
    ),
  )
  if (!result || result.outcome === 'stopped') {
    return stop(ticket, pr, 'needs-human', `PR #${pr} conflicts with ${BASE}. ${result?.summary ?? 'The conflict agent failed before reporting.'}`)
  }
  log(`#${ticket}: merged ${BASE} into PR #${pr} and resolved the conflicts; reviewing it again`)
  // A fresh state: the earlier review, fix and verdict were for a head that no longer is the PR's.
  return { ticket, pr, implementation: state.implementation, resumed: state.resumed }
}

const STAGES = [review, fix, verdict, finish]

/** One ticket's whole chain. Tickets run alongside each other; the local-checks limiter and args.after order them. */
async function runTicket(n) {
  let state = null
  try {
    state = await implement(n)
    for (let round = 1; !state.done; round++) {
      for (const stage of STAGES) {
        if (state.done || state.conflict) break
        // stop() builds a fresh state, so carry the verdict's waived escalations through to the comment and result.
        const { waived } = state
        state = await stage(state)
        if (waived && !state.waived) state = { ...state, waived }
      }
      if (!state.conflict) break
      if (round > CONFLICT_ROUNDS) {
        state = stop(n, state.pr, 'needs-human', `PR #${state.pr} still conflicts with ${BASE} after ${CONFLICT_ROUNDS} rounds of resolving it: ${state.conflict}`)
        break
      }
      state = await resolveConflicts(state, round)
    }
    if (state.outcome === 'needs-human' && state.pr) state = await escalate(state)
    return state
  } finally {
    // A promise settles once, so this is a no-op for a ticket that already settled as merged.
    settle[n](state?.done ? state.outcome : 'stopped')
  }
}

const results = await parallel(tickets.map(n => () => runTicket(n)))

return {
  results: results.map((r, i) =>
    r
      ? {
          ticket: r.ticket,
          pr: r.pr,
          outcome: r.outcome,
          summary: r.summary,
          reasons: r.reasons ?? [],
          resumed: !!RESUME[r.ticket],
          waitedFor: r.waitedFor ?? [],
          waived: r.waived ?? [],
          worktreeKept: r.outcome === 'merged' ? !!r.worktreeKept : (r.worktree ?? r.pr != null),
        }
      : { ...stop(tickets[i], RESUME[tickets[i]] ?? null, 'stopped', 'The pipeline crashed for this ticket.'), resumed: !!RESUME[tickets[i]], waitedFor: [], waived: [], worktreeKept: true },
  ),
}
