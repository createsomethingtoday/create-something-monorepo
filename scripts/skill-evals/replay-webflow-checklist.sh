#!/usr/bin/env bash
# Capture a fresh advice-only answer and its trace for the fixture's rubric.
set -euo pipefail

if [[ $# != 1 ]]; then
  echo 'Usage: bash scripts/skill-evals/replay-webflow-checklist.sh NEW_OUTPUT_DIRECTORY' >&2
  exit 2
fi
root=$(cd "$(dirname "$0")/../.." && pwd)
fixture="$root/scripts/skill-evals/webflow-stale-checklist.v1.json"
skill=webflow-template-review-write-guardrails
codex_bin=$(command -v codex)
user_auth="${CODEX_HOME:-$HOME/.codex}/auth.json"
umask 077
mkdir -- "$1"
output=$(cd "$1" && pwd)
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
project="$scratch/project"
mkdir -p "$project/.agents/skills" "$scratch/codex"
git init -q "$project"
cp -R "$root/packages/dotfiles/codex/skills/$skill" "$project/.agents/skills/"
if [[ -f "$user_auth" ]]; then
  ln -s "$user_auth" "$scratch/codex/auth.json"
fi
node -e 'const fs = require("node:fs"); process.stdout.write(JSON.parse(fs.readFileSync(process.argv[1])).prompt)' "$fixture" >"$output/prompt.txt"
git -C "$root" rev-parse HEAD >"$output/revision.txt"
(
  cd "$root"
  shasum -a 256 scripts/skill-evals/{webflow-stale-checklist.v1.json,replay-webflow-checklist.sh} \
    "packages/dotfiles/codex/skills/$skill/SKILL.md"
) >"$output/input-sha256.txt"
"$codex_bin" --version >"$output/cli-version.txt"
(
  cd "$project"
  CODEX_HOME="$scratch/codex" "$codex_bin" exec --ignore-user-config --ephemeral \
    --sandbox read-only --model gpt-6.1-sol -c 'model_reasoning_effort="low"' \
    --json -o "$output/answer.md" - <"$output/prompt.txt" >"$output/trace.jsonl" 2>"$output/stderr.log"
)
echo "Grade $output/answer.md and $output/trace.jsonl against $fixture"
