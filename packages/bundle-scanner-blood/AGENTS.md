This is a Blood workspace (`workspace.blood` + `core/`, `cli/`, `wasm/`).
Requires Blood `0.0.25` (use `$HOME/.blood/toolchains/v0.0.25/blood` directly if your default toolchain differs).
Run `blood guide` for syntax/laws, `blood guide std` for typed stdlib signatures, and `blood guide list` for all topics.
Run `blood check`, `blood lint`, and `blood test` after edits (auto-syncs disk).
Keep `caps` strictly minimal (`[]` for `core` and `wasm`, `[.Fs, .Env, .Stdio, .Clock]` for `cli`) and avoid unaudited crypto (`std.crypto`, BLAKE3, `pkg/tls`).
