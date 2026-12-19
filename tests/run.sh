#!/bin/bash
# Runs every check in the repo: static checks, then the factory-workflow,
# hooks, ralph.sh and install.sh suites. CI runs this; run it before committing.
#
# Usage: tests/run.sh [static|workflow|hooks|ralph|install]...   (default: all)
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

FAILED=()
step() { printf '\n== %s\n' "$1"; }
fail() { echo "FAIL  $1"; FAILED+=("$1"); }

static() {
  step "Static checks"
  for f in bin/ralph.sh install.sh tests/*.sh tests/*/run.sh tests/*/bin/* tests/ralph/fast-timeout/*; do
    bash -n "$f" || fail "bash -n $f"
  done
  if command -v shellcheck >/dev/null 2>&1; then
    shellcheck -S warning bin/ralph.sh install.sh || fail "shellcheck"
  else
    echo "skip  shellcheck isn't installed"
  fi
  while IFS= read -r f; do
    jq empty "$f" 2>/dev/null || fail "$f isn't valid JSON"
  done < <(git ls-files '*.json')

  # Every skill folder is in plugin.json's skills list, and every listed folder exists.
  local listed found
  listed=$(jq -r '.skills[]' plugins/ic/.claude-plugin/plugin.json | sed 's|^\./||' | sort)
  found=$(cd plugins/ic && find skills -name SKILL.md -exec dirname {} \; | sort)
  [ "$listed" = "$found" ] || fail "plugin.json's skills list doesn't match the skill folders:
$(diff <(echo "$listed") <(echo "$found") | sed 's/^/      /')"

  # Every skill is in the README's "At a glance" table.
  local name
  for skill in $found; do
    name=$(sed -n 's/^name: *//p' "plugins/ic/$skill/SKILL.md" | head -1)
    grep -q "^| \`/ic:$name\` |" README.md || fail "README's At a glance table has no row for /ic:$name"
  done

  # Workflow scripts are built from TypeScript in src/: typecheck the sources and make sure the committed build matches them.
  if [ -x node_modules/.bin/tsc ] && [ -d node_modules/esbuild ]; then
    node_modules/.bin/tsc --noEmit -p . || fail "tsc: the workflow sources in src/ don't typecheck"
    node bin/build-workflows.mjs --check || fail "a built workflow is stale (npm run build)"
  else
    echo "skip  node_modules is missing (npm ci), so the workflow sources weren't typechecked or checked against the build"
  fi

  if command -v claude >/dev/null 2>&1; then
    claude plugin validate plugins/ic >/dev/null 2>&1 || fail "claude plugin validate plugins/ic"
    claude plugin validate . >/dev/null 2>&1 || fail "claude plugin validate . (the marketplace)"
  else
    echo "skip  claude isn't installed, so the plugin wasn't validated"
  fi
  echo "done"
}
workflow() { step "factory-workflow"; node --test --test-reporter=spec tests/factory-workflow/*.test.mjs 2>&1 | grep -E '^([ℹ#] (tests|pass|fail)|✖)' ; [ "${PIPESTATUS[0]}" = 0 ] || fail "factory-workflow tests"; }
hooks() {
  step "hooks (the factory card)"
  if command -v claude >/dev/null 2>&1; then
    claude plugin test plugins/ic || fail "hooks tests (claude plugin test plugins/ic)"
  else
    echo "skip  claude isn't installed, so the hooks module wasn't tested"
  fi
}
ralph() { step "ralph.sh"; tests/ralph/run.sh || fail "ralph.sh tests"; }
install() { step "install.sh"; tests/install/run.sh || fail "install.sh tests"; }

suites=("$@"); [ ${#suites[@]} -gt 0 ] || suites=(static workflow hooks ralph install)
for s in "${suites[@]}"; do
  case $s in static|workflow|hooks|ralph|install) "$s" ;; *) echo "unknown suite '$s'" >&2; exit 2 ;; esac
done

echo
if [ ${#FAILED[@]} -gt 0 ]; then
  echo "Failed:"; printf '  - %s\n' "${FAILED[@]}"; exit 1
fi
echo "All checks passed."
