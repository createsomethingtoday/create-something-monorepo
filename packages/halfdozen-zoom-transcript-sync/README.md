# Half Dozen Zoom Transcript Sync

An hourly Cloudflare Worker writes complete Zoom transcripts into the Half Dozen `Internal LLM` Notion database. A D1 ledger tracks discovery, retries and verified versions.

## Why this exists

The existing `halfdozen-zoom-sync` package is clip-oriented and deduplicates on raw clip URLs. That is not safe for meeting transcript sync because the live `Internal LLM [HD]` workspace already contains duplicate meetings created from different Zoom download URLs.

This package uses:

- scheduled discovery
- Queue-backed transcript processing
- D1 meeting ledger keyed by canonical Zoom meeting identity
- account-level recording discovery for Server-to-Server Zoom apps
- versioned Notion page-body parts with read-back verification

## Forward-only release gate

Production uses the approved UTC `INDEXED_INGESTION_NOT_BEFORE` cutoff `2026-10-23T17:16:35.564Z`. Both the recording start and original ledger first-seen time must meet that cutoff. Legacy queue envelopes and pre-cutoff Notion pages are excluded. See [cutoff semantics and approval status](./ROLLOUT.md). The readiness extension does not change this cutoff or authorize historical replay.

## Runtime modes

Notion writes support two transport modes:

- `api` — direct Notion API via `NOTION_API_KEY`
- `hub` — legacy configuration only; the inline writer rejects it before page creation. Production uses the direct Notion API. The retired Hub is not a release dependency.

Production ingestion uses `api`. The retired Hub must not be restored as part of this workflow.

## Zoom scopes

For the default Server-to-Server account discovery path, the Zoom app needs these scopes:

- `cloud_recording:read:list_account_recordings:admin`
- `cloud_recording:read:list_recording_files:admin`
- `cloud_recording:read:meeting_transcript:admin`

If you intentionally switch to a per-user discovery path via `ZOOM_USER_ID`, the app instead needs the corresponding user-recordings listing scope.

## HTTP surface

- `GET /health` — public health/config summary
- `GET /status` — recent runs and recent ledger rows, requires `SYNC_API_KEY`
- `GET /recordings/:meetingId?from=YYYY-MM-DD&to=YYYY-MM-DD` — read-only inspection of the same Zoom recording-list GET used by discovery; returns sanitized recording metadata without download URLs or tokens, requires `SYNC_API_KEY`
- `POST /scan` — manual discovery trigger, requires `SYNC_API_KEY`
- `POST /replay/:dedupKey` — replay a failed or stale transcript job, requires `SYNC_API_KEY`
- `POST /manual` — accept an operator-supplied transcript for a meeting outside the Zoom account; see [Manual ingest](#manual-ingest), requires `SYNC_API_KEY`

## Manual ingest

Use this for a meeting the Zoom account cannot discover, such as one hosted on another Zoom account. The transcript takes the same path as a discovered one: ledger, queue, Notion writer and read-back verification. Only the source differs. The Worker stores the posted text in the `manual_transcripts` D1 table and the queue consumer reads it from there instead of a Zoom download.

```sh
SYNC_API_KEY=... node scripts/manual-ingest.mjs \
  --url https://<worker host> \
  --file meeting.vtt \
  --title "Meeting title" \
  --start 2026-01-31T15:00:00Z \
  --source-url https://example.zoom.us/j/1234567890 \
  --wait
```

- `--start` is the actual meeting start as an instant with a zone. It must be at or after the rollout cutoff and not in the future.
- `--source-url` is an https link that identifies the meeting. The link is written to the page's `Source URL`, so a link with credentials or a `pwd` passcode is refused.
- The link plus the start instant is the item's identity. Post again with the same two values to correct a transcript. The page then gets a new verified version, not a duplicate. Every accepted post is delivered, also a repeat.
- The file is WebVTT of at most 1 MiB. Plain text is accepted only when it fits one 6,000-character block, as for discovered files.
- `--dry-run` prints the request without sending it. `--wait` polls `/status` until the item is synced or failed.

Input the consumer would refuse is rejected at the door: unparseable cues, an oversized block, or a start before the cutoff (HTTP 400, or 409 for the cutoff). Nothing is stored or queued for a rejected item. If a queued delivery is lost, replay the item with the `replayPath` from the response. `POST /replay/:dedupKey` works for a manual item and reads the stored transcript.

A manual item never merges with a page from Zoom discovery. If the hourly sync also finds the same meeting, the database gets two pages. Hourly discovery does not recheck or withdraw manual items. The `Source` property keeps its configured default.

## Notion write shape

The sync follows the live `Internal LLM [HD]` schema:

- `Item`
- `Source URL`
- `Date`
- `Status`
- `Source`
- `Type`
- `Attendees`

The worker presents one inline `📝 FULL TRANSCRIPT` section with timestamp headings and paragraphs. A single `Source archive` toggle at the bottom contains immutable originals, canonical parts and their verification index. Long transcripts use bounded batches and paginated readback. Corrections reuse owned blocks and retain prior source versions. An updating heading warns readers while a projection is incomplete.

The additive `transcript_inline_projection` D1 table tracks owned IDs and pending writes. Unknown writes without a verified receipt fail closed. Normal deliveries do not convert existing untracked pages. Archived-page replacement requires explicit replay. See [PRESENTATION_REMEDY.md](PRESENTATION_REMEDY.md) for the repair boundary and provider acceptance plan.

Fresh, corrected, and explicitly replayed transcripts use `indexed-transcript-pages-v2`: one compact index page with ordered canonical child pages. Their originals remain in Source archive. Unchanged scheduled checks retain their persisted archive-v2 or pages-v1 format. Verification hashes the exact index format with the original and canonical text; see [the format-aware verifier contract](READINESS.md#verification-contract).

The optional [readiness and retrieval gate](READINESS_GATE.md) adds generation-aware publication tokens for managed pages. Production activation requires isolated native-agent acceptance. It preserves the inline reading experience and existing human-review flags.

## Select one rendition

Group files by Zoom occurrence and date. Prefer one `TRANSCRIPT` VTT, then one other VTT, then one remaining transcript file. A tie at the best rank blocks that meeting. Incomplete recording files are excluded. Never concatenate alternate renditions or choose by length. The selected original is retained as standard base64 of its exact UTF-8 bytes, including CRLF and a BOM. Notion normalizes raw text, so the v2 original archive uses ASCII encoding; numbered canonical parts remain readable. Other Zoom files remain untouched at their source.

VTT canonical text uses the existing cue parser: each cue becomes a timestamp at whole-second precision, a newline, and cue text. Voice tags become speaker labels. Formatting tags are removed, `&nbsp;` becomes a space, and cue whitespace is collapsed. Every nonempty cue remains in source order, including repeated cues. The original retains precise timestamps and formatting. Malformed timing lines, empty cues, and orphan speech block readiness. Header metadata and `NOTE`, `STYLE`, and `REGION` blocks are not spoken text. Plain text uses CR removal and outer trimming; a long untimestamped block is rejected rather than split into invented timestamps.

Parts end at timestamp-block boundaries. Each part has a 6,000 UTF-16-code-unit budget. An oversized single block fails without truncation. Original chunks use the same budget, preserve exact text, and may split between cues. Rich-text items are sliced at 1,800 code units without breaking surrogate pairs. Each artifact is one toggle append with its children. Inputs are limited to 4 MiB of UTF-8 and 800 artifacts. The index is limited to 90 child paragraphs. These are conservative application budgets, not Notion limits or a promise about downstream retrieval.

Successful files are rechecked during the configured discovery lookback. A refreshed URL alone does not create a new content version. A source correction creates a new version and keeps the previous original, parts, and index. Readiness always points to the verified current version. Old page text and old index artifacts are historical content, not readiness signals.

Read [the readiness proposal and recovery limits](./READINESS.md) before production use. No new Notion properties, downstream triggers, schedule changes, or credential changes are included.

## Local checks

From the repository root, run `pnpm bootstrap:worktree`, then:

```sh
pnpm --filter @create-something/halfdozen-zoom-transcript-sync check
pnpm --filter @create-something/halfdozen-zoom-transcript-sync test
pnpm --filter @create-something/halfdozen-zoom-transcript-sync test:runtime
```

The synthetic suite covers long transcripts, exact reconstruction, partial failure and retry, uncertain writes, changed transcripts, repeated runs, duplicate blocks, rendition ties, and expired owners. SQLite-backed tests execute the D1 SQL locally. They do not prove provider behavior or successful live ingestion.

Read the [latest local validation matrix](./VALIDATION.md) for the distinction between workerd/D1 execution, deterministic providers, original-head CI, and live acceptance.
