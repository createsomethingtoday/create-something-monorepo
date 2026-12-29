# Project MCP profiles

The root `.mcp.json` supplies Mobbin, Stripe, Context7 and Linear. Each file
here adds one integration. Use the client’s additional MCP configuration
option from the repository root. For example, with Claude Code, run
`claude --mcp-config config/mcp-profiles/webflow.json`. For a client with
one configuration file, merge just the selected `mcpServers` entry into a
private copy of the root config. Never replace a same-name entry silently.

| Profile | Before loading |
| --- | --- |
| [Webflow](webflow.json) | Build with `pnpm --filter @create-something/webflow-mcp build` and confirm `packages/webflow-mcp/dist/index.js` exists. |
| [YouTube sync](half-dozen-youtube-sync.json) | **Hold.** Verify deployed transport enforcement and channel scope before use. |
| [Notion](notion-halfdozen-create-something.json) | **Hold.** Verify deployed transport enforcement and both workspace scopes before use. |
| [Morgan](morgan-c3-management.json) | Supply `CS_HUB_MORGAN_YOUNG_C3_MANAGEMENT_API_TOKEN` through the client's secret environment. |
| [Postman](postman.json) | Supply `POSTMAN_API_KEY` through the client's secret environment. |

For bearer profiles, use a client that expands environment placeholders.
Keep credentials out of files. Check the server list and account in a fresh
session before using tools. Stop if the identity or destination differs.
Existing automation that relied on root discovery needs the corresponding
profile at launch. To roll back, remove profile arguments and restore the
prior root config together. Leave per-user and plugin settings intact.

## Authentication checks

Keep OAuth for interactive Linear sessions. For an operator with an authorized
`LINEAR_API_KEY`, use [the Linear alternative](../mcp-auth/linear.json) instead
of the OAuth entry. The following isolated check loads only Linear and Morgan.
Supply the two variables through the approved secret manager before launch.
Morgan requires its dedicated production Hub credential for this endpoint.
Do not pass a missing-key message, an empty value or a development substitute.

```sh
claude --strict-mcp-config --mcp-config config/mcp-auth/linear.json config/mcp-profiles/morgan-c3-management.json
```

Verify the account and scope before performing work. The project default
remains OAuth. See [Linear authentication](https://linear.app/docs/mcp).
For Stripe use OAuth in the intended account and mode. For Postman use a
scoped API key. Never commit keys or copy tokens from another client.

## Notion and YouTube hold

An anonymous client could list both catalogs on December 29, 2026. Listing
alone cannot establish read or write access. Both workers now require a
nonblank `MCP_BEARER_TOKEN` in source. The live bindings and revisions
remain unverified. Keep both profiles out of automatic launchers.

| WORKWAY worker | Client and Hub environment variable |
| --- | --- |
| `halfdozen-notion-mcp` | `HALFDOZEN_NOTION_BEARER_TOKEN` |
| `halfdozen-youtube-sync-mcp` | `HALFDOZEN_YOUTUBE_SYNC_MCP_BEARER_TOKEN` |

Use a separate high-entropy secret per worker. Verify its destination in the
vault before binding it. Never reuse a Notion integration key, a webhook
secret or a credential from another tenant. A valid bearer grants access to
the worker's tools. It does not implement per-user or per-workspace roles.

Run `node --test scripts/test/halfdozen-transport.test.mjs` with workspace
dependencies installed. The local Workers must reject missing configuration
(503) and missing or incorrect credentials (401) on both transports, and
accept a valid MCP initialization. Test fixtures never perform a sync.

Before activation, verify the WORKWAY account and current revisions, then
coordinate the matching Hub and direct-client secrets. The Notion code is
shared across tenants. Verify the binding separately before promoting any
other instance. Confirm anonymous denial and authenticated discovery on
each deployed host. Use non-production fixtures for tenant and write checks.
If verification fails, keep access closed and restore only a known protected
revision. Do not roll back to anonymous access.
