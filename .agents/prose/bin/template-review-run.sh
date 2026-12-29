#!/bin/bash
# Host glue only: Blood owns request validation and per-call policy.
set -euo pipefail
REPO="$(cd "$(dirname "$0")/../../.." && pwd -P)"
POLICY="${TEMPLATE_REVIEW_POLICY_BIN:-$REPO/packages/openprose-blood/staging-policy}"

# Internal hook entry. Exit 2 blocks the call, including malformed input/failures.
if [ "${1:-}" = --policy-hook ]; then
  [ $# -eq 3 ] || exit 2
  RUN="$2"; POLICY="$3"
  REQUEST="$(cat "$RUN/request.json")" || exit 2
  DECISION="$("$POLICY" policy "$REQUEST" "$REPO" "$RUN")" || exit 2
  case "$DECISION" in
    refresh:*)
      mkdir "$RUN/context-pending/${DECISION#*:}" 2>/dev/null || exit 2
      rm -rf "$RUN/capabilities/${DECISION#*:}"
      DECISION=allow ;;
    neutral:*)
      rmdir "$RUN/context-pending/${DECISION#*:}" 2>/dev/null || true
      exit 0 ;;
    grant-save:*|grant-claim:*)
      KIND="${DECISION%%:*}"; ID="${DECISION#*:}"
      [ -d "$RUN/context-pending/$ID" ] || exit 2
      mkdir -p "$RUN/capabilities/$ID/${KIND#grant-}"
      rmdir "$RUN/context-pending/$ID" 2>/dev/null || exit 2
      exit 0 ;;
    save:*|claim:*)
      KIND="${DECISION%%:*}"; REST="${DECISION#*:}"; ID="${REST%%:*}"; LIMIT="${REST#*:}"
      case "$LIMIT" in [1-9]|1[0-2]) ;; *) exit 2 ;; esac
      # Serialize use with context refresh. A failed write, including one with
      # an unknown outcome, still consumes its slot and cannot be repeated.
      mkdir "$RUN/context-pending/$ID" 2>/dev/null || exit 2
      trap 'rmdir "$RUN/context-pending/$ID" 2>/dev/null || true' EXIT
      [ -d "$RUN/capabilities/$ID/$KIND" ] || exit 2
      mkdir -p "$RUN/attempts/$ID"
      mkdir "$RUN/attempts/$ID/$KIND" 2>/dev/null || exit 2
      PERMITTED=0
      for ((i=1; i<=LIMIT; i++)); do
        if mkdir "$RUN/permits/$KIND-$i" 2>/dev/null; then PERMITTED=1; break; fi
      done
      [ "$PERMITTED" = 1 ] || exit 2
      DECISION=allow ;;
  esac
  [ "$DECISION" = allow ] || exit 2
  printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"allow","permissionDecisionReason":"Blood staging policy"}}'
  exit 0
fi

# Keep the existing unattended authentication path; synthetic CLI overrides never
# access Keychain. This lookup runs only when actually invoking the real host.
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"
CLAUDE="${CLAUDE_BIN:-claude}"
DRY=0; PICKUP=0
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY=1; shift ;;
    --pickup) [ $# -ge 2 ] || exit 2; PICKUP="$2"; shift 2 ;;
    --*) printf 'Unknown option: %s\n' "$1" >&2; exit 2 ;;
    *) break ;;
  esac
done
[ -x "$POLICY" ] || { printf 'Build the Blood staging policy helper first.\n' >&2; exit 2; }
STARTED="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
MODE=scheduled
[ ! -t 0 ] || MODE=manual
[ $# -eq 0 ] || MODE=targeted
REQUEST="$("$POLICY" request "$DRY" "$PICKUP" "$STARTED" "$MODE" "$@")" || exit 2
# Shell quoting for the hook is deliberately bounded; reject unusual install paths.
case "$REPO$POLICY" in *"'"*|*$'\n'*) exit 2 ;; esac
VERSION="$("$CLAUDE" --version)"
"$POLICY" host "${VERSION%% *}" || { echo "Claude Code 2.x with blocking hook support (>=2.1.295) required." >&2; exit 2; }
HELP="$("$CLAUDE" --help)"
for FLAG in --restricted --permission-prompts --tools --settings; do
  case "$HELP" in *"$FLAG"*) ;; *) printf 'Claude lacks %s\n' "$FLAG" >&2; exit 2 ;; esac
done
if [ -z "${CLAUDE_BIN:-}" ] && [ -z "${CLAUDE_CODE_OAUTH_TOKEN:-}" ]; then
  KEYCHAIN_TOKEN="$(security find-generic-password -s claude-code-oauth-token -a "${USER:-$(id -un)}" -w 2>/dev/null || true)"
  [ -z "$KEYCHAIN_TOKEN" ] || export CLAUDE_CODE_OAUTH_TOKEN="$KEYCHAIN_TOKEN"
  unset KEYCHAIN_TOKEN
fi
cd "$REPO"
umask 077
mkdir -p .agents/prose/state/template-review
RUN="$(mktemp -d "$REPO/.agents/prose/state/template-review/run-XXXXXXXX")"
mkdir "$RUN/permits" "$RUN/output" "$RUN/capabilities" "$RUN/context-pending" "$RUN/attempts"
HOOK="'$REPO/.agents/prose/bin/template-review-run.sh' --policy-hook '$RUN' '$POLICY' || exit 2"
"$POLICY" settings "$HOOK" > "$RUN/settings.json"
printf '%s\n' "$REQUEST" > "$RUN/request.json"
CONTRACTS="$REPO/.agents/prose/src/template-review"
PROMPT="Resolve OpenProse skill references under $REPO/.claude/skills/open-prose. Read and execute these contracts in order using the supplied run_request=$REQUEST
$CONTRACTS/review-queue-loaded.prose.md
$CONTRACTS/review-evidence-collected.prose.md
$CONTRACTS/review-verdict-staged.prose.md
Only if pickup_new is positive, the queue loader may call $CONTRACTS/claim-new-submissions.prose.md.
Use only built-in general-purpose Agent sessions for loader, collector/rechecker, and judge with the contracts' models; child sessions inherit this restricted boundary. Only the listed Template Review MCP reads and internal save_agent_feedback are available; assign_self additionally consumes a permit only on explicit pickup. Dry-run has no external writes. Never apply reviewer decisions. Read workflow and health upfront; read get_review_context immediately before EACH save or claim. Never retry an uncertain write.
Read prior verdicts only from $REPO/.agents/prose/state/template-review/verdicts.json if present. All local artifacts, digest, raw evidence and candidate verdict ledger must be written under $RUN/output/ using absolute paths. Do not alter shared state. Print digest path and counts. No shell, ctx, notifications or Designer browser are available; missing checks are unchecked and must produce needs_human. Fixture ids are rejected, and saves cannot be simulated as true."
SKILL="$(cat "$REPO/.claude/skills/open-prose/SKILL.md")" || exit 2
[ -n "$SKILL" ] || exit 2
STATUS=0
"$CLAUDE" -p "$PROMPT" --model opus \
  --restricted --append-system-prompt "$SKILL" --setting-sources '' --settings "$RUN/settings.json" \
  --tools Read,Write,Agent,ToolSearch --permission-mode dontAsk --permission-prompts none \
  --disallowedTools Bash PowerShell Skill WebFetch WebSearch Edit NotebookEdit \
  </dev/null >"$RUN/session.log" 2>&1 || STATUS=$?
printf 'Staging artifact: %s (exit %s)\n' "$RUN" "$STATUS"
exit "$STATUS"
