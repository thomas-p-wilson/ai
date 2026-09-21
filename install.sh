#!/usr/bin/env bash
# Install this repo's Claude Code skills and the Ralph agent loop onto the
# local machine.
#
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/thomas-p-wilson/ai/master/install.sh | bash
#
# Safe to re-run: it links skills into ~/.claude/skills and installs a
# `ralph` wrapper on PATH, without touching anything it doesn't own.
#
# Env overrides:
#   AI_SKILLS_DIR   where the repo is cloned/updated when not already
#                   running from inside a checkout (default: ~/.local/share/ai-skills)
#   AI_SKILLS_REPO  git URL to clone (default: git@github.com:thomas-p-wilson/ai.git)

set -euo pipefail
shopt -s nullglob

AI_SKILLS_DIR="${AI_SKILLS_DIR:-$HOME/.local/share/ai-skills}"
AI_SKILLS_REPO="${AI_SKILLS_REPO:-git@github.com:thomas-p-wilson/ai.git}"
CLAUDE_SKILLS_DIR="$HOME/.claude/skills"
BIN_DIR="$HOME/.local/bin"

log() { printf '==> %s\n' "$1"; }
warn() { printf 'warning: %s\n' "$1" >&2; }

# Reuse the checkout this script is part of (e.g. run locally as ./install.sh
# from a clone) instead of cloning a fresh copy, when possible.
SOURCE="${BASH_SOURCE[0]:-}"
REPO_DIR=""
if [[ -n "$SOURCE" && -f "$SOURCE" ]]; then
  candidate="$(cd "$(dirname "$SOURCE")" && pwd)"
  if [[ -d "$candidate/.claude/skills" && -f "$candidate/bin/ralph.sh" ]]; then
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

# Link every skill into Claude Code's personal skills directory. Only
# symlinks we already manage are replaced; anything else already at that
# path (a user's own skill of the same name) is left alone.
mkdir -p "$CLAUDE_SKILLS_DIR"
linked=0
skipped=0
for skill_dir in "$REPO_DIR"/.claude/skills/*/; do
  name="$(basename "$skill_dir")"
  target="$CLAUDE_SKILLS_DIR/$name"
  src="$(cd "$skill_dir" && pwd)"

  if [[ -L "$target" ]]; then
    ln -sfn "$src" "$target"
    linked=$((linked + 1))
  elif [[ -e "$target" ]]; then
    warn "skipping skill '$name': $target already exists and isn't a symlink managed by this installer."
    skipped=$((skipped + 1))
  else
    ln -s "$src" "$target"
    linked=$((linked + 1))
  fi
done
log "Linked $linked skill(s) into $CLAUDE_SKILLS_DIR (skipped $skipped)"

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

log "Done. Run 'ralph --tool claude 10' from a project directory to start the agent loop."
