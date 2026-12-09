#!/usr/bin/env bash
# Install this repo's Claude Code plugin marketplace (intellect-collective),
# its `ic` plugin, and the Ralph agent loop onto the local machine.
#
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/thomas-p-wilson/ai/master/install.sh | bash
#   ./install.sh                 (from a checkout: uses that checkout)
#   ./install.sh --uninstall     (or: curl ... | bash -s -- --uninstall)
#
# Safe to re-run. It adds the repo as a local plugin marketplace and installs
# the `ic` plugin from it. The plugin is read in place from the checkout, so
# edits and `git pull`s take effect at the next session start (or after
# /reload-plugins). It also creates the config directory
# ~/.local/claude/@intellect-collective and installs a `ralph` wrapper on
# PATH. It doesn't touch anything it doesn't own: an existing `ralph` that
# isn't its wrapper is left alone.
#
# Env overrides:
#   AI_SKILLS_DIR   where the repo is cloned/updated when not already
#                   running from inside a checkout (default: ~/.local/share/ai-skills)
#   AI_SKILLS_REPO  git URL to clone (default: https://github.com/thomas-p-wilson/ai.git)

set -euo pipefail

AI_SKILLS_DIR="${AI_SKILLS_DIR:-$HOME/.local/share/ai-skills}"
AI_SKILLS_REPO="${AI_SKILLS_REPO:-https://github.com/thomas-p-wilson/ai.git}"
MARKETPLACE="intellect-collective"
PLUGIN="ic"
CONFIG_DIR="$HOME/.local/claude/@intellect-collective"
BIN_DIR="$HOME/.local/bin"
RALPH_BIN="$BIN_DIR/ralph"
WRAPPER_MARKER="# ralph wrapper installed by the intellect-collective install.sh"

log() { printf '==> %s\n' "$1"; }
warn() { printf 'warning: %s\n' "$1" >&2; }

UNINSTALL=0
for arg in "$@"; do
  case $arg in
    --uninstall) UNINSTALL=1 ;;
    -h|--help) sed -n '2,21p' "${BASH_SOURCE[0]:-/dev/null}" 2>/dev/null | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) warn "unrecognized argument '$arg' (expected --uninstall or --help)"; exit 1 ;;
  esac
done

# Our wrapper carries the marker. Older versions wrote it without one, so a
# wrapper that just execs some checkout's bin/ralph.sh counts as ours too.
ralph_is_ours() {
  [[ -f "$RALPH_BIN" && ! -L "$RALPH_BIN" ]] || return 1
  grep -qF "$WRAPPER_MARKER" "$RALPH_BIN" && return 0
  [[ "$(grep -cv '^#' "$RALPH_BIN")" -le 1 ]] && grep -qE '^exec ".*/bin/ralph\.sh" "\$@"$' "$RALPH_BIN"
}

plugin_installed() {
  claude plugin list 2>/dev/null | grep -qE "(^|[^a-z])$PLUGIN@$MARKETPLACE([^a-z-]|\$)"
}

# --- Uninstall -------------------------------------------------------------------

if [[ "$UNINSTALL" = 1 ]]; then
  if command -v claude >/dev/null 2>&1; then
    if plugin_installed; then
      log "Uninstalling plugin $PLUGIN@$MARKETPLACE"
      claude plugin uninstall "$PLUGIN@$MARKETPLACE"
    fi
    if claude plugin marketplace list 2>/dev/null | grep -qE "(^|[[:space:]])$MARKETPLACE\$"; then
      log "Removing marketplace $MARKETPLACE"
      claude plugin marketplace remove "$MARKETPLACE"
    fi
  else
    warn "claude isn't on PATH, so the plugin and marketplace couldn't be removed."
  fi
  if ralph_is_ours; then
    rm "$RALPH_BIN"
    log "Removed the ralph wrapper at $RALPH_BIN"
  elif [[ -e "$RALPH_BIN" ]]; then
    log "Left $RALPH_BIN alone: it isn't this installer's wrapper"
  fi
  log "Done. Kept your config in $CONFIG_DIR and the checkout (in $AI_SKILLS_DIR if the installer cloned it). Delete them by hand if you no longer want them."
  exit 0
fi

# --- The checkout ----------------------------------------------------------------

# Reuse the checkout this script is part of (e.g. run locally as ./install.sh
# from a clone) instead of cloning a fresh copy, when possible.
SOURCE="${BASH_SOURCE[0]:-}"
REPO_DIR=""
if [[ -n "$SOURCE" && -f "$SOURCE" ]]; then
  candidate="$(cd "$(dirname "$SOURCE")" && pwd)"
  if [[ -f "$candidate/.claude-plugin/marketplace.json" && -f "$candidate/bin/ralph.sh" ]]; then
    REPO_DIR="$candidate"
  fi
fi

if [[ -z "$REPO_DIR" ]]; then
  command -v git >/dev/null 2>&1 || { warn "git is required to fetch the repo but was not found on PATH."; exit 1; }
  if [[ -d "$AI_SKILLS_DIR/.git" ]]; then
    log "Updating existing checkout at $AI_SKILLS_DIR"
    git -C "$AI_SKILLS_DIR" pull --ff-only
  elif [[ -e "$AI_SKILLS_DIR" ]]; then
    warn "$AI_SKILLS_DIR exists and isn't a git checkout. Remove it or set AI_SKILLS_DIR to a different path and re-run."
    exit 1
  else
    log "Cloning $AI_SKILLS_REPO to $AI_SKILLS_DIR"
    mkdir -p "$(dirname "$AI_SKILLS_DIR")"
    git clone "$AI_SKILLS_REPO" "$AI_SKILLS_DIR"
  fi
  REPO_DIR="$AI_SKILLS_DIR"
fi

log "Using repo at $REPO_DIR"

# --- The plugin ------------------------------------------------------------------

# Add the repo as a plugin marketplace and install the plugin from it. A
# local-path marketplace reads the plugin in place from
# $REPO_DIR/plugins/$PLUGIN, so pulling the repo is enough to update it later.
if command -v claude >/dev/null 2>&1; then
  if claude plugin marketplace list 2>/dev/null | grep -qE "(^|[[:space:]])$MARKETPLACE\$"; then
    log "Refreshing marketplace $MARKETPLACE"
    # Re-reads marketplace.json in case its plugin list changed.
    claude plugin marketplace update "$MARKETPLACE"
  else
    log "Adding marketplace $MARKETPLACE from $REPO_DIR"
    claude plugin marketplace add "$REPO_DIR"
  fi
  if plugin_installed; then
    log "Plugin $PLUGIN@$MARKETPLACE is already installed"
  else
    log "Installing plugin $PLUGIN@$MARKETPLACE"
    claude plugin install "$PLUGIN@$MARKETPLACE"
  fi
else
  warn "claude isn't on PATH, so the plugin wasn't installed. Once Claude Code is installed, run:"
  printf '  claude plugin marketplace add %q\n  claude plugin install %s@%s\n' "$REPO_DIR" "$PLUGIN" "$MARKETPLACE" >&2
fi

# Personal config for the skills (pulse, standup, ...) lives outside the repo.
mkdir -p "$CONFIG_DIR"

# --- Ralph -----------------------------------------------------------------------

# A wrapper that execs the real ralph.sh by full path, rather than a symlink,
# so ralph.sh still finds RALPH.md next to itself.
mkdir -p "$BIN_DIR"
if [[ -e "$RALPH_BIN" || -L "$RALPH_BIN" ]] && ! ralph_is_ours; then
  warn "$RALPH_BIN already exists and isn't this installer's wrapper, so it was left alone. Start Ralph with $REPO_DIR/bin/ralph.sh instead, or remove $RALPH_BIN and re-run."
else
  cat > "$RALPH_BIN" <<WRAPPER
#!/usr/bin/env bash
$WRAPPER_MARKER
exec "$REPO_DIR/bin/ralph.sh" "\$@"
WRAPPER
  chmod +x "$RALPH_BIN"
  log "Installed the ralph wrapper at $RALPH_BIN"
  case ":$PATH:" in
    *":$BIN_DIR:"*) ;;
    *) warn "$BIN_DIR is not on your PATH. Add this to your shell profile: export PATH=\"$BIN_DIR:\$PATH\"" ;;
  esac
fi

# --- Dependencies ----------------------------------------------------------------

log "Checking dependencies"
row() { printf '  %-10s %-8s %s\n' "[$1]" "$2" "$3"; }
check() {
  if command -v "$1" >/dev/null 2>&1; then row ok "$1" ""; else row missing "$1" "$2"; fi
}
check claude "Claude Code itself - install from https://docs.claude.com/en/docs/claude-code/quickstart"
check git "needed by almost every skill and by Ralph"
check jq "required by Ralph - install via your package manager (e.g. apt install jq, brew install jq)"
if command -v timeout >/dev/null 2>&1 || command -v gtimeout >/dev/null 2>&1; then
  row ok timeout ""
else
  row missing timeout "Ralph's per-iteration time limit needs it (coreutils; on macOS: brew install coreutils, for gtimeout)"
fi
if ! command -v gh >/dev/null 2>&1; then
  row missing gh "GitHub CLI - needed by triage, factory, standup, board's PR states, and Ralph's PRs (https://cli.github.com)"
elif ! gh auth status >/dev/null 2>&1; then
  row warn gh "installed but not logged in - run: gh auth login"
elif ! gh auth status 2>&1 | grep -q "'project'"; then
  row ok gh "(no 'project' scope: triage and factory need it for GitHub Project boards - gh auth refresh -s project)"
else
  row ok gh ""
fi

log "Done. Start a new Claude Code session (or run /reload-plugins) to load the plugin; its skills are /$PLUGIN:<name>, e.g. /$PLUGIN:standup. After /ic:ralph-prep, run 'ralph' on the run's branch to start the agent loop ('ralph --help' for options)."
