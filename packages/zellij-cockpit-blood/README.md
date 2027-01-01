# CREATE SOMETHING Zellij Cockpit (Blood Phase 1 Shadow Core)

**Pure Blood `v0.0.30` port of the Zellij cockpit state machine, atomic cache persistence, terminal control-character sanitizer, and exact 14-line frame renderer.**

This is the Phase 1 shadow/parity port of [packages/zellij-cockpit](../zellij-cockpit) under Linear issue `CRE-2971`.

## Honest WASI ABI Status (`zellij-tile = "=0.44.0"`)

Zellij 0.44 loads sidebar plugins exclusively through the `zellij-tile = "=0.44.0"` Rust protobuf WASI host ABI (`wasm32-wasip1`, host imports such as `request_permission`, `subscribe`, `focus_terminal_pane`, `get_plugin_ids`, and protobuf-encoded `Event`/`PipeMessage` frames over WASI).

Because no Blood `zellij-tile` 0.44 protobuf WASI binding exists yet:
- **`packages/zellij-cockpit` remains the deployed Zellij WASM plugin.**
- **`packages/zellij-cockpit-blood` owns the verified Blood state/render core**, tested for 100% byte-for-byte parity with `packages/zellij-cockpit/src/main.rs` across all five terminal states (`Permission needed`, `No worker assigned`, `Worker missing`, `Worker exited`, `Connected`), `task_key` validation, pipe updates, atomic cache writes, pane-ID cache hydration invariants, and Unicode/C0/DEL/C1 control-character sanitization.

## Measured Benchmarks (Blood `v0.0.25`, Apple Silicon)

| Metric | Measured Result |
|---|---|
| **`blood check` (cold / cached)** | **0.28s** / **0.00s** |
| **`blood lint`** | **0 lint findings** |
| **`blood test`** | **8 passed** (0 failed, 0 refused; includes `MemFs` + `std.Tape` property test) |
| **`blood build --release`** | **0.75s** |
| **Release Binary Size** | **344 KB** (352,593 bytes) |
| **Oracle Parity (`tools/compare-oracle.mjs`)** | **17/17 checks, 0 differences** |
| **Source Lines (`.blood`)** | **834 lines** (`package.blood` + `cockpit.blood` + `main.blood`) |
| **Compile-time Capabilities** | `caps: [.Fs, .Env, .Stdio]` (zero `.Net`, `.Process`, `.Clock`, external deps, or crypto) |

## Quick Start

```bash
cd packages/zellij-cockpit-blood
BLOOD="${BLOOD_BIN:-$HOME/.blood/toolchains/v0.0.30/blood}"
"$BLOOD" check
"$BLOOD" lint
"$BLOOD" test
"$BLOOD" build --release -o /tmp/zellij-cockpit-blood
BLOOD_BIN=/tmp/zellij-cockpit-blood node tools/compare-oracle.mjs
rm -f /tmp/zellij-cockpit-blood
```

## CLI Usage

```bash
zellij-cockpit-blood render --allowed --present --pane-id 7 --issue CRE-2971 --title "Verify parity" --agent-state editing --evidence "checks pass"
zellij-cockpit-blood pipe --name create-something-task --payload '{"issue":"CRE-2971","title":"Updated","pane_id":9}' --task-key cre-2971 --cache-root /tmp/cache --json
zellij-cockpit-blood clean-line $'a\x1bb\nc' 10
zellij-cockpit-blood version
zellij-cockpit-blood help
```

## Architecture

```text
packages/zellij-cockpit-blood/
├── package.blood             # Manifest (caps: [.Fs, .Env, .Stdio])
├── cockpit.blood             # Task/State/PipeMessage/Event machine, cache IO, clean_line, 14-line render + tests
├── main.blood                # Native CLI (render, pipe, clean-line, version, help)
└── tools/compare-oracle.mjs  # Differential parity harness vs packages/zellij-cockpit/src/main.rs
```
