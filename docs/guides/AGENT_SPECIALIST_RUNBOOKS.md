# Agent runbooks for Atlas Studio and Pi

## Atlas Studio client mapping

When a client mapping session is requested in Codex, launch the browser portal. It keeps the conversation on the left and opens the canvas in the Codex browser pane.

```sh
pnpm atlas:portal --client "Client" --workflow "Workflow" --owner "Operator"
```

The launcher starts or reuses a detached local server and prints the session URL. Sessions live under `~/Library/Application Support/CREATE SOMETHING/Atlas Studio`. Read `runtime.json` in that directory for the active port and URL. Use `pnpm atlas:desktop:studio` for terminal operations against the same store. Launch the standalone macOS window only when the operator requests it. [Portal and desktop usage](../../apps/atlas-studio-desktop/README.md#codex-browser-portal)

For Atlas/Substrate orientation, use the local wiki search in the [Atlas/Substrate skill](../../.agents/skills/atlas-substrate/SKILL.md), then its index if no passage matches. Verify the cited JSON artifacts. Run `pnpm substrate:agent-wiki:check` when full projection validation is needed. An advice-only lookup can use those sources without starting the portal.

### Template System proposals

Before relying on the CREATE SOMETHING Template System canvas, check its bindings against the repository's production definitions. The heal updates the local session's sync state. Its sources include Wrangler configs, MCP registry entries, Webflow Cloud configs, delivery manifests, policy documents and historical inventory files. Then generate the local proposal.

```sh
pnpm atlas:desktop:studio heal --session <session-id> --profile template-system
pnpm atlas:desktop:studio propose --session <session-id> --profile template-system
```

Review each proposed action in its owning workflow. A `safe` action can become a repo or docs change after normal validation. A `review` action needs operator review and package-local or agent smoke evidence. An `approval` action needs an explicit production promotion path and rollback note.

Record the operator's actual decision locally with `--status approved`, `rejected`, or `proposed`. Export the reviewed plan as Markdown for handoff.

```sh
pnpm atlas:desktop:studio proposal-action --session <session-id> --proposal <proposal-id> --action <action-id> --status <status>
pnpm atlas:desktop:studio proposal-handoff --session <session-id> --proposal <proposal-id>
```

Implement only approved actions within the authorized scope. Pending and rejected actions remain context. Healing and proposal review only update local Atlas state. Deployment, rotating secrets, Airtable writes, production review-status changes and other third-party mutations require separate authority in the owning workflow. [Studio commands](../../packages/interaction-atlas-mcp/src/studio/cli.ts)

## Pi packages

| Package manifest | Scope | Purpose |
| --- | --- | --- |
| [pi-three-tier-framework](../../packages/pi-three-tier-framework/package.json) | Public | Three-Tier Framework as installable agent knowledge |
| [pi-policy-os](../../packages/pi-policy-os/package.json) | Public | Policy OS governance starter with quality gates |
| [pi-halfdozen](../../packages/pi-halfdozen/package.json) | Private | Half Dozen fleet knowledge and client management |
| [pi-webflow](../../packages/pi-webflow/package.json) | Private | Webflow fleet knowledge and template review |

The two public packages introduce developers to CREATE SOMETHING's work and can lead to Agency engagements. Project-local Pi settings load skills and prompts from all four package directories and also list the shared Claude skills directory under `skills`. Check the current manifests for package visibility and the settings for discovery. [Pi settings](../../.pi/settings.json) · [Agency distribution strategy](../AGENCY_CODEX_VECTOR_STRATEGY.md)
