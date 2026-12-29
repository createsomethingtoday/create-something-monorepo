# Render Pipeline (Blood Phase 1 Shadow/Parity Pilot)

**Deterministic architectural SVG generation, render-recipe normalization, ControlNet prompt helpers, and glTF 2.0 binary (`GLB`) export & inspection — implemented in Blood `v0.0.25` (native CLI + `wasm32-unknown-unknown` cdylib).**

This is the Phase 1 shadow/parity port of the deterministic kernel of [`packages/render-pipeline`](../render-pipeline) tracked under Linear issue **CRE-2971** and authorized under the Blood phased adoption ADR.

## Measured Benchmarks (`blood 0.0.25`, Apple Silicon macOS arm64)

| Metric | Measurement |
|---|---|
| **Cold `blood check` (fresh store)** | **0.674s** (`ok: check`, 3 workspace packages) |
| **Cached `blood check`** | **0.010s – 0.012s** |
| **`blood lint`** | **0.012s**, **0 findings** |
| **`blood test`** | **21/21 passed** (17 unit / `MemFs` / `Clock.Fixed` / Wasm tests + 4 seeded `std.Tape` property tests × 8 cases each) |
| **Native CLI release build** (`blood build render_pipeline_cli.main --release`) | **0.318s**, **765,618 bytes (~748 KB)** |
| **Wasm cdylib build** (`blood build render_pipeline_wasm --target wasm32-unknown-unknown --emit cdylib`) | **0.476s**, **576,346 bytes (~563 KB)** |
| **Wasm cdylib size-optimized** (`--opt z`) | **0.753s**, **254,240 bytes (~248 KB)** |
| **Differential Oracle** (`node tools/compare-oracle.mjs`) | **66/66 checks passed, 0 diffs** (including byte-for-byte identical **7,856-byte** Threshold Dwelling Rev 0.8 massing GLB) |
| **External Blood dependencies** | **0** (pure Blood `std` only; builds completely offline) |
| **Compile-time Capabilities** | `core` & `wasm`: `caps: []`; `cli`: `caps: [.Fs, .Env, .Stdio, .Clock]` (zero `.Net`, zero `.Process`) |

## Honest Scope Boundary

This Blood workspace ports **only the pure, deterministic core** of `packages/render-pipeline`:

- **Included (0-diff parity verified against TypeScript):**
  - `floor_plan_svg.blood`: `generateFloorPlanSvg` (ControlNet white/black and Canon black/white palettes, zones, dashed overhangs with multiline labels, exterior/interior walls, columns, horizontal/vertical doors & windows, multiline room labels, entry arrow, north arrow, and exact ECMAScript `Number::toString` formatting).
  - `section_svg.blood`: `generateSectionSvg` and `generateRoomSectionSvg` (all cuts `A-A`/`B-B`/`C-C`, height zones, sloped/stepped transitions, ground/ceiling/roof slabs, openings, wall/column intersection detection, dimension markers, scale bar, Canon vs ControlNet palettes).
  - `controlnet.blood`: `MATERIAL_PRESETS`, `LIGHTING_PRESETS`, `ANGLE_PRESETS`, `THRESHOLD_DWELLING_ROOMS`, `recommendModel`, `buildPrompt`, and `getConditioningScale`.
  - `contract.blood`: `normalizeRenderRecipe` (every validation check), `serializeRenderRecipe` (lexicographically key-sorted canonical JSON matching JS byte-for-byte), and `createRenderReceipt` (budget checks & pass logic).
  - `glb.blood`: Binary glTF 2.0 (`GLB`) parser & inspector matching `inspectGlb` (magic/version/length/JSON-chunk validation, counts across primitive modes 4/5/6, `embeddedImageBytes`, `generator`, and budget `recommendations`) plus the deterministic Threshold Dwelling Rev 0.8 massing GLB exporter matching `createThresholdDwellingMassingGlb` byte-for-byte (7,856 bytes).
- **Intentionally outside this pure Blood native/Wasm kernel (retained in TypeScript / host runtime):**
  - **PNG rasterization** (`@resvg/resvg-js`, `@resvg/resvg-wasm`, `sharp`)
  - **Three.js WebGL/WebGPU browser render host** (`packages/render-pipeline/web-render/`)
  - **Disabled Replicate API wrappers** (`src/replicate.ts`, external network I/O)

## Security & ADR Compliance

- **Zero unaudited cryptography or TLS:** Per ADR, this workspace never imports Blood's unaudited `std.crypto`, BLAKE3, or `pkg/tls`.
  - `contract.blood` validates 64-character lowercase hex `sourceSha256` / `recipeHash` inputs supplied by the host/caller and offers a tagged non-cryptographic FNV-1a-64 structural digest (`fnv1a64:<16-hex>`).
  - `glb.blood` emits `digestAlgorithm: "fnv1a-64"` and `structuralDigest: "fnv1a64:<16-hex>"` in `GlbInspection` rather than computing SHA-256 via unaudited crypto.
- **Strict minimal capabilities:**
  - `render_pipeline_core`: `caps: []`
  - `render_pipeline_wasm`: `caps: []` (linear-memory `@export` FFI only; no host imports)
  - `render_pipeline_cli`: `caps: [.Fs, .Env, .Stdio, .Clock]` (no `.Net`, no `.Process`)
- **Zero external dependencies:** Pure Blood `std` only so CI and local checks compile offline in `< 1s`.

## Workspace Layout

```text
packages/render-pipeline-blood/
├── workspace.blood             # Members: ["core", "cli", "wasm"]
├── core/
│   ├── package.blood           # name: "render_pipeline_core", caps: []
│   ├── format.blood            # ECMA-262 JS-exact f64 formatting, JSON string escaping, FNV-1a-64 digest, hex/URI checks
│   ├── floor_plan_svg.blood    # FloorPlanData JSON parser, generate_floor_plan_svg, Rev 0.8 canonical plan
│   ├── section_svg.blood       # SectionData JSON parser, generate_section_svg, generate_room_section_svg
│   ├── controlnet.blood        # Presets, THRESHOLD_DWELLING_ROOMS, recommend_model, build_prompt, get_conditioning_scale
│   ├── contract.blood          # normalize_render_recipe, serialize_render_recipe, create_render_receipt
│   ├── glb.blood               # inspect_glb_bytes + create_threshold_dwelling_massing_glb
│   └── core_tests.blood        # Seeded std.Tape property tests
├── cli/
│   ├── package.blood           # name: "render_pipeline_cli", caps: [.Fs, .Env, .Stdio, .Clock]
│   ├── main.blood              # Native CLI (floor-plan, section, inspect-glb, massing-glb, normalize-recipe, receipt, prompt, version, help)
│   └── main_tests.blood        # MemFs + Clock.Fixed + Stdio.Capture tests
├── wasm/
│   ├── package.blood           # name: "render_pipeline_wasm", caps: []
│   └── lib.blood               # wasm32-unknown-unknown cdylib exports over linear memory
└── tools/
    └── compare-oracle.mjs      # Differential parity oracle (TypeScript vs Blood CLI + Wasm)
```

## Quick Start

Requires Blood `0.0.25` (invoke `$HOME/.blood/toolchains/v0.0.25/blood` directly if your default toolchain is pinned to another version):

```bash
cd packages/render-pipeline-blood
BLOOD="${BLOOD_BIN:-$HOME/.blood/toolchains/v0.0.25/blood}"

$BLOOD check
$BLOOD lint
$BLOOD test

# Build native CLI (to /tmp to keep worktree clean)
$BLOOD build render_pipeline_cli.main --release -o /tmp/render-pipeline-blood

# Build wasm32 cdylib
$BLOOD build render_pipeline_wasm --target wasm32-unknown-unknown --emit cdylib -o /tmp/render-pipeline.wasm

# Run differential parity oracle (TypeScript vs Blood CLI + Wasm)
BLOOD_CLI=/tmp/render-pipeline-blood BLOOD_WASM=/tmp/render-pipeline.wasm node tools/compare-oracle.mjs
```

### CLI Commands

```bash
render-pipeline-blood floor-plan <plan.json> [--canon] [--font <family>]
render-pipeline-blood section <section.json> [--section <id>] [--room <name>] [--canon] [--font <family>] [--scale <n>] [--no-dimensions] [--hatching]
render-pipeline-blood inspect-glb <file.glb>
render-pipeline-blood massing-glb <out.glb> [--plan <plan.json>]
render-pipeline-blood normalize-recipe <recipe.json>
render-pipeline-blood receipt <input.json>
render-pipeline-blood prompt [--material M] [--lighting L] [--angle A] [--room R] [--details D] [--input-type T] [--quality Q]
render-pipeline-blood version
render-pipeline-blood help
```

### WebAssembly Exports (`wasm32-unknown-unknown` cdylib)

Each slice parameter lowers to `(ptr: u32, len: u32)` in exported linear `memory` (allocate/free scratch buffers via `blood_alloc(len, 16)` / `blood_free(ptr, len)`, and call `__wasm_call_ctors()` once if exported):

- `floor_plan_svg(plan_ptr, plan_len, canon, out_ptr, out_cap) -> i32`
- `section_svg(sec_ptr, sec_len, id_ptr, id_len, canon, out_ptr, out_cap) -> i32`
- `room_section_svg(sec_ptr, sec_len, room_ptr, room_len, canon, out_ptr, out_cap) -> i32`
- `normalize_recipe(recipe_ptr, recipe_len, out_ptr, out_cap) -> i32`
- `render_pipeline_version(out_ptr, out_cap) -> i32`

Return values: `>= 0` bytes written to `out`, `-1` invalid UTF-8 / JSON / contract error, `-2` output buffer too small.
