# Subtractive Triad Audit (Blood Phase 1 Native CLI + MCP Stdio Server)

**Pure Blood `v0.0.30` native CLI and JSON-RPC 2.0 MCP stdio server port of [packages/triad-audit](../triad-audit).**

Implemented under Linear issue `CRE-2971` with **zero external dependencies**, **zero subprocesses** (no `npx jscpd`), and **zero unaudited cryptography**.

## What Is Ported

- **DRY Collector (`dry.blood`):** Recursive bounded walker (`stat` checked against 1 MiB BEFORE reading; skips `node_modules`, `dist`, `build`, `.git`, `.svelte-kit`, `coverage`, `*.min.js`, `*.map`), left-maximal token-window duplicate block detection, `UPPER_SNAKE` duplicate constant detection, DRY score (`1.0..10.0`), and violations.
- **Rams Collector (`rams.blood`):** Exported symbol vs relative import scanning (dead exports), empty/comment-only file detection, large file detection (`>=500` / `>=1000` lines), `package.json` unused dependency/devDependency heuristic via `std.json.Cursor`, Rams score (`1.0..10.0`), and violations.
- **Heidegger Collector (`heidegger.blood`):** Local relative & `$lib` import graph construction, DFS circular dependency detection, orphaned file detection, monorepo/single-package completeness check (`src/`, `package.json`, `README.md`, tests), missing JSDoc check, Heidegger score (`1.0..10.0`), and violations.
- **Audit Orchestrator & Commendations (`audit.blood`):** Exact weighted overall score `round1(dry * 0.3 + rams * 0.3 + heidegger * 0.4)`, exact 8 commendation rules matching `packages/triad-audit/src/audit.ts`, severity counts, and `check_single_file`.
- **Reporters & Rule Generator (`reporters.blood`):** `AuditResult` camelCase JSON reporter, Markdown reporter matching `markdown-reporter.ts`, and actionable ESLint/Canon triad rule generator.
- **Native JSON-RPC 2.0 MCP Stdio Server (`mcp.blood`):** Supports `initialize`, `notifications/initialized`, `ping`, `tools/list`, and `tools/call` for `triad_audit` and `triad_check_file`.

## Measured Benchmarks (Blood `v0.0.25`, Apple Silicon)

| Metric | Measured Result |
|---|---|
| **`blood check` (incremental / cached)** | **0.15s** / **0.00s** |
| **`blood lint`** | **0 lint findings** |
| **`blood test`** | **16 passed** (0 failed, 0 refused; includes `MemFs`, `Clock.Fixed`, `Stdio.Capture`, split-UTF-8 MCP framer, file-limit propagation, and `std.Tape` property test) |
| **`blood build --release`** | **1.17s** |
| **Release Binary Size** | **667 KB** (683,374 bytes; single CLI + MCP server binary) |
| **Oracle Parity (`tools/compare-oracle.mjs`)** | **27/27 checks, 0 differences** (CLI JSON, Markdown, `--fail-below`, `rules`, MCP stdio, real self-audit of `packages/triad-audit`) |
| **Source Lines (`.blood`)** | **3,435 lines** across 10 files |
| **Compile-time Capabilities** | `caps: [.Fs, .Env, .Stdio, .Clock]` (zero `.Net`, `.Process`, external deps, or crypto) |

## Quick Start

```bash
cd packages/triad-audit-blood
BLOOD="${BLOOD_BIN:-$HOME/.blood/toolchains/v0.0.30/blood}"
"$BLOOD" check
"$BLOOD" lint
"$BLOOD" test
"$BLOOD" build --release -o /tmp/triad-audit-blood
BLOOD_BIN=/tmp/triad-audit-blood node tools/compare-oracle.mjs
rm -f /tmp/triad-audit-blood
```

## CLI & MCP Usage

```bash
triad-audit-blood audit [path] [--json] [--markdown] [--fail-below N]
triad-audit-blood rules [path] [--json]
triad-audit-blood mcp
triad-audit-blood version
triad-audit-blood help
```

## Architecture

```text
packages/triad-audit-blood/
├── package.blood             # Manifest (caps: [.Fs, .Env, .Stdio, .Clock])
├── types.blood               # AuditResult JSON schema structs & scoring helpers
├── walker.blood              # Bounded recursive walker (1 MiB pre-read stat guard) + tests
├── dry.blood                 # Token-window duplicate blocks + duplicate constants + tests
├── rams.blood                # Dead exports, unused deps, large/empty files + tests
├── heidegger.blood           # Import graph, DFS cycles, orphans, package completeness + tests
├── audit.blood               # Weighted orchestrator, commendations, single-file check + property test
├── reporters.blood           # JSON/Markdown reporters + actionable triad rule generator + tests
├── mcp.blood                 # JSON-RPC 2.0 MCP stdio server (triad_audit, triad_check_file) + tests
├── main.blood                # CLI entrypoint (audit, rules, mcp, version, help)
└── tools/compare-oracle.mjs  # End-to-end CLI, schema, exit-code & MCP stdio parity suite
```
