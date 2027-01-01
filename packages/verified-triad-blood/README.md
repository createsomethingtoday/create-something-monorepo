# Verified Triad (Blood Phase 1 Pilot)

**Computation-constrained synthesis for AI code analysis — implemented in Blood `v0.0.30`.**

This is the Phase 1 shadow/parity pilot of [Verified Triad (Zig)](../verified-triad-zig) authorized under [ADR: Phased Adoption of the Blood Language](../../docs/internal/ADR_BLOOD_LANGUAGE_PHASED_ADOPTION_2026-12-27.md).

## Initial Benchmark at e73f48b6c: Rust vs Zig vs Blood (`v0.0.25`)

| Metric | Rust | Zig | Blood (`v0.0.25`, Apple Silicon) |
|---|---|---|---|
| **Release Binary Size** | 2.7 MB (`vt`) + 2.6 MB (`vt-audit`) | 308 KB (`vt`) + 324 KB (`vt-audit`) | **377 KB** (single combined `vt` + `audit` binary) |
| **Release Build Time** | 40.1s | 10.4s | **0.91s** |
| **Incremental `check`** | — | — | **<0.01s** (`0.00s` cached) |
| **Lines of Code** | 3,213 | 1,484 | **1,337** (includes `record usage` & `claim existence` CLI) |
| **Tests** | 22 | 17 | **18** (including 2 property tests + `MemFs`/`Clock.Fixed` tests) |
| **Lint Findings** | — | — | **0** (`blood lint`) |
| **Compile-time Caps** | N/A | N/A | `caps: [.Fs, .Env, .Stdio, .Clock]` (zero `.Net`, `.Process`, `allow_ffi`) |

## Security & ADR Compliance

- **Zero unaudited cryptography or TLS:** Content digests and evidence IDs use deterministic 64-bit FNV-1a (`fnv1a_64`) rather than Blood's unaudited `std.crypto` / BLAKE3 / `pkg/tls`.
- **Capability-bounded manifest:** `package.blood` restricts host access to `[.Fs, .Env, .Stdio, .Clock]`.
- **Shadow/parity status:** `packages/verified-triad-zig` remains untouched until CI matrix builds (macOS arm64 + Linux x86-64) and differential parity receipts pass the Phase 1 Archival Gate.

## Quick Start

Requires Blood `0.0.30` (`export PATH="$HOME/.blood/bin:$PATH"`):

```bash
cd packages/verified-triad-blood
blood test
blood check
blood lint
blood build --release -o ./vt

./vt init
./vt compute similarity a.ts b.ts
./vt claim dry a.ts b.ts "Duplicate logic"
./vt record usage deadHelper 0
./vt claim existence deadHelper "Unused helper"
./vt audit ../some-package --threshold 0.80 --show-all
```

## Architecture

```text
packages/verified-triad-blood/
├── package.blood     # Manifest (caps: [.Fs, .Env, .Stdio, .Clock])
├── structural.blood  # Structural fingerprinting + cosine/complexity comparison
├── exceptions.blood  # SourceDoc + DRY false-positive filters
├── similarity.blood  # Token Jaccard, line similarity, FNV-1a digest, Fs/Clock effects
├── registry.blood    # Evidence registry + DRY/Rams claim gating (MemFs-tested)
└── main.blood        # Combined CLI (init, compute, record, claim, audit, status)
```
