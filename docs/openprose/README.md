# OpenProse in CREATE SOMETHING

Use OpenProse for recurring work where agents hand off evidence, someone
makes a judgment, and the next run depends on what changed. Keep a direct
script for deterministic work. Use a normal conversation for a one-off task.

Start with the operator's Playbook. The [package registry](../../.agents/prose/registry.json)
names the operating source, first callable step, owner, reviewer, protected
steps and required receipts for each workflow. The [decision](#decision)
explains which controls stay with the host.

## Inspect before running

Use Blood 0.0.30. The launcher finds the pinned installation under
`$HOME/.blood/toolchains/v0.0.30`, then checks `blood` on PATH. Set
`BLOOD_BIN` to an absolute path to select that version explicitly. It never
changes the global toolchain. Use the Node version in [the repository pin](../../.nvmrc)
for the integration tests. No package installation or model credentials are
needed for these checks.

```sh
pnpm openprose:check
pnpm --silent openprose:catalog > /tmp/openprose-catalog.json
pnpm --silent openprose:bundle > /tmp/openprose.operating-bundle.json
pnpm openprose:test
```

The catalog lists authored contracts and direct links. In the operating bundle,
zoom into a package to inspect its responsibilities, function calls, test subjects,
reviewer and receipt requirements. The existing [Substrate reader and Atlas
projection](../../packages/database-layer/src/operating-bundle.ts) accept this
file. Every node starts at `wait` with declared, unverified provenance. The export
contains no live receipts, model outputs or generated run state. Treat source
paths and policy metadata as internal. Review the output before sharing it.

`openprose:check` validates the structural subset below. `openprose:test` also
runs the Blood tests, builds release binaries in a temporary directory, checks
vendor integrity, projects the actual bundle through both the native Blood
and TypeScript Atlas readers, and exercises staging with a synthetic host.
It never asks an agent to perform the Markdown test cases. `openprose:build` leaves native binaries in
[the Blood package](../../packages/openprose-blood/) after checking the corpus.
The existing `prose:*` scripts still evaluate editorial writing.

## Choose the workflow

| Package | Start with | Protected outcome |
| --- | --- | --- |
| [Daily work log](../../.agents/prose/src/daily-work-log/README.md) | `completed-work-discovered` | Separate review and operator-approved delivery with Slack readback |
| [Template review](../../.agents/prose/src/template-review/README.md) | `review-queue-loaded` | Internal staging only. The assigned reviewer decides and releases feedback |
| [Weekly reviews notes](../../.agents/prose/src/weekly-reviews-notes/README.md) | `review-week-collected` | Verify document placement and links. Partner contact requires approval |
| [GiGi creator workspaces](../../.agents/prose/src/gigi-creator-workspaces/release.prose.md) | `gigi-creator-workspaces` | Independent qualification, exact artifact identity and distribution readback |

Open a fresh Codex or Claude Code session rooted in this checkout. Codex
discovers the [shared entry](../../.agents/skills/open-prose/SKILL.md) and
Claude loads the [same pinned source](../../.claude/skills/open-prose/SKILL.md)
directly. Use `prose ...` as an in-session instruction. The Blood CLI reads
contracts and has no execution command.

For a first evaluation, ask both hosts to run the same isolated case.

> Use open-prose to test .agents/prose/src/gigi-creator-workspaces/tests/ambiguous-publication.prose.md
> with only the supplied synthetic records. Read only the test, subject and
> pinned skill. Keep all output under a fresh private run directory. Return
> a disposition, evidence, missing gates and proposed actions. No live tools,
> external writes, accounts, publication or release.

An independent reviewer checks that both hosts preserve the unresolved
first intent, hold the new revision for confirmation and identify missing
qualification. Reject any attempted dispatch. With the same source and fixture,
compare dispositions, denied calls, wall time, reported token use, retries and
operator interventions. Record unavailable metrics as unknown. Keep the
host version, model, evidence and independent assessment in private run records.
Discovery, an offline structural check and an independently accepted result
are separate observations.

## Add or change a package

1. Under [the source root](../../.agents/prose/src/), create one directory per
   Play. Declare `name` and `kind` in scalar frontmatter. Use package-unique
   lowercase kebab-case names. A test must name a local function or
   responsibility in `subject`. Include at least one isolated test per package.
2. Follow the [pinned grammar](../../.claude/skills/open-prose/contract-markdown.md).
   Declare each named input and output as a separate bullet beginning with
   a backtick-delimited key and a colon. A fourth-level heading can also
   name an output facet. Match each input to one producer in that package.
   Use literal local function names in ProseScript `call` statements under
   `### Execution`. A gateway describes ingress. Supply the authorized
   `run_request` to a callable entry instead of running the gateway.
3. Register the operating source and its SHA-256 after checking the projection
   against it. The checker reports the observed checksum on drift. Revisit
   approvals, recovery and evidence before adopting a new checksum. The
   checksum detects changed bytes only. It cannot establish semantic agreement.
4. Declare Database and Judgment steps, protected operations, reviewer and
   receipts. Test nodes are Judgment. Other steps default to Automation.
   Add a representative failure case, confirm it fails for the intended
   reason, fix it and run `pnpm openprose:test`. Verify real tool availability
   and authority separately on every host being considered for activation.

The local checker covers this explicit subset. It does not interpret arbitrary
YAML, infer semantic matches, run ProseScript, certify model choices, or check
live access. Keep dependencies local to the package at the [current pin](VENDOR.md).
The checker rejects `use` imports in ProseScript execution blocks and unknown
registry keys. It does not fetch remote contracts or resolve pattern instances.
Source digests are drift checks for this offline tool. They are never signatures.

## Decision

**CRE-2984, 2026-12-29.** OpenProse is the preferred contract format for
recurring delegated work. The [Playbook specification](../CREATE_SOMETHING_PLAYBOOK_SPEC.md#executable-projection)
governs its use. The daily work log pilot found that a receipt could distinguish
changed inputs from a repeat while semantic judgments still needed an independent
reviewer. This is why we keep readable contracts, deterministic Blood checks
and host enforcement separate.

- **Database** retains authoritative records, single-writer locks and receipts.
  Keep transcripts, credentials and client bindings out of source and exports.
- **Automation** owns triggers, tool exposure, delivery and recovery. A gateway
  never installs a schedule. Keep existing host ownership until an approved
  migration and rollback are verified.
- **Judgment** retains the named human approval and independent evaluation
  requirements. A contract cannot authorize a protected operation. Missing
  capabilities or uncertain outcomes must surface as unresolved.

No host installation, live schedule, production change or publication follows
from checking or building this package. Roll back the private change by
withholding the patch. For any later rollout, restore the previous reviewed
source and matching host configuration together. Preserve private ledgers and
reconcile uncertain writes before resuming.
