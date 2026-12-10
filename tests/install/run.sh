#!/bin/bash
# Tests install.sh against a fake `claude` (bin/claude here) and a throwaway
# HOME, so the real Claude Code setup is never touched.
#
# Usage: tests/install/run.sh
set -uo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
WORK=$(mktemp -d "${TMPDIR:-/tmp}/install-tests.XXXXXX")
trap 'rm -rf "$WORK"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1

# What piped installs clone: a copy of this checkout on a branch. CI checks a
# pull request out as a detached merge commit, and a clone of that is detached
# too, so the installer's `git pull` would have no branch to pull.
SOURCE="$WORK/source"
git -c advice.detachedHead=false clone -q "$ROOT" "$SOURCE" && git -C "$SOURCE" switch -q -C main \
  || { echo "couldn't make a source repo to clone from" >&2; exit 1; }

PASS=0 FAIL=0
FAILED=()
CURRENT=""

# fresh <name>: a new empty HOME and fake-claude state.
fresh() {
  CURRENT=$1
  T="$WORK/$(tr -c 'a-z0-9\n' - <<<"$1")"
  mkdir -p "$T/home" "$T/state"
}
# install [args...]: run this checkout's install.sh. Sets $OUT, $CODE and $CALLS.
install() { run "$ROOT/install.sh" "$@"; }
# piped [args...]: run install.sh as `curl ... | bash -s -- args`, cloning from $SOURCE.
piped() { run_piped "$@"; }
run() {
  : > "$T/state/calls"
  OUT=$(HOME="$T/home" PATH="$HERE/bin:$T/home/.local/bin:$PATH" FAKE_STATE_DIR="$T/state" bash "$@" 2>&1)
  CODE=$?; CALLS=$(cat "$T/state/calls")
}
run_piped() {
  : > "$T/state/calls"
  OUT=$(HOME="$T/home" PATH="$HERE/bin:$T/home/.local/bin:$PATH" FAKE_STATE_DIR="$T/state" AI_SKILLS_REPO="$SOURCE" \
    bash -s -- "$@" < "$ROOT/install.sh" 2>&1)
  CODE=$?; CALLS=$(cat "$T/state/calls")
}

check() {
  local what=$1; shift
  if "$@"; then PASS=$((PASS + 1)); else
    FAIL=$((FAIL + 1)); FAILED+=("$CURRENT: $what")
    printf 'FAIL  %s: %s\n  exit %s\n  calls: %s\n%s\n' "$CURRENT" "$what" "$CODE" "$(paste -sd'|' <<<"$CALLS")" "$(sed 's/^/  | /' <<<"$OUT" | tail -12)"
  fi
}
exits() { check "exits $1" test "$CODE" = "$1"; }
says() { check "says '$1'" grep -qF -- "$1" <<<"$OUT"; }
called() { check "calls 'claude $1'" grep -qxF -- "claude $1" <<<"$CALLS"; }
not_called() { check "doesn't call 'claude $1'" bash -c '! grep -qF -- "claude $0" <<<"$1"' "$1" "$CALLS"; }
RALPH() { echo "$T/home/.local/bin/ralph"; }
ours() { check "ralph is the wrapper for $1" grep -qxF "exec \"$1/bin/ralph.sh\" \"\$@\"" "$(RALPH)"; }

fresh "fresh install from a checkout"
install
exits 0
called "plugin marketplace add $ROOT"; called "plugin install ic@intellect-collective"
ours "$ROOT"
check "wrapper has the marker" grep -q "installed by the intellect-collective install.sh" "$(RALPH)"
check "wrapper is executable" test -x "$(RALPH)"
check "config dir created" test -d "$T/home/.local/claude/@intellect-collective"
check "wrapper runs ralph.sh" bash -c '"$0" --help | grep -q "Usage: ralph"' "$(RALPH)"
says "Checking dependencies"

# Same HOME and state: a re-run.
CURRENT="re-run"
install
exits 0
called "plugin marketplace update intellect-collective"; not_called "plugin marketplace add"; not_called "plugin install"
says "already installed"

fresh "someone else's ralph"
mkdir -p "$T/home/.local/bin" && printf '#!/bin/sh\necho mine\n' > "$(RALPH)"
install
exits 0; says "isn't this installer's wrapper"
check "left alone" grep -q "echo mine" "$(RALPH)"
install --uninstall
exits 0; says "Left $(RALPH) alone"
check "still there" grep -q "echo mine" "$(RALPH)"

fresh "old unmarked wrapper"
mkdir -p "$T/home/.local/bin" && printf '#!/usr/bin/env bash\nexec "/old/checkout/bin/ralph.sh" "$@"\n' > "$(RALPH)"
install
exits 0; ours "$ROOT"
check "now has the marker" grep -q "installed by the intellect-collective install.sh" "$(RALPH)"

fresh "uninstall"
install
install --uninstall
exits 0
called "plugin uninstall ic@intellect-collective"; called "plugin marketplace remove intellect-collective"
check "wrapper removed" test ! -e "$(RALPH)"
check "config kept" test -d "$T/home/.local/claude/@intellect-collective"
install --uninstall
exits 0; not_called "plugin uninstall"; not_called "plugin marketplace remove"

fresh "piped install clones, then pulls"
piped
exits 0
says "Cloning $SOURCE to $T/home/.local/share/ai-skills"
check "cloned" test -f "$T/home/.local/share/ai-skills/bin/ralph.sh"
called "plugin marketplace add $T/home/.local/share/ai-skills"
ours "$T/home/.local/share/ai-skills"
piped
exits 0; says "Updating existing checkout"

fresh "piped install over a non-checkout"
mkdir -p "$T/home/.local/share/ai-skills"
piped
exits 1; says "isn't a git checkout"

fresh "help and bad arguments"
install --help
exits 0; says "Usage:"; says "--uninstall"
check "help makes no claude calls" test -z "$CALLS"
install --bogus
exits 1; says "unrecognized argument '--bogus'"

echo
echo "install.sh: $PASS checks passed, $FAIL failed."
[ "$FAIL" = 0 ] || { printf '  - %s\n' "${FAILED[@]}"; exit 1; }
