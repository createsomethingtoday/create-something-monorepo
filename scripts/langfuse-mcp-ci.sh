#!/usr/bin/env bash
# Run from the repository root. Keep diagnostics and structured evidence separate.
set -uo pipefail
mode="${1:-offline}"
out="${2:-langfuse-mcp-artifacts}"
mkdir -p "$out" || exit $?
if [[ -e "$out/evidence.json" || -e "$out/status.json" ]]; then
  echo "Refusing to overwrite retained MCP evidence at $out" >&2
  exit 2
fi
case "$mode" in
  offline) target=evals/langfuse/mcp; flags=(--offline);;
  pass|fail) target="scripts/test/fixtures/langfuse-mcp/$mode.eval.ts"; flags=(--offline);;
  live) target=evals/langfuse/mcp; flags=(--live);;
  *) echo 'Expected offline, pass, fail or live' >&2; exit 2;;
esac
pnpm exec tsx scripts/langfuse-eval-runner.ts "$target" ${flags[@]+"${flags[@]}"} --evidence "$out/evidence.json" 2>&1 | tee "$out/runner.log"
statuses=("${PIPESTATUS[@]}")
runner_status="${statuses[0]}"
tee_status="${statuses[1]}"
validate_flags=()
if [[ "$mode" == live ]]; then validate_flags=(--live); fi
node scripts/langfuse-mcp-evidence.mjs "$out/evidence.json" --target "$target" ${validate_flags[@]+"${validate_flags[@]}"} > "$out/validation.log" 2>&1
validation_status=$?
printf '{"runnerExit":%s,"teeExit":%s,"validationExit":%s}\n' "$runner_status" "$tee_status" "$validation_status" > "$out/status.json"
cat "$out/status.json" "$out/validation.log"
if (( runner_status != 0 )); then exit "$runner_status"; fi
if (( tee_status != 0 )); then exit "$tee_status"; fi
exit "$validation_status"
