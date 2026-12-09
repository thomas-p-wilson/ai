#!/bin/bash
# Ralph Wiggum - Long-running AI agent loop
# Usage: ./ralph.sh [--tool amp|claude] [--max-iterations N]
#
# On completion (all stories passing), RALPH.md has the agent push the branch
# and open a PR via `gh`. Set RALPH_SKIP_PR=1 in the environment to opt out —
# it'll still update the source CRD/PRD's <implementation> status, just skip
# the push/PR step.
#
# Commits are enforced, not trusted: in a git repo, ralph checks after every
# iteration that the story was committed (a 'feat: <story id> - ...' commit,
# signed if commit.gpgsign is on, tree clean) and stops the run if not. If
# signing is on it also test-signs once at startup.
#
# When every story passes, ralph moves prd.json and progress.txt next to the
# run's source document (docs/features/<slug>/ralph/) in one last commit and
# pushes it, so the run's record merges with the feature and the project root
# stays clean. Its own bookkeeping (last branch seen, archived runs) lives in
# <git dir>/ralph/, which is never committed.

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
# Ralph's own bookkeeping lives inside the git dir (per worktree), so it's
# never committed and never makes the tree dirty. Outside git: $CWD/.ralph.
if GIT_DIR_ABS=$(git -C "$CWD" rev-parse --absolute-git-dir 2>/dev/null); then
  STATE_DIR="$GIT_DIR_ABS/ralph"
else
  STATE_DIR="$CWD/.ralph"
fi
mkdir -p "$STATE_DIR"
ARCHIVE_DIR="$STATE_DIR/archive"
LAST_BRANCH_FILE="$STATE_DIR/last-branch"
# Older versions kept these in the project root; still read the old marker.
LEGACY_LAST_BRANCH_FILE="$CWD/.last-branch"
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
# (RALPH.md step 10) — pre-existing uncommitted work here would get swept
# into its first commit.
IS_GIT=0
if git -C "$CWD" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  IS_GIT=1
  # (.last-branch and archive/ are where older versions kept their own state.)
  if [ -n "$(git -C "$CWD" status --porcelain -- ':(exclude).last-branch' ':(exclude)archive')" ]; then
    echo "Error: $CWD has uncommitted changes."
    echo "Ralph commits all changes every iteration — commit or stash your work before starting it."
    exit 1
  fi
fi

# --- Commit discipline -------------------------------------------------------
# One story = one commit, and a failed commit must stop the run: the agent
# can't be trusted to report it (a story whose commit failed used to be marked
# passes:true anyway, and its work piled up uncommitted across iterations).
# These helpers back a preflight at startup and a hard check after every
# iteration. All of it is skipped outside a git repo.

signing_enabled() {
  [ "$IS_GIT" = 1 ] && [ "$(git -C "$CWD" config --type=bool --get commit.gpgsign 2>/dev/null)" = "true" ]
}

# Uncommitted changes, ignoring where older versions kept ralph's bookkeeping.
dirty_files() {
  git -C "$CWD" status --porcelain -- ':(exclude).last-branch' ':(exclude)archive'
}

# If commits are configured to be signed, prove signing works *now*. Uses
# `git commit-tree -S`, so it goes through git's own signing path (GPG, SSH or
# X.509) and creates only a dangling object — no ref or index changes. A locked
# key would otherwise fail every commit of the run, one wasted iteration at a time.
preflight_signing() {
  signing_enabled || return 0
  local tree out
  tree=$(git -C "$CWD" mktree </dev/null) || return 0
  if out=$(git -C "$CWD" commit-tree -S "$tree" -m "ralph signing preflight" </dev/null 2>&1); then
    return 0
  fi
  echo "Error: commit.gpgsign is on but a test signature failed, so every ralph commit would fail:"
  echo "$out" | sed 's/^/  /'
  echo "Unlock your signing key (GPG: run 'echo | gpg --clearsign >/dev/null' in this terminal) and re-run."
  echo "For a long run, raise default-cache-ttl / max-cache-ttl in ~/.gnupg/gpg-agent.conf."
  exit 1
}

# Checks the work since LAST_VERIFIED was committed properly. Prints a list of
# problems and returns 1 if not. Requires: at least one new commit, one of them
# titled 'feat: <story id> - ...' for a story id in prd.json, every new commit
# signed when signing is configured, and a clean working tree.
verify_commit() {
  local problems="" mb subjects dirty bad s id found=0
  local -a revs ids
  if [ -z "$LAST_VERIFIED" ]; then
    revs=(HEAD)
  elif mb=$(git -C "$CWD" merge-base "$LAST_VERIFIED" HEAD 2>/dev/null); then
    revs=("$mb..HEAD")   # merge-base, so an agent switching branches is judged on its own commits
  else
    revs=(-1 HEAD)
  fi

  subjects=$(git -C "$CWD" log "${revs[@]}" --format=%s 2>/dev/null)
  if [ -z "$subjects" ]; then
    problems+="  - no commit was made this iteration"$'\n'
  else
    mapfile -t ids < <(jq -r '.userStories[].id' "$PRD_FILE" 2>/dev/null)
    while IFS= read -r s; do
      for id in "${ids[@]}"; do
        if [[ "$s" == "feat: $id - "* ]]; then found=1; fi
      done
    done <<<"$subjects"
    if [ "$found" = 0 ]; then
      problems+="  - no commit titled 'feat: <story id> - <title>' (latest: $(head -1 <<<"$subjects"))"$'\n'
    fi
    if signing_enabled; then
      bad=$(git -C "$CWD" log "${revs[@]}" --format='%h %G? %s' | awk '$2 !~ /^[GU]$/')
      if [ -n "$bad" ]; then
        problems+="  - commit(s) not validly signed (status N = unsigned, B/E/X/Y/R = bad):"$'\n'"$(sed 's/^/      /' <<<"$bad")"$'\n'
      fi
    fi
  fi

  dirty=$(dirty_files)
  if [ -n "$dirty" ]; then
    problems+="  - uncommitted changes remain:"$'\n'"$(head -15 <<<"$dirty" | sed 's/^/      /')"$'\n'
  fi

  [ -z "$problems" ] && return 0
  printf '%s' "$problems"
  return 1
}

if [ "$IS_GIT" = 1 ]; then
  preflight_signing
  LAST_VERIFIED=$(git -C "$CWD" rev-parse --verify -q HEAD || true)
else
  echo "Note: $CWD is not a git repo — skipping commit checks."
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

  local marker="$LAST_BRANCH_FILE"
  [ -f "$marker" ] || marker="$LEGACY_LAST_BRANCH_FILE"
  if [ -f "$marker" ]; then
    local last_branch
    last_branch=$(cat "$marker" 2>/dev/null || echo "")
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
  # Retire the old root-level marker once it's been read, unless it's tracked
  # (then removing it would dirty the tree; it's harmless where it is).
  if [ -f "$LEGACY_LAST_BRANCH_FILE" ] && ! git -C "$CWD" ls-files --error-unmatch .last-branch >/dev/null 2>&1; then
    rm -f "$LEGACY_LAST_BRANCH_FILE"
  fi
}

# Move this run's prd.json and progress.txt next to its source document
# (docs/features/<slug>/ralph/) in one last commit, and push it when the branch
# has an upstream (the agent pushed it and opened the PR just before). Failures
# only warn: the stories are done either way.
archive_run_files() {
  [ "$IS_GIT" = 1 ] || return 0
  local source dest branch
  source=$(jq -r '.sourceDoc // empty' "$PRD_FILE" 2>/dev/null) || return 0
  if [ -z "$source" ]; then
    return 0
  fi
  if [ ! -d "$CWD/$(dirname "$source")" ]; then
    echo "Note: sourceDoc's folder $(dirname "$source") doesn't exist; leaving prd.json and progress.txt in place."
    return 0
  fi
  dest="$(dirname "$source")/ralph"
  if [ -e "$CWD/$dest/prd.json" ]; then
    branch=$(jq -r '.branchName // "run"' "$PRD_FILE" 2>/dev/null | sed 's|^ralph/||')
    dest="$dest/$(date +%Y-%m-%d)-$branch"
  fi
  mkdir -p "$CWD/$dest"
  mv "$PRD_FILE" "$CWD/$dest/"
  [ -f "$PROGRESS_FILE" ] && mv "$PROGRESS_FILE" "$CWD/$dest/"
  if ! { git -C "$CWD" rm -q --cached --ignore-unmatch prd.json progress.txt &&
         git -C "$CWD" add -A -- "$dest" &&
         git -C "$CWD" commit -q -m "chore: archive Ralph run to $dest"; }; then
    echo "Warning: couldn't commit the run files moved to $dest; commit them by hand."
    return 0
  fi
  echo "Run files archived to $dest."
  if [ "${RALPH_SKIP_PR:-}" != 1 ] && git -C "$CWD" rev-parse --abbrev-ref --symbolic-full-name '@{u}' >/dev/null 2>&1; then
    git -C "$CWD" push -q || echo "Warning: couldn't push the archive commit; push the branch by hand."
  fi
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

  # A failed commit is fatal, never a retry: the cause (locked key, failing
  # hook) is environmental, so another iteration would only pile more
  # uncommitted work on top. RALPH.md tells the agent to print COMMIT_FAILED
  # and stop; the verification below is what actually enforces it.
  if grep -q '^COMMIT_FAILED:' <<<"$OUTPUT"; then
    echo ""
    echo "Iteration $i: the agent reported a failed commit:"
    grep -m1 '^COMMIT_FAILED:' <<<"$OUTPUT" | sed 's/^/  /'
    echo "Fix the cause, commit the pending work by hand, and re-run ralph."
    exit 1
  fi

  if [ "$IS_GIT" = 1 ]; then
    if ! PROBLEMS=$(verify_commit); then
      echo ""
      echo "Iteration $i did not leave a properly committed story — stopping:"
      printf '%s\n' "$PROBLEMS"
      echo "Fix the cause (a signing failure is the usual one), commit any pending work by hand, and re-run ralph."
      exit 1
    fi
    LAST_VERIFIED=$(git -C "$CWD" rev-parse HEAD)
  fi

  # Check for completion signal. The tag must be alone on its own line (an
  # agent explaining that it is *not* emitting it quotes it mid-sentence — that
  # once ended a run with 32 stories left), and prd.json must agree that no
  # story is still open. A signal that prd.json contradicts is ignored.
  if grep -qx '[[:space:]]*<promise>COMPLETE</promise>[[:space:]]*' <<<"$OUTPUT"; then
    if OPEN=$(jq '[.userStories[]? | select(.passes != true)] | length' "$PRD_FILE" 2>/dev/null) && [ "$OPEN" = 0 ]; then
      echo ""
      echo "Ralph completed all tasks!"
      echo "Completed at iteration $i of $MAX_ITERATIONS"
      archive_run_files
      exit 0
    fi
    echo "Ignoring the completion signal: ${OPEN:-prd.json unreadable} story/stories not passing in $PRD_FILE."
  fi

  echo "Iteration $i complete. Continuing..."
  sleep 2
done

echo ""
echo "Ralph reached max iterations ($MAX_ITERATIONS) without completing all tasks."
echo "Check $PROGRESS_FILE for status."
exit 1
