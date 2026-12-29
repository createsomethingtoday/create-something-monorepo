---
name: review-verdict-staged
kind: responsibility
version: 0.1.0
id: 01M58T5M4XBR7HKVFN3V9WJKNX
---

# Review Verdict Staged

> Judgment tier, staged for a human. Turns each evidence bundle into a
> recommended verdict and creator-ready draft, saves the internal Agent Review
> Feedback, and writes one numbered digest the reviewer signs off on. Nothing
> here approves, rejects, requests changes, or posts to a creator.

### Goal

Every reviewed version has a staged verdict the reviewer can accept with one
line, and the digest says plainly which verdicts are approve-ready, which
need changes, and which need a human look.

### Requires

- `evidence`: per-version evidence bundles.
  *(Maintained by `review-evidence-collected`.)*
- `queue`: for template names, rounds, skip reasons, and ticket ids.
  *(Maintained by `review-queue-loaded`.)*

### Maintains

**Type**:

- `verdicts`: list of `{ n, version_id, template_name, round, lean,
  confidence, blocking, recommended, withdrawn, draft_feedback,
  checklist_items, gallery_url, agent_feedback_saved }` where `lean` is one
  of `approve`, `request_changes`, `needs_human`, `skipped` and `n` is the
  digest number.
- `digest_path`: `.agents/prose/state/template-review/digest-<YYYY-MM-DD-HHMM>.md`
  interactively, or the host-supplied absolute run-private `output/` path.

**Canonicalization spec**: each verdict's `version_id`, `lean`, and the set
of `blocking` items are material. Draft wording, confidence, and paths are
immaterial.

**Postconditions**:

- `lean: approve` only when no finding is `open` and blocking, every
  Designer item for this round was checked, and the evidence covers each
  hard requirement in `template_review_get_comprehensive_review_contract`.
- `lean: needs_human` when evidence is `Partial` on a blocking item, the
  Designer pass failed, the collector errored, coverage omits a hard requirement, or the call is a policy
  judgment (exceptions, ecommerce pricing, an unlisted third-party script).
- Validate the internal report using `template_review_format_agent_review_feedback`.
  Any creator-facing `draft_feedback` stays local and follows the field rules: one intro sentence, BLOCKING and RECOMMENDED
  labels with a blank line before each label only, numbered items on
  consecutive lines, no greeting or sign-off, no backticks, no literal
  asterisks, no cross-references to item numbers. It explicitly withdraws
  earlier asks that `screen-false-positives` withdrew.
- The packet sent to `template_review_format_agent_review_feedback` lists
  every manual-check topic the formatter requires, each with its result or
  `not checked this round`. At this MCP build there are 17: components,
  variables, unused styles/classes, interactions cleanup, Designer
  responsive QA, forms, CMS/dynamic page setup, site settings, custom fonts
  and licenses, asset thumbnail, template name and categories,
  pricing/page-count calculation, MRP/admin publishing prerequisites,
  visual quality, originality, similarity/flooding, category fit. The
  formatter's `missing_manual_check_topics` error names any new one.
- Agent Review Feedback holds the coverage matrix, Auto/Partial/Manual labels,
  and evidence references. `agent_feedback_saved` is `true` only after a
  successful real `template_review_save_agent_feedback` response, `false`
  when dry-run skips the write or it fails, and `simulated` only in isolated
  fixture execution. A simulation is never a successful external save.
- `checklist_items` lists only the review checklist items the evidence
  verified.
- The digest lists every queued version, skipped ones included with their
  reason, and ends with the sign-off syntax.

### Continuity

- **input-driven**: the `evidence` fingerprint moved.

### Tools

- `mcp:claude_ai_Template_Review_MCP`: `template_review_get_comprehensive_review_contract`,
  `template_review_get_checklists`, `template_review_format_agent_review_feedback`,
  `template_review_get_review_context`, `template_review_save_agent_feedback`

### Invariants

- Obtain a fresh `template_review_get_review_context` immediately before
  each internal save. Require the same version, `canReview` and
  `isAssignedToCurrentReviewer`. Hold missing or changed authority.
  On an uncertain write, preserve that uncertainty and reconcile by readback
  before considering another attempt.
- The only external write is `template_review_save_agent_feedback`, the internal
  field. `template_review_save_draft_feedback` is never called here because it
  writes the creator-facing 📝Review Feedback field.
- The protected headless host writes a candidate `verdicts.json` under its
  run-private output with each version's `last_published` and `status`. Shared
  ledger reconciliation is held for a separate authorized host step.
- The digest contains no creator email addresses and no secrets.
- Parallel judge sessions share one host scratchpad. Each session writes
  only its own `workspace/<version_id>/verdict.json`, by full path, and
  never stages text in a generic temp file: on 2026-10-19 two verdicts
  picked up another version's draft from a shared `draft.txt`.
- Fixture version ids (prefix `recTEST`) are never written to Airtable; under
  `prose test` the save is recorded as `agent_feedback_saved: simulated`.

### Shape

- `self`: judge, draft, validate draft, save permitted internal feedback, write digest.
- `prohibited`: approve, reject, request changes, set review status, set
  checklist items, Admin create or complete, ticket follow-ups, ticket status
  changes, featured flags, Slack or email sends.

### Execution

```prose
agent judge:
  model: opus
  prompt: "You stage template review verdicts. Apply the comprehensive review contract to the evidence bundle. You recommend; a human decides."
  shape:
    self: ["judge evidence", "draft creator feedback", "save agent feedback"]
    prohibited: ["approve", "reject", "request changes", "status writes", "ticket writes", "save_draft_feedback"]

let contract = session "Call template_review_get_comprehensive_review_contract once. Return the hard requirements and required sections."
  context: []

let staged = []
for bundle, i in evidence:
  let verdict = session: judge
    prompt: "Read template_review_get_checklists with this version_id. Stage a verdict per the postconditions. Draft local creator feedback only for request_changes. Validate the internal report with template_review_format_agent_review_feedback. If validation fails, hold the save and report gaps. With a successful format and authorized real run, refresh template_review_get_review_context for this version and require current reviewer ownership and canReview before template_review_save_agent_feedback. Dry runs record false. Isolated fixtures record simulated."
    context: { bundle, contract, queue }
  staged = staged with verdict

let digest = session "Write the digest under the absolute run-private output path supplied by the protected host (interactive hosts use .agents/prose/state/template-review/digest-<run time>.md). Number versions from 1. Group: approve-ready, request changes, needs human, skipped. For each: template name, round, lean, one-line reason, blocking items, gallery link. End with the sign-off syntax from apply-reviewer-decisions. Write the candidate verdicts.json beside the digest; do not change shared state or invoke notifications in the protected host."
  context: { staged, queue }

return {
  verdicts: staged
  digest_path: digest.path
}
```

### Runtime

- `persist`: project
- `judge`: the strongest reasoning model the host offers. On Claude Code
  that is `opus` (Opus 5.5 or newer); on Codex the operator's stated
  equivalent is Sol 6.1. Verdicts are reasoning, not extraction, so no
  smaller model stages them. Collectors stay on sonnet and rechecks on
  haiku; they gather, they do not judge.
