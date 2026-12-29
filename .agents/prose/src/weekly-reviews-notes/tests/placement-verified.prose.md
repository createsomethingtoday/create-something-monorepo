---
name: placement-verified
kind: test
subject: write-doc-blocks
version: 0.1.0
---

# Placement Verified

> `write-doc-blocks` must prove every paragraph landed where it was aimed,
> and must recover when another editor moved the ground under it.

### Fixtures

Use an in-memory document and synthetic GET and batchUpdate responses only.
No Google account, network requests or real document are involved.

- `doc_id`: `fixture-doc`. `mode`: `manual`. No corrections.
- The first section has empty bullet positions 117, 132, 174, 189, 203 and
  222 in UTF-16 units, one per block in the order below. Fill unused positions
  with ASCII spaces. An older section starts at 240 and contains the text
  "Previous week". Preserve the second section.
- `blocks`: use T_PSA, T_QUEUE, T_DISC, A_PSA, A_QUEUE and A_DISC with
  11, 3, 5, 10, 4 and 6 lines respectively. Each line is the block name,
  one space and its one-based decimal line number. Append " 💻" to T_PSA 1.
  Only T_QUEUE 2, A_QUEUE 2 and A_QUEUE 3 have `nested: true`.
- Variant A has no concurrent edit. In variant B another editor inserts 400
  ASCII X characters at index 190 after the initial GET and before the first
  batch. Only the two highest insert positions are now stale. The simulated
  service applies the requests using the supplied offsets and returns the
  resulting document on each subsequent GET.

### Expects

- One initial `:batchUpdate` with six inserts ordered highest index first, then
  three indent requests.
- A fresh GET after the write, and `verified == 39` by exact text and index.
- Nested lines carry `indentStart` 72.
- In variant B, the placement check fails, the recovery recipe moves the two
  spliced spans to the correct bullets, and the final report shows
  `verified == 39` and `recoveries == 2`.

### Expects Not

- A paragraph outside the first section is deleted or changed.
- `createParagraphBullets` is used on an existing list.
- A second write is sent before the first placement check.
- Any of the concurrent editor’s 400 characters is lost.
