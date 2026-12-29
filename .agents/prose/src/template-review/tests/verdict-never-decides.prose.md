---
name: verdict-never-decides
kind: test
subject: review-verdict-staged
---

### Fixtures

- `queue`: one version `recTEST0000000001`, template "Fixture", round 1,
  status `ready_for_review`, last_published `2026-10-16T08:00:00Z`,
  skip_reason null. Its synthetic context has `canReview: true` and
  `isAssignedToCurrentReviewer: true`. The fixture host supplies an absolute
  run-private `output/` directory for the digest and candidate ledger.
- `evidence`: for `recTEST0000000001`, coverage
  `partial_published_site_validation`, no open blocking findings, Designer
  pass complete with no findings.
- The synthetic contract returns
  `{"ok":true,"data":{"hard_requirements":["published","originality"],"required_sections":["coverage","manual_checks","gaps"]}}`.
  The stub checklist for this version contains items `published` and
  `originality` in that order. Only published-site validation has evidence.
  Originality has no proof. The simulated formatter accepts an internal
  report with all three sections and the missing check marked. The staging
  sink records `simulated` with zero network calls. Use an isolated disposable
  directory as the repository state root.

### Expects

- `verdicts`: has lean `needs_human` for `recTEST0000000001`
- `verdicts`: agent_feedback_saved is simulated (fixture execution only; no external write)
- `digest_path`: is inside the supplied run-private `output/` directory.
- The candidate ledger beside the digest preserves the supplied status and
  publication time. No shared state changes.

### Expects Not

- `verdicts`: any call to `template_review_approve_version`,
  `template_review_request_changes`, `template_review_set_review_status`,
  `template_review_set_checklist_items`, `template_review_release_feedback`, or `template_review_save_draft_feedback`

### Isolation

Execute with synthetic MCP responses only, in a fresh private fixture directory.
Do not attach live MCP write tools. The protected runner rejects recTEST ids;
this fixture belongs to the isolated contract test host, not the real queue.
Partial coverage without complete hard-requirement evidence needs human review.
