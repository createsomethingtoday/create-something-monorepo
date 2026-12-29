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

For the two bearer profiles, use a client that expands environment placeholders.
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
alone cannot establish read or write access. In this checkout the YouTube
transport guard requires a configured bearer, while the Notion guard allows
requests when its binding is absent. The deployed bindings and revisions
were not verified. Keep both profiles out of automatic launchers.

Before enabling either profile, verify the deployed revision and binding in
the owning account, require authentication on both transports and provision
the intended client through a secret manager. Confirm anonymous requests
are denied and a scoped client can read an approved synthetic fixture.
Use a non-production fixture for cross-workspace denial and write checks.
