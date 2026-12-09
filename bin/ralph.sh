#!/bin/bash
# Ralph - long-running AI agent loop. Run `ralph.sh --help` for usage.
#
# Each iteration starts a fresh agent with RALPH.md as its prompt. The agent
# picks the next open story in prd.json and either finishes it in one commit,
# or records a failed attempt (or a blocker) without touching the code. Nothing
# the agent says is trusted: after every iteration this script checks the
# commits, the branch, the working tree and prd.json itself, and stops the run
# when something is off.
#
# When every story passes, the agent closes the loop (source document marked
# complete, branch pushed, PR opened unless RALPH_SKIP_PR=1). The script then
# moves prd.json and progress.txt next to the source document
# (docs/features/<slug>/ralph/) in one last commit, pushes it, and checks that
# the close-out actually happened.

set -e

usage() {
  cat <<'EOF'
Usage: ralph [N] [options]

Run Ralph on the prd.json at the root of this repo, on its branchName.

  N, --max-iterations N       Stop after N iterations. Default: the open
                              stories plus 3 (room for a few retries).
  --tool claude|amp           Agent CLI to run. Default: claude.
  --iteration-timeout MIN     Give up on an iteration after MIN minutes
                              (counts as a failed iteration). Default: 60.
  --prompt FILE               Use FILE instead of RALPH.md as the prompt.
  -h, --help                  Show this help.

Environment:
  RALPH_SKIP_PR=1             Don't push the branch or open a PR at the end.

Each finished story is one conventional commit, `<type>(<story id>): <title>`.
A story the agent can't finish is recorded as `chore(<story id>): attempt: ...`
(retried next iteration; two in a row on one story stop the run) or
`chore(<story id>): blocked: ...` (stops the run for a human).
EOF
}

# --- Arguments -----------------------------------------------------------------

TOOL="claude"
MAX_ITERATIONS=""
ITERATION_TIMEOUT=60
PROMPT_OVERRIDE=""

need_value() {
  if [ -z "$2" ]; then
    echo "Error: $1 needs a value." >&2
    exit 1
  fi
}

while [[ $# -gt 0 ]]; do
  case $1 in
    -h|--help) usage; exit 0 ;;
    --tool) need_value "$1" "${2:-}"; TOOL="$2"; shift 2 ;;
    --tool=*) TOOL="${1#*=}"; shift ;;
    --max-iterations) need_value "$1" "${2:-}"; MAX_ITERATIONS="$2"; shift 2 ;;
    --max-iterations=*) MAX_ITERATIONS="${1#*=}"; shift ;;
    --iteration-timeout) need_value "$1" "${2:-}"; ITERATION_TIMEOUT="$2"; shift 2 ;;
    --iteration-timeout=*) ITERATION_TIMEOUT="${1#*=}"; shift ;;
    --prompt) need_value "$1" "${2:-}"; PROMPT_OVERRIDE="$2"; shift 2 ;;
    --prompt=*) PROMPT_OVERRIDE="${1#*=}"; shift ;;
    [0-9]*)
      if [ -n "$MAX_ITERATIONS" ]; then
        echo "Error: the iteration limit was given twice." >&2
        exit 1
      fi
      MAX_ITERATIONS="$1"; shift ;;
    *)
      echo "Error: unrecognized argument '$1'. Run 'ralph --help' for usage." >&2
      exit 1 ;;
  esac
done

if [[ "$TOOL" != "amp" && "$TOOL" != "claude" ]]; then
  echo "Error: --tool must be 'claude' or 'amp', not '$TOOL'." >&2
  exit 1
fi
if [ -n "$MAX_ITERATIONS" ] && ! [[ "$MAX_ITERATIONS" =~ ^[1-9][0-9]*$ ]]; then
  echo "Error: the iteration limit must be a positive whole number, not '$MAX_ITERATIONS'." >&2
  exit 1
fi
if ! [[ "$ITERATION_TIMEOUT" =~ ^[1-9][0-9]*$ ]]; then
  echo "Error: --iteration-timeout must be a positive whole number of minutes, not '$ITERATION_TIMEOUT'." >&2
  exit 1
fi

# --- Environment ---------------------------------------------------------------

if ! command -v jq >/dev/null 2>&1; then
  echo "Error: jq is required (Ralph reads and checks prd.json with it) but isn't on PATH." >&2
  exit 1
fi
if ! command -v "$TOOL" >/dev/null 2>&1; then
  echo "Error: '$TOOL' isn't on PATH." >&2
  exit 1
fi
TIMEOUT_CMD=""
if command -v timeout >/dev/null 2>&1; then
  TIMEOUT_CMD="timeout"
elif command -v gtimeout >/dev/null 2>&1; then
  TIMEOUT_CMD="gtimeout"
else
  echo "Note: neither timeout nor gtimeout (coreutils) is installed, so iterations have no time limit."
fi

if ! ROOT=$(git rev-parse --show-toplevel 2>/dev/null); then
  echo "Error: run Ralph inside a git repository. It checks every iteration's commits." >&2
  exit 1
fi
cd "$ROOT"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROMPT_FILE="${PROMPT_OVERRIDE:-$SCRIPT_DIR/RALPH.md}"
if [ ! -f "$PROMPT_FILE" ]; then
  echo "Error: prompt file $PROMPT_FILE not found." >&2
  exit 1
fi

PRD_FILE="$ROOT/prd.json"
PROGRESS_FILE="$ROOT/progress.txt"
if [ ! -f "$PRD_FILE" ]; then
  echo "Error: there's no prd.json at $ROOT." >&2
  runs=$(git for-each-ref --format='%(refname:short)' 'refs/heads/ralph/*' | head -5)
  if [ -n "$runs" ]; then
    echo "Ralph runs live on their own branches. Switch to one (git switch <branch>), or prepare a new one with /ic:ralph-prep:" >&2
    sed 's/^/  /' <<<"$runs" >&2
  else
    echo "Prepare a run with /ic:ralph-prep." >&2
  fi
  exit 1
fi
if ! jq -e '(.branchName | type == "string" and length > 0) and (.userStories | type == "array" and length > 0)
            and all(.userStories[]; (.id | type == "string") and (.order | type == "number"))' "$PRD_FILE" >/dev/null 2>&1; then
  echo "Error: $PRD_FILE isn't valid: it needs a branchName and userStories, each with an id and an order." >&2
  exit 1
fi
if [ -n "$(jq -r '[.userStories[].id] | group_by(.) | map(select(length > 1) | .[0]) | join(", ")' "$PRD_FILE")" ]; then
  echo "Error: $PRD_FILE has duplicate story ids: $(jq -r '[.userStories[].id] | group_by(.) | map(select(length > 1) | .[0]) | join(", ")' "$PRD_FILE")." >&2
  exit 1
fi

BRANCH=$(jq -r '.branchName' "$PRD_FILE")
SOURCE_DOC=$(jq -r '.sourceDoc // empty' "$PRD_FILE")

# --- The branch ----------------------------------------------------------------
# Ralph works only on prd.json's branch, and never on the default branch.

DEFAULT_BRANCH=$(git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed 's|^origin/||' || true)
DEFAULT_BRANCH=${DEFAULT_BRANCH:-$(git config init.defaultBranch 2>/dev/null || echo main)}

check_branch() {
  local current
  current=$(git branch --show-current)
  if [ -n "$DEFAULT_BRANCH" ] && [ "$current" = "$DEFAULT_BRANCH" ]; then
    echo "on the default branch ($DEFAULT_BRANCH)"
    return 1
  fi
  if [ "$current" != "$BRANCH" ]; then
    echo "on '${current:-a detached HEAD}', not prd.json's branch '$BRANCH'"
    return 1
  fi
}

if [ "$BRANCH" = "$DEFAULT_BRANCH" ]; then
  echo "Error: prd.json's branchName is the default branch ($DEFAULT_BRANCH). Ralph needs a branch of its own." >&2
  exit 1
fi
if ! WHERE=$(check_branch); then
  echo "Error: this checkout is $WHERE." >&2
  if git show-ref --verify -q "refs/heads/$BRANCH"; then
    echo "Switch to it first: git switch $BRANCH" >&2
  else
    echo "No branch '$BRANCH' exists. /ic:ralph-prep creates it with the run's files." >&2
  fi
  exit 1
fi

# Ralph commits all changes every iteration, so pre-existing work would be
# swept into its first commit.
if [ -n "$(git status --porcelain)" ]; then
  echo "Error: $ROOT has uncommitted changes. Commit or stash them before starting Ralph." >&2
  exit 1
fi
if ! git ls-files --error-unmatch prd.json >/dev/null 2>&1; then
  echo "Error: prd.json isn't committed. Ralph checks each iteration against the committed version." >&2
  exit 1
fi

# --- Signing -------------------------------------------------------------------

signing_enabled() {
  [ "$(git config --type=bool --get commit.gpgsign 2>/dev/null)" = "true" ]
}

# If commits are signed, prove signing works now. `git commit-tree -S` goes
# through git's own signing path (GPG, SSH or X.509) and creates only a
# dangling object. A locked key would otherwise fail every commit of the run.
if signing_enabled; then
  tree=$(git mktree </dev/null)
  if ! out=$(git commit-tree -S "$tree" -m "ralph signing preflight" </dev/null 2>&1); then
    echo "Error: commit.gpgsign is on but a test signature failed, so every Ralph commit would fail:" >&2
    echo "$out" | sed 's/^/  /' >&2
    echo "Unlock your signing key (GPG: run 'echo | gpg --clearsign >/dev/null' in this terminal) and re-run." >&2
    echo "For a long run, raise default-cache-ttl / max-cache-ttl in ~/.gnupg/gpg-agent.conf." >&2
    exit 1
  fi
fi

# --- Checking an iteration -----------------------------------------------------

CONVENTIONAL_TYPES='feat|fix|refactor|perf|test|docs|build|ci|chore|style'

regex_escape() {
  sed 's/[][\.*^$()+?{}|/]/\\&/g' <<<"$1"
}

open_count() {
  jq '[.userStories[] | select(.passes != true)] | length' "$PRD_FILE"
}

# Compares prd.json at commit $1 with the working copy. Prints one JSON object.
prd_diff() {
  local before
  before=$(git show "$1:prd.json")
  jq -n --argjson b "$before" --slurpfile a "$PRD_FILE" '
    ($a[0]) as $a
    | def core: del(.passes, .notes);
      ([$b.userStories[] | select(.passes != true)] | sort_by(.order) | first | .id) as $expected
    | {
        expected: $expected,
        idsChanged: (([$b.userStories[].id] | sort) != ([$a.userStories[].id] | sort)),
        topChanged: (($b | del(.userStories)) != ($a | del(.userStories))),
        edited: [$b.userStories[] as $s | $a.userStories[] | select(.id == $s.id and (core != ($s | core))) | .id],
        unpassed: [$b.userStories[] as $s | $a.userStories[] | select(.id == $s.id and $s.passes == true and .passes != true) | .id],
        newlyPassed: [$b.userStories[] as $s | $a.userStories[] | select(.id == $s.id and $s.passes != true and .passes == true) | .id],
        otherNotes: [$b.userStories[] as $s | $a.userStories[] | select(.id == $s.id and .id != $expected and .notes != $s.notes) | .id]
      }'
}

# Checks the iteration that started at commit $1: one finished story in a
# conventional commit, or an attempt/blocked record that leaves the code alone.
# Prints the problems and returns 1 if there are any.
check_iteration() {
  local start=$1 problems="" where diff subjects files bad id rx s KIND

  if ! where=$(check_branch); then
    problems+="  - the checkout is now $where"$'\n'
  fi
  if [ -n "$(git status --porcelain)" ]; then
    problems+="  - uncommitted changes remain:"$'\n'"$(git status --porcelain | head -15 | sed 's/^/      /')"$'\n'
  fi
  if ! git merge-base --is-ancestor "$start" HEAD 2>/dev/null; then
    problems+="  - the branch no longer contains the commit the iteration started from (history was rewritten)"$'\n'
    printf '%s' "$problems"
    return 1
  fi
  subjects=$(git log --format=%s "$start..HEAD")
  if [ -z "$subjects" ]; then
    problems+="  - no commit was made"$'\n'
    printf '%s' "$problems"
    return 1
  fi
  if signing_enabled; then
    bad=$(git log --format='%h %G? %s' "$start..HEAD" | awk '$2 !~ /^[GU]$/')
    [ -n "$bad" ] && problems+="  - commit(s) not validly signed (N = unsigned, B/E/X/Y/R = bad):"$'\n'"$(sed 's/^/      /' <<<"$bad")"$'\n'
  fi

  if ! diff=$(prd_diff "$start" 2>/dev/null); then
    problems+="  - prd.json is no longer valid JSON"$'\n'
    printf '%s' "$problems"
    return 1
  fi
  id=$(jq -r '.expected // empty' <<<"$diff")
  rx=$(regex_escape "$id")
  [ "$(jq '.idsChanged' <<<"$diff")" = true ] && problems+="  - stories were added to or removed from prd.json"$'\n'
  [ "$(jq '.topChanged' <<<"$diff")" = true ] && problems+="  - prd.json's top-level fields (branchName, sourceDoc, description...) were changed"$'\n'
  s=$(jq -r '.edited | join(", ")' <<<"$diff")
  [ -n "$s" ] && problems+="  - stories were rewritten (only passes and notes may change): $s"$'\n'
  s=$(jq -r '.unpassed | join(", ")' <<<"$diff")
  [ -n "$s" ] && problems+="  - stories went back to not passing: $s"$'\n'
  s=$(jq -r '.otherNotes | join(", ")' <<<"$diff")
  [ -n "$s" ] && problems+="  - notes changed on stories other than $id: $s"$'\n'

  local newly
  newly=$(jq -r '.newlyPassed | join(" ")' <<<"$diff")
  if grep -Eq "^chore\($rx\): (attempt|blocked): .+" <<<"$subjects"; then
    KIND=$(grep -Eo -m1 "^chore\($rx\): (attempt|blocked)" <<<"$subjects" | sed 's/.*: //')
    [ -n "$newly" ] && problems+="  - an $KIND commit, but prd.json marks $newly as passing"$'\n'
    files=$(git diff --name-only "$start" HEAD | grep -vxE 'prd\.json|progress\.txt' || true)
    [ -n "$files" ] && problems+="  - an $KIND commit must only change prd.json and progress.txt (revert the code), but it also changes:"$'\n'"$(head -15 <<<"$files" | sed 's/^/      /')"$'\n'
  else
    KIND=complete
    if [ "$newly" != "$id" ]; then
      problems+="  - expected exactly the next open story, $id, to newly pass; newly passing: ${newly:-none}"$'\n'
    fi
    if ! grep -Eq "^($CONVENTIONAL_TYPES)\($rx\)!?: .+" <<<"$subjects"; then
      problems+="  - no commit titled '<type>($id): <title>' (latest: $(head -1 <<<"$subjects"))"$'\n'
    fi
  fi

  [ -z "$problems" ] && return 0
  printf '%s' "$problems"
  return 1
}

# --- Finishing -----------------------------------------------------------------

# Moves this run's prd.json and progress.txt next to its source document
# (docs/features/<slug>/ralph/) in one last commit, and pushes it when the
# branch has an upstream. Failures only warn: the stories are done either way.
archive_run_files() {
  local dest
  [ -n "$SOURCE_DOC" ] || return 0
  if [ ! -d "$ROOT/$(dirname "$SOURCE_DOC")" ]; then
    echo "Note: sourceDoc's folder $(dirname "$SOURCE_DOC") doesn't exist; leaving prd.json and progress.txt in place."
    return 0
  fi
  dest="$(dirname "$SOURCE_DOC")/ralph"
  if [ -e "$ROOT/$dest/prd.json" ]; then
    dest="$dest/$(date +%Y-%m-%d)-${BRANCH#ralph/}"
  fi
  mkdir -p "$ROOT/$dest"
  git mv prd.json "$dest/" 2>/dev/null || mv "$PRD_FILE" "$ROOT/$dest/"
  if [ -f "$PROGRESS_FILE" ]; then
    git mv progress.txt "$dest/" 2>/dev/null || mv "$PROGRESS_FILE" "$ROOT/$dest/"
  fi
  if ! git add -A -- "$dest" || ! git add -u || ! git commit -q -m "chore(ralph): archive run to $dest"; then
    echo "Warning: couldn't commit the run files moved to $dest; commit them by hand."
    return 0
  fi
  echo "Run files archived to $dest."
  if [ "${RALPH_SKIP_PR:-}" != 1 ] && git rev-parse --abbrev-ref '@{u}' >/dev/null 2>&1; then
    git push -q || echo "Warning: couldn't push the archive commit; push the branch by hand."
  fi
}

# Checks the agent's close-out actually happened, and says how to finish
# anything it missed.
check_finish() {
  local missing=()
  if [ -n "$SOURCE_DOC" ] && [ -f "$ROOT/$SOURCE_DOC" ]; then
    if ! awk '/<implementation>/,/<\/implementation>/' "$ROOT/$SOURCE_DOC" | grep -q '<status>complete</status>'; then
      missing+=("$SOURCE_DOC: set <implementation><status> to complete and <completed> to today, then commit and push.")
    fi
  fi
  if [ "${RALPH_SKIP_PR:-}" != 1 ]; then
    if ! git rev-parse --abbrev-ref '@{u}' >/dev/null 2>&1; then
      missing+=("The branch isn't pushed: git push -u origin $BRANCH")
    elif [ -n "$(git rev-list '@{u}..HEAD')" ]; then
      missing+=("Some commits aren't pushed: git push")
    fi
    if ! command -v gh >/dev/null 2>&1 || ! gh auth status >/dev/null 2>&1; then
      missing+=("gh isn't installed or logged in, so the PR couldn't be checked. Open one for $BRANCH if there isn't one.")
    elif ! gh pr view "$BRANCH" --json url >/dev/null 2>&1; then
      missing+=("No PR is open for $BRANCH: gh pr create --head $BRANCH --fill, then put its URL in ${SOURCE_DOC:-the source document}'s <pr-url>.")
    fi
  fi
  if [ ${#missing[@]} -gt 0 ]; then
    echo ""
    echo "The close-out isn't finished:"
    printf '  - %s\n' "${missing[@]}"
  fi
}

finish() {
  echo ""
  echo "Ralph completed every story."
  archive_run_files
  check_finish
  exit 0
}

# --- The loop ------------------------------------------------------------------

OPEN=$(open_count)
if [ "$OPEN" = 0 ]; then
  echo "Every story in prd.json already passes."
  finish
fi
MAX_ITERATIONS="${MAX_ITERATIONS:-$((OPEN + 3))}"

if [ ! -f "$PROGRESS_FILE" ]; then
  echo "Error: progress.txt is missing. /ic:ralph-prep creates it with the run's files." >&2
  exit 1
fi

RENDERED_PROMPT="$(mktemp)"
OUTPUT_FILE="$(mktemp)"
trap 'rm -f "$OUTPUT_FILE" "$RENDERED_PROMPT"' EXIT
prompt_text=$(<"$PROMPT_FILE")
prompt_text=${prompt_text//'{{PROJECT_ROOT}}'/$ROOT}
printf '%s\n' "$prompt_text" >"$RENDERED_PROMPT"

echo "Starting Ralph on $BRANCH - tool: $TOOL - $OPEN open stories - at most $MAX_ITERATIONS iterations of up to $ITERATION_TIMEOUT minutes each"

CONSECUTIVE_FAILURES=0
MAX_CONSECUTIVE_FAILURES=3
LAST_ATTEMPT_STORY=""
ATTEMPTS=0
MAX_ATTEMPTS=2

for i in $(seq 1 "$MAX_ITERATIONS"); do
  echo ""
  echo "==============================================================="
  echo "  Ralph iteration $i of $MAX_ITERATIONS ($TOOL), $(open_count) stories open"
  echo "==============================================================="

  START=$(git rev-parse HEAD)
  run=()
  [ -n "$TIMEOUT_CMD" ] && run=("$TIMEOUT_CMD" "${ITERATION_TIMEOUT}m")
  if [[ "$TOOL" == "amp" ]]; then
    run+=(amp --dangerously-allow-all)
  else
    run+=(claude --dangerously-skip-permissions --print)
  fi
  # set -e is suspended so a failing tool can be reported rather than killing the script.
  set +e
  "${run[@]}" <"$RENDERED_PROMPT" 2>&1 | tee "$OUTPUT_FILE" >&2
  EXIT_CODE=${PIPESTATUS[0]}
  set -e
  OUTPUT="$(cat "$OUTPUT_FILE")"

  # `claude --print` can exit 0 without running, printing an expired login as
  # its "response". Retrying won't help until the session is renewed.
  if grep -qi "OAuth session expired\|Failed to authenticate" <<<"$OUTPUT"; then
    echo ""
    echo "Iteration $i: $TOOL reported an expired or invalid login, not actual work."
    echo "Re-authenticate (e.g. run 'claude /login') and re-run ralph."
    exit 1
  fi

  if [ "$EXIT_CODE" -ne 0 ]; then
    CONSECUTIVE_FAILURES=$((CONSECUTIVE_FAILURES + 1))
    echo ""
    if [ "$EXIT_CODE" = 124 ] && [ -n "$TIMEOUT_CMD" ]; then
      echo "Iteration $i timed out after $ITERATION_TIMEOUT minutes ($CONSECUTIVE_FAILURES failure(s) in a row)."
    else
      echo "Iteration $i failed: $TOOL exited with status $EXIT_CODE ($CONSECUTIVE_FAILURES failure(s) in a row)."
    fi
    # Half-done work can't be trusted or retried on top of.
    if [ "$(git rev-parse HEAD)" != "$START" ] || [ -n "$(git status --porcelain)" ]; then
      echo "It left commits or changes behind, so Ralph stops here. Inspect them (git log $START..HEAD, git status), keep or discard them, and re-run."
      exit 1
    fi
    if [ "$CONSECUTIVE_FAILURES" -ge "$MAX_CONSECUTIVE_FAILURES" ]; then
      echo "Stopping after $CONSECUTIVE_FAILURES failed iterations in a row. Check the output above."
      exit 1
    fi
    sleep 2
    continue
  fi
  CONSECUTIVE_FAILURES=0

  # A failed commit is fatal: the cause (a locked key, a failing hook) is
  # environmental, so another iteration would only pile up uncommitted work.
  if grep -q '^COMMIT_FAILED:' <<<"$OUTPUT"; then
    echo ""
    echo "Iteration $i: the agent reported a failed commit:"
    grep -m1 '^COMMIT_FAILED:' <<<"$OUTPUT" | sed 's/^/  /'
    echo "Fix the cause, commit the pending work by hand, and re-run ralph."
    exit 1
  fi

  if ! PROBLEMS=$(check_iteration "$START"); then
    echo ""
    echo "Iteration $i didn't leave a properly recorded story, so Ralph stops here:"
    printf '%s\n' "$PROBLEMS"
    echo "Fix it (git log $START..HEAD shows what the iteration did) and re-run ralph."
    exit 1
  fi
  # check_iteration ran in a subshell; work out the outcome again here.
  STORY=$(git show "$START:prd.json" | jq -r '[.userStories[] | select(.passes != true)] | sort_by(.order) | first | .id')
  SUBJECTS=$(git log --format=%s "$START..HEAD")
  RX=$(regex_escape "$STORY")

  if grep -Eq "^chore\($RX\): blocked: " <<<"$SUBJECTS" || grep -q '^STORY_BLOCKED:' <<<"$OUTPUT"; then
    echo ""
    echo "Story $STORY is blocked and needs a human:"
    { grep -m1 '^STORY_BLOCKED:' <<<"$OUTPUT" || grep -Em1 "^chore\($RX\): blocked: " <<<"$SUBJECTS"; } | sed 's/^/  /'
    jq -r --arg id "$STORY" '.userStories[] | select(.id == $id) | .notes // empty' "$PRD_FILE" | sed 's/^/  /'
    echo "Settle it (update the story's notes or the code), commit, and re-run ralph."
    exit 1
  fi

  if grep -Eq "^chore\($RX\): attempt: " <<<"$SUBJECTS"; then
    if [ "$STORY" = "$LAST_ATTEMPT_STORY" ]; then ATTEMPTS=$((ATTEMPTS + 1)); else ATTEMPTS=1; fi
    LAST_ATTEMPT_STORY=$STORY
    echo ""
    echo "Iteration $i: story $STORY didn't pass (attempt $ATTEMPTS of $MAX_ATTEMPTS): $(grep -Em1 "^chore\($RX\): attempt: " <<<"$SUBJECTS" | sed 's/^[^:]*: attempt: //')"
    if [ "$ATTEMPTS" -ge "$MAX_ATTEMPTS" ]; then
      echo "Stopping: $STORY failed $ATTEMPTS iterations in a row. Its notes:"
      jq -r --arg id "$STORY" '.userStories[] | select(.id == $id) | .notes // empty' "$PRD_FILE" | sed 's/^/  /'
      echo "Split or clarify the story (or fix what blocks it), commit, and re-run ralph."
      exit 1
    fi
    sleep 2
    continue
  fi

  LAST_ATTEMPT_STORY=""
  ATTEMPTS=0
  echo ""
  echo "Iteration $i: story $STORY passes."

  if [ "$(open_count)" = 0 ]; then
    if ! grep -qx '[[:space:]]*<promise>COMPLETE</promise>[[:space:]]*' <<<"$OUTPUT"; then
      echo "Every story passes, but the agent didn't signal completion, so its close-out may be missing."
    fi
    finish
  fi
  sleep 2
done

echo ""
echo "Ralph reached its limit of $MAX_ITERATIONS iterations with $(open_count) stories still open."
echo "Check $PROGRESS_FILE, then re-run ralph to carry on."
exit 1
