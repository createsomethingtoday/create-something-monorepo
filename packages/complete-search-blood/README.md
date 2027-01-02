# `cs-complete-search` (Blood)

Pure-Blood CLI (`blood 0.0.30`) for hybrid/lexical/semantic repository search against Turbopuffer v2.

## Build & Install

```bash
cd packages/complete-search-blood
blood check && blood test && blood lint
blood build --release complete_search_cli.main -o ~/.local/bin/cs-complete-search
```

## Usage

```bash
cs-complete-search "describe the behavior" --limit 3
cs-complete-search "identity worker" --mode lexical --limit 5
cs-complete-search --path AGENTS.md --limit 3
```

- **Authentication:** reads `~/.config/createsomething/turbopuffer/pilot.key` (or `TURBOPUFFER_API_KEY`, or `--key-file`). Credentials are held in `std.Redacted<str>` and piped to `curl --config -` over stdin so they never appear in process arguments or on disk.
- **Namespace / Revision resolution:** `--namespace` / `--revision` → `CS_COMPLETE_NAMESPACE` / `CS_COMPLETE_REVISION` → `~/.config/createsomething/turbopuffer/active.json` → pinned defaults.
- **Output:** 2-space-indented JSON `{ namespace, revision, hits }` with Reciprocal Rank Fusion (`k = 60`), double weight on exact path matches, `search_text` stripped, and `indexed_at_revision` + `citation` added.
- **Exit codes:** `0` success, `1` runtime/HTTP/auth error, `2` argument error.
