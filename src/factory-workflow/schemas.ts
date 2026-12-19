// The structured output each kind of agent returns. Each schema is tagged with the type agent() then returns,
// so keep the interface and the schema beside it in step: a required property is a required field.

const schema = <T>(s: Omit<Schema<T>, '__output'>): Schema<T> => s

const RATE_LIMITED = {
  type: 'boolean',
  description:
    'True when a GitHub API rate limit stopped you from completing or checking something, even after waiting and retrying. Never report a check you could not run as failed.',
}

export interface ImplementResult {
  outcome: 'pr_opened' | 'stopped'
  pr: number | null
  branch: string | null
  worktree: boolean
  summary: string
}
export const IMPLEMENT_SCHEMA = schema<ImplementResult>({
  type: 'object',
  properties: {
    outcome: { type: 'string', enum: ['pr_opened', 'stopped'], description: 'pr_opened also covers a picked-up PR in resume mode' },
    pr: { type: ['integer', 'null'], description: 'PR number, when one was opened' },
    branch: { type: ['string', 'null'] },
    worktree: { type: 'boolean', description: "The ticket's worktree exists when you return" },
    summary: { type: 'string', description: 'What was done, or where and why it stopped' },
  },
  required: ['outcome', 'pr', 'branch', 'worktree', 'summary'],
})

export interface Finding {
  id: string
  severity: 'blocking' | 'should-fix' | 'nit'
  location: string
  summary: string
}
export interface ReviewResult {
  posted: boolean
  rateLimited?: boolean
  findings: Finding[]
}
export const REVIEW_SCHEMA = schema<ReviewResult>({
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
})

export interface HeadResult {
  sha: string
  state: string
  rateLimited?: boolean
}
export const HEAD_SCHEMA = schema<HeadResult>({
  type: 'object',
  properties: {
    sha: { type: 'string', description: "The PR's head commit SHA, verbatim (40 hex characters)" },
    state: { type: 'string', description: 'The PR state, verbatim (open or closed)' },
    rateLimited: RATE_LIMITED,
  },
  required: ['sha', 'state'],
})

export interface MarkersResult {
  checked: boolean
  markers: string[]
  rateLimited?: boolean
}
export const MARKERS_SCHEMA = schema<MarkersResult>({
  type: 'object',
  properties: {
    checked: { type: 'boolean', description: 'The command ran successfully' },
    markers: { type: 'array', items: { type: 'string' }, description: 'Every line the command printed, verbatim' },
    rateLimited: RATE_LIMITED,
  },
  required: ['checked', 'markers'],
})

export interface FixResult {
  outcome: 'pushed' | 'stopped'
  summary: string
}
export const FIX_SCHEMA = schema<FixResult>({
  type: 'object',
  properties: {
    outcome: { type: 'string', enum: ['pushed', 'stopped'] },
    summary: { type: 'string' },
  },
  required: ['outcome', 'summary'],
})

export interface CiResult {
  green: boolean
  stuck?: boolean
  conflicting?: boolean
  failures: { name: string; summary: string }[]
  rateLimited?: boolean
}
export const CI_SCHEMA = schema<CiResult>({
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
})

export interface CleanupResult {
  removed: boolean
  hookFailures: string[]
  summary: string
}
export const CLEANUP_SCHEMA = schema<CleanupResult>({
  type: 'object',
  properties: {
    removed: { type: 'boolean', description: 'The worktree no longer exists' },
    hookFailures: { type: 'array', items: { type: 'string' }, description: 'Each teardown command that failed, with why' },
    summary: { type: 'string' },
  },
  required: ['removed', 'hookFailures', 'summary'],
})

export interface FactsResult {
  files: string[]
  prLabels: string[]
  issueLabels: string[]
  command: { ok: boolean; escalations: { rule: string; reason: string }[]; error?: string } | null
  rateLimited?: boolean
}
export const FACTS_SCHEMA = schema<FactsResult>({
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
})

export interface VerdictResult {
  decision: 'merge' | 'block'
  head: string
  ciGreen: boolean
  unresolvedBlocking: string[]
  unresolvedShouldFix: string[]
  acceptanceCriteria: { criterion: string; met: boolean; evidence: string }[]
  reasons: string[]
  rateLimited?: boolean
}
export const VERDICT_SCHEMA = schema<VerdictResult>({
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
})

export interface EscalateResult {
  labelled: boolean
  commented: boolean
  rateLimited?: boolean
}
export const ESCALATE_SCHEMA = schema<EscalateResult>({
  type: 'object',
  properties: {
    labelled: { type: 'boolean', description: 'The label is on the PR' },
    commented: { type: 'boolean', description: 'The comment was posted' },
    rateLimited: RATE_LIMITED,
  },
  required: ['labelled', 'commented'],
})

export interface FinishResult {
  outcome: 'merged' | 'ready' | 'needs-human' | 'conflict'
  summary: string
  rateLimited?: boolean
}
export const FINISH_SCHEMA = schema<FinishResult>({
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
})
