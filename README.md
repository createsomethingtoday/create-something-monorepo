# CREATE SOMETHING

## Give your agents something to watch.

**Clone a reference company. Break an update. Watch the agents recover.**

Brindlewick Games is our fictional reference studio building *Lanternwake* — one concrete example of CREATE SOMETHING’s operating model, where we build custom systems and agents that teams run in Substrate Blood. Your first shift starts with a player report. A boat follows yesterday’s winning route and the last beacon stays dark.

[![Harbor Run in Lanternwake. Two beacons are lit and the third is dark.](docs/company-workshop/harbor.png)](https://createsomething.agency/#harbor-run)

[Watch the 37-second film](https://createsomething.agency/_astro/Brindlewick-Substrate-Blood.mp4) · [Run the browser replay](https://createsomething.agency/#harbor-run) · [Download Brindlewick for Mac](https://createsomething.agency/_astro/Brindlewick-Substrate-Blood.zip) · [Configuration only](https://createsomething.agency/_astro/Brindlewick-config.zip)

### Take the next shift

On a Mac with Substrate Blood build 198 or later and system jq, open **Brindlewick.command** in the full download, or run this from a checkout.

```sh
cd examples/substrate-brindlewick
./brindlewick scan
./brindlewick inbox
./brindlewick update
./brindlewick replay
```

1. **Watch** reads the log. Build 1.1 lit two of three beacons in 12 ticks. At tick 11 the boat passed exactly one tile from the tower.
2. **Recovery** restores local build 1.0 and replays the same inputs. Three lights. The team can now test 1.2 with the update command above or choose **Manage → Try update 1.2 → Run now** in the app.
3. **Studio** reads [three sample player requests](examples/substrate-brindlewick/feedback.json). Two players want to make challenges. One wants to race a friend’s route. Would you invite players to design next week’s course?

![Substrate Blood Activity inbox with Studio, Recovery and Watch notifications from the local replay](docs/company-workshop/inbox.jpg)

### Build your own recurring check

| Responsibility | Where to start |
| --- | --- |
| Define a regression | Change the [course](examples/substrate-brindlewick/engine/game.jq) and inspect the [movement and lighting rules](examples/substrate-brindlewick/engine/kernels.jq). |
| Bound a repair | Follow the [runtime](examples/substrate-brindlewick/engine/runtime.jq) from a failed replay through a verified rollback. Try an unfamiliar log in a disposable copy. |
| Decide when to interrupt | Read the [watch loop](examples/substrate-brindlewick/brindlewick) and the [agent jobs](examples/substrate-brindlewick/config/automations.json). |

The demo uses local scripts and synthetic data. Keep the launcher open for alerts. All four schedules ship paused. No agent writes a patch, publishes a release or contacts players. The configuration ZIP needs the scripts in the full workspace.

[Run the studio](examples/substrate-brindlewick/README.md) · [Follow the replay](docs/company-workshop/STORYBOARD.md) · [Plan the next experiment](docs/company-workshop/OPERATIONS.md)

### Where to go next

[Explore the workshop](https://createsomething.space/) · [Build a guided exercise](https://learn.createsomething.space/) · [Read the research](https://createsomething.io/) · [Find a playbook](https://createsomething.ltd/) · [Map a task with us](https://createsomething.agency/book)

### How we work

- [Trace the alert from input to decision](docs/company-workshop/OPERATIONS.md) and explore six departments.
- [Check what an outsider can run](docs/company-workshop/AUDIT.md), including prerequisites and private dependencies.
- [Browse the skill library](docs/SKILL_LIBRARY.md) or [build an MCP server](scripts/create-mcp.ts).

### Develop the platform

This monorepo brings together TypeScript and the **Blood** language across 3D models, renderings, games, apps, websites, algorithms, agent harnesses, MCP services, and client integrations — the operating model we run ourselves and package for others to adopt. See the [setup instructions](#getting-started), [documentation map](docs/README.md), [MCP thesis](docs/MCP_FIRST_THESIS.md) and [three-tier framework](docs/THREE_TIER_FRAMEWORK.md).

## Workspace Model

The workspace is organized into five lanes defined in [config/workspace-lanes.json](./config/workspace-lanes.json):

- `platform`: shared MCP substrate, hub infrastructure, policy engines, orchestration
- `product`: first-party apps and design system packages such as `canon`, `tufte`, `io`, `space`, `agency`
- `services`: deployable MCP servers, workers, admin surfaces, service packages
- `clients`: tenant-specific packages and partner integrations
- `labs`: experiments, tools, scaffolds, and other non-core packages

The `pnpm` workspace membership lives in [pnpm-workspace.yaml](./pnpm-workspace.yaml). Lane-aware root commands are powered by [scripts/workspace-lane-run.mjs](./scripts/workspace-lane-run.mjs).

## Repository Shape

```text
create-something-monorepo/
├── apps/                  # Polyglot apps such as Meeting Capture
├── packages/              # Workspace packages and nested workers/extensions
├── config/                # Hub config and workspace lane metadata
├── docs/                  # Strategy, policy, runbooks, internal context
├── scripts/               # Root orchestration and verification scripts
├── specs/                 # Specs and design notes
├── package.json           # Root command surface
└── pnpm-workspace.yaml    # Workspace package globs
```

## Getting Started

### Prerequisites

- Node.js 20+
- `pnpm` 9+

### Install

```bash
git clone https://github.com/createsomethingtoday/create-something-monorepo.git
cd create-something-monorepo
pnpm install
```

### Worktree Bootstrap

For repo worktrees under this folder, use the repo bootstrap instead of relying on
whatever global Node or pnpm happens to be installed:

```bash
pnpm bootstrap:worktree
```

This wrapper ensures the worktree uses the repo-pinned Node from [.nvmrc](./.nvmrc)
and the pinned pnpm version from [package.json](./package.json). It then runs the
same lockfile-aware workspace install used by Ona bootstrap, which makes local
tooling such as `pnpm exec tsc` and `pnpm exec tsx` available in the worktree.

If your host runtime already matches the repo pins, it runs `./.ona/scripts/bootstrap.sh`
directly. If not, it falls back to [`./scripts/ona-bootstrap-local.sh`](./scripts/ona-bootstrap-local.sh)
and uses the repo-cached toolchain without changing your global Node install.

### Development

```bash
# Product surfaces
pnpm dev
pnpm dev:product

# Service packages and workers
pnpm dev:services

# Broader workspace lanes
pnpm dev:platform
pnpm dev:clients
pnpm dev:labs

# Default active lanes together
pnpm dev:all
```

### Quality Gates

```bash
# Default lanes: platform + product + services
pnpm build
pnpm check
pnpm test

# Include clients and labs when needed
pnpm check:all
pnpm test:all

# Lane-specific execution
pnpm build:services
pnpm check:clients
pnpm test:labs
```

### Meeting Capture

Meeting Capture is a SwiftPM app under [apps/meeting-capture](./apps/meeting-capture).

```bash
pnpm meeting-capture:build
pnpm meeting-capture:install
pnpm meeting-capture:install:user
```

## Working In The Repo

- Read [AGENTS.md](./AGENTS.md) before making coordinated changes.
- Treat `docs/` as the system of record for architecture, policy, and runbooks.
- Use `pnpm exports` to verify package exports before assuming symbol names.
- Prefer lane commands over broad recursive commands when running checks locally.

## Selected Packages

- [packages/canon](./packages/canon): design system and shared UI primitives
- [packages/tufte](./packages/tufte): information design and visualization layer
- [packages/cs-mcp-hub](./packages/cs-mcp-hub): local hub runtime
- [packages/cs-mcp-hub-remote](./packages/cs-mcp-hub-remote): remote hub control plane
- [packages/mcp-core](./packages/mcp-core): MCP shared primitives
- [packages/mcp-authz](./packages/mcp-authz): authorization and policy support
- [packages/create-something-mcp](./packages/create-something-mcp): deployable service package
- [packages/agency](./packages/agency): first-party service/product surface

## Pi Packages

Publishable [Pi](https://pi.dev) coding agent packages that deliver CREATE SOMETHING's framework and governance as installable agent knowledge:

| Package | Install | Purpose |
|---------|---------|--------|
| [@createsomething/pi-three-tier-framework](./packages/pi-three-tier-framework) | `pi install npm:@createsomething/pi-three-tier-framework` | Three-Tier Framework skills and prompts |
| [@createsomething/pi-policy-os](./packages/pi-policy-os) | `pi install npm:@createsomething/pi-policy-os` | Policy OS governance starter |
| [@create-something/pi-halfdozen](./packages/pi-halfdozen) | Private | Half Dozen client fleet knowledge |
| [@create-something/pi-webflow](./packages/pi-webflow) | Private | Webflow fleet knowledge |

The project-local `.pi/` directory provides the full development harness configuration. See [AGENTS.md](./AGENTS.md) and [docs/AGENCY_CODEX_VECTOR_STRATEGY.md](./docs/AGENCY_CODEX_VECTOR_STRATEGY.md).

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). At minimum, run the relevant lane checks for the code you changed.
