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
| [YouTube sync](half-dozen-youtube-sync.json) | Confirm the Half Dozen workspace and channel. |
| [Notion](notion-halfdozen-create-something.json) | Confirm the Half Dozen and CREATE SOMETHING workspace scope. |
| [Morgan](morgan-c3-management.json) | Supply `CS_HUB_MORGAN_YOUNG_C3_MANAGEMENT_API_TOKEN` through the client's secret environment. |
| [Postman](postman.json) | Supply `POSTMAN_API_KEY` through the client's secret environment. |

For the two bearer profiles, use a client that expands environment placeholders.
Keep credentials out of files. Check the server list and account in a fresh
session before using tools. Stop if the identity or destination differs.
Existing automation that relied on root discovery needs the corresponding
profile at launch. To roll back, remove profile arguments and restore the
prior root config together. Leave per-user and plugin settings intact.
