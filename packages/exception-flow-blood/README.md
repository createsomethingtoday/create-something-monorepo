# Exception Flow (Blood Phase 1 Deterministic Timeline & Canon SVG Renderer)

**Pure Blood `v0.0.25` deterministic timeline, frame evaluator, 1920x1080 Canon SVG frame exporter, and Bloodshot-compatible storyboard descriptor port of [packages/exception-flow-video](../exception-flow-video).**

Implemented under Linear issue `CRE-2971`.

## Honest Pipeline Scope & Status

- **`packages/app-system-flow-video` does not exist on `origin/main`**; this package ports `packages/exception-flow-video` (`src/flow.ts` + `src/ExceptionFlow.tsx`), preserving `AS_OF`, `FPS` (30), `TOTAL_SECONDS` (73 / 2,190 frames), `palette`, all 8 `scenes`, full `copy`, and all 10 verified Airtable `automations` verbatim.
- **MP4 encoding & GPU rendering** await `anomalyco/bloodshot` pipeline integration (actively benchmarked in a sibling rendering thread). Until that integration lands, `packages/exception-flow-video` remains the Remotion MP4 producer while `packages/exception-flow-blood` provides deterministic frame evaluation, crisp 1920x1080 dark-mode Canon SVG stills, and the `bloodshot.storyboard.v1` JSON descriptor.

## Measured Benchmarks (Blood `v0.0.25`, Apple Silicon)

| Metric | Measured Result |
|---|---|
| **`blood check` (cold / cached)** | **0.38s** / **0.01s** |
| **`blood lint`** | **0 lint findings** |
| **`blood test`** | **7 passed** (0 failed, 0 refused; includes exhaustive 2,190-frame check + `std.Tape` property test + `MemFs` storyboard test + subtitle wrap test) |
| **`blood build --release`** | **0.77s** |
| **Release Binary Size** | **425 KB** (435,121 bytes) |
| **Oracle Parity (`tools/compare-oracle.mjs`)** | **37/37 checks, 0 differences** vs `packages/exception-flow-video/src/flow.ts` |
| **Source Lines (`.blood`)** | **1,014 lines** (`package.blood`, `flow.blood`, `timeline.blood`, `svg.blood`, `main.blood`) |
| **Compile-time Capabilities** | `caps: [.Env, .Stdio, .Fs]` (zero `.Net`, `.Process`, `.Clock`, external deps, or crypto) |

## Quick Start

```bash
cd packages/exception-flow-blood
BLOOD="${BLOOD_BIN:-$HOME/.blood/toolchains/v0.0.25/blood}"
"$BLOOD" check
"$BLOOD" lint
"$BLOOD" test
"$BLOOD" build --release -o /tmp/exception-flow-blood
BLOOD_BIN=/tmp/exception-flow-blood node tools/compare-oracle.mjs
rm -f /tmp/exception-flow-blood
```

## CLI Usage

```bash
exception-flow-blood info
exception-flow-blood scenes
exception-flow-blood automations
exception-flow-blood frame 720 --json
exception-flow-blood frame 720 --svg > /tmp/frame-720.svg
exception-flow-blood storyboard --out /tmp/storyboard.json
exception-flow-blood version
exception-flow-blood help
```

## Architecture

```text
packages/exception-flow-blood/
├── package.blood             # Manifest (caps: [.Env, .Stdio, .Fs])
├── flow.blood                # Verbatim AS_OF, FPS, palette, 8 scenes, copy, 10 automations
├── timeline.blood            # Cubic ease-out motion math, 0..2189 frame evaluator, storyboard builder + tests
├── svg.blood                 # 1920x1080 dark-mode Canon SVG renderer across all 8 scenes + tests
├── main.blood                # Native CLI (info, scenes, automations, frame, storyboard, version, help)
└── tools/compare-oracle.mjs  # Differential parity oracle vs packages/exception-flow-video/src/flow.ts
```
