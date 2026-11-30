---
name: write-doc-blocks
kind: function
version: 0.1.0
---

# Write Doc Blocks

> One atomic write of the six blocks into the week's skeleton, then a
> placement check that compares every paragraph by exact text. The Google Docs
> API is index-based and other people edit the doc while the run is in
> flight, so the check is the safety net, not the write.

### Parameters

- `doc_id`: the notes document id.
- `blocks`: the six ordered lists of `{ text, nested }` from `draft_blocks`
  (extra fields such as `anchors` are ignored). Not used in `correct` mode.
- `corrections`: `correct` mode only: list of `{ match_text, new_text }`.
- `mode`: `manual` or `scheduled` writes the blocks; `refresh` replaces the
  Queue review paragraphs in place; `correct` replaces the paragraphs named in
  `corrections`, in any block of the week's section. `followup` is not a mode
  of this function.

### Returns

- `result`: `{ section_bounds: { start, end }, expected, verified,
  recoveries, revision_id, unmatched? }`. `unmatched` lists the `correct`
  targets whose `match_text` occurred zero or more than once; they are not
  changed and the rest still run.
- if the skeleton for the week is missing (`manual` or `scheduled` only): the
  function inserts the whole section itself at the trailing empty HEADING_2
  paragraph, restyling the first line to HEADING_3 and bulleting each run
  (the 9/22 recipe), verifies it the same way, and returns the normal result
  with `section_bounds` of the inserted section. In `refresh` or `correct`
  mode a missing section is the error `no_section`.
- if a paragraph is verified at the wrong place: the recovery ran and
  `recoveries` lists what was moved.

### Errors

- `no_section`: `refresh` or `correct` was asked for and the week's section
  does not exist, or no trailing empty HEADING_2 paragraph exists to insert
  at. The caller stops; nothing was written.
- `anchor_mismatch`: the six empty bullet paragraphs after PSAs, Queue
  review, Discussion topics (twice) were not found in order. The caller stops;
  nothing was written.

### Invariants

- The GET immediately before the write supplies the indexes. The fields mask
  is `body.content(startIndex,endIndex,paragraph(elements(startIndex,endIndex,
  textRun(content,textStyle(link))),bullet(listId,nestingLevel),
  paragraphStyle(namedStyleType,indentStart(magnitude),
  indentFirstLine(magnitude))))`. The ~2 MB reply is saved to disk and parsed
  with the `parse_doc.py` pattern into `{ s, e, txt, list, style, indent,
  links }` per paragraph.
- The week's section is the first one; headings carry the date as a chip, so
  sections are matched by order, never by date text.
- One `:batchUpdate` carries every insert ordered highest index first, then
  the indent requests for nested lines (`indentStart` 72 pt,
  `indentFirstLine` 54 pt) at positions computed in-script from the insert
  lengths in UTF-16 units (`len(s.encode('utf-16-le'))//2`; the 💻 emoji is
  two units).
- Multi-bullet text is the lines joined with `\n` and no trailing newline, so
  the splits inherit the bullet of the empty paragraph.
- Verification is a fresh GET and an exact-text match of every expected
  paragraph at its expected `startIndex` and `endIndex`, plus `indent == 72`
  for nested lines. Presence alone proves nothing.
- A refresh deletes `{ s, e-1 }` of the target paragraph and inserts the new
  sentence at `s`, highest first; style and bullet survive. Links on the
  replaced paragraph are re-applied by the caller.
- A `correct` target is the one paragraph of the week's section whose text
  equals `match_text` exactly. It is replaced the same way as in a refresh,
  so its bullet, nesting and style survive, and it is verified by a fresh GET
  with the same exact-text and index check. No other paragraph changes.

### Strategies

- Expect the operator to be in the doc on Monday morning. Keep each write
  small and never assume a bullet still exists.
- Splice recovery: locate the exact inserted strings with a char-offset map
  over text runs, then one batch ordered highest index first: insert at the
  correct bullets, then `deleteContentRange` over the misplaced spans
  including their `\n`, which merges a split host bullet back together.
- `createParagraphBullets` on an already bulleted list does not nest and does
  not strip tabs; use the indent request for nesting.
- The Zapier raw request needs `fail_on_errors: "true"` and query parameters
  under `querystring`. A GET can time out once; retry once before anything
  else.

### Shape

- `self`: GET, anchor, build, write (or insert the whole section), GET,
  verify, recover.
- `prohibited`: writing outside the first section; deleting anything that is
  not a span this function inserted or, in `refresh` and `correct` mode, the
  text of a paragraph it replaces; a second write before the first is
  verified.
