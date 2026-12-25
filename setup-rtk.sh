#!/bin/sh
# Install the open-source command filter. No API proxy or credential changes.
set -eu
if ! command -v rtk >/dev/null; then
  command -v brew >/dev/null || { echo "Install Homebrew or rtk-ai/rtk, then run tria --rtk"; exit 1; }
  brew install rtk-ai/tap/rtk-oss
fi
rtk --version
for agent in codex claude gemini agy; do
  command -v "$agent" >/dev/null || continue
  case "$agent" in
    codex) rtk init -g --codex || echo "RTK setup failed for codex" >&2 ;;
    claude) rtk init -g --agent claude || echo "RTK setup failed for claude" >&2 ;;
    gemini) rtk init -g --gemini || echo "RTK setup failed for gemini" >&2 ;;
    agy) rtk init -g --agent antigravity || echo "RTK setup failed for agy" >&2 ;;
  esac
done
