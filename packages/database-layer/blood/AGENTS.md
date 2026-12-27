This is the Blood workspace for `create-something/operating-bundle.v1` (`workspace.blood`, three members):

- `core/` (`operating_bundle_core`, `caps: []`): pure Blood parser, `ontology/v1` composition and canonical SHA-256 digest, BFS impact planner, workflow replay simulator, `execution_evidence_graph.v0.1` SHA-256 verifier, recursive zoom resolver, and Atlas/Draw JSON projectors. Zero host access and zero FFI.
- `wasm/` (`operating_bundle_wasm`): `wasm32-unknown-unknown --emit cdylib` wrapper exposing `ob_evaluate`, `ob_plan`, `ob_zoom`, `ob_project_atlas`, and `ob_project_draw` via linear-memory UTF-8 JSON buffers.
- `cli/` (`operating_bundle_cli`): native CLI (`provide { std.sys.Host }`) supporting `check`, `simulate`, `plan`, `zoom`, and `project`.

Commands (run from `packages/database-layer/blood/`):

- `blood check`
- `blood test`
- `blood lint`
- `node wasm/build.mjs --compile` (runs check, test, lint, builds `wasm/operating-bundle.wasm`, validates it, and copies it to `packages/database-layer/dist/wasm/` and `packages/mapping-canvas/static/wasm/`)
- `blood build operating_bundle_cli.main -o build/operating-bundle-cli`
