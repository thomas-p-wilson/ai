# PROJECT.md: building and refreshing the codebase map

Read this when `/ic:crd` needs to build `PROJECT.md` from scratch, refresh it, or check whether it's current. `PROJECT.md` lives at the project root and is meant to be committed, so everyone writing CRDs in the repo shares one map.

## Format

```xml
<project-context>
  <meta>
    <last-context-hash>{{commit sha the map reflects, or "none" if the repo had no commits}}</last-context-hash>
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
  </features>

  <apis>
    <endpoint method="{{GET|POST|...}}" path="{{path}}">{{Purpose, handler file}}</endpoint>
  </apis>

  <schemas>
    <schema name="{{table/model name}}">{{Key fields and relationships}}</schema>
  </schemas>
</project-context>
```

## Is it current?

Run these checks in order and act on the first one that applies:

1. **No `PROJECT.md`:** build it from scratch (below).
2. **It doesn't parse:** offer to rebuild it from scratch.
3. **The repo has no commits** (`git rev-parse HEAD` fails): use it as is. There's nothing to diff against.
4. **`last-context-hash` is `none`:** the map was built before the first commit. Rebuild it from scratch.
5. **Work out the base** to diff from:
   - Use `last-context-hash` if it still exists and is in the current history (`git merge-base --is-ancestor <hash> HEAD` succeeds).
   - Otherwise, a rebase, squash merge, branch switch or shallow clone has lost it. Fall back to the last commit that changed `PROJECT.md` (`git log -1 --format=%H -- PROJECT.md`), if there is one and it passes the same ancestor check.
   - If neither is usable, say so in one line and rebuild from scratch.
6. **List the changes, leaving `PROJECT.md` itself out:**
   ```bash
   git diff --name-status <base>..HEAD -- . ':(exclude)PROJECT.md'
   ```
   - **Nothing changed:** the map is current. Set `last-context-hash` to `HEAD` anyway, so the next check starts from here, and go on.
   - **Otherwise:** refresh it (below).

Committing `PROJECT.md` itself never makes it stale, because the diff ignores it and the hash always moves forward.

## Building from scratch

The default depth is `medium`. `/ic:crd --context deep` asks for more.

1. **Read what the repo already says about itself** before deriving anything: `CLAUDE.md`, the README, `docs/` architecture notes, and ADRs. Use them as the starting map and check them against the code rather than rediscovering everything.
2. **Detect the stack:** `package.json`, `pyproject.toml`, `go.mod`, `Cargo.toml` or the equivalent, plus lockfiles and framework config. That gives languages, frameworks and the package manager.
3. **Map the top-level architecture:** directory layout, entry points and module boundaries.
4. **Map each module in parallel.** Send one subagent (an Explore agent where available) per top-level module or package. Each one returns its slice in the XML format above, covering:
   - **features:**
     - `quick`: routes, pages and commands only;
     - `medium`: also each feature's main components and services;
     - `deep`: also the data flow per feature, from API to service to schema;
   - **APIs:** endpoints, RPCs or commands, with method, path, purpose and handler file;
   - **schemas:** tables or models, with key fields and relationships.

   This keeps the file reads out of the CRD conversation. For a small repo (one module, or under about 50 source files), do it directly instead.
5. **Merge the slices.** Remove duplicates, and give every feature a stable kebab-case `id`.
6. **Record the commit.** Set `last-context-hash` to `git rev-parse HEAD`, or `none` if there are no commits. Set `generated` to today and `depth` to the depth used.
7. **Write `PROJECT.md`** and report in one line: N features, N endpoints and N schemas mapped, at which depth.

## Refreshing

For each changed file from the diff:

- **Modified or added under an existing feature, API or schema** (matched by path or import): re-derive just that entry.
- **Added with no match:** add a new entry if it's a new feature, endpoint or schema. Otherwise ignore it, for example a helper file.
- **Deleted** and matching an entry: remove or update that entry.

Use the same method as building from scratch, limited to the affected entries. Don't touch sections nothing changed. With more than about 40 changed files across several modules, use one subagent per module, as in a full build.

Finally, set `last-context-hash` to `HEAD` and `generated` to today. Report in one line: features, APIs and schemas updated, added and removed.
