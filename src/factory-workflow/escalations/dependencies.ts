import type { Escalation } from './types'

/** Dependency manifests and lockfiles, across ecosystems. */
export const dependencies: Escalation = {
  name: 'dependencies',
  paths: [
    'package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock*',
    'go.mod', 'go.sum', 'Cargo.toml', 'Cargo.lock',
    'requirements*.txt', 'pyproject.toml', 'poetry.lock', 'uv.lock', 'Pipfile*',
    'Gemfile*', 'composer.*', 'pom.xml', 'build.gradle*',
  ],
}
