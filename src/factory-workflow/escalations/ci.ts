import type { Escalation } from './types'

/** CI configuration. A PR that edits CI can make its own checks pass, so this rule can't be waived. */
export const ci: Escalation = {
  name: 'ci',
  waivable: false,
  paths: ['.github/workflows/**', '.gitlab-ci.yml', '.circleci/**', 'Jenkinsfile', 'azure-pipelines.yml'],
}
