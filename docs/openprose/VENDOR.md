# OpenProse vendor pin

Vendored October 18, 2026. Owner: Micah Johnson.

OpenProse (https://prose.md, https://github.com/openprose/prose) is pinned and
vendored here so runbook contracts do not depend on a moving upstream. The
public package host (`pkg.prose.md/releases/0.3.0-rc.3/`) returned 404 on the
vendor date, so the Git repository is the pin source, not the release host.

## Pin

| Item | Value |
| --- | --- |
| Upstream | `github.com/openprose/prose` |
| Tag | `skill-v0.18.1` |
| Annotated tag object | `aa7f3859cd4ff310b09858dc94079d42e408943d` |
| Pinned commit | `0ab7237ced4ac29ca002c94878e69c5cbf6b1ea6` (also the default branch at vendor time) |
| Skill version (frontmatter) | `0.18.1`, `runtime_contract: 2` |
| License | MIT |

## What is vendored

| Upstream path | Repo path | Why |
| --- | --- | --- |
| `skills/open-prose/` (whole directory, examples included) | `.claude/skills/open-prose/` | The runtime. The agent embodies the OpenProse VM from these files; there is no binary. Claude Code loads it as a project skill. |
| `spec/00..03-*.md` | `docs/openprose/spec/` | Harness and language spec the skill links to. Read `02-Harness.md` before claiming a runbook is "served". |

The tracked skill contains 268 files. A comparison with the pinned archive on
December 29, 2026 found byte-for-byte matches for these files and all four
specifications. Git ignores the nine whitespace-only `examples/*/dist/.gitkeep`
placeholders from upstream. The skill tree SHA-256 is
`4a880328e945b30337c54ac3444987461bb0979d3a005f7b54a9f2d65fa5a297`,
calculated over sorted relative UTF-8 paths, each followed by NUL, exact file
bytes, and NUL. The four specifications use the same convention under
`docs/openprose/spec/` and have SHA-256
`081e3896401d04b460eed93a7765ac8c29cf87789647217372cf6c044e4be517`.
`scripts/test/openprose-hosts.test.mjs` checks these baselines
without fetching upstream. A deliberate pin update must update this recorded
baseline and the test after independent comparison with the new source.

## Repository host discovery

Claude discovers `.claude/skills/open-prose/SKILL.md` directly. Codex discovers
`.agents/skills/open-prose/SKILL.md`, a repository-owned portable shim that loads
the canonical skill and resolves all resources under the original vendor
directory. The shim is not vendored and does not alter upstream files. A host
that scans both locations must register this logical `open-prose` skill only
once. New sessions must be rooted in this checkout; adding a file does not
refresh an already-running session's skill inventory.

Resolve the repository root explicitly, then use `.agents/prose/` for attached
project state and `src/` beneath it for authored contracts. Do not resolve
canonical resources beside the shim or fall back to user-global state. Host
discovery and the offline parity test establish local source availability,
not model loading in an existing session or a successful runtime activation.
Neither discovery nor the pin grants execution, network, installation, trigger,
delegation, deployment, or external-write authority. See the
[repository guide](README.md) and the Playbook's executable-projection boundary.

Not vendored: `packages/std` and `packages/co`. Contracts in this repo must not
`call std/...` or `use` remote dependencies until those are installed with
`prose install` and recorded in `.agents/prose/prose.lock`.

## OpenProse root in this repo

`.agents/prose/` is the attached-repository root the skill expects
(`repo/.agents/prose`). `src/` holds authored contracts and is committed.
`runs/`, `state/`, `dist/`, and `deps/` are generated and ignored.

## Resync

```sh
git clone --branch skill-v0.18.1 --depth 1 https://github.com/openprose/prose.git /tmp/openprose
rsync -a --delete /tmp/openprose/skills/open-prose/ .claude/skills/open-prose/
cp /tmp/openprose/spec/*.md docs/openprose/spec/
```

To move the pin, change the tag in the command above, update the table, and
re-run the pilot before relying on any new behavior. Upstream ships
`prose upgrade --dry-run` for source migrations between skill versions.

## Known gaps at this pin

- For semantic postconditions, the render self-attests. There is no separate
  evaluator in the runtime. Independent review must be composed in as a
  contract requirement or kept as a human reviewer role.
- `prose compile` fails closed on `### Tools` and `### Skills` declarations it
  cannot resolve on the host. Declared CLIs must be on PATH.
- Cron and HTTP trigger adapters exist only under `prose serve`; the pilot
  keeps its existing launchd schedule and treats the gateway as documentation
  of that trigger.
