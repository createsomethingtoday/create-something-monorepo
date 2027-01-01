# What can a stranger run?

January 1, 2027 · public base `107043619b8bb9ba5d46147d6a2b6980c8586f12` plus this workshop. These findings cover the entry points below. They do not certify every package, client deployment or live service.

## What can I actually run?

The original baseline predates Acme. Use [the example in this repository](../../examples/substrate-acme/README.md) or [download the workspace](https://createsomething.agency/_astro/v1-Acme-Substrate-Blood.zip). The separate Substrate Blood application is required for the alert loop and is not redistributed.

| Entry | Check | Boundary |
| --- | --- | --- |
| Native UI | Open Acme.command and inspect the two local profiles. Choose Inbox, Manage, Prepare the reply and Run now. Reopen Inbox and check the unsent draft. | Requires the installed Mac app. No chat setup or schedule activation. |
| [Standalone workspace](../../examples/substrate-acme/README.md) | On macOS with Substrate Blood build 198 and /usr/bin/jq, use `./verify`. | Local synthetic orders. No app account or model needed. |
| [Native manifest](../../examples/substrate-acme/config/automations.json) | `./acme setup` imports three paused jobs. `./acme watch` dispatches the two alert jobs in the example store. | Foreground polling and native Activity inbox alerts. No system push or connected model. |
| [Bot profiles](../../examples/substrate-acme/config/bots/README.md) | Preview both archives and check that they are inactive with no connectors or schedules. | Actual import, permissions and model behavior untested. |
| [Blood source](../../examples/substrate-acme/native/README.md) | Build and test with Blood 0.0.30, then run on a fresh fixture. | Optional cross-check. The app and compiler are separate. |
| [Film frames](STORYBOARD.md) | Compare the captured finding and draft with the native Activity inbox. | The 37-second film uses edited captures of synthetic orders. |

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

Unzip in a fresh folder and run `./verify`. It uses disposable data and a dedicated Substrate store. Check one repeated row, one current draft, dismissal, conflicting amounts, stale evidence and a quiet clean file. Never copy an existing store into the archive.
