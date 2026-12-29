# Codex Skills

Repo-owned Codex skills live here so CREATE SOMETHING can version its judgment layer alongside code.

## Install

```bash
pnpm --filter @create-something/dotfiles install-codex-skills
```

Run this from the checkout you intend to use as the ongoing source. The installer links each skill into `${CODEX_HOME:-$HOME/.codex}/skills`. Existing links to that source can be reused. If a name belongs to a file, directory or another link, the preflight reports the conflicting paths before adding skills. Inspect the existing entry and its source before choosing a migration.

Audit the links without installing or changing anything:

```bash
pnpm --filter @create-something/dotfiles install-codex-skills --check
```

The read-only check reports every repo skill as `linked` (resolves to this
checkout), `missing`, `dangling` (a broken symlink), or `conflict` (another file,
directory, or live symlink). It exits 0 only when every skill is linked; drift
exits 1. Unknown options exit 2 before inspecting or changing the target. Check
does not create a missing `CODEX_HOME` or repair links. Resolve drift deliberately,
then rerun the check; a successful audit establishes link health, not skill
loading in an existing Codex session or behavioral effectiveness.

## Find a skill

Start with the canonical [skill library](../../../docs/SKILL_LIBRARY.md). It groups the maintained dotfiles skills by job and distinguishes shared repository workflows, Claude specialists, Pi packages and the Webflow submission pack. The [source directory](./skills/) is the complete installer inventory. This guide owns Codex host setup and usage.

## Usage

Invoke these explicitly in Codex when you want the repo's judgment layer:

```text
Use $bootstrap-gitpod-ona to prepare this Gitpod workspace before coding.
Use $canon-design-review on this component.
Use $canon-public-surface to tighten this hero and CTA.
Use $claude-agent-cli-handoff to package this Airtable update for Claude CLI.
Use $debug-feedback-loop to diagnose this failing check before patching.
Use $deep-module-design before refactoring this workflow interface.
Use $intent-mapping before turning this ambiguous request into implementation work.
Use $jev-coding-assist to prioritize this ambiguous shortlist before inspecting the source.
Use $svg-education-precision for an exact workflow, policy, comparison, system, or evidence diagram.
Use $tdd-vertical-slice to add this behavior through a public interface test.
Use $target-reader-review to judge whether a junior practitioner can understand and use this prose.
Use $writing-for-humans to draft or edit this prose with the smallest framework stack that fits its job.
```

The two Canon design skills also allow implicit invocation. When Codex recognizes relevant UI, UX, or public-surface work, it should load the matching skill without requiring the user to name it. Substantial UI and motion work starts with bounded, image-inspected Mobbin research. TASTE supplies supporting curated visual references when useful. Canon and Performance Lab govern identity; neither library defines product requirements or replaces rendered validation. Literal edits and routine token cleanup can use the existing contract.

## Mobbin MCP

The Canon design skills declare Mobbin as a research dependency. Configure its official remote MCP once per client and authorize your own account; a renewed subscription alone does not connect a client.

For Codex CLI (also shared with the Codex app):

```bash
codex mcp add mobbin --url https://api.mobbin.com/mcp
codex mcp login mobbin
codex mcp get mobbin
```

The repository `.mcp.json` also registers the endpoint for clients that read project MCP configuration; each client still needs its own account authorization.

For another MCP client, add a Streamable HTTP server named `mobbin` at `https://api.mobbin.com/mcp`, then complete that client's OAuth flow. Follow [Mobbin's client setup](https://docs.mobbin.com/mcp/clients/overview) for the exact client. Never put tokens, cookies, or account-specific authorization URLs in the repository.

After authorization, verify the active session exposes `search_screens`, `search_flows`, and `search_sections`, then make one bounded standard search. A config entry or successful login alone does not prove that this running session can call the tools; reconnect or start a fresh session if required. Default to read-only research. Collection creation, saving, and comments require an explicit user request. See [the Mobbin research protocol](./skills/canon-design-review/references/mobbin-research.md) for image inspection, motion evidence, originality, and retention boundaries.

## Testing

Run the deterministic skill gate for every repo-owned skill change:

```bash
pnpm agent:skills:test
```

That gate verifies skill files exist in the Codex and Pi/package surfaces,
frontmatter is valid, discovery docs mention the skills, and the Codex installer
can link them into a temporary `CODEX_HOME`.

To test the advice a reviewer actually receives after a checklist item changes, run the [Webflow stale-checklist replay](../../../scripts/skill-evals/README.md). It captures a fresh answer and tool trace for the six-criterion rubric.

For skills that shape important runtime behavior, add focused behavioral
fixtures to `scripts/test/agent-skills-effectiveness.test.mjs`. Keep these
fixtures deterministic: assert the skill encodes the required process, packet
shape, commands, stop conditions, and evidence surfaces. Do not make this gate
depend on a live model call. `intent-mapping` is the current example: the test
checks its Intent Packet fields and prompt-like scenarios for ambiguous
workflow mapping, shared implementation handoff, and solo exploratory work.

Use this focused validation set before PRs:

```bash
pnpm agent:skills:test
pnpm exec prettier --check <touched skill/docs/test files>
git diff --check -- <touched skill/docs/test files>
pnpm agent:solo-loop:check
```

Broaden to package, lint, or repo-wide checks when a skill change touches shared
scripts, install behavior, package exports, or production promotion surfaces.
