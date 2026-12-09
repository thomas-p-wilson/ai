#!/usr/bin/env bash
# Install this repo's Claude Code plugin marketplace (intellect-collective),
# its `ic` plugin, and the Ralph agent loop onto the local machine.
#
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/thomas-p-wilson/ai/master/install.sh | bash
#
# Safe to re-run: it adds the repo as a local plugin marketplace, installs the
# `ic` plugin from it (which then loads in place from the checkout, so edits
# and `git pull`s take effect at the next session start), creates the config
# directory ~/.local/claude/@intellect-collective, installs a `ralph` wrapper
# on PATH, and removes the skill/agent symlinks older versions of this script
# made. It doesn't touch anything it doesn't own.
#
# Env overrides:
#   AI_SKILLS_DIR   where the repo is cloned/updated when not already
#                   running from inside a checkout (default: ~/.local/share/ai-skills)
#   AI_SKILLS_REPO  git URL to clone (default: git@github.com:thomas-p-wilson/ai.git)

set -euo pipefail
shopt -s nullglob

AI_SKILLS_DIR="${AI_SKILLS_DIR:-$HOME/.local/share/ai-skills}"
AI_SKILLS_REPO="${AI_SKILLS_REPO:-git@github.com:thomas-p-wilson/ai.git}"
MARKETPLACE="intellect-collective"
PLUGIN="ic"
CONFIG_DIR="$HOME/.local/claude/@intellect-collective"
BIN_DIR="$HOME/.local/bin"

log() { printf '==> %s\n' "$1"; }
warn() { printf 'warning: %s\n' "$1" >&2; }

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

# Older versions of this script symlinked each skill into ~/.claude/skills and
# each agent into ~/.claude/agents. The plugin replaces those, so remove any
# such link that points into this repo (they would otherwise load every skill
# twice, or dangle now that .claude/ is gone). Anything else is left alone.
for dir in "$HOME/.claude/skills" "$HOME/.claude/agents"; do
  for link in "$dir"/*; do
    [[ -L "$link" ]] || continue
    case "$(readlink "$link")" in
      "$REPO_DIR/.claude/"*)
        rm "$link"
        log "Removed old link $link"
        ;;
    esac
  done
done

# Add the repo as a plugin marketplace and install the plugin from it. Both
# commands are no-ops when already done. A local-path marketplace loads the
# plugin in place from $REPO_DIR/plugins/$PLUGIN, so there's nothing to update
# on later runs: pulling the repo is enough.
if command -v claude >/dev/null 2>&1; then
  log "Adding marketplace $MARKETPLACE from $REPO_DIR"
  claude plugin marketplace add "$REPO_DIR"
  # Re-read marketplace.json in case its plugin list changed since it was added.
  claude plugin marketplace update "$MARKETPLACE"
  # The plugin used to be called `ai`; remove that install so skills don't load twice.
  if claude plugin list 2>/dev/null | grep -qE "(^|[^a-z])ai@$MARKETPLACE\$"; then
    log "Removing the old plugin ai@$MARKETPLACE (renamed to $PLUGIN)"
    claude plugin uninstall "ai@$MARKETPLACE"
  fi
  log "Installing plugin $PLUGIN@$MARKETPLACE"
  claude plugin install "$PLUGIN@$MARKETPLACE"
else
  warn "claude isn't on PATH, so the plugin wasn't installed. Once Claude Code is installed, run:"
  printf '  claude plugin marketplace add %q\n  claude plugin install %s@%s\n' "$REPO_DIR" "$PLUGIN" "$MARKETPLACE" >&2
fi

# Personal config for the skills (pulse, standup, ...) lives outside the repo.
mkdir -p "$CONFIG_DIR"

# Install a `ralph` wrapper on PATH. It execs the real ralph.sh by full path
# rather than being a symlink to it, so ralph.sh's own SCRIPT_DIR detection
# (used to find RALPH.md next to it) keeps working.
mkdir -p "$BIN_DIR"
cat > "$BIN_DIR/ralph" <<WRAPPER
#!/usr/bin/env bash
exec "$REPO_DIR/bin/ralph.sh" "\$@"
WRAPPER
chmod +x "$BIN_DIR/ralph"
log "Installed ralph wrapper at $BIN_DIR/ralph"

case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) warn "$BIN_DIR is not on your PATH. Add this to your shell profile: export PATH=\"$BIN_DIR:\$PATH\"" ;;
esac

log "Checking dependencies"
check() {
  if command -v "$1" >/dev/null 2>&1; then
    printf '  [ok]      %s\n' "$1"
  else
    printf '  [missing] %-8s %s\n' "$1" "$2"
  fi
}
check claude "Claude Code itself - install from https://docs.claude.com/en/docs/claude-code/quickstart"
check jq "required by bin/ralph.sh - install via your package manager (e.g. apt install jq, brew install jq)"
check gh "optional - lets Ralph push branches and open PRs automatically on completion"

log "Done. Start a new Claude Code session (or run /reload-plugins) to load the plugin; its skills are /$PLUGIN:<name>, e.g. /$PLUGIN:standup. After /ic:ralph-prep, run 'ralph' on the run's branch to start the agent loop ('ralph --help' for options)."
