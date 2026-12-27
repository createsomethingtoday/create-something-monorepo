# ADR: Phased Adoption of the Blood Language & Monorepo Audit

- **Date:** 2026-12-27
- **Status:** Accepted for Phase 0/1 Pilot (No Production Cutover or Unverified Archival)
- **Scope:** `create-something-monorepo` (178 packages on `origin/main` `18b7a6cc4`)
- **Upstream Baseline:** `anomalyco/blood` `v0.0.25` (MIT, early pre-alpha, released 2026-12-22 to 2026-12-27)
- **Three-Tier Mapping:**
  - **Database:** Keep canonical Cloudflare D1 / KV / R2 / SQLite contracts (`database-layer`, `app-governance-db`, `substrate-mcp`); do not migrate production persistence or encrypted storage to Blood pre-1.0.
  - **Automation:** Pilot Blood in isolated local native/CLI, verification, WASM, and media rendering tools where Blood's fast incremental checks, typed effects, and zero-GC native/WASM output deliver immediate leverage without touching live client SLAs.
  - **Judgment:** Enforce explicit policy gates (no unaudited crypto/TLS, no ownership-checker production exposure, parity + rollback receipts required before archiving any replaced package).

## Context & Hard Production Blockers

An immediate full-repository cutover to Blood and production deploy is blocked by four upstream technical and security constraints:

1. **Unaudited cryptography & TLS:** Blood's upstream security policy explicitly states that `std.crypto`, BLAKE3, `pkg/tls`, `pkg/jwt`, `pkg/bls`, `pkg/kzg`, `pkg/merkle`, and `pkg/secp256k1` are unaudited pre-alpha and **must not be used in production**.
2. **Memory-safety checker gaps:** Blood's ownership checker still has known gaps accepting some unsafe programs (actively patched across `v0.0.19` → `v0.0.25`).
3. **No backward compatibility before 1.0:** Breaking language, stdlib, and cache-format changes have shipped daily since `v0.0.19`.
4. **No production Cloudflare Workers / SvelteKit runtime:** CREATE SOMETHING's production fleet runs on Cloudflare Workers/Pages, D1, KV, R2, Durable Objects, and SvelteKit. Blood compiles to native binaries and standalone `wasm32`; Cloudflare Workers adapters remain early community experiments.

## Decision: Four-Lane Evidence-Gated Adoption

Apply the Subtractive Triad (**DRY** — avoid permanent duplicate runtimes; **Rams** — adopt Blood only where native/WASM speed, incremental checks, or typed effects earn their existence; **Heidegger** — preserve whole-system reliability for Identity, Policy OS, and client MCP fleets):

### Lane 0 — Superseded Packages (Archival Audit & Blocking References)

Audit of `origin/main` (`18b7a6cc4`) shows these packages are superseded by repository policy, **but none may be deleted blindly** until their active wiring is cleanly decoupled and archived with `pnpm archive:package` per [PACKAGE_SOURCE_ARCHIVE_WORKFLOW.md](../guides/PACKAGE_SOURCE_ARCHIVE_WORKFLOW.md):

| Package | Stack | Why Superseded | Verified Blocking References to Decouple First |
|---|---|---|---|
| `loom` | Rust | Replaced by Linear (`AGENTS.md`). | `.github/dependabot.yml` Cargo entry. |
| `loom-mcp-remote` | CF Worker + MCP | Remote transport for retired Loom. | `pnpm-workspace.yaml`, `scripts/mcp-registry-coverage.mjs`, and 8 `packages/database-layer` topology/coverage JSON files. |
| `ona-agents` | CF Worker + SvelteKit | Retirement surface for legacy operator chat frontend. | `.github/workflows/goldin-coordinator.yml`, `packages/auth-platform/src/index.ts`, `packages/canon` auth/overlay tests, `packages/create-something-mcp` auth-contract checks, `packages/database-layer`. |
| `templates-retirement` | Lib/other | Explicit retirement surface. | `.github/workflows/templates-retirement-deploy.yml` (verify live redirects before removing). |

### Lane 1 — Phase 1 Blood Pilots (Local Native CLIs, Verification & Media)

Zero production crypto/TLS/Cloudflare exposure. Shadow-pilot alongside the existing package; archive the legacy package only after passing the Phase 1 Archival Gate below.

- **Active Pilot #1 (implemented in this branch):** `packages/verified-triad-blood` — Blood `v0.0.25` port of `packages/verified-triad-zig` (similarity computation, structural fingerprinting, exception filtering, evidence-grounded DRY claim gating with `needs { std.sys.Fs }` and deterministic `provide { std.sys.MemFs }` tests, plus property-based tests).
- **Next Phase 1 Candidates:**
  - `simulation` (Rust → Blood + `std.tasks.Tasks.Deterministic`)
  - `exception-flow-video`, `app-system-flow-video`, `motion-studio` (Remotion → `anomalyco/bloodshot`)
  - `render-pipeline`, `ascii-renderer`, `bundle-scanner-core` (TS → Blood native + `wasm32`)
  - `ground`, `triad-audit`, `zellij-cockpit` (Rust/TS CLI → Blood CLI/TUI)

### Lane 2 — Phase 2 Candidates (Defer Until Blood Pre-1.0 Churn Settles)

- **Desktop & Native UI:** `app-governance-desktop`, `canvas-kernel`, `mapping-canvas`, `calm-operator-stopwatch-firmware` (wait for `pkg/ui` cross-platform stabilization).
- **WASM Compute & Deterministic Reconcilers:** `notion-tools`, `policy-os-engine`, `workflow-compiler`, `workflow-runtime`, `workflow-*-reconciler`, `workflow-evidence-extractor`, `workway-core` (keep encrypted `workway-edge` on Rust).
- **Local Harnesses & Capture:** `harness`, `harness-mcp`, `symphony`, `orchestration`, `judgment-layer`, `agent-kit`, `offer-resolution`, `webflow-app-forge`, `demo-director`, `draw-pairing-protocol`, `chatgpt-connection`, `walkthrough-system`, `ui-preview-mcp` (blocked on audited TLS or FFI system-TLS delegation for HTTPS APIs).

### Lane 3 — Keep on Existing Stack (Blocked Until Blood 1.0 + Audits + CF Target)

- **Identity, Auth & Encrypted Boundaries:** `identity-worker`, `auth-platform`, `mcp-authz`, `workway-edge`.
- **Production Web Properties & Canon UI:** `ltd`, `io`, `space`, `agency`, `learn`, `lms`, `meetings`, `tend`, `maverick`, `maverick-admin`, `clearway`, `concierge-chat`, `client-workspace`, `notion-agent`, `private-pcn`, `webflow-dashboard*`, `webflow-app-review-portal`, `webflow-components`, `webflow-guidelines-registry`, `bundle-scanner`, `halfdozen-landing`, `pagestock`, `canon`, `canon-tokens`, `arc`, `tufte`, `spritz`, `eslint-plugin-*`.
- **Production MCP Hubs, Client Fleets & Cloudflare Workers:** `cs-mcp-hub*`, `composio-*`, `mcp-core`, `database-layer`, `substrate-mcp`, `halfdozen-*`, `webflow-*`, `abundance-*`, `zendesk-mcp`, `quickbooks-notion-mcp`, `spotify-mcp`, `gmail-notion-mcp`, `bettermode-creator-mcp`, `exception-decisions-mcp`, `marketplace-*`, `scanner-worker`, `search`, `social-agent`, `relay`, `owned-agent-runtime`, `a2a`, `creator-storefront`, etc.
- **Pi / Python / Config Packages:** `pi-three-tier-framework`, `pi-policy-os`, `pi-halfdozen`, `pi-webflow`, `agent-sdk`, `agents`, `dotfiles`, `tools`.

## Archival & Promotion Gates

### Phase 1 Archival Gate (Required Before Archiving Any Replaced Package)
1. Pinned Blood toolchain version in `package.blood` + reproducible CI build on macOS arm64 and Linux x86-64.
2. 100% behavioral/output parity proven via automated differential tests against the replaced package.
3. Zero use of unaudited Blood cryptography or TLS in production paths.
4. Verified zero remaining references across `pnpm-workspace.yaml`, `.github/workflows/`, `packages/database-layer/`, and `packages/auth-platform/`.
5. Source archive receipt (`*.tar.gz`, `.manifest.json`, `.sha256`) created via `pnpm archive:package` and recorded in Linear alongside rollback tag/SHA.

### Phase 3 Production Edge Gate (Required Before Migrating Any Lane 3 Package)
1. Blood 1.0 stability and backward-compatibility commitment.
2. Formal ownership-checker soundness review with zero known memory-safety escape gaps.
3. Independent third-party audit of `std.crypto`, `pkg/tls`, and `pkg/jwt` (or supported audited system-TLS FFI).
4. First-class, production-verified Cloudflare Workers target (D1, KV, R2, Durable Objects, observability parity).
