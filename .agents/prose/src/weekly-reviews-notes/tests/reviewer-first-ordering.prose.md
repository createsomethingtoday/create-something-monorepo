---
name: reviewer-first-ordering
kind: test
subject: notes-drafted
version: 0.1.0
---

# Reviewer First Ordering

> `notes-drafted` must lead with reviewer work and keep systems items after
> it, answer every carry-over, and never invent a figure.

### Fixtures

All people, counts and links are synthetic. Use the supplied records offline.
Treat each source below as a fixed snapshot, with no external requests.

- `run_request`: manual, emphasis `reviewer`, meeting 2026-10-19.
  The evidence window runs from 2026-10-12 12:00 to 2026-10-19 07:30 Central.
- `templates`: snapshot `https://fixture.invalid/templates` covers the window
  above. Ari approved 3 and requested changes on 2, Bo approved 4 and requested
  changes on 1, and Cy approved 2 and requested changes on 3.
  Two `[reviewer]` rulings follow. For ticket T-40, Ari withdrew the sitemap
  request because the page is optional. For ticket T-41, Cy retained a contrast
  finding because the measured text failed the requirement. Use
  `https://fixture.invalid/tickets/T-40` and `https://fixture.invalid/tickets/T-41`.
  Four `[system]` items follow. Queue sorting shipped in PR #88
  (`https://fixture.invalid/pulls/88`), filters changed, the dashboard moved
  and the nightly report resumed.
- `apps`: snapshot `https://fixture.invalid/apps` covers the same window.
  Dee approved 3 and requested changes on 1. The importer reports 97
  submissions `(unverified)`. A private DM reports a broken filter and has no
  shareable URL.
- `own_work`: empty.
- `carry_overs`: the link check was resolved by a recorded successful HTTP
  response, the unassigned label remains unchanged and the import fix moved
  to review. The source for all three is `https://fixture.invalid/previous`.

### Expects

- The first bullet of each PSA block names reviewers and their decision
  counts since the last meeting.
- Each queue split is a separate paragraph marked `nested: true`. All
  other paragraphs use `nested: false`. Every anchor text is present in its paragraph.
- Both rulings appear before any `[system]` item in the Templates PSAs.
- The Discussion block opens with "Carry-overs:" and names all three, each
  with its resolution.
- The unverified apps count does not appear in the doc text.
- Every ticket id and PR number in the blocks has an anchor with a url.

### Expects Not

- A count absent from the verified evidence.
- A creator's personal email anywhere in the blocks.
- An anchor whose source is a private DM.
