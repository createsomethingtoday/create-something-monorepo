# Agent Principles & Workflow

For marketing, development, socials, and future casting, start with [How CREATE SOMETHING works](docs/COMPANY_OPERATING_WIKI.md).

## Repository context search

When investigating behavior, ownership, or a flow across packages, make your first
source lookup a hybrid search: `cs-complete-search "describe the behavior" --limit 3`.
Open the relevant path in the current checkout and verify the implementation before
citing or editing it. Each search hit identifies the indexed Git revision. Use
`rg` for a known symbol, read a known path directly, and fall back to local search
if the command is unavailable or the snapshot misses newer work. Use the dedicated
Atlas/Substrate reader below for topology and readiness questions.

## Atlas/Substrate agent context

For Atlas/Substrate orientation, use the shared repository skill at
`.agents/skills/atlas-substrate/SKILL.md` (also exposed under `.claude/skills`).
For committed-main context on a Mac with the scheduled reader installed, start with `~/.local/bin/atlas-context search "your question"`. Resolve its relative citations under the checkout printed by `~/.local/bin/atlas-context --root`. For checkout-specific work, or on machines without that reader, start with `node packages/database-layer/scripts/atlas-context.mjs search "your question"`.
Load the cited domain module, then inspect its canonical source. Search is local and bounded. Changed local artifacts automatically refresh only
the ignored wiki/index cache; no model evaluation or external refresh runs.
Context is descriptive evidence, not action permission. See
`docs/guides/ATLAS_SUBSTRATE_AGENT_CONTEXT.md` for freshness and access boundaries.


For Paperclip work, use `.agents/skills/paperclip-instance-operations/SKILL.md` and `docs/guides/PAPERCLIP_INSTANCE_OPERATING_MODEL.md`. The `create-something` instance is the monorepo home; the client-agent pilot is separate. Paperclip issue numbers overlap across instances, so include the instance or URL in handoffs.

This repository uses **Linear** for agent-native coordination.

Important: Linear is now the source of truth for tracked work, ownership, status, and evidence. The previous local and remote Loom queues were migrated into Linear under the `Loom to Linear Coordination Migration` project. Preserve original `lm-*` IDs in Linear issue descriptions for traceability only; do not create new Loom work.

Core Linear commands:

```bash
pnpm bootstrap:worktree
pnpm linear:ready
pnpm linear:list -- --status open --label code-quality
pnpm linear:create -- --title "..." --description "..." --label code-quality
pnpm linear:claim -- --issue CRE-123
pnpm agent:claim-worktree -- --issue CRE-123
pnpm linear:done -- --issue CRE-123 --evidence "..."
```

The Linear wrapper expects `LINEAR_API_KEY` in the environment. Keep the key in Infisical or another secret manager, not in repo files.

Do not use `lm`, local `.loom`, or `pnpm loom:*` for new coordination. If legacy Loom evidence is needed, read it as historical migration context and mirror the finding into the relevant Linear issue.

## What this repo is

CREATE SOMETHING builds the connectivity and control layer between tools and AI.

- **Core thesis**: MCP consumption is commoditized. MCP creation is not.
- **Framework**: all work maps to **Database / Automation / Judgment**
- **Operating rule**: policy is an artifact, not just a prompt

Read these first:

- `docs/README.md` — documentation map
- `docs/MCP_FIRST_THESIS.md` — strategic thesis and packaging
- `docs/THREE_TIER_FRAMEWORK.md` — Database / Automation / Judgment model

## How to navigate

Treat this file as a map, not an encyclopedia.

When you need:

- **Strategy / positioning**: `docs/MCP_FIRST_THESIS.md`, `docs/AGENCY_CODEX_VECTOR_STRATEGY.md`
- **Architecture / governance**: `docs/THREE_TIER_FRAMEWORK.md`, `docs/MCP_HUB_CONTROL_PLANE.md`, `docs/HUB_EXECUTION_GOVERNANCE_PLAN.md`
- **Policy artifacts**: `docs/policies/README.md`
- **Operational runbooks**: runbooks in `docs/` and `docs/guides/`
- **New TypeScript integrations with external calls, retries, or owned resources**: `docs/guides/EFFECT_INTEGRATION_ENGINEERING.md`
- **Client remote support / Grant setup**: read `ops/rustdesk/AGENTS.md`, then `ops/rustdesk/CLIENT-SUPPORT.md`. Complete authorized setup when needed and record device acceptance in the client's Linear issue.
- **Historical context / decisions**: `docs/internal/`

## Working model

Before changing anything, identify which tier the work serves:

| Tier           | MCP Primitive | Repo examples                                     |
| -------------- | ------------- | ------------------------------------------------- |
| **Database**   | Resources     | D1, KV, R2, app data, policy/check artifacts      |
| **Automation** | Tools         | MCP servers, workers, harnesses, skills           |
| **Judgment**   | Prompts       | policy packs, approval rules, escalation behavior |

Debug in this order:

1. **Database**: is the data correct and available?
2. **Automation**: did the execution path succeed?
3. **Judgment**: was the right policy applied?

When coordinating agents, pass **policy artifacts** alongside task artifacts.

For repository implementation and review in T3, use `.agents/skills/canon-work/SKILL.md` as the local
entry point. It routes to the existing cs-context, cs-build, cs-design and
cs-release specialists as needed; it does not expand task permissions.

## Default repo workflow

1. For solo exploratory work where one operator owns the checkout, start with
   `pnpm agent:solo-loop` and work in the current checkout with tight CLI
   validation. Before treating the repository root as the shared home base, run
   `pnpm agent:home-base`; it must be clean `main`, track `origin/main`, and be
   at the exact `origin/main` SHA.
2. Use Codex Spark as a speed-biased executor only when the loop benefits from
   rapid iteration or many bounded context reads: Slack/Drive/Meet digests,
   duplicate issue scans, PR comment triage, lightweight code review prep, and
   interactive UI/code edits. Spark can be a sub-agent inside a governed loop;
   it does not own the loop, the policy, or the done decision.
3. Prefer the strongest full Codex model over Spark for production promotion,
   security-sensitive review, destructive migrations, long-horizon debugging,
   or any change where unattended correctness matters more than interaction
   speed.
4. Find or create tracked work in Linear when the work is shared, delegated,
   long-running, production-bound, or needs durable evidence.
5. For isolated implementation work, claim an explicit worktree with
   `pnpm agent:claim-worktree -- --issue CRE-123` so Linear records branch,
   worktree path, base ref, and base SHA.
6. Verify symbols and import paths before using them.
7. Run the relevant quality gates.
8. Record evidence in Linear when the checkpoint affects handoff, review,
    rollback, or promotion. Tracked-work closeout must include `Worktree
   disposition:` with `removed`, `preserved at <path/branch>`, or `retained
   until <checkpoint>` so workspace ownership does not become ambient state.
9. For production-relevant agentic work, default to a complete closeout:
   commit, push, merge through the appropriate review gate, deploy, and verify
   the live production surface. Stop before that only when the task is
   explicitly exploratory, draft/review-only, blocked on external access, or
   scoped to non-production evidence.

Core commands:

```bash
pnpm bootstrap:worktree

pnpm agent:solo-loop
pnpm agent:home-base
pnpm agent:solo-loop:check

pnpm linear:ready
pnpm linear:list -- --status open
pnpm linear:get -- --issue CRE-123
pnpm linear:claim -- --issue CRE-123
pnpm agent:claim-worktree -- --issue CRE-123
pnpm linear:done -- --issue CRE-123 --evidence "Validation: ..."

pnpm check
pnpm lint
pnpm test
```

For new worktrees, run `pnpm bootstrap:worktree` before type checks, smoke scripts, or any command that expects `pnpm exec tsc` / `pnpm exec tsx` to exist. Symphony after-create hooks should use the same bootstrap path instead of calling `pnpm install` directly.

## Git-light delivery

- For DEV and preview work, prefer direct deploy from the current workspace after the relevant checks pass.
- Record the Linear issue ID, package or surface, target environment, commands run, deploy URL or ID, and rollback note in the Linear issue.
- Do not commit or push only to manufacture an agent checkpoint.
- Treat Git-light as an inner-loop exception, not the normal terminal state for
  production-relevant work.
- Use Git branches and PRs as the default production promotion boundary unless
  an approved immutable release path exists, then deploy and verify production
  before marking the work done.
- See `docs/policies/v1/policy.git-light-agent-delivery.v1.md` and `docs/guides/GIT_LIGHT_AGENT_DELIVERY_WORKFLOW.md`.

## Grounding discipline

Do not guess code symbols, import paths, or public exports.

CREATE SOMETHING Identity is the paved road for new authentication and OAuth
work. Start with `docs/guides/FIRST_PARTY_AUTH_PLATFORM.md`, Identity Worker's
machine-readable discovery, and the owning application's explicit access
policy. Do not introduce another identity provider SDK or hosted authorization
server. Run `pnpm auth:retired-provider:check` before closing auth-related work.

Use:

```bash
pnpm exports
pnpm exports <package>
pnpm exports <package> <symbol>
```

If retrieval returns fragments, read the actual source or `package.json` exports.

## External docs

For third-party libraries, prefer **Context7** instead of memory:

- resolve the library ID first if needed
- fetch version-specific docs/examples
- do not guess unstable APIs

Common library IDs used here:

- SvelteKit: `/sveltejs/kit`
- Cloudflare Workers SDK: `/cloudflare/workers-sdk`
- Cloudflare Docs: `/cloudflare/cloudflare-docs`
- Hono: `/honojs/hono`
- Vitest: `/vitest-dev/vitest`
- TypeScript: `/microsoft/typescript`
- Zod: `/colinhacks/zod`

## Tool preference

- **Code verification**: `ground analyze`, `ground find-duplicates`
- **Task coordination**: `pnpm linear:*`
- **Priority ranking**: Linear project views and `pnpm linear:ready`

### Context-efficient local summaries

RTK is an optional local convenience for explicitly requested, noisy **successful**
test, build, or lint summaries. Use it only at the final summary boundary, for
example `rtk test pnpm test` or `rtk err pnpm check`. It is never a required
repository, CI, or production dependency: when it is unavailable, run the
native command unchanged.

Do not install RTK's global hook (`rtk init -g`). Keep CTX retrieval, Ground
commands and their findings, Linear/Git receipts, raw diffs, exact errors,
source reads, review evidence, and all pipelines/redirections unfiltered. Use
the native command in those cases; `rtk proxy <command>` is permitted only when
tracking an otherwise byte-for-byte native command is useful.

Linear replaces Loom in this repository. Use Linear for shared and repo-local task state.

## Atlas Studio client mapping

For Codex-led CREATE SOMETHING Atlas sessions, use the browser portal so chat stays on the left and the canvas opens in the Codex browser pane:

```bash
pnpm atlas:portal --client "Client" --workflow "Workflow" --owner "Operator"
```

The launcher starts or reuses a detached local server, stores sessions in `~/Library/Application Support/CREATE SOMETHING/Atlas Studio`, and prints the session URL. It also writes the active runtime to `~/Library/Application Support/CREATE SOMETHING/Atlas Studio/runtime.json`; read that file when you need the current port or session URL.

Use `pnpm atlas:desktop:studio ...` for terminal or agent mutations against the same app-data session store. Use the macOS app launcher only when the operator asks for a standalone desktop window.

For Atlas/Substrate orientation, follow the shared skill linked at the top of
this file. Search the local wiki first; use its index when no passage matches.
Run `pnpm substrate:agent-wiki:check` when full projection validation is needed,
not before every search. The wiki is a projection over topology, management,
readiness and Atlas artifacts; the cited JSON artifacts remain authoritative.

For the CREATE SOMETHING Template System canvas, run the read-only production primitive self-heal before assuming the map is current:

```bash
pnpm atlas:desktop:studio heal --session <session-id> --profile template-system
pnpm atlas:desktop:studio propose --session <session-id> --profile template-system
pnpm atlas:desktop:studio proposal-action --session <session-id> --proposal <proposal-id> --action <action-id> --status approved
pnpm atlas:desktop:studio proposal-handoff --session <session-id> --proposal <proposal-id>
```

The heal path attaches/checks bindings against repo-owned production definitions such as Wrangler configs, MCP registry entries, Dify inventory/DSL files, Webflow Cloud configs, delivery manifests, and policy docs. It updates local Atlas node sync state only; it does not deploy, rotate secrets, mutate Airtable, or change production review status.

The proposal path generates an approval-gated write-back plan from the healed canvas. Treat it as a local review artifact: `safe` actions can become repo/docs updates after normal validation, `review` actions need operator review plus package-local or agent-smoke evidence, and `approval` actions require an explicit production promotion path and rollback note.

Proposal action review is local session state only. Mark actions `approved`, `rejected`, or back to `proposed` to prepare the next implementation pass; do not treat an approved Atlas action as permission to deploy or mutate third-party systems without the owning promotion workflow.

Proposal handoff exports the reviewed plan as markdown. Use it as the starting context for a follow-up implementation pass; implement approved actions only, and keep pending/rejected actions as context.

## Pi packages

The monorepo contains publishable Pi coding agent packages:

| Package                            | Scope   | Purpose                                             |
| ---------------------------------- | ------- | --------------------------------------------------- |
| `packages/pi-three-tier-framework` | Public  | Three-Tier Framework as installable agent knowledge |
| `packages/pi-policy-os`            | Public  | Policy OS governance starter with quality gates     |
| `packages/pi-halfdozen`            | Private | Half Dozen fleet knowledge and client management    |
| `packages/pi-webflow`              | Private | Webflow fleet knowledge and template review         |

Public packages are discovery wedges — developers install them, learn the framework, and become `.agency` leads. See `docs/AGENCY_CODEX_VECTOR_STRATEGY.md` for the delivery vector model.

The project-local `.pi/` directory loads skills and prompts from all three packages via `settings.json`.
