# ASCII Renderer (Blood Phase 1 Parity Port)

**Shape-aware 6D ASCII renderer with directional/global contrast enhancement and quantized k-d tree lookup — exact parity port of [`packages/ascii-renderer`](../ascii-renderer) (TypeScript) in Blood `v0.0.30`.**

Authorized under [CRE-2971] as a Phase 1 shadow/parity port using pure Blood `std` (zero external Blood dependencies, zero unaudited crypto/TLS, strict minimal `caps`).

## Measured Benchmarks (Blood `v0.0.25`, Apple Silicon)

| Metric | TypeScript (`packages/ascii-renderer`) | Blood (`packages/ascii-renderer-blood`) |
|---|---|---|
| **Wasm32 (`cdylib`) Size** | N/A (JS runtime) | **73.0 KB (`74,764 B`)** |
| **Wasm32 Build Time** | — | **0.49s** (`--release`) / **0.14s** (default) |
| **Native CLI Release Size** | N/A | **279.0 KB (`285,660 B`)** |
| **Native CLI Build Time** | — | **0.24s** (`--release`) |
| **`blood check` (cached)** | — | **0.018s** (`0.012s` cached) |
| **`blood lint`** | — | **0 findings** (`0.012s`) |
| **Tests** | — | **9** (6 unit + 3 `std.Tape` property tests, 8 cases each) |
| **Differential Oracle** | Reference (`src/*.ts`) | **10/10 cases, 0 diffs** (TS == Blood CLI == Blood Wasm) |
| **Compile-time Caps** | N/A | `core`: `caps: []` \| `wasm`: `caps: []` \| `cli`: `caps: [.Env, .Stdio]` |

## Architecture

```text
packages/ascii-renderer-blood/
├── workspace.blood              # Workspace members: core, cli, wasm
├── core/
│   ├── package.blood            # name: "ascii_renderer", caps: [] (zero host access)
│   ├── shape_vectors.blood      # 6D ShapeVector, 10D ExternalVector, 95 ASCII shape vectors, normalization
│   ├── contrast.blood           # Global, directional, combined, and adaptive contrast enhancement
│   ├── sampling.blood           # Sunflower spiral sampling, cell/external vectors, 1/3/4-ch luminance
│   ├── lookup.blood             # 6D arena k-d tree (64B cache-line nodes), 30-bit quantized CachedLookup, brute-force
│   ├── renderer.blood           # AsciiRenderer (buffers, 3D sphere/cube/torus/donut scenes, gradient)
│   └── ascii_renderer_tests.blood # Unit tests + std.Tape property tests
├── cli/
│   ├── package.blood            # name: "ascii_renderer_cli", caps: [.Env, .Stdio]
│   └── main.blood               # CLI: scene, gradient, buffer, version, help
├── wasm/
│   ├── package.blood            # name: "ascii_renderer_wasm", caps: [], --export-memory
│   └── lib.blood                # @export render_scene_3d, render_rgba_buffer
└── tools/
    └── compare-oracle.mjs       # Differential parity harness: TypeScript vs Blood CLI vs Blood Wasm
```

## Quick Start

Use Blood `v0.0.30` directly (without modifying `~/.blood/default`):

```bash
BLOOD="${BLOOD_BIN:-$HOME/.blood/toolchains/v0.0.30/blood}"
cd packages/ascii-renderer-blood

$BLOOD check
$BLOOD lint
$BLOOD test

# Build CLI to /tmp and render scenes
$BLOOD build ascii_renderer_cli.main --release -o /tmp/ascii-render
/tmp/ascii-render scene donut --width 160 --height 96 --ry 0.6 --rz 1.1
/tmp/ascii-render scene sphere --width 128 --height 128 --rx 0.35 --ry 0.8
/tmp/ascii-render gradient --width 128 --height 48
rm -f /tmp/ascii-render

# Build wasm32 cdylib to /tmp
$BLOOD build ascii_renderer_wasm --release --target wasm32-unknown-unknown --emit cdylib -o /tmp/ascii-renderer.wasm
rm -f /tmp/ascii-renderer.wasm

# Run differential oracle against TypeScript packages/ascii-renderer + live Node WebAssembly validation
node tools/compare-oracle.mjs
```

## Security & Capability Boundaries

- **Pure Blood `std` only:** Zero external Blood dependencies; builds offline in <0.5s.
- **Zero unaudited cryptography/TLS:** Pure numerical geometry, sampling, and lookup.
- **Strict minimal `caps`:** `core` and `wasm` declare `caps: []`; `cli` declares only `caps: [.Env, .Stdio]` (no `.Fs`, `.Net`, or `.Process`).
