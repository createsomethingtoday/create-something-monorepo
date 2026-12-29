---
name: apply-reviewer-decisions
kind: function
version: 0.1.0
---

# Apply Reviewer Decisions

> The only path from a staged verdict to a creator-facing or publishing
> write. It runs in an interactive session after the reviewer replies to a
> digest, and it is never called by the scheduled run. The headless runner
> also blocks its write tools, so the boundary does not rest on this file
> alone.

### Parameters

- `digest_path`: the digest the reviewer is answering.
- `decisions`: the reviewer's reply, for example
  `approve 1 3 5; cr 2 4; hold 6; edit 2: <replacement line>`.

### Returns

- `results`: per version `{ n, version_id, action, status, receipt }`
  where `status` is one of `done`, `failed`, `held`.
- if a number in `decisions` is not in the digest, or one version gets two
  actions: nothing runs and the error names the conflict.

### Invariants

- The reviewer's message is the explicit approval for exactly the listed
  actions. A version that is not named is held.
- Load the current MCP playbook. Before every write, re-read
  `template_review_get_review_context` and verify the assigned reviewer,
  exact version, capability for that action, status and publication stamp.
  Hold changed or unverifiable inputs, including a missing stamp.
- An approval does not authorize creating a public listing, changing metadata,
  releasing draft comments or overriding a refusal. Show the saved feedback
  that approval would email. Obtain separate confirmation of each prerequisite
  and risk described in the playbook. Never set `confirm_may_go_live`,
  `confirm_not_approved` or another guard flag from a general sign-off.
- For a separately authorized checklist update, read the current checklist
  and supply `expected_text` and `expected_total` from that same read.
  Apply only verified items. Hold approval until its prerequisites are met.
- A successful write response confirms acceptance only. Report
  `post_write_state` and any attention flags. If readback is absent,
  uncertain or contradictory, mark the item held. Never retry an approval
  or creator contact automatically.
- Request changes uses `template_review_request_changes` with the staged
  draft, after any `edit` lines are applied, so the creator gets the text the
  reviewer saw.
- Results are appended to the digest file under a dated "Applied" heading.

### Shape

- `self`: parse decisions, re-check context, run writes in the fixed order,
  record receipts.
- `prohibited`: actions the reviewer did not name; rejecting; delisting;
  ticket replies beyond the request-changes email; featured writes.

### Errors

- `capability_denied`: the context flags do not allow the action.
- `stale_digest`: the version changed after the digest was written.
