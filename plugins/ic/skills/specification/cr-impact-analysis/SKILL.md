---
name: cr-impact-analysis
description: Estimates the blast radius of a proposed change — files to modify/create, affected features, breaking changes, scope, confidence — using PROJECT.md context. Called by /ic:crd (Phase 4) to produce the impact analysis presented to the user before requirements capture.
---

# /ic:cr-impact-analysis - Change Impact Analysis

Called by `/ic:crd` (Phase 4) with the change type and description captured in its Phase 3. Operates on the current working directory; requires `PROJECT.md` to exist (run `/ic:cr-investigate` first if it doesn't).

## Arguments

| Argument | Required | Description |
|----------|----------|-------------|
| `--type <feature-add\|feature-modify\|feature-remove\|refactor>` | Yes | Change classification from `/ic:crd` Phase 3 |
| `--description "<text>"` | Yes | Change summary from `/ic:crd` Phase 3 |

## What it does

1. Read `PROJECT.md`; match the description against `<features>`, `<apis>`, and `<schemas>` entries to find the most relevant existing feature(s) (keyword + path overlap).
2. Based on `--type`:
   - `feature-add`: find the nearest related feature as a pattern to follow; identify the new files that pattern implies (component, route/handler, schema if needed).
   - `feature-modify`: identify the matched feature's existing entry-point files.
   - `feature-remove`: identify every file, route, and schema field tied to the matched feature; flag anything else that imports/references them (grep) as a breaking-change risk.
   - `refactor`: identify every file under the described scope (directory/module) via the architecture map.
3. Grep the identified files' consumers (imports, route mounts, foreign keys) to catch cross-feature impact `PROJECT.md` doesn't capture directly.
4. Classify breaking changes: anything the change would remove or rename that has external consumers (other features, public APIs, published schemas).
5. Score confidence:
   - **High** — the PROJECT.md match was unambiguous and grep confirmed no surprise consumers
   - **Medium** — the feature match was fuzzy, or consumers couldn't be fully enumerated
   - **Low** — PROJECT.md had no matching feature at all (likely greenfield-within-brownfield)

## Output

Return to the caller (not written to a file):

```
## Impact Analysis

**Files to Modify:** {{list}}
**Files to Create:** {{list}}
**Affected Features:** {{feature ids/names}}
**Breaking Changes:** {{none, or description with consumers}}
**Scope:** {{Small/Medium/Large}} ({{N files}})
**Confidence:** {{High/Medium/Low}} — {{one-line reason}}
```
