# Featured Batch Runbook

The monthly Featured Templates selection, end to end, from the Template Review
MCP. A reviewer working with an agent can complete every step that used to
require the Airtable interface page; the coordinator finalizes the batch; the
notification and CMS steps behave exactly as documented here.

**Outcome**: 25 templates (one per creator) marked featured for the month, each
with a buyer-safe Pick Reason, creators notified once, and the marketplace CMS
showing the new batch. The August to December 2026 batches were
25, 26, 25, 25 and 25 templates; 7 is the per-reviewer norm, not the batch size.

Finalize before the 1st when you can. At the month rollover Whalesync switches
the old batch off (step 6 of the Coordinator playbook), so the homepage
Featured section is thin until the new batch is ticked.

Verified against the live 👛Marketplace Assets base 2026-08-26.

---

## The pipeline in one view

```
👛Assets fields                    MCP tools                          Downstream
─────────────────                  ─────────────────────────────      ─────────────────────────
eligibility formula        ─────►  featured_candidates (read)
⭐Reviewer pick + Reason    ◄─────  set_featured_pick (write)
🗳️Reviewer Votes           ◄─────  cast_featured_vote (write)
ℹ️Is Featured?             ◄─────  set_featured_flag (coordinator)  ─► marketplace-featured-notifier
                                                                        worker (hourly cron :17) →
                                                                        Knock bell + Postmark email
                                                                     ─► Whalesync pushes the new batch to the
                                                                        CMS (verify; switch off old hand-written items)
```

## Who does what

| Role | Tools | Gate |
| --- | --- | --- |
| Any mapped reviewer | `featured_candidates`, `set_featured_pick`, `cast_featured_vote` | `template-review:write` scope |
| Featured coordinator | `set_featured_flag` | reviewer-directory entry must grant `featuredCoordinator: true` (403 otherwise) |

The coordinator grant is the non-secret `FEATURED_COORDINATOR_ACCOUNT_IDS` var in
`worker/wrangler.toml` (comma-separated reviewer account ids, merged over the
`REVIEWER_DIRECTORY_JSON` secret) — edit it and redeploy. `"featuredCoordinator": true`
on a directory entry still works. Only ids already in the directory can be
granted. Deny-by-default: with no grants, nobody can finalize through the MCP.

## Candidate definition (what `featured_candidates` returns)

Mirrors the "Remaining templates eligible" stat on the ⭐Featured templates
review interface, verified live 2026-08-26 (39 templates / 33 creators):

- Type = Template
- `Is eligible for upcoming featured templates?` = 1 (🥇Exceptional quality +
  the re-feature cap)
- `ℹ️Is Featured?` unchecked (pass `include_already_featured: true` to see
  checked ones)
- Submitted within the current month (`months_back: 0`) or up to `months_back`
  rolling months earlier (default 1 — current + past month)

The tool does **not** check marketplace status, and its response has no
status or MRP fields, so the check needs its own call: run
`template_review_get_asset` on every winner and confirm `3️⃣Published🚀`
with an MRP ID (or MRP ID override) before featuring it. Opening the
`websiteUrl` only proves the staging site loads. In October 2026 two eligible
candidates were still in Response to Review, and one September member (Vrieo)
was featured while unpublished.

**A template is featured once.** Never top up from a previous batch. When
the pool has fewer distinct creators than the batch needs, widen the window
instead: Airtable query on 👛Assets with `ℹ️Is Featured?` unchecked,
`🚀Marketplace Status` = Published, quality lookup = 🥇Exceptional, Type =
Template, published within ~180 days. Age alone does not trigger any warning:
`featured_candidates` applies its recency window separately, so older picks
are simply absent from it. `set_featured_pick` warns `not_currently_eligible`
only when the eligibility formula itself fails (Exceptional quality plus the
re-feature cap). Treat that warning as a real quality or re-feature problem to
resolve, not as expected for a wider pull. Each older pick still needs a full
site review — in October 2026 the wider pool
had a higher defect rate (dead CTAs, wrong buy links, leftover identities
from other templates, off-marketplace store links) than the recent one.

Prioritize `monthsSinceSubmission: 0`; the past month is the fallback pool.
Each candidate carries pick/reason/draft state, template `categories`,
creator name, creator-times-featured, templates the creator already has in
the upcoming batch, and read-only `voteTallies`
(up/down/net/`inQualifiedPool`) — enough to judge batch readiness without
writing anything. The summary's `categoryCounts` shows the pool's category
distribution: the team deliberately spotlights a range of categories per
batch and avoids over-featuring the same creators, so weigh both when
picking.

## Screen the pool first (site crawl)

Before anyone judges design, crawl every candidate's `websiteUrl` and list the
links that leave the site. A short script does this for 50 sites in a few
minutes: follow the internal links (cap the page count), and report each
off-site link that is on a page other than Licenses, Style Guide, Changelog or
Instructions. In December 2026 the crawl found every exclusion before the
visual review started.

Leave a template out, and tell the reviewer who starred it, when its demo:

- sells the template outside the Marketplace: a "Buy template" button or a
  checkout link to the creator's own store, or a discount for a purchase there;
- promotes a bundle or pass that is sold outside the Marketplace;
- links to another template's demo site, or still shows another template's name;
- returns an error, or has a typo in the navigation or the hero.

A plain credit link to the creator's own studio site has been accepted. Promo
links to template stores have not. A demo that opens on the creator's own sales
page is a coordinator decision: check where each buy link goes.

The crawl does not replace the site review. It reads HTML only, so it does not
show layout, motion or copy quality. A link with `href="#"` is not a defect by
itself: tabs, filters and buttons that open a dialog use it.

## Reviewer playbook (the async "Featured Template meeting")

1. `template_review_featured_candidates` — get the pool.
2. Open each candidate's `websiteUrl` (the live `*.webflow.io` site) and judge
   the actual design. Do not judge from the marketplace listing metadata.
3. For each pick (house norm: 7 per reviewer):
   `template_review_set_featured_pick` with `reviewer_pick: true` and the
   reason drafted into **`pick_reason_draft`** — never straight to live.
4. Read the exact draft text yourself. A good reason answers: what makes it
   stand out among Exceptional templates, who it especially serves, and the
   specific quality signal. Third-person marketplace prose, ~350–450 chars.
5. Promote: resend `set_featured_pick` with `pick_reason` +
   `confirm_creator_safe: true`.
6. `template_review_cast_featured_vote` (up/down/comment) on other reviewers'
   picks. Recasting updates your vote — tallies never double-count. Put candid
   rationale in `note`; it is internal-only.

## Counting the batch

`featured_candidates` hides templates that are already featured, so it cannot
tell you how big a batch is. Count membership in Airtable:
`ℹ️Is Featured?` = checked AND `📅Is Featured Period` = the batch month
(exactDate filter), and read `totalRecordCount` rather than counting a page.

## Coordinator playbook (finalization)

1. `featured_candidates` — confirm every intended winner has
   `reviewerPick: true`, a non-empty `reviewerPickReason`, and settled
   `voteTallies` (`inQualifiedPool` requires ≥1 up vote and no down-vote
   majority).

   **Widened candidates** (the older pull above) do not appear here, because
   the tool's recency window excludes them. Check each directly:
   `template_review_get_asset` for status and MRP, and Airtable for
   `⭐Reviewer Pick Reason` (no MCP read returns it for items outside the
   candidate list) and the item's votes in 🗳️Reviewer Votes. If
   `set_featured_pick` warned `not_currently_eligible` on it, resolve that
   first; do not override it. Then finalize in step 3 **without** the
   override: `set_featured_flag` does not check recency, so an older pick that
   still has its star, passes the eligibility formula and has qualified votes
   goes through as is. Use `override_selection_checks: true` only for a
   specific unmet check that the coordinator has reviewed and accepted. The
   result records which checks were overridden.
2. Preflight the whole batch **before any flag is written or any notification
   can fire**:
   - **One template per creator.** List every winner's creator and remove
     duplicates. `set_featured_flag` does not enforce this, and picks from
     different reviewers can land on the same creator. Compare studios, not
     only creator records: two creator records can belong to one studio (the
     same website, or a credit link to the same studio on both demos). The
     November and December 2026 pools each had one such pair.
   - **Published.** `template_review_get_asset` shows `3️⃣Published🚀` with an
     MRP ID for every winner (see Candidate definition).
   - **Never featured before.** Confirm the never-featured rule on every pick.
   - **Notifiable.** The notifier skips any winner missing one of these, so
     check all of them: a creator email, a `🔗Listing URL + UTM`, a
     `🎨🔑Creator WF User ID`, and a Pick Reason. Also check that the Name
     reads correctly in an email subject line (Names are validated at
     submission and authoritative). Fix them now, not after the send.
3. Per winner: `template_review_set_featured_flag` with `is_featured: true`
   and `confirm_creator_notification: true`. The result reports
   `featuredPeriod` — expect the first of **next** month.

   **Current-month batch** (selected after the 1st, for this month): write
   `📅Is Featured Period (Override)` = the 1st of this month on every winner
   **before** ticking `ℹ️Is Featured?`. Tick first and the period resolves to
   next month, and the hourly notifier will email creators that they are
   featured *next* month. `set_featured_flag` cannot write the override, so
   write **only the override** directly in Airtable, then tick through
   `set_featured_flag` as usual so its coordinator check, live-reason check
   and selection checks still run. A winner that is **already ticked** may
   already have been emailed for next month by the hourly worker, and an
   empty stamp does not prove no email is in flight: the worker selects
   records and sends in separate steps. So first **pause the worker**: set its
   `DRY_RUN` to `"true"`, deploy, and confirm `GET /health` reports
   `armed: false`. Then read `🔔Featured Notified For Period`. If it is
   empty, write the override and continue. Re-arm the worker (`DRY_RUN`
   `"false"`, deploy, `armed: true`) only after every override is written. If it holds next month, that
   wrong email has gone out: the override cannot retract it, and the current-
   month `/run` would send a second one. Follow the correction path (a
   correction email to the creator, as in the October 2026 entry under History)
   and decide with the coordinator whether to send the current-month
   notification at all. Selection checks
   (star set, eligibility formula, qualified votes) run before the write and
   reject with `SELECTION_CHECKS_UNMET`; if featuring an item that fails them
   is a deliberate decision, resubmit with `override_selection_checks: true`
   — the result then records exactly which checks were overridden.
4. **What you just armed**: the `marketplace-featured-notifier` worker
   (CREATE SOMETHING Cloudflare account, cron `:17` past each hour; source in
   `packages/marketplace-featured-notifier`) sends each
   creator a bell + email **quoting the live Pick Reason verbatim** once the
   featured period is in the future and differs from
   `🔔Featured Notified For Period`. Idempotency is per-period — creators are
   not re-notified on edits within the same period.

   The cron never sends for a current-month period, and anything added to a
   batch after its 1st is never notified (4 September 2026 additions missed
   their email this way). For a current-month batch the send is manual, and
   it comes **last**: only after step 6 confirms the live CMS shows the new
   batch and the old one is off, so creators are never congratulated on a
   batch the marketplace isn't showing. With the admin token:
   1. `GET /health` must report `armed: true`. Otherwise `/run` "succeeds"
      as a dry run and sends nothing.
   2. `GET /preview?period=YYYY-MM-01` (only the current UTC month is
      accepted). Every `skipped` entry must be resolved, whatever its reason,
      then preview again until `skipped` is empty and `eligible` equals the
      batch size. A creator who stays skipped must be fixed and sent before
      the month ends: the worker rejects a past month, so that notification
      is then lost.
   3. `POST /run?period=YYYY-MM-01`, then check the response: `dryRun: false`,
      `notified` equal to `eligible`, and `failed` empty.
5. **Abort path**: uncheck via `set_featured_flag` with `is_featured: false`
   before the cron fires, or set the worker's `DRY_RUN` to `"true"` and
   redeploy (immediate kill switch).
6. **CMS**: as of 2026-10-01 Whalesync carries the new batch on its own.
   Within about 5 minutes of the Airtable writes, all 25 October items had
   `featured-2` on, `featured-date` = the period and the live reason (plus a
   renamed template's new name), published. Verify rather than write: read
   `/items/{id}/live` on the Templates collection (`641b464e78789f611a5d4496`).
   In December 2026 all 25 arrived in about 2 minutes.

   **The previous batch.** At the month rollover Whalesync switches
   `featured-2` off for each old item whose Airtable row is in sync, and keeps
   `featured-date`. On 2026-12-01, 20 of the 25 November items were off by
   15:00 UTC (the three items that were checked had changed between 13:43 and
   14:20 UTC). The items that stay on are the ones that were written by hand in
   the earlier month, because their rows did not sync. So do not assume either
   state: scan the live collection for `featured-2` on, and switch off each
   item that is not in the new batch with a `PATCH …/items/live` (leave
   `featured-date` as history). The same scan finds a duplicate item that the
   sync switched on. The batch is done when the scan shows exactly the batch
   size, all with the new date.

   The live endpoint returns 409 for an item that was never published; skip
   those. Any CMS write resets the listing's visible "Published on" date to
   today. An old item's `ℹ️Is Featured?` stays checked in Airtable (sticky
   history). Re-read each item that you switched off by hand about 15 minutes
   later and again the next day. If one switched back on, the batch is not
   done: it needs a stable source-side value, which is an open process
   decision, so raise it rather than repeating the PATCH.

## Safety rules enforced in code

| Rule | Enforcement |
| --- | --- |
| Agent copy never lands directly in the live reason | `pick_reason` requires `confirm_creator_safe: true`; drafts go to the AI-draft staging field |
| No raw HTML in the live reason (truncates the Zendesk-parsed email) | `RAW_HTML_IN_PICK_REASON` (400) |
| No featuring without a live reason (the email quotes it) | `MISSING_PICK_REASON` (409) — rejected before any write, never overridable |
| No featuring an unstarred / ineligible / unqualified item silently | `SELECTION_CHECKS_UNMET` (409) pre-write; `override_selection_checks: true` records a deliberate exception |
| Finalization is coordinator-only | `FEATURED_COORDINATOR_REQUIRED` (403) |
| One vote per reviewer per asset | Upsert + deterministic duplicate self-heal (lowest record id wins) |
| One voting state per asset | State merge before every vote write |
| Internal shorthand leaking to creators | Style warning on "Main quality signal:" and length outside ~250–600 chars |

Vote `note` text is never surfaced by any creator-facing path — keep it that
way when building on these tools.

## Troubleshooting

| Symptom | Meaning | Fix |
| --- | --- | --- |
| `FEATURED_COORDINATOR_REQUIRED` | Reviewer lacks the directory grant | Coordinator finalizes, or add the reviewer's account id to `FEATURED_COORDINATOR_ACCOUNT_IDS` and redeploy |
| `MISSING_PICK_REASON` | Winner has no live reason | Promote a reason via `set_featured_pick` first |
| `CREATOR_SAFE_CONFIRMATION_REQUIRED` | Live-reason write without the confirmation | Human reads the exact text, resend with `confirm_creator_safe: true` |
| `SELECTION_CHECKS_UNMET` | Star, eligibility, or qualified votes missing on a finalization target | Fix the selection state, or override deliberately (`override_selection_checks: true`) after coordinator confirmation |
| Candidate counts differ from the Airtable interface | Different windows: grid view = rolling past month only and does not exclude already-featured; the interface stat (and this tool) = months ≤ 1 + not featured | Expected; the tool matches the interface stat |
| A featured template still shows as a candidate | `include_already_featured: true` was passed, or its `Is Featured?` was unchecked | Check the flag state in the result |
| Schema drift suspected | Field renamed in Airtable | `AIRTABLE_API_KEY=… npx tsx scripts/audit-airtable-schema.ts` — covers both featured tables and all featured field names/IDs |

## History worth knowing

- `ℹ️Is Featured?` is sticky history — ~620 assets carry it from past batches.
  Never gate anything on the checkbox alone; the period formula and the
  eligibility formula are the reliable gates.
- `⭐Reviewer pick` and the Pick Reason used to be set together in the
  interface; roughly half of a batch historically had the reason but not the
  star. The reason is the content; the star is bookkeeping.
- The August 2026 batch shipped 6 AI-written reasons that replaced reviewer
  text without a re-read — the `confirm_creator_safe` gate exists so that
  cannot happen silently again.
- The September 2026 batch was never backfilled to the CMS, so the homepage
  showed August's picks all of September. Check the CMS on the 1st.
- `📅LMT Is Featured?` only tracks the `ℹ️Is Featured?` checkbox, so a
  period moves only when someone unticks and reticks it (Xodex moved
  from August to September that way).
- The style check catches "Main quality signal:" but not its variants
  ("Its strongest signal is…", "Its strongest feature is…"). Read for those.
- October 2026 initially re-featured seven September templates (misread of
  "previously selected"). Reverting took an override clear, a live CMS PATCH
  back to the September date, and a correction email to seven creators via
  Zendesk. The emails are the part you cannot undo: confirm the never-featured
  rule on every pick before `set_featured_flag` or the notifier run.
- One November 2026 creator was skipped for a missing
  `🎨🔑Creator WF User ID` and was not sent later in the month. In December
  the worker no longer accepted `period=2026-11-01`, so that creator never got
  the notification.
- December 2026: the recent pool was large enough (51 templates from 36
  creators), so no wider pull was needed. The site crawl was new. It found 4
  templates that sell or promote outside the Marketplace, 2 of them starred.
  One template that was featured in November was republished later that month
  with the same kind of link, so a featured demo can change after the batch.
