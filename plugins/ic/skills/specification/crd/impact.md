# Impact analysis

Read this at `/ic:crd`'s impact step. It takes the change type and summary from the previous step, plus a current `PROJECT.md`, and produces the impact analysis shown to the user and written into the CRD.

## Method

1. **Find the relevant features.** Match the summary against `PROJECT.md`'s `<features>`, `<apis>` and `<schemas>` by keywords and path overlap.
2. **Work out the files for the change type:**
   - **`feature-add`:** take the nearest related feature as the pattern to follow, and list the new files that pattern implies (component, route or handler, schema if needed) and the existing files that must change to wire them in.
   - **`feature-modify`:** take the matched feature's entry points and the files behind them that the change touches.
   - **`feature-remove`:** list every file, route and schema field tied to the feature.
   - **`refactor`:** list every file in the described scope (directory or module), using the architecture map.
3. **Check the code itself, not just the map.** Grep for consumers of those files: imports, route mounts, foreign keys, config references. This catches cross-feature impact that `PROJECT.md` doesn't record.
4. **Breaking changes:** anything the change removes or renames that has consumers outside the change. That includes other features, public APIs, published schemas or events, CLI flags and config keys. Name each consumer.
5. **Scope.** The first rule that matches wins:

   | Scope | When |
   |---|---|
   | **Large** | more than 10 files, **or** more than 2 features affected, **or** any breaking change to a public API, schema, event or CLI |
   | **Medium** | 4 to 10 files, or 2 features |
   | **Small** | 3 files or fewer, within one feature |

   Count the files to modify, create and delete together.
6. **Confidence:**
   - **High:** the feature match was unambiguous and the grep found no surprise consumers.
   - **Medium:** the match was fuzzy, or the consumers couldn't all be listed.
   - **Low:** `PROJECT.md` had no matching feature (likely new territory inside an existing codebase).

## Output

Show the user this, then keep it for the CRD's `<impact-analysis>`:

```
## Impact Analysis

**Files to Modify:** {{list}}
**Files to Create:** {{list}}
**Files to Delete:** {{list, removals only}}
**Affected Features:** {{feature ids/names}}
**Breaking Changes:** {{none, or each change with its consumers}}
**Scope:** {{Small/Medium/Large}} ({{N files, N features}})
**Confidence:** {{High/Medium/Low}} ({{one-line reason}})
```
