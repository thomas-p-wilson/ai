import type { Escalation } from './types'

/** Database migrations, which are hard to undo once they've run. */
export const migrations: Escalation = {
  name: 'migrations',
  paths: ['**/migrations/**', '**/migrate/**'],
}
