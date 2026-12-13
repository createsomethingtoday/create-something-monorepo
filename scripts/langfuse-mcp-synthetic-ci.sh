#!/usr/bin/env bash
# Invoked inside an OS network namespace in hosted synthetic CI.
set -euo pipefail
out="${1:?Expected a new synthetic evidence directory}"
mkdir -p "$out"
if [[ "$(uname -s)" == Linux ]]; then
  if ! node scripts/langfuse-linux-entry.mjs --probe > /dev/null; then
    (set -o noclobber; printf '{"status":"isolation_failed","reason":"linux_harness_refused"}\n' > "$out/linux-harness-refusal.json")
    exit 1
  fi
fi
node --test scripts/test/langfuse-cre2755.test.mjs scripts/test/langfuse-mcp*.test.mjs 2>&1 | tee "$out/controls.log"
bash scripts/langfuse-mcp-ci.sh offline "$out/offline"
bash scripts/langfuse-mcp-ci.sh pass "$out/pass"
set +e
bash scripts/langfuse-mcp-ci.sh fail "$out/fail"
control_status=$?
set -e
if [[ "$control_status" != 1 ]]; then
  echo 'Expected failing synthetic control to exit 1' >&2
  exit 1
fi
node scripts/langfuse-mcp-synthetic-safety.mjs "$out" --complete
