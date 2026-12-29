# Template review: OpenProse program

Started October 18, 2026. Owner: Micah Johnson. Pin: `docs/openprose/VENDOR.md`.
First live run October 19, 2026 (`runs/20261019-123111-trb87d`: 7 re-reviews
and 10 picked-up New submissions).

Runs Marketplace template reviews on a schedule, up to one decision step. Each
run reads the reviewer's own queue, collects evidence, and stages verdicts. It
then writes a numbered digest. The reviewer answers the digest in one line, and
`apply-reviewer-decisions` carries that answer out.

## Why there is one human step

Approving publishes a template to the Marketplace. Request Changes emails the
creator. Webflow policy requires human review before either one reaches a
partner. The Template Review MCP enforces the same rule. Removing the step
needs an exception from Enterprise AI Ops.

## Source of truth

The playbook is the `template_review_workflow` prompt served by the
Template Review MCP (`packages/webflow-template-review-mcp/src/prompts.ts`,
`REVIEW_WORKFLOW`). This package is its executable projection. If the two
disagree, the prompt wins and this package is corrected. The Featured Batch
runbook (`packages/webflow-template-review-mcp/docs/FEATURED_BATCH_RUNBOOK.md`)
is monthly curation and is not projected here.

## Playbook mapping

| Playbook phase | File | Kind | Tier | Model |
| --- | --- | --- | --- | --- |
| Ignition (schedule, manual kick, targeted kick, pickup kick) | `template-review-tick.prose.md` | gateway | Ignition | n/a |
| 2 Find Work (claim New submissions) | `claim-new-submissions.prose.md` | function | Automation, one write | haiku |
| 1 Setup and 2 Find Work (my queue), 3 Inspect | `review-queue-loaded.prose.md` | responsibility | Database | haiku |
| 4 Automated Analysis | `review-evidence-collected.prose.md` | responsibility | Automation | sonnet first reviews, haiku rechecks, one session per version |
| 4 Manual Designer checks | `designer-pass.prose.md` | function | Automation | ego-browser |
| 4 Interpreting Results (false positives) | `screen-false-positives.prose.md` | function | Judgment | n/a |
| 5 Decide (staged, Agent Review Feedback) | `review-verdict-staged.prose.md` | responsibility | Judgment | opus (Claude Code) / Sol 6.1 (Codex) |
| 5 Decide (official) and 6 Publish | `apply-reviewer-decisions.prose.md` | function | Automation, gated | interactive session only |

Wiring: the gateway maintains `run_request`. The queue step maintains `queue`
and calls `claim-new-submissions` when `run_request.pickup_new > 0`.
Evidence requires `queue` and maintains `evidence`. Verdicts require both.

## Model routing

ProseScript `agent` blocks carry a host-defined `model:` name; the host maps
it. The run embodies the VM in the top-level session, so that session is
also the judge's model.

| Role | Claude Code | Codex | Why |
| --- | --- | --- | --- |
| VM + judge (`review-verdict-staged`) | opus (Opus 5.5+) | Sol 6.1 | verdicts are reasoning; never a smaller model |
| collector (first reviews) | sonnet | mid tier | reads screenshots, many tool calls |
| rechecker (re-reviews), loader, claim | haiku | small tier | bounded extraction |
| Designer pass | sonnet | mid tier | drives ego-browser, reads panels |

`bin/template-review-run.sh` starts the headless session with `--model opus`.

## Token use

- Raw validator output, screenshots, stylesheets, and ticket threads stay in
  per-version Haiku sessions and the run directory. Only compact findings
  reach the judge.
- Re-reviews recheck only the items cited in the last round.
- A version is skipped when nothing changed since its last staged verdict,
  or when the creator has not republished since Changes Requested.
- The Designer pass runs only on first reviews and on Designer-only recheck
  items.

## Write boundary

The protected host permits only the exact managed Template Review MCP reads
listed in `packages/openprose-blood/staging/main.blood`, internal
`template_review_save_agent_feedback`, and, only on explicit `--pickup N`,
`template_review_assign_self`. Blood validates the request (cap 12, valid real
record ids), rejects fixture writes, and decides every tool call. The host denies
unknown tools and creator-facing operations such as `release_feedback`.
Targeted saves are restricted to the requested versions. A targeted run
cannot also pick up new submissions.
`--dry-run` removes every external write, even when combined with `--pickup`.

Before a save or claim, read `template_review_get_review_context` for that
version. The host's `PostToolUse` hook accepts a successful, matching MCP
response. Internal saves require `canReview` and `isAssignedToCurrentReviewer`.
Claims need `canAssign` and explicit pickup. A new context read revokes the
previous result for that version. An absent or malformed result holds the
version for this run. Reconcile uncertain writes before starting another run.

The shell starts Claude with restricted built-ins, no shell, no approval
handler and no user, project or local settings. The `PreToolUse` policy hook
uses `onFailure: block`. Each run keeps separate permission records outside
the agent's output directory. Atomic directory creation limits each version
to one attempt per write type, with at most 12 internal saves and N claims
across all child sessions. A failed attempt consumes its slot. The host
checks permission and count. The claim contract still owns oldest-first
selection, and the MCP must enforce current ownership at the time of a write.

The host explicitly supplies the pinned OpenProse skill text and permits its
canonical local resources to be read. Configured/managed MCP reads remain
available; unrestricted MCP namespaces, Skill, Bash, browser, notification,
and unrelated execution tools are denied. Designer and ctx checks unavailable
in this host must remain unchecked and yield `needs_human`, never approve.
Local writes go only beneath a fresh run's `output/`; the digest and candidate
ledger remain there. Shared ledger reconciliation is not performed by this
runner, so unchanged versions may be revisited on a later run.

These controls require Claude Code 2.x from 2.1.295 onward (checked against local 2.1.353
help and the [official CLI](https://code.claude.com/docs/en/cli-reference),
[permissions](https://code.claude.com/docs/en/permissions), and
[hook reference](https://code.claude.com/docs/en/hooks)). `--tools` restricts
built-ins only; `--allowedTools` is preapproval, not an availability boundary.
Restricted mode still permits managed policy and managed customizations. A
managed policy can suppress nonmanaged hooks or load code outside tool calls;
this runner is not an OS sandbox against host administrators. Effective hook
loading and managed-host compatibility must be verified before activation.
No real headless model run or external write was used to qualify this change.

## Running it

```bash
# one version, no external writes
.agents/prose/bin/template-review-run.sh --dry-run recXXXXXXXXXXXXXX

# the full queue, as the schedule runs it
.agents/prose/bin/template-review-run.sh

# the queue plus at most 10 explicit assignment attempts
.agents/prose/bin/template-review-run.sh --pickup 10
```

Build both reviewed binaries with `pnpm openprose:build` in this checkout
before use. The runner expects `packages/openprose-blood/staging-policy`.
The real host preserves the optional Keychain token lookup. Synthetic CLI
overrides skip that lookup.

Offline runner checks (fresh fixture checkout, synthetic Claude only):
`TEMPLATE_REVIEW_POLICY_BIN=/absolute/path/to/template-review-policy node --test .agents/prose/bin/test/template-review-run.test.mjs`.
No fixture attaches live services. These checks establish host argument and
policy behavior, not model compliance, rendered review quality or activation.

Contract tests: `prose test .agents/prose/src/template-review/tests/` in a Claude
Code session with the open-prose skill. Fixture ids start with `recTEST`
and are never written to Airtable.

Logs and digests go to `.agents/prose/state/template-review/`, which git
ignores because the digests name creators and templates.

The existing launchd template (weekdays 08:30 and 13:30 Central) names the
original operator's absolute checkout and log paths. Verify the owning host,
paths, policy helper and controls before a separately approved installation.

```bash
cp .agents/prose/bin/com.createsomething.template-review.plist ~/Library/LaunchAgents/
launchctl bootstrap gui/$UID ~/Library/LaunchAgents/com.createsomething.template-review.plist
# pause
launchctl bootout gui/$UID/com.createsomething.template-review
```

## Signing off

In a Claude Code session, answer the digest:

```text
apply-reviewer-decisions .agents/prose/state/template-review/run-<id>/output/digest.md
approve 1 3 5; cr 2 4; hold 6; edit 2: <replacement line>
```

Versions you do not name stay held. Hold a version if the
status or publication stamp changed or cannot be verified. A general approval
does not authorize Admin creation, a public listing, releasing comments or
overriding a refusal. Follow the current MCP workflow and reconcile ambiguous
results before any retry.

## Known limits

- Laptop-dependent: no run happens when the Mac is asleep or offline.
- The Designer pass needs ego lite running and signed in.
- Semantic postconditions are self-attested at this OpenProse pin. The
  runner's tool block is the hard boundary; the digest sign-off is the review.
