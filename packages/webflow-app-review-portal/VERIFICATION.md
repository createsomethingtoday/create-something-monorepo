# Verification and rollout boundary

## Passed locally

- Portal clean npm install, TypeScript, 30 backend/render tests and production build.
- Independent reviewer reran the portal tests and TypeScript, examined session isolation, ambiguous write recovery, live-grant checks, public readiness endpoint, and modal focus handling.
- MCP owning source: 188 tests in `src/` and TypeScript passed on the current-upstream release checkout, including the two new verified-session tests.
- Immutable GitHub Actions pins; retired identity-provider check is included in release validation.
- Browser fixture: search and navigation, disabled unconfirmed approval/analysis, keyboard Escape and focus isolation, confirmed simulated developer message with a simulated receipt, desktop and mobile rendering. Mobile queue/detail document width equals the 390px viewport.

## Live preview evidence

Webflow Cloud accepted deployment and provisioned D1/R2. Browser requests to `/api/status` return `signInReady:false`; `/api/session` and `/api/queue` return 401. The page explains that reviewer sign-in is being configured. No bypass identity or shared token is installed.

The first probe using the default credential failed with `insufficient_quota` / `credit_balance_exhausted`. On 2026-11-15 a funded Infisical credential completed real GPT-6 Astra inference and a synthetic ZIP review using the actual `uploadBundle`, `startAnalysis`, and `pollAnalysis` implementation. Storage used local SQLite and an in-memory R2 adapter; OpenAI calls were real. The exact archive hash was verified in the isolated, network-disabled container. Two supplied Node tests and eight supplemental assertions passed. The portal saved the provider report and ten shell call/output records before deletion; DELETE returned 200 and a subsequent container GET returned 404. This proves the provider execution component, not hosted OAuth or live Webflow integration.

The fixture report exposed temporary sandbox links, so the prompt now requires complete inline evidence and forbids links to files deleted during cleanup. No secret value was logged or committed. The owner authorized deployment on 2026-11-15. An earlier version of this note said the verified key was provisioned that day as the Webflow runtime secret `OPENAI_API_KEY` and that a metadata readback confirmed it. A read of the environment on 2026-12-25 does not support that: the environment holds three variables (`PORTAL_ALLOWED_EMAILS`, `PORTAL_ORIGIN`, and the secret `SESSION_ENCRYPTION_KEY`), `OPENAI_API_KEY` is absent, and the last variable change is dated 2026-11-14. The key is not provisioned; bundle analysis on the hosted portal fails closed with the named configuration error.

## Remaining acceptance

1. Webflow Access administrator allows `https://app-review-portal.webflow.io/api/auth/callback`; register the public OAuth client and provision its client ID.
2. Promote the read-only MCP session identity tool through the normal release gate, then complete real reviewer OAuth and verify the provider audience/resource contract.
3. Provision the verified credential as the runtime secret `OPENAI_API_KEY` through stdin, confirm the key name by a list of the environment variables, and deploy again so the variable reaches the app. Then repeat the harmless bundle flow through the signed-in hosted portal after OAuth is available. The local-storage / real-provider component flow has passed.
4. Verify two separate reviewer identities and denied cross-user bundle access before team rollout. Invitations remain a separate authorized step.

The broad MCP `vitest run` also discovers five Claude mod suites whose ignored generated `.claude-plugin/types/tsconfig.json` files are absent in a clean clone. Those suites require the owning `claude plugin test` workflow described in `mods/README.md`. They were not counted as passing. The portal and changed MCP source tests pass independently.

No production approvals, rejections or developer messages were used as test data. The preview is staged, not an accepted end-to-end release. The owner subsequently authorized deployment on 2026-11-15. OAuth registration was retried and still rejected the callback under the Webflow Access account configuration. Deployment IDs and exact source SHA belong in the owning Linear receipt.

## Review findings addressed before promotion

The portal now previews every pending review-service draft before a decision. Its confirmation includes a content fingerprint; changed drafts require a new confirmation. The MCP decision handlers accept the confirmed draft IDs/edit times, check them before writing the decision, and send that exact set plus newly created decision feedback to the comments service's atomic release guard. A race after the Airtable write preserves the decision and reports the failed publication without publishing unconfirmed drafts.

Nested feedback-publication failures, failed/pending emails, and missing email configuration or recipient become durable `completed_with_warning` receipts. The immediate result and Activity display recovery instructions and the originally submitted feedback. Recovery explicitly uses comment inspection, missing-draft repair when needed, and `app_review_release_feedback`, without repeating the decision.

The conversation displays released review-service feedback and developer replies even when there is no linked Zendesk ticket. A comments-service error is visible alongside any available Zendesk thread. The local UI fixture supports these cases with `REVIEW_COMMENTS_FIXTURE=1`.
