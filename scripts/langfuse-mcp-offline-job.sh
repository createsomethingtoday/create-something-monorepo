#!/usr/bin/env bash
# Runs only after Linux system namespace setup and irreversible privilege drop.
set -euo pipefail
out="${1:?Expected an artifact directory}"
control="${2:-none}"
mkdir -p "$out"
if [[ "$(uname -s)" == Linux ]]; then
  if ! node scripts/langfuse-linux-entry.mjs --probe > /dev/null; then
    (set -o noclobber; printf '{"status":"isolation_failed","reason":"linux_harness_refused"}\n' > "$out/linux-harness-refusal.json")
    exit 1
  fi
fi
case "$control" in none|pass|fail) ;; *) echo 'Unsupported offline control' >&2; exit 2;; esac
pnpm --filter @create-something/mcp-core build
node --test scripts/test/langfuse-mcp*.test.mjs
node --import tsx --test packages/mcp-core/test/telemetry-*.test.ts
node --import tsx --test packages/cs-mcp-hub-remote/test/*.test.ts
mkdir -p "$out"
node --input-type=module - "$out" <<'NODE'
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { livePrerequisites } from './scripts/langfuse-mcp-prereqs.mjs';
writeFileSync(join(process.argv[2], 'synthetic-prerequisites.json'), JSON.stringify({ synthetic: true, ...livePrerequisites({}, true) }) + '\n', { flag: 'wx' });
NODE
mode=offline
if [[ "$control" != none ]]; then mode="$control"; fi
bash scripts/langfuse-mcp-ci.sh "$mode" "$out"
