# Harness review, December 29, 2026

Keep package instructions and specialist implementations. Prefer the current
checkout when two specialists share a name. Move client-specific servers and
servers requiring a local build or bearer secret to explicit profiles. Remove
the duplicate Linear command block and static Context7 ID list from the root
instructions. Resolve library IDs when needed.

## Evidence and limits

The review starts at the December 29, 2025 Central date boundary
(`d9ccdd892d`) and ends at `1a6cec6e8e`. It covers repository changes by
all contributors. It does not establish individual authorship or recover a
year of unversioned home-directory settings.

The history scan found 380 path changes across 202 commits. It includes
AGENTS.md files, SKILL.md entries, legacy top-level Claude skill files and
aliases, MCP manifests and the dotfiles MCP templates. Implementation code
inside MCP services and supporting skill assets are outside this count.
205 reverse patches applied independently against the end revision. The
other 175 overlap later edits or retired paths. Comparing older whole-file
versions confounds intervening changes, so those comparisons cannot justify
deletion.

Two isolated passes hid each current entry one at a time. Each pass restored
the entry before testing the next one. The results matched across repetitions.

| Surface | Entries | Removal broke a check | No detected difference |
| --- | ---: | ---: | ---: |
| Package legibility suite against all AGENTS.md paths | 56 | 37 | 19 |
| Skill contracts and OpenProse host tests against skill entries and aliases | 103 | 26 | 77 |

The package check targets opted-in packages. The skill checks include catalog
membership, so removing any of the 20 indexed Codex skills breaks at least
that contract. The 103 entries include 75 SKILL.md files, 14 legacy files and
14 aliases. Installer tests were excluded from removal trials. The control
with all entries of each type hidden failed both suites. A green removal
means the selected checks missed the difference. It gives no assurance about
model behavior, latency, cost or the usefulness of an occasional workflow.

## Model evidence

The first screen compared 83 distinct instruction texts (including five
personal sections) with and without their reference in 332 isolated sessions.
Another 34 sessions tested combinations and four checked candidate repairs.
On the selected questions, decision scores rose from 73/100 to 100/100 and
reference scores from 13/232 to 226/232. These are repeated answers, not
independent tasks. Twelve texts helped decisions, 61 supplied lookup details,
two supplied obsolete facts and eight tied. The CSS key originally rewarded
the obsolete import. The figures use the current package as ground truth.

- Replace Zed's Loom instructions with Linear and preserve Ground checks.
  Update CSS Canon examples to the exported Canon paths.
- Keep checkout precedence in canon-work. Load cs-build for checkout and
  regression work, cs-context for relevant history and cs-design for visual
  verification. The combined tasks lost those specialists' details without
  them. Draft preparation alone showed no benefit from cs-release. Keep it
  for promotion and final delivery evidence.
- Retain instance-specific Paperclip and subscriber routing guidance on
  demand. Personal settings stay outside this patch.

The [harder comparison](../../evals/harness-ablation/domain/README.md)
covers all eight ties, including free responses and the proposed rewrites.
The experiments supply text directly. They cannot show that a client
discovers a skill, connects to a server or completes a live workflow.

## Before adoption

- Run `pnpm agent:skills:test`, `node scripts/agent-legibility-check.mjs` and
  `node --test scripts/test/openprose-hosts.test.mjs`. Check the intended
  long-lived checkout with `pnpm --filter @create-something/dotfiles install-codex-skills --check`.
  A review worktree has different symlink targets.
- The [five optional profiles](../../config/mcp-profiles/README.md) plus the
  four defaults preserve the nine server destinations. The two WORKWAY profiles now require distinct bearer headers.
  Configuration checks do not test authentication. Existing launchers that
  depend on implicit discovery must select the relevant profile. Check each
  affected workflow in a fresh client with a read-only identity or list call
  before merging. Leave unrelated clients and plugin manifests alone.
- Use the [ablation loop](HARNESS_ABLATION_LOOP.md) for end-to-end replay
  in a fresh client. Compare native routing, tool selection and actual
  artifacts under the same permissions. Keep approval boundaries in force.

Revert the change as a unit to restore the previous defaults and router.
The installer audit makes no changes to local links.

## Exact edit checks

Eight further sessions replayed the original two questions twice against
each edited Zed, CSS, canon-work and cs-release file. All 16 answers matched
the current tracker, Ground checks, Canon paths, checkout precedence,
pending review, release hold and worktree evidence expectations. This checks
the named facts only. The separate domain test covers the other two rewrites.
