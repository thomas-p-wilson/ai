# Working on this repo

This repo is a Claude Code plugin marketplace (`intellect-collective`) with one plugin (`ic`, in `plugins/ic/`), plus the Ralph loop (`bin/ralph.sh`, `bin/RALPH.md`) and `install.sh`. The README describes what each part does. This file is the rules for changing them.

## Checks

Run `tests/run.sh` before committing; CI runs the same script on every push and PR. Run one part with `tests/run.sh static|workflow|hooks|ralph|install`.

- **static:** shell syntax, shellcheck (when installed), JSON validity, `plugin.json`'s skills list against the skill folders, the README table against the skills, `tsc` over the workflow sources in `src/`, that each built workflow matches its sources, and `claude plugin validate`. The `src/` checks need `npm ci` once; without `node_modules` they're skipped.
- **hooks:** `claude plugin test plugins/ic`, which runs `plugins/ic/tests/*.test.tsx` against the engine's own test kit. Add a test for every behaviour change to the hooks module.
- **workflow:** `tests/factory-workflow/`, which runs the built `factory-workflow.js` with a fake `agent()` (`harness.mjs`), so run `npm run build` first. Add a test for every behaviour change to the workflow. When the workflow calls a new kind of agent, teach the fake its label.
- **ralph:** `tests/ralph/run.sh`, which runs `ralph.sh` in throwaway repos against a fake agent (`tests/ralph/bin/claude`) that follows a per-iteration plan. Add a scenario for every behaviour change to `ralph.sh`, and a fake action when you need a new kind of iteration.
- **install:** `tests/install/run.sh`, with a fake `claude` and a throwaway `HOME`.

The suites never touch the real Claude Code setup, GitHub, or your git config. Keep it that way: no test should need a login or network access.

## Commits

Conventional commits: `feat:`, `fix:`, `docs:`, `test:`, `chore:` and so on, with a scope when one part changed (`feat(ralph): …`, `docs(readme): …`). Don't bypass signing or hooks.

## Skills, agents and workflows

- A new skill goes in `plugins/ic/skills/<category>/<skill>/SKILL.md` and must be added to the `skills` list in `plugins/ic/.claude-plugin/plugin.json`. Nested folders aren't found otherwise.
- Agents (`plugins/ic/agents/*.md`) and workflows (`plugins/ic/workflows/*.js`) are found automatically. Refer to them as `ic:<name>`, including from inside a workflow.
- Skills, agents and the workflow must work in any repo: no paths, names or accounts from this one. Personal config lives in `~/.local/claude/@intellect-collective/<skill>/`, with a committed `config.example.json` beside the skill.
- The factory workflow is written in TypeScript in `src/factory-workflow/` and bundled by `npm run build` (`bin/build-workflows.mjs`, esbuild) into `plugins/ic/workflows/factory-workflow.js`, the single plain-JavaScript script the Workflow tool runs. Edit the sources, never the built file, and commit both. When a merge or rebase conflicts in the built file, don't resolve it by hand: resolve any conflicts in `src/`, then `npm run build` and stage the result (take either side of the built file first; the build overwrites it). `meta.ts` becomes the script's `export const meta`; `main.ts` exports `main()`, which the script ends by returning. Workflow sources live outside `plugins/ic/workflows/`, where every `.js` file is loaded as a workflow.
- Workflow code runs in the Workflow tool, not Node: no filesystem or Node APIs (`tsconfig.json` has no Node or DOM types, so they don't typecheck), and no `Date.now()`, `Math.random()` or argless `new Date()` (they break resume; the build rejects them). Pass anything like that in through `args`. The runtime's globals (`agent`, `parallel`, `log`, `args`, …) are typed in `src/runtime.d.ts`; each output schema in `schemas.ts` carries the type `agent()` returns, so keep a schema and its interface in step.
- A default escalation rule is one file in `src/factory-workflow/escalations/` implementing `Escalation` (`types.ts`), listed in `DEFAULT_ESCALATIONS` (`index.ts`). A repo's `.claude/tickets.json` can still override, disable or add rules by name.
- The factory agents (`ticket-implementer`, `pr-reviewer`, `pr-verdict`) are driven by the factory workflow (`src/factory-workflow/`), which writes their prompts. Change an agent's contract and the workflow's prompts and schemas together.
- The factory card (`plugins/ic/hooks/`) reads each workflow agent's ticket and step from its `label` (`<step> #<ticket>`) and maps steps to phases in `hooks/model.ts`. Rename or add a label in the workflow sources and update `phaseOf` and its tests with it.

## Keeping things in sync

When you add or change what a skill, agent or command does, update in the same commit:

- the README: the "At a glance" table, the skill's section, and "Usage ordering" if the flow changed;
- the plugin `description` in both `plugins/ic/.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json` (keep them identical) if it adds a new area;
- `plugins/ic/skills/execution/factory/config.md` and `tickets.example.json` if `.claude/tickets.json` gained or changed a setting;
- `CHANGELOG.md`, under "Unreleased".

## Releases

Installs from GitHub are keyed by the plugin's `version` in `plugin.json`: `claude plugin update` keeps the cached copy until that string changes, however many commits land. So every release needs a bump (major for removed or renamed commands and other breaking changes, minor for new behaviour, patch for fixes), and the changelog's "Unreleased" entries move under the new version in the same commit. Set `version` only in `plugin.json`, never in the marketplace entry too. The local install loads in place and needs no bump.

## Trying a change

The local install reads the plugin in place from `plugins/ic/`. Run `/reload-plugins` (or start a new session) to pick up an edit; a session started before the change keeps the old skills and agents.
