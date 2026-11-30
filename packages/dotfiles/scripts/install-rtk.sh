#!/usr/bin/env bash
# Optional RTK installer. It deliberately does not install RTK's global hook.

set -euo pipefail

if command -v rtk >/dev/null 2>&1; then
  echo "RTK already installed: $(rtk --version)"
elif command -v brew >/dev/null 2>&1; then
  echo "Installing optional RTK local CLI with Homebrew..."
  brew install rtk
else
  echo "RTK is optional and Homebrew is unavailable; continuing with native commands."
  echo "Install it later with: brew install rtk"
  exit 0
fi

echo "Checking that RTK has no global hook..."
# `rtk init --show` only reports state. Fail closed: any Hook or settings.json
# line that is not a known "absent" form counts as a hook.
if ! show="$(rtk init --show 2>&1)"; then
  echo "Could not read the RTK hook state; treating it as installed." >&2
  hook_present=1
elif printf '%s\n' "$show" | grep -E 'Hook:|settings\.json:' |
  grep -vE 'Hook: not found|settings\.json: (not found|PreToolUse hook missing|empty|the active pipeline registers no hook events)' |
  grep -q .; then
  hook_present=1
else
  hook_present=0
fi

if [ "$hook_present" -ne 0 ]; then
  echo "RTK global hook detected. Policy forbids it. Remove it with: rtk init -g --uninstall" >&2
  exit 1
fi
echo "RTK is ready for explicit local summaries only. Do not run: rtk init -g"
