# ADR: Phased Adoption of the Blood Language & Monorepo Audit

- **Date:** 2026-12-27
- **Status:** Accepted for Phase 0/1 Pilot (No Production Auth/TLS Cutover or Unverified Archival)
- **Scope:** `create-something-monorepo` (178 packages on `origin/main` `18b7a6cc4`)
- **Upstream Baseline:** `anomalyco/blood` `v0.0.25` (MIT, early pre-alpha, released 2026-12-22 to 2026-12-27)
- **Three-Tier Mapping:**
  - **Database:** Keep canonical Cloudflare D1 / KV / R2 / SQLite contracts (`database-layer`, `app-governance-db`, `substrate-mcp`); pure-compute Wasm projections (`packages/database-layer/blood/`) run alongside canonical stores without replacing encrypted or production persistence.
  - **Automation:** Adopt Blood in isolated native CLIs, Wasm visual/compute engines, verification tools, and offline media renderers where fast incremental checks, typed effects, and compact native/Wasm binaries deliver immediate leverage without touching live client SLAs.
  - **Judgment:** Enforce explicit policy gates (no unaudited crypto/TLS, no ownership-checker production exposure, oracle/parity + CI matrix + registry decoupling + source archive receipts required before archiving any replaced package).

## Context: Existing Blood Footprint on `origin/main`

Before this ADR, four Blood surfaces had already landed on `origin/main` (`18b7a6cc4`), establishing our proven repository pattern (Blood in development/Wasm/oracle-gated shadow builds while keeping production runtimes safe):

1. **`packages/ground/blood/`** (PRs #2610, #2611, #2614; `.github/workflows/ground-blood.yml`) — 12-slice Blood port of `ground` CLI and `ground-mcp` server built across 5 platforms with `compare-oracle.mjs` and 12/12 calibration fixtures; Rust `packages/ground` remains the released npm oracle while Blood is pre-alpha.
2. **`packages/agency/src/lib/visual/blood/`** (CRE-2881, PR #2618) — Blood Wasm + WebGL2 host replacing Three.js procedural diagrams in `agency`.
3. **`packages/database-layer/blood/`** (CRE-2885, PR #2619) — Blood Wasm operating-bundle engine, recursive zoom, and Draw/Atlas Studio live loop.
4. **`packages/auth-platform/src/index.ts`** (CRE-2867, PR #2616) — Registered `substrate-blood` application audience in first-party Identity.

## Hard Production Blockers (Why Full-Repo Cutover & Archival Are Gated)

1. **Unaudited cryptography & TLS:** Blood's upstream security policy explicitly states that `std.crypto`, BLAKE3, `pkg/tls`, `pkg/jwt`, `pkg/bls`, `pkg/kzg`, `pkg/merkle`, and `pkg/secp256k1` are unaudited pre-alpha and **must not be used in production**.
2. **Memory-safety checker gaps:** Blood's ownership checker still has known gaps accepting some unsafe programs (actively patched across `v0.0.19` → `v0.0.25`).
3. **No backward compatibility before 1.0:** Breaking language, stdlib, and cache-format changes have shipped daily since `v0.0.19`.
4. **No production Cloudflare Workers / SvelteKit runtime:** CREATE SOMETHING's production fleet runs on Cloudflare Workers/Pages, D1, KV, R2, Durable Objects, and SvelteKit. Blood compiles to native binaries and standalone `wasm32`; Cloudflare Workers adapters remain early community experiments.

## Decision: Four-Lane Evidence-Gated Adoption

Apply the Subtractive Triad (**DRY** — avoid permanent duplicate runtimes once parity & stability gates pass; **Rams** — adopt Blood only where native/WASM speed, incremental checks, or typed effects earn their existence; **Heidegger** — preserve whole-system reliability for Identity, Policy OS, and client MCP fleets):

### Lane 0 — Superseded Packages (Archival Decoupling Checklist)

Audit of `origin/main` (`18b7a6cc4`) confirms these four packages are superseded by repository policy, **but none may be deleted blindly** until their active generated-registry, CI, and route references are decoupled and archived with `pnpm archive:package` per [PACKAGE_SOURCE_ARCHIVE_WORKFLOW.md](../guides/PACKAGE_SOURCE_ARCHIVE_WORKFLOW.md):

| Package | Stack | Why Superseded | Verified Blocking References to Decouple First |
|---|---|---|---|
| `loom` | Rust | Replaced by Linear (`AGENTS.md`); already excluded in `pnpm-workspace.yaml`. | `.github/dependabot.yml`, `.zed/settings.json`, `config/repo-ownership-registry.generated.json`, `docs/REPO_OWNERSHIP_REGISTRY.generated.md`, `docs/internal/EXTERNAL_RUNTIME_DEPENDENCY_INVENTORY.generated.json`, `packages/agency/src/routes/products/loom/+page.svelte`, `packages/create-something-mcp/src/content/generated/graph.ts`. |
| `loom-mcp-remote` | CF Worker + MCP | Remote transport for retired Loom; already excluded in `pnpm-workspace.yaml`. | `config/mcp-hub/registry.json`, `config/mcp-hub/registry.core.json`, `scripts/mcp-registry-coverage.mjs`, `config/repo-ownership-registry.generated.json`, 8 `packages/database-layer` topology/coverage JSON files. |
| `ona-agents` | CF Worker + SvelteKit | Retirement surface for legacy operator chat frontend. | `.github/workflows/goldin-coordinator.yml`, `packages/auth-platform/src/index.ts`, `packages/canon` auth/overlay tests, `packages/create-something-mcp` auth-contract checks, `packages/database-layer`. |
| `templates-retirement` | Dependency-free Worker | Explicit CRE-138 retirement redirect surface. | `.github/workflows/templates-retirement-deploy.yml` (keep until live DNS/redirects are decommissioned). |

### Lane 1 — Phase 1 Blood Pilots (Local Native CLIs, Wasm Compute, Verification & Media)

Zero production crypto/TLS/Cloudflare-Worker-runtime exposure. Shadow-pilot alongside the existing package with an automated CI matrix; archive the legacy package only after passing the Phase 1 Archival Gate.

- **Already Merged on `origin/main`:** `packages/ground/blood/`, `packages/agency/src/lib/visual/blood/`, `packages/database-layer/blood/`.
- **Added in This Track:** `packages/verified-triad-blood` (+ `.github/workflows/verified-triad-blood.yml`) — Blood `v0.0.25` parity port of `packages/verified-triad-zig` with compile-time capability restriction (`caps: [.Fs, .Env, .Stdio, .Clock]`), deterministic FNV-1a digests (zero unaudited crypto), `MemFs`/`Clock.Fixed` tests, and property tests.
- **Next Phase 1 Candidates:**
  - `simulation` (Rust → Blood + `std.tasks.Tasks.Deterministic`)
  - `exception-flow-video`, `app-system-flow-video`, `motion-studio` (Remotion → `anomalyco/bloodshot`)
  - `render-pipeline`, `ascii-renderer`, `bundle-scanner-core` (TS → Blood native + `wasm32`)
  - `triad-audit`, `zellij-cockpit` (TS/Rust CLI → Blood CLI/TUI)

### Lane 2 — Phase 2 Candidates (Defer Until Blood Pre-1.0 Churn Settles)

- **Desktop & Native UI:** `app-governance-desktop`, `canvas-kernel`, `mapping-canvas`, `calm-operator-stopwatch-firmware` (wait for `pkg/ui` cross-platform stabilization).
- **WASM Compute & Deterministic Reconcilers:** `notion-tools`, `policy-os-engine`, `workflow-compiler`, `workflow-runtime`, `workflow-*-reconciler`, `workflow-evidence-extractor`, `workway-core` (keep encrypted `workway-edge` on Rust).
- **Local Harnesses & Capture:** `harness`, `harness-mcp`, `symphony`, `orchestration`, `judgment-layer`, `agent-kit`, `offer-resolution`, `webflow-app-forge`, `demo-director`, `draw-pairing-protocol`, `chatgpt-connection`, `walkthrough-system`, `ui-preview-mcp` (blocked on audited TLS or FFI system-TLS delegation for HTTPS APIs).

### Lane 3 — Keep on Existing Stack (Blocked Until Blood 1.0 + Audits + CF Target)

- **Identity, Auth & Encrypted Boundaries:** `identity-worker`, `auth-platform`, `mcp-authz`, `workway-edge`.
- **Production Web Properties & Canon UI:** `ltd`, `io`, `space`, `agency` (host app stays SvelteKit; pure Wasm visual kernels allowed), `learn`, `lms`, `meetings`, `tend`, `maverick`, `maverick-admin`, `clearway`, `concierge-chat`, `client-workspace`, `notion-agent`, `private-pcn`, `webflow-dashboard*`, `webflow-app-review-portal`, `webflow-components`, `webflow-guidelines-registry`, `bundle-scanner`, `halfdozen-landing`, `pagestock`, `canon`, `canon-tokens`, `arc`, `tufte`, `spritz`, `eslint-plugin-*`.
- **Production MCP Hubs, Client Fleets & Cloudflare Workers:** `cs-mcp-hub*`, `composio-*`, `mcp-core`, `database-layer` (TS/D1 control plane), `substrate-mcp`, `halfdozen-*`, `webflow-*`, `abundance-*`, `zendesk-mcp`, `quickbooks-notion-mcp`, `spotify-mcp`, `gmail-notion-mcp`, `bettermode-creator-mcp`, `exception-decisions-mcp`, `marketplace-*`, `scanner-worker`, `search`, `social-agent`, `relay`, `owned-agent-runtime`, `a2a`, `creator-storefront`, etc.
- **Pi / Python / Config Packages:** `pi-three-tier-framework`, `pi-policy-os`, `pi-halfdozen`, `pi-webflow`, `agent-sdk`, `agents`, `dotfiles`, `tools`.

## Archival & Promotion Gates

### Phase 1 Archival Gate (Required Before Archiving Any Replaced Package)
1. Pinned Blood toolchain version + reproducible CI matrix build on macOS arm64 and Linux x86-64 (mirroring `.github/workflows/ground-blood.yml` and `.github/workflows/verified-triad-blood.yml`).
2. 100% behavioral/output parity proven via automated differential/oracle tests against the replaced package.
3. Zero use of unaudited Blood cryptography or TLS in production paths.
4. Verified zero remaining references across `pnpm-workspace.yaml`, `.github/workflows/`, `config/mcp-hub/`, `config/repo-ownership-registry.generated.json`, `packages/database-layer/`, and `packages/auth-platform/`.
5. Source archive receipt (`*.tar.gz`, `.manifest.json`, `.sha256`) created via `pnpm archive:package` (or signed git archive for non-pnpm Rust/Zig packages) and recorded in Linear alongside rollback tag/SHA.

### Phase 3 Production Edge Gate (Required Before Migrating Any Lane 3 Package)
1. Blood 1.0 stability and backward-compatibility commitment.
2. Formal ownership-checker soundness review with zero known memory-safety escape gaps.
3. Independent third-party audit of `std.crypto`, `pkg/tls`, and `pkg/jwt` (or supported audited system-TLS FFI).
4. First-class, production-verified Cloudflare Workers target (D1, KV, R2, Durable Objects, observability parity).
