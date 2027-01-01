# OpenProse checks in Blood

Use the [repository guide](../../docs/openprose/README.md) for setup and
the [registry](../../.agents/prose/registry.json) for workflow ownership.
This package targets Blood 0.0.30 with no third-party language dependencies.

| Member | Responsibility | Capabilities |
| --- | --- | --- |
| `core` | Parse the repository Markdown subset and resolve test subjects | None |
| `cli` | Read the registry and authored tree, check dependencies and source drift, emit JSON | Fs, Env, Stdio |
| `staging` | Validate the template-review request and decide individual proposed tool calls | Env, Stdio |

From the repository root, `pnpm openprose:test` checks all members and runs
offline integrations. `pnpm openprose:build` produces ignored local binaries
`openprose` and `staging-policy`. Invoke the former as
`openprose check|catalog|bundle <repository>`. Success exits 0, invalid sources
exit 1 and usage errors exit 2. JSON exports are withheld on validation errors.

The [staging runner](../../.agents/prose/bin/template-review-run.sh) supplies
a fresh run directory, a restricted host and atomic assignment permits.
See the [staging limits](../../.agents/prose/src/template-review/README.md#write-boundary)
before qualifying a host. A policy response describes one proposed action.
It cannot establish live approval, successful execution or delivery.
