---
name: cr-investigate
description: Full codebase investigation that generates PROJECT.md, the architecture/feature/API/schema map that /ic:crd relies on for context. Runs automatically from /ic:crd when no PROJECT.md exists; can also be run directly to (re)generate one from scratch.
---

# /ic:cr-investigate - Full Codebase Context Investigation

Called by `/ic:crd` (Phase 2) when no `PROJECT.md` exists in the project root, or run directly to regenerate one from scratch. Operates on the current working directory — assumes it's the project root and a git repository.

## Arguments

| Argument | Required | Description |
|----------|----------|-------------|
| `--depth <quick\|medium\|deep>` | No (default `medium`) | How much of the codebase to analyze |

## What it does

1. Verify the current working directory is a git repository (`git rev-parse --is-inside-work-tree`); if not, stop and tell the user to run this inside a git-backed project.
2. Detect stack: read `package.json`/`pyproject.toml`/`go.mod`/`Cargo.toml` (or equivalent), lockfiles, and framework config to identify languages, frameworks, and package manager.
3. Map top-level architecture: directory layout, entry points, module boundaries.
4. Map features:
   - `quick`: list top-level routes/pages/commands only
   - `medium`: also map primary components/services per feature
   - `deep`: additionally trace data flow per feature (API → service → schema)
5. Map APIs: enumerate endpoints/RPCs/commands with method, path, and purpose (grep route/controller/handler definitions).
6. Map schemas: enumerate DB tables/models or equivalent data schemas and their key relationships.
7. Record `last-context-hash` as the current `git rev-parse HEAD` — or as `none` if the repo has no commits yet (`git rev-parse HEAD` fails). `none` tells `/ic:crd` there's no valid commit to diff from yet, so it should run a full investigation again next time rather than attempt an incremental update.

## Output: PROJECT.md

Write to `PROJECT.md` in the project root:

```xml
<project-context>
  <meta>
    <last-context-hash>{{git HEAD sha, or "none" if the repo has no commits yet}}</last-context-hash>
    <generated>{{YYYY-MM-DD}}</generated>
    <depth>{{quick|medium|deep}}</depth>
  </meta>

  <stack>
    <languages>{{...}}</languages>
    <frameworks>{{...}}</frameworks>
    <package-manager>{{...}}</package-manager>
  </stack>

  <architecture>
  {{Directory layout and module boundaries, prose plus a brief tree}}
  </architecture>

  <features>
    <feature id="{{feature-id}}">
      <name>{{Feature name}}</name>
      <description>{{What it does}}</description>
      <entry-points>{{key files/routes}}</entry-points>
    </feature>
    <!-- Repeat for every feature found -->
  </features>

  <apis>
    <endpoint method="{{GET|POST|...}}" path="{{path}}">{{Purpose, handler file}}</endpoint>
    <!-- Repeat -->
  </apis>

  <schemas>
    <schema name="{{table/model name}}">{{Key fields and relationships}}</schema>
    <!-- Repeat -->
  </schemas>
</project-context>
```

## Completion

Confirm `PROJECT.md` was written, with a one-line summary of scope (N features, N endpoints, N schemas mapped) and the depth used.
