#!/bin/bash
# Tests bin/ralph.sh against a fake agent (bin/claude here), in throwaway repos.
# Each scenario gives the fake a plan, one action per iteration, and checks
# ralph.sh's exit code, what it printed and the commits it left.
#
# Usage: tests/ralph/run.sh [name-filter]
set -uo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
RALPH=$(cd "$HERE/../.." && pwd)/bin/ralph.sh
WORK=$(mktemp -d "${TMPDIR:-/tmp}/ralph-tests.XXXXXX")
trap 'rm -rf "$WORK"' EXIT
FILTER=${1:-}

# Keep the user's own git config (signing, hooks, templates) out of the tests.
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com

PASS=0 FAIL=0
FAILED=()

# mkrepo <dir> <stories>: a repo on ralph/demo with a run set up the way
# /ic:ralph-prep leaves it.
mkrepo() {
  local d=$1 k=$2
  mkdir -p "$d/docs/features/demo" && cd "$d" || return 1
  git init -q -b main
  printf '<crd><meta><status>ready</status></meta><implementation>\n<status>in-progress</status>\n<pr-url></pr-url>\n</implementation></crd>\n' > docs/features/demo/cr.md
  echo base > README
  git add -A && git commit -qm init
  git switch -qc ralph/demo
  jq -n --argjson k "$k" '{project:"demo",branchName:"ralph/demo",sourceDoc:"docs/features/demo/cr.md",description:"Demo",
    userStories:[range(1;$k+1) as $i | {id:"US-00\($i)",title:"S\($i)",acceptanceCriteria:["works"],order:$i,passes:false,notes:""}]}' > prd.json
  printf '# Ralph Progress Log\n---\n' > progress.txt
  git add -A && git commit -qm "chore(ralph): prepare run for demo"
}

# ralph <plan...> [-- ralph args]: run ralph.sh in the current repo with the
# fake agent following the plan. Sets $OUT, $CODE and $LOG (commit subjects
# after ralph-prep's setup commit, oldest first, separated by |).
ralph() {
  local plan=() name
  while [ $# -gt 0 ] && [ "$1" != "--" ]; do plan+=("$1"); shift; done
  [ "${1:-}" = "--" ] && shift
  name=$(basename "$PWD")
  printf '%s\n' "${plan[@]+"${plan[@]}"}" > "$WORK/$name.plan"
  rm -f "$WORK/$name.state"
  OUT=$(PATH="${EXTRA_PATH:+$EXTRA_PATH:}$HERE/bin:$PATH" FAKE_PLAN="$WORK/$name.plan" FAKE_STATE="$WORK/$name.state" \
    FAKE_AMP_PROMPT="$WORK/$name.amp-prompt" RALPH_SKIP_PR=1 "$RALPH" "$@" 2>&1)
  CODE=$?
  LOG=$(git log --reverse --format=%s main..HEAD 2>/dev/null | tail -n +2 | paste -sd'|')
}

# scenario <name> <stories>: start a scenario in a fresh repo. Returns 1 (skip)
# when it doesn't match the filter.
CURRENT=""
scenario() {
  CURRENT=$1
  [ -z "$FILTER" ] || [[ "$1" == *"$FILTER"* ]] || return 1
  mkrepo "$WORK/$(tr -c 'a-z0-9\n' - <<<"$1" | head -c 40)" "$2" >/dev/null
}

check() {
  local what=$1; shift
  if "$@"; then
    PASS=$((PASS + 1))
  else
    FAIL=$((FAIL + 1))
    FAILED+=("$CURRENT: $what")
    printf 'FAIL  %s: %s\n  exit %s\n  log: %s\n%s\n' "$CURRENT" "$what" "$CODE" "$LOG" "$(sed 's/^/  | /' <<<"$OUT" | tail -15)"
  fi
}
exits() { check "exits $1" test "$CODE" = "$1"; }
says() { check "says '$1'" grep -qF -- "$1" <<<"$OUT"; }
log_is() { check "log is $1" test "$LOG" = "$1"; }
passes() { check "passes: $1" test "$(jq -c '[.userStories[] | select(.passes) | .id]' "${2:-prd.json}")" = "$1"; }

# --- Finishing stories ---------------------------------------------------------

if scenario "happy path" 2; then
  ralph complete complete-last
  exits 0; says "Ralph completed every story."; says "Run files archived to docs/features/demo/ralph."
  log_is "feat(US-001): story US-001|feat(US-002): story US-002|docs(demo): mark implementation complete|chore(ralph): archive run to docs/features/demo/ralph"
  check "prd.json archived" test -f docs/features/demo/ralph/prd.json -a ! -e prd.json
  passes '["US-001","US-002"]' docs/features/demo/ralph/prd.json
  check "no close-out warning" bash -c '! grep -q "close-out isn.t finished" <<<"$0"' "$OUT"
fi

if scenario "close-out missing" 1; then
  ralph complete
  exits 0; says "didn't signal completion"; says "The close-out isn't finished:"; says "docs/features/demo/cr.md: set <implementation><status> to complete"
fi

if scenario "already done" 1; then
  jq '.userStories[].passes = true' prd.json > p && mv p prd.json && git commit -qam "feat(US-001): done"
  ralph
  exits 0; says "Every story in prd.json already passes."
fi

if scenario "iteration limit" 3; then
  ralph complete -- 1
  exits 1; says "reached its limit of 1 iterations with 2 stories still open"; passes '["US-001"]'
fi

# --- Attempts and blockers -----------------------------------------------------

if scenario "attempt then pass" 2; then
  ralph attempt complete complete-last
  exits 0; says "story US-001 didn't pass (attempt 1 of 2): tests failed"
  log_is "chore(US-001): attempt: tests failed|feat(US-001): story US-001|feat(US-002): story US-002|docs(demo): mark implementation complete|chore(ralph): archive run to docs/features/demo/ralph"
fi

if scenario "two attempts stop" 2; then
  ralph attempt attempt complete
  exits 1; says "Stopping: US-001 failed 2 iterations in a row"; says "tried X"; passes '[]'
fi

if scenario "blocked" 2; then
  ralph blocked complete
  exits 1; says "Story US-001 is blocked and needs a human"; says "STORY_BLOCKED: US-001 needs an API key"
  log_is "chore(US-001): blocked: needs API key"
fi

if scenario "attempt that changes code" 2; then
  ralph attempt-dirty
  exits 1; says "didn't leave a properly recorded story"
fi

# --- Iterations that break the rules -------------------------------------------

if scenario "criteria edited" 2; then
  ralph edit-criteria
  exits 1; says "didn't leave a properly recorded story"
fi

if scenario "two stories at once" 3; then
  ralph two
  exits 1; says "didn't leave a properly recorded story"
fi

if scenario "story out of order" 3; then
  ralph skip
  exits 1; says "didn't leave a properly recorded story"
fi

if scenario "not a conventional commit" 2; then
  ralph oldstyle
  exits 1; says "didn't leave a properly recorded story"
fi

if scenario "no commit" 2; then
  ralph nocommit
  exits 1; says "didn't leave a properly recorded story"
fi

if scenario "switches branch" 2; then
  ralph switch
  exits 1; says "didn't leave a properly recorded story"
fi

# --- Failing tools -------------------------------------------------------------

if scenario "crash leaving changes" 2; then
  ralph crash-dirty
  exits 1; says "exited with status 3"; says "It left commits or changes behind"
fi

if scenario "three crashes" 2; then
  ralph crash crash crash complete
  exits 1; says "Stopping after 3 failed iterations in a row"
fi

if scenario "crash then recover" 1; then
  ralph crash complete-last
  exits 0; says "exited with status 3 (1 failure(s) in a row)"; says "Ralph completed every story."
fi

if scenario "iteration timeout" 2; then
  REAL_TIMEOUT=$(command -v timeout || command -v gtimeout)
  if [ -n "$REAL_TIMEOUT" ]; then
    EXTRA_PATH="$HERE/fast-timeout" REAL_TIMEOUT="$REAL_TIMEOUT" ralph hang hang hang -- --iteration-timeout 1
    export -n REAL_TIMEOUT
    exits 1; says "Iteration 1 timed out after 1 minutes"; says "Stopping after 3 failed iterations in a row"
  else
    echo "skip  iteration timeout: neither timeout nor gtimeout is installed"
  fi
fi

if scenario "expired login" 2; then
  ralph login
  exits 1; says "reported an expired or invalid login"
fi

if scenario "commit failed" 2; then
  ralph commit-failed
  exits 1; says "the agent reported a failed commit"; says "COMMIT_FAILED: gpg: signing failed"
fi

if scenario "amp gets the rendered prompt" 1; then
  ralph -- --tool amp
  exits 1
  check "prompt rendered" grep -qF "$PWD" "$WORK/$(basename "$PWD").amp-prompt"
  check "no placeholder left" bash -c '! grep -q "{{PROJECT_ROOT}}" "$0"' "$WORK/$(basename "$PWD").amp-prompt"
fi

# --- Refusing to start ---------------------------------------------------------

if scenario "on the default branch" 1; then
  git switch -q main
  ralph complete
  exits 1; says "there's no prd.json"; says "ralph/demo"
fi

if scenario "on another branch" 1; then
  git switch -qc other
  ralph complete
  exits 1; says "not prd.json's branch 'ralph/demo'"; says "git switch ralph/demo"
fi

if scenario "dirty tree" 1; then
  echo wip > wip.txt
  ralph complete
  exits 1; says "has uncommitted changes"
fi

if scenario "branchName is the default branch" 1; then
  jq '.branchName = "main"' prd.json > p && mv p prd.json && git commit -qam "chore: point at main"
  ralph complete
  exits 1; says "branchName is the default branch"
fi

if scenario "duplicate story ids" 2; then
  jq '.userStories[1].id = "US-001"' prd.json > p && mv p prd.json && git commit -qam "chore: dup"
  ralph complete
  exits 1; says "duplicate story ids: US-001"
fi

if scenario "invalid prd.json" 1; then
  echo '{"userStories": []}' > prd.json && git commit -qam "chore: break"
  ralph complete
  exits 1; says "isn't valid"
fi

if scenario "bad arguments" 1; then
  ralph -- --iteration-timeout 0
  exits 1; says "must be a positive whole number"
  ralph -- --tool nope
  exits 1
  ralph -- --help
  exits 0; says "Usage: ralph [N] [options]"
fi

echo
echo "ralph.sh: $PASS checks passed, $FAIL failed."
[ "$FAIL" = 0 ] || { printf '  - %s\n' "${FAILED[@]}"; exit 1; }
