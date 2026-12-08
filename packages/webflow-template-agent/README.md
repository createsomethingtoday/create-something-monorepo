# Template agent telemetry snapshots

The existing hourly alert scan completes before optional snapshot work. Set
`GITHUB_SNAPSHOT_TOKEN` only when publishing aggregate telemetry to the configured
GitHub repository is intended. `GITHUB_SNAPSHOT_REPO` defaults to
`createsomethingtoday/template-chat-telemetry`; its value must be an owner/repo
pair. No token means no additional query or GitHub request.

Snapshot queries and each GitHub request have a ten-second timeout. Only a 404
read permits creating a new file; an existing file requires its returned blob SHA.
Failed reads, invalid responses and write conflicts fail the optional publisher
without suppressing the already-completed alert scan. Existing alert delivery and
cooldown behavior remain unchanged. No new cron is introduced.

Run `pnpm --filter @create-something/webflow-template-agent check` for typechecking
and fixture-only tests. Tests never send Slack messages or write a GitHub file.

## Deploy

`pnpm run deploy` first runs `pnpm run preflight`. The preflight sends the Worker's
real request shape to the model API with a one-token answer, and stops the deploy
when the API rejects it. The call is billed (a few cents). It needs
`OPENROUTER_API_KEY`, so run the deploy under `infisical run`.
`SKIP_MODEL_PREFLIGHT=1` deploys without the check.

The model is reached through OpenRouter's Anthropic Messages route
(`https://openrouter.ai/api`). The Worker secret is `OPENROUTER_API_KEY`, and
`ANTHROPIC_MODEL` holds an OpenRouter model id. OpenRouter keeps `strict` on the
tools only when the request carries the `structured-outputs-2025-11-13` beta
header, which the Worker sets.

The hourly scan asks OpenRouter's free key route whether the key still works and
has credit left (A8). It reports when no turn completed in 24 hours while turns
were attempted (A7). `/telemetry/summary` lists the active findings in `alerts`.

## Failed turns

A turn that the model API rejects before any output is charged only what earlier
steps of that turn used. Every other failure keeps the full reservation, because
its real cost is unknown and the daily budget must still hold.
