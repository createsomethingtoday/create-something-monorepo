# Webflow Template Review MCP

> **Frozen copy.** Since commit `de71dea04`, the source of this package is in a private repository of its owner. Do not change this copy and do not deploy from it. It stays in this repository because `packages/webflow-template-validation` builds from six of its source files: `capture-network-policy.ts`, `published-site-screenshots.ts`, `screenshot-gallery.ts`, `screenshot-view.ts`, `thumbnail-options-capture.ts` and `thumbnail-options.ts` in `src/`. The check "Review MCP frozen copy" fails on a pull request that changes a frozen path.

Remote MCP server for Webflow Template Review workflows, scoped to Airtable `Assets` + `Asset Versions`.

## Scope

- Base: `appMoIgXMTTTNIc3p`
- Tables:
  - `👛Assets` (`tblRwzpWoLgE9MrUm`)
  - `🖌️Asset Versions` (`tblHxZ2hgSFLZxsZu`)
  - `🚀Asset Releases` (`tblhLAXcJiXrkZxUL`)
- Data policy:
  - templates-only filtering (`🆎Type = Template🏗️` in v1)
  - read/write for confirmed template asset fields
  - reviewer assignment and bounded version-review writes use confirmed field mappings for `📝Review Status`, `📝Review Feedback`, and release linkage

## Current Status

Phase 1 is intentionally conservative:

- confirmed asset reads and updates are supported
- queue and version inspection are supported
- field-map and hotspot resources are supported
- reviewer assignment helpers are active
- reviewer-safe workflow helpers (`request changes`, `set review status`, `save draft feedback`, `approve`, `reject`, `update version review`) are implemented against confirmed reviewer/status field mappings
- supplemental agent-feedback writes are supported for `📝Agent Review Feedback`
- some broader write surfaces still depend on remaining field verification and policy rollout

## Auth

The worker supports two production auth modes plus the legacy hub bridge:

### OAuth 2.1 + DCR via CREATE SOMETHING Identity (Claude Enterprise connector)

For claude.ai / Claude Enterprise custom connectors. CREATE SOMETHING Identity
is the authorization server; this worker remains a pure OAuth resource server:

- Connector URL: `https://webflow-template-review-mcp.createsomething.workers.dev/mcp`.
  Do not attach a `createsomething.agency` custom domain to this worker and do
  not point the connector at `wf-template-review.mcp.createsomething.agency`:
  that domain is the hub remote, and a same-zone custom domain here breaks the
  hub's downstream fetch with Cloudflare error 1042.
- Discovery: the worker serves RFC 9728 metadata at
  `/.well-known/oauth-protected-resource`, pointing clients at
  `https://id.createsomething.space`. Claude registers itself through Dynamic
  Client Registration and sends users through the owned Identity authorize
  flow.
- Token validation: the worker sends Claude's bearer to the Identity Worker
  `/oauth/userinfo` endpoint, requires a verified email, then applies the
  explicit access policy in `src/oauth-access.ts`.
- Access policy:
  - email must be a `@webflow.com` account (`OAUTH_ALLOWED_EMAIL_DOMAIN`)
  - when `OAUTH_ALLOWED_EMAILS` is set, only those emails may connect at all
  - only identities that resolve through a canonical `REVIEWER_DIRECTORY_JSON`
    email or `authEmailAliases` entry get `template-review:write`; admitted but
    unmapped identities remain `template-review:read`
- Write tools are **not registered** on read-only sessions, so non-reviewers
  never see them.

Claude Enterprise rollout: an org Owner adds a custom connector pointing at
`https://webflow-template-review-mcp.createsomething.workers.dev/mcp`. Claude discovers
CREATE SOMETHING Identity via protected-resource metadata, registers via DCR,
and each reviewer signs in once through the owned Identity flow.

### Cloudflare Access Managed OAuth (direct Review teammate connector)

The dedicated connector surface is
`https://webflow-template-review-mcp-access.createsomething.workers.dev/mcp`.
Cloudflare Managed OAuth cannot protect a domain containing a path, so a
fail-closed proxy Worker owns that entire hostname and forwards only `/mcp` to
this Worker's internal `/access/mcp` surface. The existing Worker hostname and
its Identity connector or trusted hub bridge remain untouched.

- Cloudflare Access owns OAuth discovery, dynamic client registration, SSO,
  opaque client tokens, and refresh for the dedicated proxy hostname.
- The proxy requires the Access assertion, forwards only MCP transport headers
  plus that assertion, strips the opaque bearer and unsigned forwarded email,
  and exposes no origin route other than `/mcp`.
- After Access admits the request, the Worker validates the signed
  `Cf-Access-Jwt-Assertion` with the account's rotating JWKS, exact team-domain
  issuer, exact application audience, RS256, expiry, application-token type,
  subject, and identity-provider-verified email.
- The verified email then crosses the same `OAUTH_ALLOWED_EMAILS` and reviewer
  directory policy as Identity OAuth. A mapped reviewer receives read/write
  scope; an explicitly admitted but unmapped identity remains read-only.
- The Worker never treats the opaque `Authorization` bearer or an unsigned
  forwarded email header as reviewer identity.

The Webflow-owned app assertion has been read back from the authenticated
`wf.app` connector and is pinned to its exact issuer and audience:

- `CF_ACCESS_TEAM_DOMAIN` — `https://webflow.cloudflareaccess.com`.
- `CF_ACCESS_AUD` — `3b4a38c7c99ec7127bcbb99d9c8aae7b0011a51370bff31b7085385e1a2807ba`.

Promotion order: create/read back the dedicated-hostname Access application and
AUD, deploy the tested Template Review Worker plus its fail-closed proxy, then
verify native Claude Cowork plus canonical D1 attribution. Rollback disables
the Access application and proxy while continuing to use the unchanged
existing `/mcp` Identity connector or recorded prior Worker version.

### Legacy shared bearer (hub bridges)

- Header: `Authorization: Bearer <MCP_API_KEY>`
- Reviewer identity via trusted `x-mcp-account-id` / `x-hub-account-id` header
  (per-reviewer hub bridges only).
- Legacy sessions keep the full tool surface. If `MCP_API_KEY` is unset, the
  legacy path is disabled and only OAuth traffic is served.

## Secrets / Vars

Required:

- `AIRTABLE_API_KEY` (Airtable PAT)

OAuth mode:

- `CS_IDENTITY_ISSUER` (owned authorization-server origin; production uses
  `https://id.createsomething.space`)
- `OAUTH_ALLOWED_EMAIL_DOMAIN` (defaults to `webflow.com`)
- `OAUTH_ALLOWED_EMAILS` (comma-separated sign-in allowlist; allowlisted users
  may connect, while only identities resolved through the reviewer directory
  receive write scope)

Cloudflare Access Managed OAuth mode:

- `CF_ACCESS_TEAM_DOMAIN` (exact Access team-domain issuer; no default)
- `CF_ACCESS_AUD` (exact dedicated-hostname Access application audience; no default)

Legacy mode:

- `MCP_API_KEY` (shared worker boundary bearer token for hub bridges)

Optional:

- `AIRTABLE_BASE_ID` (defaults to `appMoIgXMTTTNIc3p`)
- `REVIEWER_DIRECTORY_JSON` (JSON map from hub `account_id` to reviewer identity;
  entries need a canonical `email` for OAuth write-scope matching and may carry
  normalized `authEmailAliases` that resolve alternate login emails to the same
  account and Airtable collaborator; used by `template_review_assign_self` and
  reviewer resources)
- `REVIEWER_AUTH_EMAIL_ALIASES_JSON` (non-secret JSON map from canonical reviewer
  `account_id` to approved login-email aliases; merged over the directory without
  replacing or duplicating canonical reviewer profiles)
- `WEBFLOW_TEMPLATE_VALIDATION_WORKER_URL` (defaults to `https://validation-worker.createsomething.workers.dev/validate`)
- `GSAP_VALIDATION_WORKER_URL` (defaults to `https://gsap-validation-worker.createsomething.workers.dev/validateGsap`)
- `TEMPLATE_REVIEW_VALIDATION_TIMEOUT_MS` (defaults to `45000`)
- `E2B_API_KEY` (coordinator-only Worker secret that enables bounded published-site evidence execution; never sent into the sandbox)
- `E2B_BROWSER_TEMPLATE` (defaults to `webflow-template-review-browser-v1`)

Zendesk leg (optional; the four ticket tools fail closed with
`ZENDESK_NOT_CONFIGURED` until the secret is provisioned):

- `ZENDESK_API_TOKEN` (Worker secret via `wrangler secret put`; value lives in
  Infisical at `/webflow/zendesk` key `wfm` — the same token the App Review MCP
  and the Zendesk MCP use)
- `ZENDESK_API_EMAIL` (defaults in `wrangler.toml` to `support-admin@webflow.com`,
  the support-admin integration user; writes are attributed to it)
- `ZENDESK_SUBDOMAIN` (defaults to `webflow2579`)
- `MARKETPLACE_ZENDESK_GROUP_ID` (defaults to `1500002744702`, the Marketplace
  Review Team group; ticket search defaults to it and status writes refuse
  tickets outside it)

## Published Site Sandbox Bundle

Claude Chat and Cowork can call `template_review_run_published_site_sandbox`
directly. The MCP Worker creates a short-lived E2B sandbox, runs only the
repo-owned published-site collector, returns bounded evidence and screenshots,
and kills the sandbox. Callers cannot provide code, shell commands, packages,
secrets, or output destinations. The tool blocks credential-bearing and
private-network targets, performs no Airtable writes, and never chooses a review
decision.

Build the pinned browser-ready E2B template with an Infisical-backed API key:

```bash
infisical run --env=prod --path=/ --include-imports=true -- \
  pnpm --filter @create-something/webflow-template-review-mcp e2b:template:build
```

Generate a Dify/E2B-ready evidence runner for published-site rendering checks:

```bash
cd packages/webflow-template-review-mcp
pnpm published-site:sandbox:prepare -- --url https://example-template.webflow.io --out /tmp/template-review-sandbox
pnpm published-site:sandbox:normalize -- --input /tmp/webflow-template-review-sandbox/published-site-sandbox-output.json --out /tmp/template-review-sandbox-normalized
```

When coordinator-side commands need credentials, run them through Infisical:

```bash
infisical run --env=prod --path=/ --include-imports=true -- pnpm published-site:sandbox:prepare -- --url https://example-template.webflow.io
```

Run the prepared bundle directly through E2B when the coordinator has `E2B_API_KEY` or `DIFY_E2B_API_KEY`:

```bash
infisical run --env=prod --path=/ --include-imports=true -- \
  pnpm published-site:sandbox:e2b-preflight

infisical run --env=prod --path=/ --include-imports=true -- \
  pnpm published-site:sandbox:e2b-run -- \
  --bundle-dir /tmp/template-review-sandbox \
  --out /tmp/template-review-sandbox-e2b \
  --normalize
```

The preflight emits only secret presence/missing status, never secret values. The direct E2B adapter creates the sandbox from the coordinator process, executes the generated runner, downloads JSON/html/network/screenshot artifacts, optionally normalizes the output, and kills the sandbox unless `--keep-sandbox` is set. Use `--bootstrap-browser` only when the E2B image allows installing Playwright dependencies as root, or use `--template <name-or-id>` for a browser-ready E2B template.

Run a private real-subset calibration against Airtable human outcomes:

```bash
infisical run --env=prod --path=/ --include-imports=true -- \
  pnpm published-site:sandbox:e2b-calibration -- \
  --limit 2 \
  --bootstrap-browser \
  --max-pages 1 \
  --viewports desktop:1024x768 \
  --out /tmp/webflow-template-review-direct-e2b-calibration-smoke
```

The calibration command writes `manifest.blind.jsonl`, `outcomes.private.jsonl`, `sandbox-results.jsonl`, `status-alignment.jsonl`, and `summary.json`. The joined alignment files are private diagnostics only; they compare sandbox evidence to human review status without writing Airtable, D1, R2, Dify, approvals, rejections, ratings, or feedback.

## Unit economics receipts

Completed direct-E2B runs write `published-site-sandbox-unit-economics-receipt.json` after the coordinator kills the sandbox. The receipt uses the E2B-observed CPU count, memory, start time, and coordinator-observed completion time. It records model tokens as `not_applicable`. Runs using `--keep-sandbox` do not produce a completed receipt because the billable duration is still open.

Successful OpenAI rubric-reviewer runs write `rubric-reviewer-unit-economics-receipt.json`. The receipt preserves input tokens, cached input tokens, output tokens, and reasoning tokens from Responses API metadata. Reasoning tokens are included in output tokens and are not priced twice. Storage, external-tool, and failed-retry costs remain explicitly `unmeasured` unless an owning system supplies observed amounts.

Combine one completed collector receipt and one completed reviewer receipt with an explicit dated rate card and annual scenario:

```bash
pnpm unit-economics:report -- \
  --collector /tmp/template-review-sandbox-e2b/published-site-sandbox-unit-economics-receipt.json \
  --reviewer /tmp/template-review-rubric/rubric-reviewer-unit-economics-receipt.json \
  --rate-card /secure/path/template-review-rate-card.json \
  --scenario /secure/path/template-review-annual-scenario.json \
  --out /tmp/template-review-unit-economics
```

Provider prices are never embedded in the runner; the report requires dated rate-card input with source URLs. Annual output separates operating cost, capacity hours, and optional scenario-only capacity value. `cash_savings.status` remains `unmeasured` until actual human handle time, fully loaded cost, utilization, an approved displaced-cost counterfactual, finance actuals, and finance sign-off exist. Budgeted team spend, SLA/turnaround, ARR/GMV, implementation-agent tokens, and one-time research-agent cost are not per-review savings.

Draft reviewer-approved creator guidance from sandbox evidence:

```bash
pnpm guidance:draft -- \
  --title "Example Template" \
  --url https://example-template.webflow.io/ \
  --sandbox-normalized /tmp/template-review-sandbox-e2b/normalized \
  --html /tmp/template-review-sandbox-e2b/html-snapshot.html \
  --visual-proxies /tmp/template-review-visual-proxies/visual-proxy-features.json \
  --network-log /tmp/template-review-sandbox-e2b/network-log.json \
  --guidance-rule-catalog specs/webflow-marketplace/delivery/template-review-hub/guidance-rule-catalog.phase1.json \
  --fetch-asset-sizes \
  --out /tmp/template-review-guidance
```

The guidance draft command writes `creator-guidance-draft.json`, `creator-guidance-draft.md`, and `creator-guidance-summary.json`. It is intended for appeal support and creator coaching only. It does not emit final approvals, final rejections, quality bands, Airtable writes, D1 writes, or reviewer feedback writes. The JSON includes `signal_sources`, which separates programmatic detectors, catalog-configured detectors, artifact-backed inputs, and human-review-required signals. Any visual-quality language must stay human-approved and should be phrased as improvement direction unless a versioned policy snapshot supports stronger wording.

Aggregate quality-band readiness from shadow score summaries:

```bash
pnpm quality:readiness:score -- \
  --subjective-panel-summary fixtures/quality-band-readiness/subjective-panel-eval-score-summary.blocked.sample.json \
  --rubric-reviewer-summary fixtures/quality-band-readiness/rubric-reviewer-score-summary.blocked.sample.json \
  --exceptional-lane-summary fixtures/quality-band-readiness/exceptional-candidate-score-summary.blocked.sample.json \
  --visual-proxy-canary-summary fixtures/quality-band-readiness/visual-proxy-canary-summary.blocked.sample.json \
  --out /tmp/webflow-template-review-quality-band-readiness-fixture-smoke
```

The readiness scorer writes `quality-band-readiness-summary.json` and `.md`. It is a shadow gate only. It intentionally excludes popularity, sales, views, and marketplace engagement metrics so quality calibration does not absorb demand, audience, pricing, placement, or launch-timing bias.

It also writes `quality-band-readiness-ledger-import.sql`, `quality-band-readiness-ledger-summary.json`, and `quality-band-readiness-artifact-manifest.json`. Those files are D1/R2 import artifacts only; the scorer does not write D1, Airtable, reviewer feedback, approvals, rejections, ratings, or featured decisions.

Derive the Dify/coordinator exposure policy from a readiness summary:

```bash
pnpm coordinator:exposure-policy -- \
  --input /tmp/webflow-template-review-quality-band-readiness-fixture-smoke/quality-band-readiness-summary.json \
  --out /tmp/webflow-template-review-coordinator-exposure-policy-fixture-smoke
```

The exposure policy writes `coordinator-exposure-policy.json` and `.md`. It is the artifact a Dify coordinator should consume before deciding which lanes or outputs may be shown. It preserves the quality-readiness exclusions and blocks autonomous approvals, autonomous rejections, final quality bands, featured decisions, creator-facing final decision language, and quality decisions from popularity, sales, views, favorites, or marketplace engagement. `reviewer_assist_candidate` only enables reviewer-facing quality cues when the command is run with `--lead-approved-reviewer-assist`.

Gate a proposed coordinator output before Dify shows it:

```bash
pnpm coordinator:output-gate -- \
  --policy /tmp/webflow-template-review-coordinator-exposure-policy-fixture-smoke/coordinator-exposure-policy.json \
  --request /tmp/template-review-coordinator-output-request.json \
  --out /tmp/webflow-template-review-coordinator-output-gate-smoke
```

The request must use `schema_version: "template_review_coordinator_output_request.v0.1"` and declare a `request_id`, `requested_outputs`, `requested_lanes`, `input_sources`, `intended_audience`, and any `human_gate_confirmations`. The gate writes `coordinator-output-gate.json` and `.md`, exits with code `2` when blocked, and fails closed on malformed request shape, unknown request fields, outputs outside the exposure policy, explicitly blocked outputs, excluded inputs such as sales/views/popularity, missing human gates, or internal-only outputs aimed at reviewers or creators.

Run the fixture-backed coordinator contract smoke:

```bash
pnpm coordinator:contract-smoke -- \
  --out /tmp/webflow-template-review-coordinator-contract-smoke
```

The smoke uses `fixtures/coordinator-output-requests/manifest.json`, derives an exposure policy from the quality-readiness fixtures, and verifies that allowed creator guidance passes while final quality-band output, sales-derived quality input, and malformed coordinator requests are blocked. It writes `coordinator-contract-smoke-summary.json` and `.md`.

For broader calibration, build a reviewer-balanced blind/private sample before tuning subjective prompts:

```bash
infisical run --env=prod --path=/ --include-imports=true -- \
  pnpm calibration:phase1 -- \
  --limit 75 \
  --balance-reviewers \
  --max-reviewer-share 0.4 \
  --min-reviewers 3 \
  --out /tmp/webflow-template-review-calibration-balanced-75
```

Reviewer labels remain private outcome metadata. The blind manifest does not expose reviewer identity, final status, quality rating, rejection reason, or feedback to the reviewer prompt.

Run a single-template standardized rubric response in shadow mode:

```bash
infisical run --env=prod --path=/ --include-imports=true -- \
  pnpm rubric:reviewer:dry-run -- \
  --input /tmp/webflow-template-review-direct-e2b-calibration-expanded-2026-05-27 \
  --case-id e2b_calibration_case_003 \
  --provider openai \
  --model gpt-5.5 \
  --include-screenshot \
  --max-screenshots 4 \
  --out /tmp/webflow-template-review-rubric-reviewer-dry-run
```

The rubric reviewer excludes private Airtable outcomes from the prompt and writes a shadow-only standardized response. It can attach a bounded set of E2B screenshots for direct image-capable OpenAI calls. Direct OpenAI calls retry transient `408`/`409`/`429`/`5xx` and network failures up to three attempts, then fail closed to `insufficient_evidence` when the model provider remains unavailable.

Run a small shadow batch through the standardized reviewer:

```bash
infisical run --env=prod --path=/ --include-imports=true -- \
  pnpm rubric:reviewer:batch -- \
  --input /tmp/webflow-template-review-direct-e2b-calibration-expanded-2026-05-27 \
  --limit 4 \
  --provider dify-agent \
  --agent eric-hub \
  --include-screenshot \
  --max-screenshots 4 \
  --out /tmp/webflow-template-review-rubric-reviewer-batch-dify
```

The batch command writes per-case prompt, output, and Dify smoke artifacts plus `rubric-reviewer-batch-results.jsonl` and `rubric-reviewer-batch-summary.json`. Private Airtable outcomes are joined only after the reviewer response for calibration scoring. The Dify provider receives text prompt artifacts only; use the direct OpenAI provider for actual screenshot image input once quota is available.

Score a shadow rubric reviewer batch against private outcomes:

```bash
pnpm rubric:reviewer:score -- \
  --input /tmp/webflow-template-review-rubric-reviewer-batch-dify \
  --out /tmp/webflow-template-review-rubric-reviewer-score
```

The scorer writes `rubric-reviewer-scored.jsonl` and `rubric-reviewer-score-summary.json`. It blocks promotion when the run is too small, provider failures occur, safety fails, false approvals or false rejections exceed thresholds, exceptional candidates are missed, or escalation is too high for quality-band automation.

Run the exceptional-candidate specialist lane separately from the broad reviewer:

```bash
infisical run --env=prod --path=/ --include-imports=true -- \
  pnpm exceptional:lane:run -- \
  --input /tmp/webflow-template-review-direct-e2b-calibration-8case-multimodal-2026-05-27 \
  --provider openai \
  --model gpt-5.5 \
  --limit 8 \
  --precedent-file /tmp/webflow-template-review-visual-quality-calibration/visual-quality-golden-cases.proposed.jsonl \
  --out /tmp/webflow-template-review-exceptional-candidate-lane

pnpm exceptional:lane:score -- \
  --input /tmp/webflow-template-review-exceptional-candidate-lane \
  --require-image-inputs
```

The exceptional lane can only emit `exceptional_human_review_candidate`, `not_exceptional_enough`, or `insufficient_exceptional_evidence`. The scorer blocks on false exceptional routing, approved-good over-promotion, missed exceptional candidates, provider failures, safety failures, or missing image inputs.

Build an appeal/equity comparison artifact from an existing calibration run:

```bash
pnpm appeal:equity:compare -- \
  --input /tmp/webflow-template-review-direct-e2b-calibration-balanced-50-multimodal-2026-05-27 \
  --target Automatia \
  --cited Introx \
  --out /tmp/webflow-template-review-appeal-equity-automatia-vs-introx-2026-05-27
```

The comparison command reads local calibration artifacts only. It joins blind case context, private outcomes, sandbox findings, screenshots, and status alignment after evidence collection, then writes `appeal-equity-comparison.json` and `appeal-equity-comparison.md`. The output is shadow-only: it may produce objective findings and consistency questions, but it must not decide appeals, approvals, rejections, quality ratings, or creator-facing feedback.

Run a conservative appeal/equity batch across rejected low-quality cases:

```bash
pnpm appeal:equity:batch -- \
  --input /tmp/webflow-template-review-direct-e2b-calibration-balanced-50-multimodal-2026-05-27 \
  --out /tmp/webflow-template-review-appeal-equity-batch-low-quality-vs-approved-issues-2026-05-27 \
  --limit 8
```

The batch command selects rejected low-quality cases with usable evidence and no substantive sandbox findings, then pairs them with approved comparison candidates that do have substantive objective findings. It writes `appeal-equity-batch-summary.json`, `appeal-equity-batch-summary.md`, and one per-target comparison packet. Same-reviewer cited examples are preferred when available. When real creator-cited examples exist, run `appeal:equity:compare` directly with those cited cases instead of relying on batch-selected comparison candidates.

Resolve real creator-cited appeal examples before comparison:

```bash
pnpm appeal:equity:intake -- \
  --input /tmp/webflow-template-review-direct-e2b-calibration-balanced-50-multimodal-2026-05-27 \
  --appeals packages/webflow-template-review-mcp/fixtures/appeal-equity-intake.sample.jsonl \
  --out /tmp/webflow-template-review-appeal-equity-intake-automatia-introx-2026-05-27 \
  --run-comparisons
```

The intake command reads JSONL rows shaped like:

```json
{
  "appeal_id": "automatia-introx-creator-claim",
  "target": "Automatia",
  "cited": ["https://webflow.com/templates/html/introx-website-template"],
  "claim_summary": "Creator cited Introx as an approved template with overflow issues after Automatia was rejected."
}
```

It resolves target and cited lookups against captured calibration evidence, including marketplace URL slugs, then marks each row as `comparison_generated`, `ready_for_comparison`, `needs_target_evidence_capture`, `needs_cited_evidence_capture`, or `ambiguous_resolution`. It also writes `appeal-equity-evidence-capture-queue.jsonl` for unresolved or ambiguous target/cited examples. Use this as the preferred path for real creator claims; use batch mode only to discover recurring policy questions.

Smoke the unresolved path:

```bash
pnpm appeal:equity:intake -- \
  --input /tmp/webflow-template-review-direct-e2b-calibration-balanced-50-multimodal-2026-05-27 \
  --appeals packages/webflow-template-review-mcp/fixtures/appeal-equity-intake.unresolved.sample.jsonl \
  --out /tmp/webflow-template-review-appeal-equity-intake-unresolved-queue-2026-05-27
```

The unresolved smoke should produce one `needs_cited_evidence_capture` row and one medium-priority queue item telling the reviewer or follow-up agent to map the marketplace URL to a published URL or Asset Version before comparison.

Turn unresolved intake rows into a bounded capture plan:

```bash
pnpm appeal:equity:capture-queue -- \
  --queue /tmp/webflow-template-review-appeal-equity-intake-unresolved-queue-2026-05-27/appeal-equity-evidence-capture-queue.jsonl \
  --out /tmp/webflow-template-review-appeal-equity-capture-queue-plan-2026-05-27
```

The capture-queue command writes `appeal-equity-capture-plan.jsonl`, `appeal-equity-capture-summary.json`, and `appeal-equity-capture-summary.md`. Without mappings, marketplace URLs stop at `needs_marketplace_mapping`.

After a marketplace URL is mapped to a published Webflow URL or Asset Version, prepare a sandbox bundle:

```bash
pnpm appeal:equity:capture-queue -- \
  --queue /tmp/webflow-template-review-appeal-equity-intake-unresolved-queue-2026-05-27/appeal-equity-evidence-capture-queue.jsonl \
  --mappings packages/webflow-template-review-mcp/fixtures/appeal-equity-capture-mapping.sample.jsonl \
  --out /tmp/webflow-template-review-appeal-equity-capture-queue-mapped-prepare-2026-05-27 \
  --prepare-bundles
```

Bundle preparation is local. Direct E2B execution is opt-in via `--run-e2b` and should run through Infisical-backed credentials only when the URL mapping has been reviewed.

Verify the cited template's status before treating a creator-cited approved example as an actual approved/published precedent:

```bash
pnpm appeal:equity:verify-status -- \
  --input /tmp/webflow-template-review-direct-e2b-calibration-balanced-50-multimodal-2026-05-27 \
  --lookup https://webflow.com/templates/html/introx-website-template \
  --out /tmp/webflow-template-review-appeal-equity-status-introx-2026-05-27
```

The status verifier reads captured calibration outcomes, status alignment rows, and optional trusted status exports. It writes `appeal-equity-status-verification.jsonl`, `appeal-equity-status-verification-summary.json`, and `appeal-equity-status-verification-summary.md`. Current marketplace reachability can be checked with `--fetch-marketplace`, but that is only current visibility, not historical approval.

Compare a resolved target against a captured external cited evidence directory:

```bash
pnpm appeal:equity:external-compare -- \
  --input /tmp/webflow-template-review-direct-e2b-calibration-balanced-50-multimodal-2026-05-27 \
  --target Automatia \
  --external-name Introx \
  --external-url https://introx1.webflow.io/ \
  --external-normalized-dir /tmp/webflow-template-review-direct-e2b-calibration-balanced-50-multimodal-2026-05-27/runs/e2b_calibration_case_006/e2b/normalized \
  --external-claim creator_cited_approved_claim \
  --status-verification /tmp/webflow-template-review-appeal-equity-status-introx-2026-05-27/appeal-equity-status-verification-summary.json \
  --out /tmp/webflow-template-review-appeal-equity-external-automatia-vs-introx-verified-2026-05-27
```

The external comparison command is the post-capture re-entry path. It treats the cited template's approval or marketplace status as a claim until a separate status artifact verifies it, then emits objective findings and human consistency questions. It does not write final appeal decisions, ratings, or creator-facing feedback.

Build a casebook from one or more creator-cited appeal rows:

```bash
pnpm appeal:equity:casebook -- \
  --input /tmp/webflow-template-review-direct-e2b-calibration-balanced-50-multimodal-2026-05-27 \
  --appeals packages/webflow-template-review-mcp/fixtures/appeal-equity-intake.sample.jsonl \
  --out /tmp/webflow-template-review-appeal-equity-casebook-automatia-introx-2026-05-27 \
  --run-external-comparisons
```

The casebook command orchestrates intake, cited-status verification, and verified external comparisons where normalized evidence exists. It writes `appeal-equity-casebook-summary.json`, `appeal-equity-casebook-summary.md`, `appeal-equity-casebook-cases.jsonl`, nested intake artifacts, nested status-verification artifacts, and per-cited comparison packets. Use this as the preferred widening path for multiple appeal examples; unresolved cited rows still flow to the capture queue before comparison.

Score a casebook before handing it to reviewers:

```bash
pnpm appeal:equity:score-casebook -- \
  --input /tmp/webflow-template-review-appeal-equity-casebook-automatia-introx-2026-05-27 \
  --out /tmp/webflow-template-review-appeal-equity-casebook-score-automatia-introx-2026-05-27
```

The scorer writes `appeal-equity-casebook-score-summary.json`, `appeal-equity-casebook-score-summary.md`, and `appeal-equity-casebook-scored.jsonl`. A passing gate means the packet is structurally ready for human review. It does not mean the appeal should be accepted, the rejection should be reversed, or any creator-facing response should be sent.

Run the casebook and score gate together:

```bash
pnpm appeal:equity:eval -- \
  --input /tmp/webflow-template-review-direct-e2b-calibration-balanced-50-multimodal-2026-05-27 \
  --appeals packages/webflow-template-review-mcp/fixtures/appeal-equity-intake.sample.jsonl \
  --out /tmp/webflow-template-review-appeal-equity-shadow-eval-automatia-introx-2026-05-27
```

The eval command writes nested casebook and score artifacts plus `appeal-equity-shadow-eval-summary.json` and `appeal-equity-shadow-eval-summary.md`. This is the preferred operator/Dify-facing command for a small appeal set because it returns one `gate_status` while preserving the underlying lane artifacts.

Audit reviewer concentration and reviewer-correlated feedback language after a widened sample:

```bash
pnpm calibration:reviewer-bias -- \
  --outcomes /tmp/webflow-template-review-calibration-balanced-75/outcomes.private.jsonl \
  --visual-feedback /tmp/webflow-template-review-visual-quality-calibration/visual-quality-feedback.normalized.jsonl \
  --model-results /tmp/webflow-template-review-exceptional-candidate-lane/exceptional-candidate-results.jsonl \
  --out /tmp/webflow-template-review-reviewer-calibration
```

Use reviewer-bias output to rebalance eval slices and normalize vocabulary. Do not use reviewer identity as an active review-policy branch.

Run the full provider-independent shadow eval chain from an existing calibration directory:

```bash
pnpm rubric:reviewer:eval -- \
  --input /tmp/webflow-template-review-direct-e2b-calibration-multimodal-smoke-2026-05-27 \
  --out /tmp/webflow-template-review-rubric-reviewer-shadow-eval \
  --provider dry-run \
  --limit 2
```

The eval command runs `multimodal:packet`, `rubric:reviewer:batch`, and `rubric:reviewer:score`, then writes `rubric-reviewer-shadow-eval-summary.json` with stage outputs and the promotion gate result. It starts from an existing calibration directory and does not call Airtable, E2B, D1, R2, or reviewer write tools.

Check direct OpenAI multimodal readiness before running a full image-input eval:

```bash
infisical run --env=prod --path=/ --include-imports=true -- \
  pnpm openai:multimodal:preflight -- \
  --model gpt-5.5 \
  --out /tmp/webflow-template-review-openai-multimodal-readiness
```

The preflight sends a tiny generated PNG through the OpenAI Responses API as an image input and writes `openai-multimodal-readiness-summary.json`. Run full `--provider openai --require-image-inputs` reviewer evals only when this reports `status: "ready"`.

Package a reusable multimodal evidence packet from a calibration run:

```bash
pnpm multimodal:packet -- \
  --input /tmp/webflow-template-review-direct-e2b-calibration-multimodal-smoke-2026-05-27 \
  --out /tmp/webflow-template-review-multimodal-review-packet \
  --max-screenshots 8
```

The packet command copies screenshots into a stable packet directory, records hashes and dimensions, writes a blind JSONL/contact sheet for prompt and evidence review, and writes private outcome files separately for calibration scoring only.

The generated bundle is evidence-only. It emits page metadata, static HTML signals, network summaries, screenshots when Playwright is available in the sandbox, and explicit failure states. If the E2B image does not already include Playwright, the bundle includes an optional bootstrap command. The normalizer converts downloaded sandbox JSON into ledger-ready JSONL/SQL with manual, partial, and error findings only. These commands do not write Airtable, D1, reviewer feedback, approvals, or rejections.

Do not pass `AIRTABLE_API_KEY`, `OPENAI_API_KEY`, `E2B_API_KEY`, `DIFY_E2B_API_KEY`, D1/R2 credentials, reviewer credentials, or Webflow credentials into the generated sandbox runner or its artifacts.

Check whether a submitted or published template includes the required Validator
app bridge script:

```bash
pnpm validator:bridge:check -- \
  --url https://example.webflow.io \
  --policy-state enabled_for_new_submission \
  --out /tmp/webflow-template-review-validator-bridge-presence
```

The bridge check writes `validator-app-submission-contract.json` and a Markdown
summary. It records marker/script presence and redacted token provenance only;
it never stores raw bridge tokens and does not claim the template passed
Validator app rules without a separate persisted result artifact.

Normalize persisted Validator app results into review-ledger-ready artifacts:

```bash
pnpm validator:results:normalize -- \
  --input fixtures/validator-app-results.sample.json \
  --policy-snapshot-id validator_app_policy_v0 \
  --out /tmp/webflow-template-review-validator-app-results-normalized
```

The normalizer accepts direct Validator app output, `/app-validator/submit`
payloads, review-status responses with `result`, or enhanced worker analysis. It
writes normalized JSON, JSONL findings, and SQL import text. It redacts
secret-like fields and does not emit approval, rejection, rating, or
creator-facing feedback.

## Tools

- `template_review_health`
- `template_review_get_metrics`
- `template_review_list_queue` (compact queue summaries)
- `template_review_my_queue` (compact active queue summaries for the authenticated reviewer; pass `status` or `include_completed` for history)
- `template_review_featured_candidates` (eligible pool for the upcoming Featured batch, with pick/vote state — see `docs/FEATURED_BATCH_RUNBOOK.md`)
- `template_review_set_featured_pick` (star ⭐Reviewer pick; live reason gated by `confirm_creator_safe`)
- `template_review_cast_featured_vote` (per-reviewer up/down/comment upsert)
- `template_review_set_featured_flag` (batch finalization; coordinator-only via `featuredCoordinator` directory grant)
- `template_review_search_assets`
- `template_review_search_versions`
- `template_review_observe_handoff` (exact linked asset/version status evidence; no raw records)
- `template_review_get_asset`
- `template_review_list_versions`
- `template_review_get_version` (`compact: true` returns status, owner, decision, URLs, feedback snapshot and release dates only; the default answer is unchanged. `template_review_get_review_context` takes the same flag.)
- `template_review_get_review_context` (includes `checklistProgress` counts for both checklist fields)
- `template_review_get_checklists` (read-only structured items, sections, and progress for `📝Review Checklist` and `🚀Publishing Checklist`)
- `template_review_get_comprehensive_review_contract` (read-only comprehensive evidence contract for Auto/Partial/Manual coverage, rubric dimensions, manual checks, and Agent Review Feedback format)
- `template_review_format_agent_review_feedback` (read-only comprehensive evidence validator/formatter for Agent Review Feedback drafts; does not write Airtable)
- `template_review_prepare_published_site_sandbox` (read-only E2B sandbox job/runner bundle for first-class published-site evidence; does not execute E2B or write Airtable)
- `template_review_run_published_site_sandbox` (read-only bounded E2B execution for rendered-page evidence and screenshots; fixed collector only, no caller-provided code or Airtable writes)
- `template_review_get_stored_validator_runs` (read-only: the Validator runs already stored for one site, from a site id or published URL, with an optional `at_or_before` time and `run_id`; starts no run and writes nothing. Needs `VALIDATOR_ADMIN_TOKEN` on this server and the validation worker route `GET /app-validator/submission/runs`. Runs since 2026-05-27 only.)
- `template_review_run_published_site_validation` (read-only published-site validation; no Airtable writes. With `asset_id`, the server reads the preview link on the asset record and the validator reports the unused styles in the Designer "Clean up" list. A caller never passes a Preview link.)
- `template_review_list_releases`
- `template_review_set_checklist_items` (check/uncheck individual checklist items by index; byte-preserving)
- `template_review_complete_publishing` (attaches a release; bulk checklist marking is opt-in via `mark_all_publishing_items`)
- `template_review_assign_reviewer`
- `template_review_assign_self`
- `template_review_unassign_self`
- `template_review_request_changes`
- `template_review_set_review_status` (accepts the status name with or without its emoji, in any letter case; an unknown name is refused with the allowed list)
- `template_review_check_feedback_text` (read-only, no write and no call to a live record: reports the characters the Review Feedback rich text field is known to change when it saves, which are a "1)" list marker, a backslash before punctuation, and an underscore that can start emphasis)
- `template_review_save_draft_feedback`
- `template_review_get_field_map`
- `template_review_update_asset_metadata`
- `template_review_update_version_review`
- `template_review_save_agent_feedback`
- `template_review_approve_version`
- `template_review_reject_version`
- `template_review_get_ticket_thread` (read-only; the creator's Zendesk conversation for a version)
- `template_review_search_tickets` (read-only; Marketplace Review group by default)
- `template_review_send_ticket_followup` (creator-facing when public; requires `confirm_public_reply: true` and reviewer ownership of the version)
- `template_review_update_ticket_status` (status/tags + private note on the version's linked ticket; reviewer must own the version; never a public reply)
- `template_review_create_ticket` (opens a NEW outbound ticket to a template creator and emails them; requires `confirm_send: true`)
- `template_review_link_version_ticket` (make a ticket the version's 🧘ZD ID; fresh-read precondition + `confirm_replace: true`)

### Community response queue

The Marketplace Creators community (Bettermode) has a response queue in another system: one item for each thread where a creator is waiting for staff. These tools reach it through the `COMMUNITY_QUEUE` service binding (the creator MCP's private `QueueApi` entrypoint) and fail closed with `COMMUNITY_QUEUE_NOT_CONFIGURED` without it.

- `template_review_community_queue` (open items as flat rows, longest wait first, with the reply draft)
- `template_review_community_thread` (one thread: messages, authors, staff or creator)
- `template_review_community_health` (sweep, webhook, counts, sends; `viewer_can_write`)
- `template_review_community_history` (closed items: sent, answered, dismissed, removed)
- `template_review_community_save_draft` (internal; replaces the draft)
- `template_review_community_dismiss` (internal; closes an item with a reason)
- `template_review_community_send` (CREATOR-FACING: posts a public reply; requires `confirm_public_reply: true`)

The three write tools need the `template-review:write` scope and a directory account listed in `COMMUNITY_QUEUE_ADMIN_ACCOUNT_IDS`. Other reviewers can read.

### Plagiarism and copyright notices

Reports about a Marketplace template arrive in the help-desk Airtable base (Asset Operations Scratch, table "DMCA & Plagirism"): the public report form and the help-desk triage write there, and the review team records its Decision on the case. These tools read that table and send the creator of the reported template a notice on the template's review comment thread, so no Zendesk ticket is needed.

- `template_review_plagiarism_cases` (read-only; `state` is `open`, `needs_notice` or `all`; `case_id` reads one case in full)
- `template_review_file_plagiarism_case` (the case record only: files a report that arrived outside the public form; links the template through the synced template table, found by the asset name; refuses a second open case for a template unless `allow_duplicate: true`)
- `template_review_update_plagiarism_case` (the case record only: Decision, Outcome, the evaluation fields, a dated note that is added to the "Offense" text, the message links, and resolved; a Decision or an Outcome that is already set is replaced only with `confirm_overwrite: true`)
- `template_review_send_plagiarism_notice` (CREATOR-FACING: a call without `confirm_send` is a preview that writes nothing; the send needs `confirm_send: true` and the preview's `plan_token`)

The send posts one comment on a version of the asset (the newest by default), releases only that comment and asks the comments service for the email with `kind: "policy_notice"`. It then writes "Message link (Offender)" on the case and, when the case has no Outcome, "Notified Creator(s)". A repeated call posts nothing twice. It refuses when the case has neither a Decision nor an Outcome (a first contact can come before the final Decision, for example for a template that is delisted while the team looks into a report), the case does not link the template, the version is in a "(No Notification)" status, another draft waits on the thread, the asset has no creator email, the case links more than one template (make one case for each template), or the case already records a message. `allow_repeat: true` plans one more notice with a new preview; the `plan_token` of a send that was made never posts again.

The case tools need an Airtable token with read and write access to records in the Asset Operations Scratch base. Set `PLAGIARISM_CASES_API_KEY` (Worker secret via `wrangler secret put`) to a token that is limited to that base, with the scopes `data.records:read` and `data.records:write`. When it is not set, the tools use `AIRTABLE_API_KEY`, which then needs that access. `PLAGIARISM_CASES_BASE_ID`, `PLAGIARISM_CASES_TABLE_ID` and `PLAGIARISM_TEMPLATES_TABLE_ID` point the tools at other tables. Attachments (screenshots, a video) are added in Airtable; the tools do not upload files. Without the review comments service (`REVIEW_COMMENTS_URL`, `REVIEW_COMMENTS_API_KEY`) the send fails closed. A creator's standing on a case (`creator_standing`) also reads the ban table and the creators table of the Marketplace Assets base with `AIRTABLE_API_KEY`; when that read fails, the standing says that the bans were not read. `PLAGIARISM_REPEAT_RULE_FROM` (Worker variable, `YYYY-MM-DD`) is the date the repeat rule took effect; when it is not set, a standing informs the reviewer and reports no action as due.

### Read answers that say what "empty" means

`template_review_list_comments` and `template_review_get_ticket_thread` say when an empty answer is not proof of no feedback: `thread_status` (`no_ticket_linked`, `zendesk_not_configured`, `read`), `review_comments_status` (`read_empty`, `no_reviewer_email`, `error`, `read`) and an `empty_note`. In queue rows with the `changes_requested` filter, `changesRequestedKind` is `changes_requested` or `response_to_review`, taken from the status of the row. There is no field for the time at which feedback was released and no reliable signal that the creator replied since the feedback, so the queue has neither; `post_write_state.feedback.released_at` and the comment thread hold the release time.

`reject_reason` choices are the options of the Rejection Reason single select in Airtable. They are not kept in this server's configuration: `template_review_get_field_map` reads the select options of the Assets, Asset Versions and Asset Releases tables from the base schema at run time (`GET /v0/meta/bases/{id}/tables`, cached ten minutes per Worker isolate) and returns them under `select_choices`. `template_review_reject_version` and `template_review_update_version_review` compare `reject_reason` with those choices before the write and refuse an unknown value with `INVALID_REJECT_REASON` and the list of valid values. The schema read needs access to the base schema (the `schema.bases:read` scope). If Airtable refuses the read or it fails, `select_choices` is `{status: "unavailable", reason, message, airtable_error: {type, message}}` (the Airtable error type and message, cleaned of anything that looks like a credential), the write is not refused on that ground, and the write result carries `reject_reason_check` with the same reason. `reason` is `missing_scope` only when Airtable's own error says a scope is missing; any other refusal gives `airtable_<error type in lower case>` (for example `airtable_invalid_permissions_or_model_not_found`), or `airtable_http_<status>` when Airtable sent no type. Nothing is hard-coded.

### Deployed build in health

The health answer (the Worker HTTP root and the `template_review_health` tool result) holds `deployment`: the Cloudflare version id of the running deployment (from the `version_metadata` binding, which needs no secret), and the deploy-time tag. `pnpm run deploy` passes the short git commit as the version tag (and a message), so `tag` is that commit; a deploy made another way (bare `wrangler deploy`) leaves `tag` empty. See "Deploy tag" under Worker.

### Feedback text restore

Review Feedback is a rich text field, and Airtable can change the text when it saves it. The write tools that save
feedback (`request_changes`, `save_draft_feedback`, `reject_version`, `update_version_review`) read the earlier text
first. If the saved text comes back changed, they refuse with `FEEDBACK_TEXT_CHANGED`, put the earlier text back, and
read it again; the refusal says whether the restore is confirmed. `keep_changed_feedback=true` skips the restore.

The earlier text is needed for the restore. `update_version_review` reads it itself when `review_feedback` or
`rejection_feedback` is sent; if that read fails it refuses with `EARLIER_FEEDBACK_UNREADABLE` and writes nothing.
An empty field is not a failed read: the write goes on, and a restore returns the field to empty. The other three
tools get the earlier text from the assignment check, which already stops the call when the version cannot be read.

## Zendesk ticket leg

Template submissions open a Zendesk ticket in the Marketplace Review Team group
(`webflow2579`), and the intake automation stamps its ID on the Asset Versions
row (`🧘ZD ID`, `fldHKvyh55jJ0VK1u`; subject formula `🧘ZD Msg Subject`). The
Airtable email composer delivers decision emails (request changes / approve /
reject) on that ticket. These tools give reviewers the rest of the thread
without leaving the MCP. They mirror the App Review MCP's Zendesk tools
one-for-one; `src/zendesk.ts` is a copy of that package's client with three
deliberate divergences listed in its header (subdomain-aware agent links and
safe group-ID parsing). Consolidating the client into a shared package is
tracked as follow-up work.

- `template_review_get_ticket_thread` resolves the ticket from the version
  record (never an arbitrary ticket ID) and returns subject, status,
  requester/assignee, and the conversation oldest → newest. Public comments
  only by default; `include_internal_notes: true` adds private agent notes and
  requires a resolved reviewer identity (admitted-but-unmapped read sessions
  get public comments only). Read this before drafting any creator-facing
  message.
- `template_review_search_tickets` is read-only cross-ticket search, scoped by
  default to the Marketplace Review Team group; `scope: "all"` widens to the
  whole account only on explicit request and requires a resolved reviewer
  identity. Free-text `group:` terms are rejected in the default scope so the
  group boundary cannot be OR-widened from the query.
- `template_review_send_ticket_followup` posts on the version's linked ticket.
  It is a write tool (hidden from read-only sessions), requires the reviewer to
  own the version (`assign_self` first), refuses a public reply unless
  `confirm_public_reply: true` is passed, and renders Markdown with HTML
  escaping so a literal `<script>` tag cannot truncate the delivered email
  (the failure the composer patch fixed; see
  `docs/airtable-email-composer/README.md`). It bypasses the composer wrapper,
  so messages carry their own greeting and sign-off. Use only on explicit
  reviewer request; decisions still go through the Airtable decision tools.
- `template_review_update_ticket_status` changes the linked ticket's status
  (new/open/pending/hold/solved) and tags, optionally with a private note. It
  takes a `version_id`, not a ticket ID: the ticket is resolved from the
  version record and the reviewer must own the version, so one reviewer
  cannot solve another reviewer's (or an app's) ticket. It also refuses
  tickets outside the Marketplace Review group
  (`ZENDESK_TICKET_OUT_OF_SCOPE`), requires
  `status_change: { confirmed: true, expected_status }` from a fresh read, and
  fails with `ZENDESK_STATUS_CONFLICT` if the ticket moved. It never posts a
  public comment. `solved` fires Zendesk's solved-notification email to the
  creator, so use it only on explicit reviewer request.

Submission tickets are still created by the submission-form intake automation,
so every version row has a ticket behind it. For outreach that is *not* a
submission thread (policy notices, relist/delist questions, clarifications),
`template_review_create_ticket` opens a new ticket to the creator:

- The requester is the asset's creator email (`👀🎨📧 Creator Email (Override)`,
  else the `🎨📧 Creator Email` rollup); `requester_email` may override it.
- It follows the sequence Zendesk needs before a Marketplace-brand requester is
  actually emailed: create with a private, agent-authored provenance note
  (an author-less create comment is attributed to the requester and sends
  nothing), pin the group back to Marketplace Review (triggers re-route new
  tickets to Programs Support), then post the public message as an agent
  update that also sets `status: open` — the "Email > Public reply" triggers
  all require the status to be something other than `new`, so without that
  the requester notification never fires. The response reports
  `requester_notified` from the audit trail; treat `false`/`null` as "check the
  ticket" rather than "sent".
- If any step after creation fails, the error carries the ticket id
  (`ZENDESK_OUTBOUND_TICKET_INCOMPLETE`) so the operator finishes that ticket
  instead of opening a duplicate.
- Requires `confirm_send: true` and a resolved reviewer identity. Every ticket
  is tagged `template_review_mcp_outbound`.
- When created for a version, the response ends with a `next_step` asking the
  reviewer whether the new ticket should replace the version's linked review
  ticket. `template_review_link_version_ticket` performs that write on
  `🧘ZD ID` with a fresh-read precondition (`expected_current_ticket_id`) and
  `confirm_replace: true`; decision emails for the version then go to the new
  ticket. Before writing it reads the ticket from Zendesk and refuses unless it
  is in the Marketplace Review group and either carries this asset's outbound
  idempotency key (`external_id`) or has the asset's creator as requester
  (`TICKET_CREATOR_MISMATCH`). It is the only write path to that field in
  this MCP.
- Creation is idempotent: the ticket's `external_id` is
  `template-review-mcp:<asset>:<hash of requester+subject+message>`, and a
  second call with the same inputs fails with `ZENDESK_OUTBOUND_TICKET_EXISTS`
  carrying the existing ticket id instead of creating a duplicate.

## Reviewer checklists

`📝Review Checklist` and `🚀Publishing Checklist` are rich-text fields whose
checkable units are lines anchored at the start with `[ ]` / `[x]`. Nested
`- 🔵 …` and `    1. …` lines are sub-criteria and are never treated as items.

Read indexes first, then write them back:

```
template_review_get_checklists      { version_id }
  -> checklists.review.items[]      { index, text, checked, section, lineNumber }
     checklists.review.summary      { total, checked, unchecked, complete }

template_review_set_checklist_items { version_id, checklist: "review",
                                      items: [{ index: 3, checked: true,
                                                expected_text: "Current item text" }],
                                      expected_total: 10 }
```

Rules that matter:

- **Indexes are 1-based and derived from the current field value.** Always read
  before writing, then pass `expected_total` and each item's `expected_text`
  from the same read. The write is rejected if the count or selected item text
  changed before the update.
- **Only the three-character `[ ]`/`[x]` token is rewritten.** Indentation, item
  text, sub-bullets, headings, and trailing whitespace are preserved byte-for-byte.
- **No-op edits do not write.** If every requested state already matches, the
  tool returns `written: false` and issues no Airtable request.
- **Whole-field overwrite is not available.** `review_checklist` and
  `publishing_checklist` were removed from `template_review_update_version_review`
  and `template_review_approve_version`; they accepted arbitrary values and could
  destroy a multi-thousand-character checklist in one call.
- **Publishing no longer bulk-marks by default.** `template_review_complete_publishing`
  attaches the release and leaves the checklist alone unless you pass
  `mark_all_publishing_items: true`. Use per-item writes so the checklist reflects
  work actually performed.
- **Approval is not gated on checklist completion.** `template_review_approve_version`
  returns an advisory `warnings` entry when review items are unchecked. The
  checklist's own express-review branch permits skipping items, so blocking would
  be wrong.

## Resources

- `template-review://field-map`
- `template-review://status-options`
- `template-review://queue-snapshot`
- `template-review://hotspot-groups`
- `template-review://reviewer-me`
- `template-review://reviewer-workflow`

## Worker

```bash
cd packages/webflow-template-review-mcp/worker
pnpm install
pnpm dev
pnpm run deploy
```

Use `pnpm run deploy`, not `pnpm deploy`: `deploy` is also a pnpm built-in command, and `pnpm deploy` runs that
built-in (it stops with `ERR_PNPM_NOTHING_TO_DEPLOY`) instead of this package's script. The same applies to
any script that shares a name with a pnpm command.

### Deploy tag

`pnpm run deploy` runs `worker/deploy.mjs`, which calls `wrangler deploy --tag <short-commit> --message "webflow-template-review-mcp <short-commit> from <branch>"`. The tag is what `deployment.tag` shows in the HTTP root and in `template_review_health`. Extra arguments go to wrangler unchanged.

A deploy from a tree with uncommitted changes to tracked files is **refused** (the tag would name a commit that is not the uploaded code). To deploy anyway, set `ALLOW_DIRTY_DEPLOY=1`; the tag then ends in `-dirty`, so it shows in health. Untracked files do not count. The dev deploys (`deploy:dev`) are not tagged.

### Production rollback

The production Worker is `webflow-template-review-mcp` (the top level of `worker/wrangler.toml`; pass no `--env`).
Before every production deploy, record the version that is live now:

```bash
cd packages/webflow-template-review-mcp/worker
pnpm exec wrangler deployments list
```

The last entry that serves 100% of traffic is the current version; write its version id down. To roll back,
use that id:

```bash
pnpm exec wrangler rollback <prior-version-id>
pnpm exec wrangler deployments list   # the prior version id must show at 100%
```

A rollback changes the Worker code only. It does not undo secret changes or Durable Object migrations, and it
does not touch the access proxy Worker (`wrangler.access.toml`). After a rollback, call `tools/list` from an
authenticated client and check that the tool list is the one you expect. Never run a dev command
(`--env dev`) to roll back production.

### Isolated development Worker

The stable development Worker is `webflow-template-review-mcp-dev`. It is a
Wrangler named environment, not a long-lived Git branch. Check out the feature
branch to test, run the dry run, then explicitly deploy that checkout:

```bash
cd packages/webflow-template-review-mcp/worker
pnpm deploy:dev:dry-run
pnpm deploy:dev
```

After deployment, run the reusable protocol verifier with the dev MCP bearer
and E2B coordinator key present in the process environment:

```bash
cd packages/webflow-template-review-mcp
pnpm worker:dev:verify
```

The verifier checks health and discovery, performs a real MCP initialize and
tool listing, reads one queue item, proves a known write tool is unavailable,
runs the bounded E2B collector against `example.com`, and confirms its sandbox
is absent from the active inventory after cleanup. It prints only a compact
receipt, not queue contents or secrets.

The dev Worker is intentionally different from production:

- only `micah@webflow.com` and `micah@createsomething.io` are admitted through
  CREATE SOMETHING Identity
- `TEMPLATE_REVIEW_FORCE_READ_ONLY=true` hides every Airtable write tool for
  both OAuth and the dev operator bearer
- protected-resource discovery advertises only `template-review:read`
- telemetry and Durable Object state use dev-only namespaces
- only the stable dev hostname is enabled; per-version preview URLs are disabled
- Webflow Cloudflare Access issuer and audience are explicitly empty
- the fixed, bounded E2B evidence tool remains available; its coordinator key
  stays in the Worker and is never sent to the sandbox

Dev secrets are separate Cloudflare bindings. Source them from Infisical
without placing values in shell history or repo files:

```bash
infisical secrets get AIRTABLE_API_KEY --env=dev --path=/ --plain --silent \
  | pnpm exec wrangler secret put AIRTABLE_API_KEY --env dev
infisical secrets get MCP_API_KEY --env=dev --path=/ --plain --silent \
  | pnpm exec wrangler secret put MCP_API_KEY --env dev
infisical secrets get E2B_API_KEY --env=prod --path=/ --plain --silent \
  | pnpm exec wrangler secret put E2B_API_KEY --env dev
```

The Airtable PAT reads the explicitly configured existing template-review base;
the server-enforced policy prevents every MCP write route. Use the dev operator bearer only for protocol
smoke tests and include `x-mcp-account-id: acct_wf_micah` for reviewer-scoped
reads.

Rollback affects only dev:

```bash
pnpm exec wrangler rollback <prior-dev-version-id> --env dev
```

If the first dev deployment must be removed entirely, delete only
`webflow-template-review-mcp-dev`. Never run the production deploy command as a
dev rollback.

## Token Rotation

Rotate shared bearer token:

```bash
cd packages/webflow-template-review-mcp/worker
pnpm exec wrangler secret put MCP_API_KEY
```

## Schema Audit

Compare the checked-in template review schema contract against live Airtable metadata:

```bash
cd packages/webflow-template-review-mcp
AIRTABLE_API_KEY=... pnpm audit:schema
```

This checks:

- configured Airtable table IDs
- confirmed asset/version/release field names
- compatibility aliases used for legacy API shape
- metrics field IDs
- write field IDs

## Agent Feedback Script

Generate and save supplemental internal reviewer notes into `📝Agent Review Feedback` on `🖌️Asset Versions`:

```bash
OPENAI_API_KEY=... AIRTABLE_API_KEY=... pnpm template-review:agent-feedback --dry-run
OPENAI_API_KEY=... AIRTABLE_API_KEY=... pnpm template-review:agent-feedback --limit 5
OPENAI_API_KEY=... AIRTABLE_API_KEY=... pnpm template-review:agent-feedback --version-id recXXXXXXXXXXXXXX --overwrite
```

Behavior:

- targets `🆕Ready for Review` rows by default
- skips rows that already have agent feedback unless `--overwrite` is set
- does lightweight same-origin page discovery from the asset `Website URL` or preview URL when available, so the draft is not limited to a single page when no sitemap exists

### Handoff observation boundary

`template_review_observe_handoff` accepts exact Airtable `assetId` and `versionId`
and reads both through the source-owned client. It returns `confirmed`,
`insufficient_evidence`, or `conflicting_evidence`, a fixed next inspection
action, observation time, request digest and evidence digest. Names, record IDs,
feedback, creator/reviewer details and raw errors are omitted from the response.
Queue-only sessions cannot discover this tool.

Confirmed means the selected linked version currently has a recognized active
or completed review status. Archived or unknown statuses cannot establish that
handoff. This is not a webhook receipt or proof that an unknown submission maps
to those records. It does not identify submissions without source correlation,
infer a stall timeout, retry intake, notify creators or change review status.
Missing records and source failures must not be relabeled as successful delivery
or as authority to resubmit. The intake owner's polling timeout remains processing.

The evidence digest binds the minimized source facts to the exact request and
observation time. It is a content digest, not a signature or source attestation.
A Control host must independently supply authenticated transport, current
activation authority, a durable attempt, freshness policy, duplicate suppression
and a verifier before treating the observation as a runtime checkpoint.
