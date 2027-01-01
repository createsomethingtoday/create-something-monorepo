# Bundle Scanner (Blood Phase 1 Pilot)

**Deterministic Webflow Marketplace bundle scanner, source-map analyzer, and review-queue analytics engine — implemented in Blood `v0.0.30`.**

This is the Phase 1 shadow/parity port of [`packages/bundle-scanner-core`](../bundle-scanner-core) tracked under **CRE-2971** and authorized under [ADR: Phased Adoption of the Blood Language](../../docs/internal/ADR_BLOOD_LANGUAGE_PHASED_ADOPTION_2026-12-27.md).

## Measured Benchmarks (`v0.0.25`, Apple Silicon)

| Metric | TypeScript (`bundle-scanner-core`) | Blood (`v0.0.25`, `bundle-scanner-blood`) |
|---|---|---|
| **External Dependencies** | `jszip`, `minimatch`, `@google/genai` | **0** (pure Blood `std` only; offline build) |
| **Native CLI Release Binary** | Requires Node/Bun runtime | **990 KB** (`1,013,937 B`, `bundle_scanner_cli.main --release`) |
| **Native Release Build Time** | — | **2.00s** cold / **0.60s** incremental |
| **WASM cdylib (`wasm32-unknown-unknown`)** | N/A | **762 KB** (`780,538 B`) default / **518 KB** (`530,223 B`, `--opt z`); **0 host imports** |
| **WASM Build Time** | — | **2.13s** cold / **0.45s** cached |
| **Workspace `blood check`** | — | **0.14s** cold / **0.01s** cached |
| **Workspace `blood lint`** | — | **0 findings** (`0.01s`) |
| **Workspace `blood test`** | 44 Vitest tests | **30 tests** passing (unit + 3 `std.Tape` property tests + 4 `MemFs`/`Clock.Fixed`/`Stdio.Capture` CLI tests + WASM export tests) |
| **Differential Oracle (`compare-oracle.mjs`)** | Reference oracle | **31/31 checks passed, 0 differences** |
| **Cold CLI Scan (51 files, ~95 KB JS, 18 rules / 36 matchers)** | — | **68.5 ms** (process start + JSON + scan + report) |
| **Compile-time Capabilities** | Unbounded Node process | `core`: `[]`, `wasm`: `[]`, `cli`: `[.Fs, .Env, .Stdio, .Clock]` |

## Security & ADR Compliance

- **Zero external Blood packages:** All glob matching, Pike-VM regex execution, inventory heuristics, source-map v3 parsing, report generation, email drafting, and review analytics run on Blood `std` alone.
- **Zero unaudited cryptography or TLS:** Report run IDs use deterministic 64-bit FNV-1a (`fnv1a_64`) seeded with `std.sys.Clock.now()` and bundle metadata rather than Blood's unaudited `std.crypto`, BLAKE3, or `pkg/tls`.
- **Minimal compile-time `caps`:**
  - `bundle_scanner_core`: `caps: []` (pure compute, zero FFI)
  - `bundle_scanner_wasm`: `caps: []` (standalone `wasm32-unknown-unknown` cdylib, zero host imports, `@export` symbols only)
  - `bundle_scanner_cli`: `caps: [.Fs, .Env, .Stdio, .Clock]` (never `.Net` or `.Process`)
- **ReDoS-resistant matching:** `core/regex.blood` compiles all 36 default ruleset matchers, allowlist patterns, and conditional overrides to a flat NFA bytecode Pike VM with guaranteed `O(N * M)` linear-time execution and exact JavaScript leftmost-first and greedy/lazy semantics.

## Honest Scope Notes & Oracle Findings

1. **ZIP archive decompression (`scanner/zip.ts` / `jszip`)**: Intentionally deferred out of Phase 1 to preserve zero external dependencies and sub-2s offline CI builds. The CLI scans extracted bundle directories (`scan <dir> [--source-maps <dir>]`) or JSON manifests (`{ "files": [{ "path", "content" }], "sourceMaps"?: [...] }`). Native ZIP extraction can be added in a follow-up once `pkg/zip` is locked or pure-Blood inflate is integrated.
2. **External AI review assistant (`utils/ai.ts` / `@google/genai`)**: Intentionally excluded. Making outbound HTTPS calls to Gemini requires `.Net` capability and external credentials; keeping it out of the scanner core preserves `caps: []` for core/WASM and zero `.Net` in the CLI.
3. **Bug discovered in TypeScript `packages/bundle-scanner-core/src/scanner/scan.ts:108`**: In TS, `new RegExp(matcher.pattern, (matcher.flags ?? 'g') + ...)` omits the `'g'` flag whenever a matcher specifies `flags: 'i'` (10 of 36 matchers in `default-ruleset.ts`, including `SEC-NO-DCE/eval-call`). Running `while ((match = cm.regex.exec(content)) !== null)` without `'g'` repeats the first match 100 times until hitting `maxMatchesPerFile`, which can also starve later rules in the same file. Blood always advances past each match (global scan semantics) so each occurrence is reported once. `tools/compare-oracle.mjs` explicitly verifies this difference, deduplicates TS's identical `(ruleId, matcherId, filePath, line, col)` duplicates for `eval-call`, and asserts exact 1:1 counts and field-by-field parity for all `'g'`-flag matchers.

## Quick Start

Requires Blood `0.0.30` (invoke `$HOME/.blood/toolchains/v0.0.30/blood` directly when your default toolchain is pinned to another version):

```bash
cd packages/bundle-scanner-blood

# Check, lint, and test all 3 workspace members
blood check
blood lint
blood test

# Build native CLI (release) to /tmp
blood build bundle_scanner_cli.main --release -o /tmp/bundle-scanner-blood

# Build standalone wasm32-unknown-unknown cdylib to /tmp
blood build bundle_scanner_wasm --target wasm32-unknown-unknown --emit cdylib -o /tmp/bundle-scanner.wasm

# Run differential oracle against TypeScript bundle-scanner-core (CLI + WASM)
node tools/compare-oracle.mjs --bin /tmp/bundle-scanner-blood --wasm /tmp/bundle-scanner.wasm

# CLI examples
/tmp/bundle-scanner-blood ruleset
/tmp/bundle-scanner-blood scan ./path/to/extracted-bundle --source-maps ./path/to/maps --json
/tmp/bundle-scanner-blood scan ./manifest.json --email
/tmp/bundle-scanner-blood priority ./queue.json
/tmp/bundle-scanner-blood route ./submission.json
/tmp/bundle-scanner-blood correlate ./recorded-submissions.json

# Clean up temporary build artifacts
rm -f /tmp/bundle-scanner-blood /tmp/bundle-scanner.wasm
```

## Architecture

```text
packages/bundle-scanner-blood/
├── workspace.blood           # Workspace { members: ["core", "cli", "wasm"] }
├── AGENTS.md                 # Blood workspace conventions
├── README.md                 # Benchmarks, security posture, scope notes
├── .gitignore / .gitattributes
├── core/                     # Pure compute library (caps: [])
│   ├── package.blood
│   ├── types.blood           # Core domain & JSON wire types
│   ├── glob.blood            # Minimatch-compatible glob (*, **, ?, {a,b}, matchBase, dot)
│   ├── regex.blood           # Linear-time Pike VM regex engine (pure Blood std)
│   ├── policy.blood          # default_config() + default_ruleset() (18 rules, 36 matchers)
│   ├── inventory.blood       # Strict UTF-8 decoding, minification/bundler heuristics, tagging
│   ├── source_map.blood      # sourceMappingURL extraction, v3 JSON validation & matching
│   ├── scan.blood            # Line/col, 3-line snippets, limits, allowlists, overrides, redaction
│   ├── report.blood          # Verdict, grouping, deterministic FNV-1a run ID (zero std.crypto)
│   ├── email.blood           # Pass & rejection email drafts
│   ├── analytics.blood       # Priority scoring, CorrelationAnalyzer, ReviewRouter
│   ├── pipeline.blood        # Shared JSON request/response pipelines for CLI & WASM
│   └── core_tests.blood      # Unit + std.Tape property tests
├── cli/                      # Native CLI binary (caps: [.Fs, .Env, .Stdio, .Clock])
│   ├── package.blood
│   ├── main.blood            # scan, priority, route, correlate, glob, ruleset, version, help
│   └── cli_tests.blood       # MemFs + Clock.Fixed + Stdio.Capture tests
├── wasm/                     # Standalone wasm32-unknown-unknown cdylib (caps: [])
│   ├── package.blood         # Zero host imports; @export symbols only
│   ├── lib.blood             # scan_manifest_json, priority_queue_json, route_submission_json, correlate_json, ruleset_json
│   └── wasm_tests.blood      # Export buffer-probing & error-code tests
└── tools/
    └── compare-oracle.mjs    # Differential parity oracle vs TS packages/bundle-scanner-core
```
