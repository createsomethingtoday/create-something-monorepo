# Simulation Engine (Blood Phase 1 Parity Port)

**Deterministic, time-aware simulation engine — exact parity port of [`packages/simulation`](../simulation) (Rust) in Blood `v0.0.25`.**

Authorized under [CRE-2971] as a Phase 1 shadow/parity port using pure Blood `std` (zero external Blood dependencies, zero unaudited crypto/TLS, strict minimal `caps`).

## Measured Benchmarks (Blood `v0.0.25`, Apple Silicon)

| Metric | Rust (`packages/simulation`) | Blood (`packages/simulation-blood`) |
|---|---|---|
| **Wasm32 (`cdylib`) Size** | 351.4 KB (`359,839 B`) | **150.7 KB (`154,304 B`)** |
| **Wasm32 Build Time** | — | **0.16s** (`--release`) / **0.11s** (default) |
| **Native CLI Release Size** | — | **327.4 KB (`335,210 B`)** |
| **Native CLI Build Time** | — | **0.18s** (`--release`) |
| **`blood check` (cached)** | — | **0.020s** (`0.013s` cached) |
| **`blood lint`** | — | **0 findings** (`0.015s`) |
| **Tests** | 7 unit | **9** (7 unit + 2 `std.Tape` property tests, 8 cases each) |
| **Differential Oracle** | Reference (`src/{rng,scenario,dental}.rs`) | **10/10 cases, 0 diffs** (Rust == Blood CLI == Blood Wasm) |
| **Compile-time Caps** | N/A | `core`: `caps: []` \| `wasm`: `caps: []` \| `cli`: `caps: [.Env, .Stdio]` |

## Architecture

```text
packages/simulation-blood/
├── workspace.blood           # Workspace members: core, cli, wasm
├── core/
│   ├── package.blood         # name: "simulation", caps: [] (zero host access)
│   ├── rng.blood             # xorshift64 PRNG (@overflow(wrap) seeded mixing, random_id)
│   ├── scenario.blood        # TimeOfDay, CST (UTC-6) SimTime, business_progress
│   ├── types.blood           # SimItem, SimLogEntry, SimMetrics, SimState (@std.Json camelCase), Simulation
│   ├── dental.blood          # DentalScenario exact parity generator
│   └── simulation_tests.blood# Unit tests + std.Tape property tests
├── cli/
│   ├── package.blood         # name: "simulation_cli", caps: [.Env, .Stdio]
│   └── main.blood            # CLI: state, items, metrics, log, from-timestamp, version, help
├── wasm/
│   ├── package.blood         # name: "simulation_wasm", caps: [], --export-memory
│   └── lib.blood             # @export sim_state_json_len, sim_state_json, sim_metrics_json, sim_from_timestamp_json
└── tools/
    └── compare-oracle.mjs    # Differential parity harness: Rust vs Blood CLI vs Blood Wasm
```

## Quick Start

Use Blood `v0.0.25` directly (without modifying `~/.blood/default`):

```bash
BLOOD="${BLOOD_BIN:-$HOME/.blood/toolchains/v0.0.25/blood}"
cd packages/simulation-blood

$BLOOD check
$BLOOD lint
$BLOOD test

# Build CLI to /tmp and run
$BLOOD build simulation_cli.main --release -o /tmp/simulation-cli
/tmp/simulation-cli state --seed 12345 --ts 1705849200000
/tmp/simulation-cli metrics --seed 12345 --ts 1705849200000
/tmp/simulation-cli items --seed 12345 --ts 1705849200000
/tmp/simulation-cli log --seed 12345 --ts 1705849200000 --count 10
/tmp/simulation-cli from-timestamp --ts 1706027400 --at 1706027400000
rm -f /tmp/simulation-cli

# Build wasm32 cdylib to /tmp
$BLOOD build simulation_wasm --release --target wasm32-unknown-unknown --emit cdylib -o /tmp/simulation.wasm
rm -f /tmp/simulation.wasm

# Run differential oracle against Rust packages/simulation + live Node WebAssembly validation
node tools/compare-oracle.mjs
```

## Security & Capability Boundaries

- **Pure Blood `std` only:** Zero external Blood dependencies; builds offline in <0.2s.
- **Zero unaudited cryptography/TLS:** Uses deterministic non-cryptographic xorshift64 (`Rng`) matching Rust.
- **Strict minimal `caps`:** `core` and `wasm` declare `caps: []`; `cli` declares only `caps: [.Env, .Stdio]` (no `.Fs`, `.Net`, or `.Process`).
