#!/bin/bash
# Ralph Wiggum - Long-running AI agent loop
# Usage: ./ralph.sh [--tool amp|claude] [--max-iterations N]
#
# On completion (all stories passing), RALPH.md has the agent push the branch
# and open a PR via `gh`. Set RALPH_SKIP_PR=1 in the environment to opt out —
# it'll still update the source CRD/PRD's <implementation> status, just skip
# the push/PR step.

set -e

# Parse arguments
TOOL="claude"
MAX_ITERATIONS=10

while [[ $# -gt 0 ]]; do
  case $1 in
    --tool)
      TOOL="$2"
      shift 2
      ;;
    --tool=*)
      TOOL="${1#*=}"
      shift
      ;;
    --max-iterations)
      MAX_ITERATIONS="$2"
      shift 2
      ;;
    --max-iterations=*)
      MAX_ITERATIONS="${1#*=}"
      shift
      ;;
    *)
      echo "Error: unrecognized argument '$1'."
      exit 1
      ;;
  esac
done

# Validate tool choice
if [[ "$TOOL" != "amp" && "$TOOL" != "claude" ]]; then
  echo "Error: Invalid tool '$TOOL'. Must be 'amp' or 'claude'."
  exit 1
fi

# Validate max_iterations — every unmatched case above now exits, but this
# still needs to catch --max-iterations/--max-iterations=* being given a
# non-numeric value directly.
if ! [[ "$MAX_ITERATIONS" =~ ^[0-9]+$ ]]; then
  echo "Error: --max-iterations must be a positive integer, got '$MAX_ITERATIONS'."
  exit 1
fi

# jq is required to read prd.json's branchName for archive detection every
# iteration (see archive_if_branch_changed below). Fail fast rather than
# silently skipping that check for the whole run if it's missing.
if ! command -v jq >/dev/null 2>&1; then
  echo "Error: jq is required (used to read prd.json's branchName for run archiving) but was not found on PATH."
  exit 1
fi

CWD="$(pwd)"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

RALPH_MD_FILE="$SCRIPT_DIR/RALPH.md"
PRD_FILE="$CWD/prd.json"
PROGRESS_FILE="$CWD/progress.txt"
ARCHIVE_DIR="$CWD/archive"
LAST_BRANCH_FILE="$CWD/.last-branch"
PROMPT_FILE="$CWD/prompt.md"

# Fail fast if the input file the selected tool actually reads is missing —
# otherwise the iteration silently runs against empty/wrong input. Only amp
# reads PROMPT_FILE; only the claude path reads RALPH_MD_FILE.
if [[ "$TOOL" == "amp" ]]; then
  if [ ! -f "$PROMPT_FILE" ]; then
    echo "Error: $PROMPT_FILE not found."
    exit 1
  fi
else
  if [ ! -f "$RALPH_MD_FILE" ]; then
    echo "Error: $RALPH_MD_FILE not found."
    exit 1
  fi
fi

# Refuse to start on a dirty tree. Ralph commits ALL changes every iteration
# (RALPH.md step 8) — pre-existing uncommitted work here would get swept
# into its first commit.
if git -C "$CWD" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  if [ -n "$(git -C "$CWD" status --porcelain)" ]; then
    echo "Error: $CWD has uncommitted changes."
    echo "Ralph commits all changes every iteration — commit or stash your work before starting it."
    exit 1
  fi
fi

# Archive the previous run and reset progress.txt if prd.json's branchName
# has changed since we last saw it. Called at the top of every iteration
# (not just once at startup) so a prd.json edit mid-run is still caught.
archive_if_branch_changed() {
  if [ ! -f "$PRD_FILE" ]; then
    return
  fi

  local current_branch
  if ! current_branch=$(jq -r '.branchName // empty' "$PRD_FILE"); then
    echo "Error: failed to parse $PRD_FILE with jq — fix the JSON before continuing."
    exit 1
  fi
  if [ -z "$current_branch" ]; then
    return
  fi

  if [ -f "$LAST_BRANCH_FILE" ]; then
    local last_branch
    last_branch=$(cat "$LAST_BRANCH_FILE" 2>/dev/null || echo "")
    if [ -n "$last_branch" ] && [ "$current_branch" != "$last_branch" ]; then
      local archive_date folder_name archive_folder
      archive_date=$(date +%Y-%m-%d)
      # Strip "ralph/" prefix from branch name for folder
      folder_name=$(echo "$last_branch" | sed 's|^ralph/||')
      archive_folder="$ARCHIVE_DIR/$archive_date-$folder_name"

      echo "Archiving previous run: $last_branch"
      mkdir -p "$archive_folder"
      [ -f "$PRD_FILE" ] && cp "$PRD_FILE" "$archive_folder/"
      [ -f "$PROGRESS_FILE" ] && cp "$PROGRESS_FILE" "$archive_folder/"
      echo "   Archived to: $archive_folder"

      # Reset progress file for new run
      echo "# Ralph Progress Log" > "$PROGRESS_FILE"
      echo "Started: $(date)" >> "$PROGRESS_FILE"
      echo "---" >> "$PROGRESS_FILE"
    fi
  fi

  echo "$current_branch" > "$LAST_BRANCH_FILE"
}

# Check for presence of PRD file
if [ ! -f "$PRD_FILE" ]; then
  echo "Error: $PRD_FILE not found. Cannot continue."
  exit 1
fi

# Initialize progress file if it doesn't exist
if [ ! -f "$PROGRESS_FILE" ]; then
  echo "# Ralph Progress Log" > "$PROGRESS_FILE"
  echo "Started: $(date)" >> "$PROGRESS_FILE"
  echo "---" >> "$PROGRESS_FILE"
fi

# Suggest matching MAX_ITERATIONS to the PRD's remaining (non-passing) story
# count instead of the arbitrary default — a story already marked passes:true
# needs no further iteration. Only asks when it would change anything, and
# only when there's a terminal to ask on — never hang a non-interactive run.
if [ -t 0 ]; then
  if ! stories=$(jq '[.userStories[] | select(.passes != true)] | length' "$PRD_FILE"); then
    echo "Error: failed to parse $PRD_FILE with jq — fix the JSON before continuing."
    exit 1
  fi
  if [ "$stories" -gt 0 ] && [ "$stories" != "$MAX_ITERATIONS" ]; then
    read -r -p "There are $stories story/stories left to complete in the PRD. Use $stories iterations instead of $MAX_ITERATIONS? [y/N] " answer
    if [[ "$answer" =~ ^[Yy]$ ]]; then
      MAX_ITERATIONS="$stories"
    fi
  fi
fi

echo "Starting Ralph - Tool: $TOOL - Max iterations: $MAX_ITERATIONS"

OUTPUT_FILE="$(mktemp)"
trap 'rm -f "$OUTPUT_FILE"' EXIT

CONSECUTIVE_FAILURES=0
MAX_CONSECUTIVE_FAILURES=3

for i in $(seq 1 $MAX_ITERATIONS); do
  archive_if_branch_changed

  echo ""
  echo "==============================================================="
  echo "  Ralph Iteration $i of $MAX_ITERATIONS ($TOOL)"
  echo "==============================================================="

  # Run the selected tool with the ralph prompt. set -e is suspended around
  # the pipeline so a nonzero tool exit doesn't kill the script before we
  # can inspect and report it — a crash is no longer indistinguishable from
  # "ran fine, just didn't finish a story yet."
  set +e
  if [[ "$TOOL" == "amp" ]]; then
    cat "$PROMPT_FILE" | amp --dangerously-allow-all 2>&1 | tee "$OUTPUT_FILE" >&2
  else
    # Claude Code: use --dangerously-skip-permissions for autonomous operation, --print for output
    claude --dangerously-skip-permissions --print < "$RALPH_MD_FILE" 2>&1 | tee "$OUTPUT_FILE" >&2
  fi
  EXIT_CODE=${PIPESTATUS[0]}
  set -e
  OUTPUT="$(cat "$OUTPUT_FILE")"

  # `claude --print` can exit 0 even when it never ran — e.g. an expired
  # OAuth session prints as its "response" instead of failing the process.
  # That's not transient like a flaky call: retrying won't help until the
  # session is renewed, so stop now instead of burning the rest of the
  # iterations on instant no-op "successes".
  if echo "$OUTPUT" | grep -qi "OAuth session expired\|Failed to authenticate"; then
    echo ""
    echo "Iteration $i: $TOOL reported an expired/invalid login session, not actual work."
    echo "Re-authenticate (e.g. run 'claude /login') and re-run ralph."
    exit 1
  fi

  if [ "$EXIT_CODE" -ne 0 ]; then
    CONSECUTIVE_FAILURES=$((CONSECUTIVE_FAILURES + 1))
    echo ""
    echo "Iteration $i failed: $TOOL exited with status $EXIT_CODE ($CONSECUTIVE_FAILURES consecutive failure(s))."
    if [ "$CONSECUTIVE_FAILURES" -ge "$MAX_CONSECUTIVE_FAILURES" ]; then
      echo "Aborting after $CONSECUTIVE_FAILURES consecutive failures — check the tool output above."
      exit 1
    fi
    sleep 2
    continue
  fi
  CONSECUTIVE_FAILURES=0

  # Check for completion signal
  if echo "$OUTPUT" | grep -q "<promise>COMPLETE</promise>"; then
    echo ""
    echo "Ralph completed all tasks!"
    echo "Completed at iteration $i of $MAX_ITERATIONS"
    exit 0
  fi

  echo "Iteration $i complete. Continuing..."
  sleep 2
done

echo ""
echo "Ralph reached max iterations ($MAX_ITERATIONS) without completing all tasks."
echo "Check $PROGRESS_FILE for status."
exit 1
