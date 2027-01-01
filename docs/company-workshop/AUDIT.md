# What can a stranger run?

## Brindlewick Games

The [standalone example](../../examples/substrate-brindlewick/README.md) requires a Mac with Substrate Blood build 198 or newer and system jq. The app and a production game service are outside the download. The [four jobs](../../examples/substrate-brindlewick/config/automations.json) use local scripts. The browser replay illustrates those builds separately.

Inspect the [runtime](../../examples/substrate-brindlewick/engine/runtime.jq) to see the exact recovery boundary. The sample restores a prewritten version. It cannot diagnose arbitrary crashes or write a new build. The [sample player feedback](../../examples/substrate-brindlewick/feedback.json) cannot establish market demand.

## Other paths checked on the original baseline

These observations are retained from the first workshop audit. They describe separate packages and are not prerequisites for the Substrate Blood download.

| Entry | Local observation | Boundary |
| --- | --- | --- |
| [Skills](../SKILL_LIBRARY.md) | Inspect one folder and its supporting files. | A skill is guidance. Check the host and tool dependencies before adopting it. |
| [Agent wiki](../../packages/database-layer/docs/agent-wiki/README.md) | `node packages/database-layer/scripts/generate-agent-wiki.mjs --check` matched seven files. Fourteen wiki tests passed. | The December 18 snapshot describes recorded topology. It cannot verify live access. |
| [Operating contracts](../openprose/README.md) | With Blood 0.0.30, `bash scripts/openprose.sh check` validated four packages, 33 files, nine test definitions and 36 links. | Structural check only. The host owns execution and permissions. |
| [MCP generator](../../scripts/create-mcp.ts) | A separate public-source subset on Node 26 generated 16 files. The core and starter compiled. The sample stdio server stopped without API_TOKEN. A local dummy value allowed discovery and an empty list result. | A scaffold. Replace the sample data and configure the provider before expecting an integration. |
| [Change evidence](../../scripts/change-evidence/cli.test.mjs) and [screenshot checks](../../scripts/test/marketing-screenshot-image.test.mjs) | The fixture suites passed with 11 and two tests respectively. | Real release authority and image permissions remain separate. |
| [Thesis evidence](../../scripts/thesis-evidence.mjs) | `node scripts/thesis-evidence.mjs check` passed after the manifest and report were refreshed to match the current Practice heading. | The check verifies source references and report consistency. It does not verify live behavior. |

## Recheck a distribution

Extract the full ZIP to a fresh folder. Run `./verify`. Check the failing replay, restored version, human-triggered patch and refusal of altered evidence. Compare the configuration ZIP with the full config directory. Exclude local stores and run history.
