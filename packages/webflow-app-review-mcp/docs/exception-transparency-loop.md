# App Review Exception Transparency Loop

> **Companions:** [`partner-app-exception-rationale.md`](./partner-app-exception-rationale.md) — when an exception is warranted and how to explain it. [`consent-category-standard-provisional.md`](./consent-category-standard-provisional.md) — the current bar for consent/CMP apps. This document is the *mechanism*; those two are the *substance*.

Slack channel **#app-review-exceptions** (`C0BN54FQU84`, private) is the transparency surface for app review exceptions and holds. **Airtable is the source of truth** — decisions are made by setting fields on `🖌️Asset Versions` (`tblHxZ2hgSFLZxsZu` in `appMoIgXMTTTNIc3p`); Slack threads carry the discussion.

## The rules (per #app-review-exceptions process feedback, 8/6/2026)

1. **Dual sign-off.** Final approval requires BOTH review sign-off AND an approved exception. An exemption for one item never implies version approval — reviews usually carry several items.
2. **Stop early, hold, don't test.** If review finds a blocking item with no exemption, the review ends there: place the version ⏸️On Hold (reason: *Pending Exception Decision*) and raise the exception. Don't spend testing time on an app that has to change anyway.
3. **Partnership apps never get rejection emails.** Rejections are flagged internally (❌Rejected (No Notification)) and routed to partnerships for the exemption decision. **Exception (8/13):** a rejection driven by a DENIED exception is the partnerships decision — the standard email is intended and the shield skips it.
4. **Exemption granted ≠ done.** After an exception is approved, the app still needs a full testing round plus any other outstanding items before ✅Approval.
5. **Decision chain (simplified 9/15/2026; updated 11/04/2026).** Every exception decision goes to Micah Johnson + the app review team (Shea Sisco, Pablo Miranda). The review team decides when to escalate an item to Legal or Security. Notifications (🆕Requested post, ✅/❌ cc, undecided-queue DM) go to Micah for now. Earlier rulings stay valid as precedent. The partner-lead recommendation lane (Greg Kelly, formalized 8/17) is retired from the Slack post; Greg remains Relationship Owner on 👛Assets. Remaining retirement steps (Dify surface, `DECIDERS_JSON`, exception-decisions-mcp docs) are in **Direction (9/10/2026)** below. **A denial releases the feedback to the developer automatically** — the version moves to ❌Rejected and the standard pipeline emails the review feedback (no more silence after a denial; the Sparkfive gap).
6. **Intake hold + auto-release (8/18; convention rewritten 9/16).** A new submission arriving while the app has undecided ⚖️exception items is automatically placed ⏸️On Hold (Pending Exception Decision) at intake. **The hold is not a wait.** On arrival the reviewer verifies every pending item the resubmission claims to fix and closes those rows as *resolved in resubmission* (rule 7) — no policy decision is needed for an objective fix, and until 9/16 those rows sat in the decision queue blocking the gate for nothing (Flowout: 7 of 16 rows). Only rows that need a policy call wait for the review-team decision (Micah + review team since 11/04/2026). When the last item is decided or resolved, the version auto-releases back to 🆕Ready for Review and the reviewer is DM'd to run the testing round. A reviewer who deliberately needs to proceed sets 🏃🏾In Review (the hold trigger only matches Ready for Review). **The developer is told.** The worker's webhook leg posts a public notice on the version's Zendesk ticket when the hold lands and a reminder every 7 days while it lasts (see *Developer-facing hold notices* below) — the 8/18 Flowout holds were silent on the ticket for 29 days. **Sequence before asking for a resubmit:** decide or resolve every open row on the app first, or the next bundle is auto-held on the same rows.
7. **Resolved in resubmission (9/16/2026).** A pending ⚖️Exceptions row whose fix the reviewer has verified in a newer bundle is closed with `app_review_resolve_exception_item`: ⚖️Status → 🔙Withdrawn (already excluded from `Undecided?`) plus `✔️Resolved in Version`, `✔️Resolution Notes`, and a dated "Resolved in vN" line appended to the decision-notes history. The status select cannot grow a new option via API, so Withdrawn + evidence *is* the status; the link field is what distinguishes a fix from a retraction everywhere (worker Slack narration says "resolved in resubmission", the MCP history copy block says "resolved in v102"). Refuses rows already ✅Approved/❌Denied and versions from another app. Use it for objective fixes with cited evidence only; policy questions still go to the decision-maker.

## Direction (set 9/10/2026, Micah): decision chain and pipeline changes ahead

**Status: direction only.** Nothing live has changed. The automations, the Dify surfaces, the decision MCP identities, and every current-state section of this document still describe the Greg → Adam chain, and the 🆕Requested post still mentions both. Filings made today (Phrase v38, Finsweet Components v69, Consent Pro v51) went out on that wiring and that is expected. Do not edit the automations or the decision MCP until the checklist below is worked; this section exists so the next person knows the target, not so they act on it piecemeal.

**What changes**

1. **The partner-lead recommendation lane is retired.** Greg Kelly is no longer assisting with partner-lead review of exceptions and should stop being tagged in exception posts. Interim owner for every exception decision, technical and business alike, is **Adam Lehman & team**. Greg remains the relationship owner on 👛Assets (the `Relationship Owner` field is unchanged); who carries exemption scope and open items to the developer, previously the partner-lead via `draft_developer_update`, is open again.
2. **The process and the developer docs go AI-native.** This loop, the exception-decisions MCP docs, the Marketplace guidelines, and the developer skills on the submission form (`webflow-app-preflight`, `webflow-app-review-remediation`) are to be rewritten so that findings, rationale, recommendations, and developer feedback are produced and consumed by agents end to end, with humans holding the allow/deny.
3. **Daybreak Blue joins the pipeline as an independent AI security reviewer.** Piloted Aug 2026 on the monorepo identity work as a bounded, read-only, pre-production security reviewer (Linear CRE-1789), with review, remediation, and production proof kept as separate states. Its placement in app review is undecided: a gate before the human reviewer's round, an adjudicator of the reviewer's security findings before they reach Adam, or both. Its access is gated (OpenAI Trusted Access for Cyber) and it is materially more expensive per token than the general models, so it belongs on the security-flagged subset, not every submission.

**Before the live process changes (in order)**

- [ ] Decide Daybreak Blue's role, identity (a `role: automation` key like the recommender, so it can advise but never decide), evidence contract, and where its output lands (⚖️Decision Notes advisory line, or a governance finding).
- [ ] Rewrite the developer docs and skills for the AI-native flow; publish before the chain changes so developers see one consistent process.
- [x] Edit `wflBcRnidEULHXzUn`'s 🆕Requested post: drop the Greg mention, decision chain = Adam Lehman & team. **DONE 9/15/2026: draft written via MCP, Micah clicked Update the same morning; live post now reads "*Decision:* @Adam Lehman & team (allow/deny)"** (the automation has no script node, so `update_automation` accepted it; the 8/7 "script-bearing" note applied to a different automation).  Also 9/15: North Embedded Checkout v1 (`recCsf7iN17TTA8G2`) closed as housekeeping: 22/22 items decided (13 approved, 9 denied), version superseded by v3–v5 (approved Aug 21–28), moved to ❌Rejected (No Notification) first so the ❌Denied aggregate flip could not fire the developer-email release.
- [ ] Retire Greg's Dify surface ("Exception Decisions — Partner Lead") and his partner-lead identity in `DECIDERS_JSON`; keep `recommend_exception_item` for the automation lane only.
- [ ] Rewrite rule 5 above and the decision-chain wording in `packages/exception-decisions-mcp/docs/`.
- [ ] Assign developer-comms ownership for exemption scope + open items.
- [ ] **Decider change (11/04/2026). Deciders: Micah Johnson + the app review team (Shea Sisco, Pablo Miranda); escalation to Legal/Security at the team's call; notifications to Micah.** **LIVE 11/04** (written via MCP, Micah-approved Update clicked via ego-browser, no unpublished changes after): `wflBcRnidEULHXzUn` (🆕Requested names Micah + review team; ✅/❌ cc Micah) and `wflRQK15vUpqKxYtR` (DM → Micah). The previous final-decider identity and its Dify surface were retired 11/04. Still open: decide whether Shea and Pablo get their own `DECIDERS_JSON` identities.

## Preflight gate guardrails (approved 8/10/2026)

Two standing-guidance rows in the reviewer-exceptions base (`appXfYXnivsUT1kLg`/`tblqkbW0SptshgPiw`) bound what the preflight gate may decide. This loop is the appeal path for both.

1. **A preflight failure is never final by itself** (`recQaZVM9BQAik8at`). Ambiguous results (no-proxy declaration, missing source maps) → manual reviewer review, never automated rejection. Clear failures → resolve-and-resubmit, not marketplace ineligibility. Disputed findings escalate as one ⚖️Exceptions row per item.
2. **A preflight pass does not replace e2e review** (`recOm7ZqCqbXlmEsD`). A passing evidence package only admits the submission to the standard queue; the full testing round still runs, and reviewer replay remains the verification for developer-run results.

Companion policy: partner-app runtime findings are flags routed here as per-item rows, not blockers (`recAIZJnheIHrdBiD`, same base).

## Reviewer workflow

1. Review the app in Airtable as normal (feedback in `📝Review Feedback` / `📝Agent Review Feedback`).
2. To raise an exception: fill `⚖️Exception Type` + `⚖️Exception Rationale`, then set `⚖️Exception Status = 🆕Requested`. A post lands in #app-review-exceptions. **If the review carries several exception-worthy items**, also add one row per item in the `⚖️Exceptions` table (fill Item/Type/Rationale first, then set `⚖️Status = 🆕Requested`) — the version can't be approved while any row is undecided. Every item's `⚖️Rationale` carries both registers: the technical finding AND a plain-English translation (see **Plain-English layer** below).
3. Park the version: set `⏸️Hold Reason = Pending Exception Decision` (+ `⏸️Hold Notes`), then flip `📝Review Status = ⏸️On Hold`. Review time stops here.
4. Discussion happens in the Slack thread. Partner-led + reviewers see everything.
5. The decision-maker sets `⚖️Exception Status = ✅Approved` or `❌Denied` with `⚖️Exception Decision Notes`. The decision posts back to the channel, **and the assigned reviewer gets a DM to resume the review with a full testing round** (when the version was on hold for the decision).
6. Approving the version while any exception is undecided is blocked: the automation reverts the status to ⏸️On Hold, posts to the channel, and DMs whoever flipped it. Approving with a ❌Denied exception posts a warning (verify the denied item was actually fixed).

**Sequencing rule:** fill the text fields first, flip the status second — the status flip is the trigger.

## Plain-English layer (humanizer)

Every exception item is written twice — the technical finding for reviewers, and a plain-English translation for the decision-makers and the developer. Style reference: [github.com/blader/humanizer](https://github.com/blader/humanizer) (paired with *On Writing Well*): short sentences, no jargon, concrete subjects, and the risk stated as an outcome a real person would care about, not a category.

**Why this is process, not polish (8/17/2026):** Greg's pushback on North Embedded Checkout — *"this AI assisted review has resulted in 4 pages of feedback… don't see how this direction is sustainable if we want to continue driving ecosystem innovation"* — is what happens when only the technical register reaches partnerships. The plain-English layer is how a 22-item review stays legible and decidable: each item becomes 1–3 sentences a non-engineer can approve or deny on its merits, without softening the review-side assessment.

**Mechanics** (precedent: Optibase v99 8/11, SI InstaFeed 8/12; formalized 8/17 after the North review):

- Append to each ⚖️Exceptions row's `⚖️Rationale`, after the technical text: `In plain English (<author>'s translation): … Why it matters: …` — the item's channel post then carries both registers automatically when the status flips.
- When item posts already exist in #app-review-exceptions, also thread the translation as a reply under each post.
- The technical register stays intact — the translation is an addition, never a rewrite. Review-side assessments are never edited to fit a partnerships framing.
- 1–3 sentences per item. Concrete subject ("the app", "a shopper", "the customer's site"). Say what the code does, then what it costs someone.

**Developer toolkit pointer (8/17/2026):** feedback that will be released to the developer (📝Review Feedback / Rejection Feedback) should close with a pointer to the two public developer skills on the app submission form — `webflow-app-preflight` (pre-submission gate over the patterns that most often cause rejections; SUBMIT / DO NOT SUBMIT) and `webflow-app-review-remediation` (turns issued findings into a prioritized, evidence-first fix plan and resubmission packet; READY / NOT READY TO RESUBMIT) — plus the App Review Preflight run + `wfpre_…` receipt for the resubmission. The remediation skill's finding-normalization table maps 1:1 onto ⚖️Exceptions rows (Item = Finding ID, "Confirmed:" = observed behavior, "Fix:" = acceptance criteria), and its "open decision (Judgment)" lane matches exception-pending items — a developer can fix denied and mechanical items while exemption decisions pend. Toolkit overview: `skills/WEBFLOW_APP_DEVELOPER_TOOLKIT.md` (monorepo); distribution surface is the submission form (feedback emails land in spam and skills.wf.app is Okta-gated — the form is the one surface every submitter sees; downloads are logged with the form email).

## Partnership apps

- **Source of truth**: the "Tech Partners - Business Development" sheet (`1tOctLvAumVaT1Cz6xtO1kgWC3NysAgIZceA4ogM0l6E`). The tabs that matter (Drive-export gotcha: exports flatten HIDDEN tabs without labeling them — always confirm the gid):
  - **Tech Partners** (`gid=1662426022`, visible) — current partner account list (Name | Partner Tier | Owners | Partner Type). Rows with "App" in Partner Type define partnership-app creators.
  - **Tech Partner Opps** (`gid=407376178`, visible) — **CRM-synced daily (per Greg, 8/6)**; rows with "Webflow App" opportunity type are the canonical pipeline. Orgs here count as partnership apps even before they appear on the Tech Partners account tab (that's how Wistia/Cloudinary/Sparkfive were only findable here).
  - **Archived** (`gid=813844935`, HIDDEN) — the old "App Name | App Partner | App Partner Status" list. Stale (Calendly/Paddle/Statsig live here); do not sync from it.
- **The rule (per Micah, 8/6): an app is a partnership app if its CREATOR is a partner account** with App type — not only if the app is named somewhere. A partner agency's whole catalog qualifies (e.g., all of Flowout's apps, including their Stripe app). The flag follows the creator, never a name match (skip look-alikes: Flowstar's "PayPal Button"/"Form Connectors", third-party "Google …" apps, "Make" substring hits).
- Flag the asset: check `🤝Partnership App` on the 👛Assets record (`fldzZ2Zo8a7vtIMT3`). Rolls up to versions as a lookup (`fldczL9zgq44MjxQE`) and drives the rejection shield.
- **Backfill done 8/6/2026, 134 assets flagged** in four passes: 46 by app-name match from the (later discovered stale) Archived tab, 31 by creator match against the old account list (caught Consent Pro, GlobalLink, ActiveCampaign, CartGenie, Flowout's Stripe), 53 by creator match against the current Tech Partners tab (Concord Privacy, TrustArc, Profound, Zoho Flow ×9, Smartarget ×22, IFTTT, Storylane, BuildShip, Census, Bookla, AddEvent, Basin, DataGrail, Hugeicons, Creattie, Vault Vision, LoginID, LandingRabbit, AutoBlogg, Google Ads for Webflow, CartGenie testing), then 4 from the CRM-synced Opps pipeline (Wistia, Cloudinary, Sparkfive, Sequel.io — the exception-saga apps that appear nowhere else).
- **Watch-list (pipeline Webflow App rows with no Airtable asset yet — flag at submission)**: Translated, Microsoft Teams, Adobe Stock, Hightouch, Microsoft Brand Agents, LinkedIn Ads, Conductor, Twilio Segment, Shopify, Customer.io, DeepL, Runway, Gradial, New Generation, Slack (Salesforce), Algolia, Monotype, NORTH, Marketo.
- **Open question (asked in-channel 8/6)**: partner row "Knock" (Tier 3, App) — is it knock.app (notifications, a Webflow vendor) or the "Knock AI" creator in Airtable? Not flagged pending Greg's answer.
- **Auto-sync is live**: routine **Partner App Flag Sync** (`trig_01Cxr9MbmzDcybJRcKsmsPtL`, https://claude.ai/code/routines/trig_01Cxr9MbmzDcybJRcKsmsPtL) runs daily at 13:00 UTC (8am CT), after the CRM's daily push to Tech Partner Opps. It diffs both live tabs against 👛Assets and sets 🤝Partnership App on confident creator/pipeline matches. Guardrails: flag-only (never unflags, touches no other field), look-alike traps hard-coded (Make substrings, Flowstar, third-party "Google …" apps), Knock held as ambiguous, >15 candidates in one run = post for human review instead of writing, silent when nothing changed, posts diagnostics to #app-review-exceptions on failure. Attached connectors: Zapier (Sheets), Airtable, Slack — all under Micah's account.
- Rejecting a flagged app auto-converts to ❌Rejected (No Notification) — no creator email — and posts to #app-review-exceptions for the exemption decision.
- Preferred flow is still hold-and-request (rule 2 above); the rejection shield is the backstop.

## Fields (Asset Versions, `tblHxZ2hgSFLZxsZu`)

| Field | ID | Notes |
|---|---|---|
| ⚖️Exception Status | `fldQo0XS9zJp5PifI` | 🆕Requested `selQnSOTmaanUa4nq` · 👀Under Review `selm3U2mx3jvUnD7v` · ✅Approved `selqIKFvZ2uduNIsT` · ❌Denied `selYYAJpyC0N7MNiw` · 🔙Withdrawn `selBL4H5JAWGXawK1` |
| ⚖️Exception Type | `fldYBytJAxkoax1db` | Guideline / Category Constraint / Custom Code / Scopes / Security / Pricing / Other |
| ⚖️Exception Rationale | `fldHm7bwSMkrcHYip` | Seeds the root Slack post |
| ⚖️Exception Decision Notes | `fldYVNmh3VKM7mGbV` | Posted with the decision |
| ⚖️Exception Requested By | `fldQlqegqmNwj3gWr` | Auto-filled by script (record last-modified-by) |
| ⚖️Exception Decision By | `fldQwXHkFcpNgmDSM` | Auto-filled by script |
| 📅Exception Requested Datetime | `fldonrW3JIOJQOHf4` | Stamped by script |
| 📅Exception Decision Datetime | `fldGAzs9xwwSSvjce` | Stamped by script |
| 🔔Exception Slack TS | `flddpAmN1slPDuKhZ` | Thread anchor in C0BN54FQU84 — written back by the Zap, do not edit. Separate from `🔔Slack TS` (submission channel) |
| ⏸️Hold Reason | `fldwoVrvt27LaEWIA` | Required for a meaningful hold post. `Pending Exception Decision` = `sel45W17YtyKQ0bXm` |
| ⏸️Hold Notes | `fldmcikFo6r5GyLuf` | Context for the hold post |
| 🤝Partnership App (lookup) | `fldczL9zgq44MjxQE` | Lookup of 👛Assets `🤝Partnership App` checkbox (`fldzZ2Zo8a7vtIMT3`) via the 💎Asset link |
| ⚖️Exceptions (link) | `fld8hWsxsAssmFi6u` | Linked ⚖️Exceptions rows (one per item) |
| ⚖️Undecided Items | `fldiVQqWSw5shDkZS` | Rollup: SUM of `Undecided?` over linked rows. Approval gate blocks while > 0 |
| ⚖️Denied Items | `fldzwlnjdAapVFkzp` | Rollup: SUM of `Denied?` over linked rows. Approval with > 0 posts a warning |
| ⚖️Asset Undecided Exceptions | `flddDkn2eWtplyvXd` | Rollup via 👛Asset of the asset's undecided-exceptions count — undecided items on ANY version of this app. Gate branch 4 blocks while > 0 (closes the resubmission race) |
| ⚖️Asset Approved Exceptions | `fldlmMh3U9keUyCwS` | Rollup via 👛Asset of the asset's approved-exceptions count — reviewer visibility at intake |
| ⚖️Asset Exception History | `fldNpzS3Ghqn2iNbJ` | Lookup via 👛Asset of the asset's ⚖️Exceptions reverse link — every exception item ever raised on this app, visible on every version including brand-new submissions |
| ⚖️Resolved Items | `fldNi85OKGFEg8vQg` | Reverse of ⚖️Exceptions `✔️Resolved in Version` (9/16): rows from this or a prior version that THIS resubmission fixed, reviewer-verified. Read-only here |

## ⚖️Exceptions table (per-item), `tblnbaaIbIulWl0b7`

One row per guideline item on a version — because reviews usually carry several items, and an exemption for one item must not imply the rest are fine. The version-level `⚖️Exception Status` remains the aggregate state; use the table whenever more than one item is in play.

| Field | ID | Notes |
|---|---|---|
| Item (primary) | `fldmJcVJCytD1VY1r` | The specific guideline item / failure |
| 🖌️Asset Version | `fldqVk39RERL1tVPP` | Link to the version (reverse: `fld8hWsxsAssmFi6u`) |
| ⚖️Status | `fld0D5PoJAWhYeHiI` | 🆕Requested `sel91VQaTRb8QxyoT` · 👀Under Review `sel5C6fH5rizjsx1j` · ✅Approved `sel8yzRhpRZFcORJA` · ❌Denied `selzvx0kf7EezmoYi` · 🔙Withdrawn `sel6DW2aSM0ru0gcM` |
| ⚖️Type / ⚖️Rationale / ⚖️Decision Notes | `fldUqjcnkOUO7RRKS` / `fldHNABt611HJ6JxI` / `fldZvSg7gpbBw89Hz` | Mirror the version-level fields |
| ⚖️Requested By / ⚖️Decision By | `fldg17LtSEg66IkxJ` / `fldcPJTTphd9MGnjT` | Manual for now (native actions can't write the acting user; script upgrade adds it) |
| 📅Requested / 📅Decision Datetime | `fldSP7etbvaMdEAYm` / `fldhqW4RSpazA6421` | **Auto-stamped** by the item automation on status change |
| ⚙️Current Datetime | `fldxUwzNtBv5MQqJU` | `DATETIME_FORMAT(NOW(), ISO)` — the stamp source (house pattern; string form because MCP-created formula fields can't get dateTime result formatting) |
| Undecided? / Denied? / Approved? | `fldDwkkTHErvn4atw` / `fldJXVOBAeKLACZtc` / `fldNklB5AxNSbGWC9` | Formulas feeding the version + asset rollups (empty status counts as undecided) |
| 👛Asset (link) | `fldFCAzKDAqw58BF4` | The app this exception belongs to. Reverse field on 👛Assets: `fldsXCY1wmJdLQgA4`. Set by the MCP at creation; the `⚖️Exception → 👛Asset auto-link` automation is the backstop for hand-created rows |
| ✔️Resolved in Version | `fldjk5Nj7NMJM1gz5` | Link to the resubmitted version whose bundle the reviewer verified the fix in (9/16). Non-empty = *resolved in resubmission*; status is 🔙Withdrawn alongside. Written by `app_review_resolve_exception_item` |
| ✔️Resolution Notes | `fldGdY0Zyl1m9vMcw` | What was verified (file/line/evidence). Required by the resolve tool |
| 📅Resolved Datetime | `fldUJpPcA8A2EQkZD` | `lastModifiedTime` on `✔️Resolved in Version` — auto-stamped, read-only |
| ⚙️👛Asset Record ID (via Version) | `fld2v3CWkknayjbjA` | Helper lookup (version → asset record ID) the auto-link automation copies from |

**Why the asset link exists (8/6/2026):** all ⚖️ fields on versions are per-version — a resubmission's record starts blank, so a reviewer opening vN+1 saw no trace of vN's exceptions, and the gate couldn't block approval while a *prior* version's exception was undecided. Exceptions → version → asset is two hops and Airtable lookups traverse one, so exceptions link to the asset directly. 👛Assets carries `⚖️#️⃣Undecided Exceptions` (`fldWDRlf1gM9vUR6d`) and `⚖️#️⃣Approved Exceptions` (`fldrqvpAWklli7epo`); versions surface them via the three ⚖️Asset fields above. History is visibility; only the undecided count gates.

**The durable exemption record (per Pablo's ask, #marketplace-app-reviews 8/7/2026):** partner-led asked for "a durable exemption note on the Airtable asset record… decision owner and date, exact finding exempted, rationale, remaining findings, and current review status." Every element already exists — point people here rather than building anything new:

| Asked for | Where it lives |
|---|---|
| Decision owner + date | `⚖️Exception Decision By` + `📅Exception Decision Datetime` (version) / `⚖️Decision By` + `📅Decision Datetime` (per-item; datetimes auto-stamped, owner manual until the script upgrade) |
| Exact finding exempted | ⚖️Exceptions row `Item` (+ `⚖️Type`) — one row per finding |
| Rationale | `⚖️Exception Rationale` / per-item `⚖️Rationale`, plus `⚖️Exception Decision Notes` |
| Remaining findings | `⚖️Undecided Items` rollup + `📝Review Feedback`; the approval gate blocks while any item is undecided |
| Current review status | `📝Review Status` (+ `⏸️Hold Reason`) |
| Durable on the asset (survives resubmission) | ⚖️Exceptions → 👛Asset link; `⚖️Asset Exception History` + undecided/approved counts visible on every version, including brand-new bundles |

The one piece NOT yet built: surfacing the decision back into the **submission thread** in #marketplace-app-reviews (decisions post to #app-review-exceptions only). The version's `🔔Slack TS` anchors the submission thread; this lands in the MCP-worker delivery leg (see Not done / future).

**MCP access (deployed 8/6/2026):** the app-review MCP reads all exception/hold fields on versions and exposes the per-item table via `app_review_list_exception_items`, `app_review_create_exception_item` (deliberately does not set status — sequencing rule), `app_review_update_exception_item`, and (9/16) `app_review_resolve_exception_item` (rule 7 — closes a reviewer-verified fix without a decision-maker; note `decision_notes` overwrites in Airtable, and the resolve tool resends the existing history plus the new line so nothing is lost). Since 8/6 late (deployed, version `d1517a2d`): `create_exception_item` also sets 👛Asset from the version automatically, and versions expose `asset_undecided_exceptions` / `asset_approved_exceptions` / `asset_exception_history` read-only. Version-level exception/hold fields are writable through `app_review_update_version_review`; script-stamped fields (datetimes, requested/decision by, Slack TS) and the rollups are read-only in the field map. **Interface:** the ⚖️Exceptions page in the 📝Review Team Dashboard (`pagUxgsM6AAQK51Oh`) is the team-facing window — tabs for Needs Decision / Approved / Denied; the 7 pre-table decisions were backfilled as per-item rows 8/6.

## Decision-maker MCP (exception-decisions-mcp, deployed 8/17/2026)

Decision-makers (partner-lead → final allow/deny) get their own MCP surface instead of the reviewer MCP: **`https://exceptions.mcp.createsomething.agency`** (worker `exception-decisions-mcp`, source `packages/exception-decisions-mcp/` in the current monorepo — not this preserve tree). Tools: `list_pending_exceptions`, `get_exception_item`, `decide_exception_item`, `decide_version_exception`, `whoami`. Per-person keys (`DECIDERS_JSON` secret) carry identity: decisions stamp `⚖️Decision By` (best effort) and always append a signed attribution line to the decision notes. Guardrails mirror this loop: item decisions are individual; version-level approval refused while ⚖️Undecided Items > 0; version-level denial requires `confirm_release: true` because the denial follow-through emails the review feedback to the developer. Auth forms: `Authorization: Bearer <key>` on `/mcp`, or `/mcp/<key>` path form for clients without header support (claude.ai custom connectors). Keys live in `.deciders.local.json` (gitignored) — distribute via 1Password, rotate by re-uploading the secret.

**v1.1.0 (8/17) — partner-lead tools**: `recommend_exception_item` (records an approve/deny recommendation without deciding — sets the item 👀Under Review + appends "Partner-lead recommendation: …" to the notes for the final decision-maker) and `draft_developer_update` (composes a developer-facing status update from the records: exempted / requires-fixes / pending, plain-English first, closing with the developer skills toolkit pointer — returned as a DRAFT the partner-lead sends through their own channel; the tool never contacts the developer). This gives the "who communicates exemption scope + open items to the developer" ownership question (open since 8/7) a working answer: the partner-lead composes from the records and delivers personally. Dify surface keys exist for both Adam (final) and Greg (partner-lead).

**Dify agent surfaces (live 8/17, interim)**: Adam — "Exceptions Decisions" (`https://udify.app/chat/LiJy3IyQpdxpvHUh`); Greg — "Exception Decisions — Partner Lead" (`https://udify.app/chat/drMfcxMzQ9nSK0f9`, 7 tools incl. recommend + draft). ⚠️ These are public chat URLs acting AS the named person — treat each link as a credential; revoke a surface by removing its `surface: "dify"` entry from `DECIDERS_JSON` and re-uploading the secret. Agent instruction sets live in the exception-decisions-mcp session records; keys in the package's `.deciders.local.json` (gitignored).

**Technical-recommendation lane → automation (direction set 8/18, infra deployed same day)**: per Paige's 8/18 relay of Greg's feedback (*"for the technical things I don't know if I should say yes or no — these feel like Adam decisions"*), the partner-lead recommendation step for **technical** items (Security, Custom Code/Scopes, technical Guideline) moves to a Dify-workflow automation writing advisory recommendations under its own `role: automation` identity; **Greg stays cc'd** (decision-chain mentions unchanged) and keeps the business lane (Pricing/Billing, partnership stakes) + developer comms; Adam remains the only decider. Runbook: `packages/exception-decisions-mcp/docs/dify-recommendation-runbook.md` (current monorepo — routing rules, ruleset v1, Dify Service API calls, verified automation impact map). **v1.2.0 deployed 8/18** (Micah-approved): role-aware recommendation prefix ("Automated recommendation (advisory):" for automation keys) + decide tools refuse automation keys server-side; `DECIDERS_JSON` now 6 identities (new: Exception Recommendation Automation, role automation). Shadow run over the live queue same day (zero writes): 20 DENY leans + 2 NEEDS-HUMAN, calibration page at `https://wrop.wf.app/w/exception-recommendation-shadow-run-8-18-aigsn5` — first live write-run gated on Adam ≥16/20 + the Dify workflow app creation. The lost worker source was recovered from the Cloudflare deploy and rebuilt: `packages/exception-decisions-mcp/src/index.ts` (+ `docs/recovered-deploy-v1.1.0.{md,js}` as the v1.1.0 reference).

## Automations (live)

> **11/4/2026 — blocking retired (Shea, #app-review-exceptions thread).** The gates stopped the team from moving apps around the queue with status changes. Changes: `⚖️Approval Gate + Partnership Shield` branches 3–5 no longer revert ✅Approved to ⏸️On Hold or DM the approver — they post a soft ⚠️ warning only. `⚖️Intake hold` and `⚖️Exception release` are turned **off** (not deleted; re-enable in the UI if the policy returns). The worker's `ensureApprovalUnblocked` 409 (`APPROVAL_BLOCKED_UNDECIDED_EXCEPTIONS`) is removed from `approve_version`, `update_version_review`, and the routed asset-status path. Still live: the `❌Denied`-while-items-undecided guard (`DENIAL_BLOCKED_UNDECIDED_ITEMS`), the ⏸️On Hold channel post, the daily denied-without-rejection sweep, and the worker's developer hold notices (fire only if someone sets Hold Reason = Pending Exception Decision by hand). The "Stopgap caveat" recipe below is moot while blocking is retired.

Six verified **deployed and live** (drafts match deployed versions as of 8/17/2026), plus two intake/release legs created 8/18 as **drafts pending enable**:

| Automation | ID | Trigger |
|---|---|---|
| ⚖️Exception Status → #app-review-exceptions | [`wflBcRnidEULHXzUn`](https://airtable.com/appMoIgXMTTTNIc3p/wflBcRnidEULHXzUn) | `⚖️Exception Status` changes. 🆕Requested post carries the decision-chain mentions (Greg → Adam, 8/17). ✅Approved post carries the "exception only" caveat + DMs the reviewer to resume when the version is on hold for the decision. **❌Denied auto-releases the feedback to the developer** (8/13 + 8/17): on the On Hold + Pending Exception Decision state it fills what's missing (copies 📝Review Feedback → Rejection Feedback; defaults Rejection Reason to Guideline Infringement) and flips 📝Review Status = ❌Rejected in one atomic update so the standard pipeline emails the partner; falls back to a reviewer DM + channel warning only when there is nothing to send. Auto-stamps 📅Exception Requested/Decision Datetime from ⚙️Current Datetime |
| ⏸️App On Hold → #app-review-exceptions | [`wflZxJWJUDm58R5r6`](https://airtable.com/appMoIgXMTTTNIc3p/wflZxJWJUDm58R5r6) | `📝Review Status = ⏸️On Hold` AND `🔔Slack Channel = C04DDRJ5VGT` (app-type versions) |
| ⚖️Approval Gate + Partnership Shield | [`wflqWGjY4PsXCog3U`](https://airtable.com/appMoIgXMTTTNIc3p/wflqWGjY4PsXCog3U) | **Visibility-only since 11/4/2026** (approval branches post a warning, no revert). Historical: `📝Review Status` changes. Six branches: 🤝partnership rejections → No Notification — **branch 1 SKIPS denial-driven rejections** (`⚖️Exception Status = ❌Denied`, added 8/13 after the Sparkfive live test) so the release email is never suppressed; approvals blocked (revert to ⏸️On Hold + post + DM) while the version's exception is undecided, while ⚖️Undecided Items > 0, or while `⚖️Asset Undecided Exceptions > 0` (undecided exception on ANY version of the app — closes the resubmission race); two soft ⚠️denied-exception warnings |
| ⚖️Exception Items → #app-review-exceptions | [`wflwRPrmqvWN8HrAn`](https://airtable.com/appMoIgXMTTTNIc3p/wflwRPrmqvWN8HrAn) | `⚖️Status` changes on an ⚖️Exceptions row; auto-stamps 📅Requested/📅Decision Datetime |
| ⚖️Exception → 👛Asset auto-link | [`wfl7w27lIpKXIS3QP`](https://airtable.com/appMoIgXMTTTNIc3p/wfl7w27lIpKXIS3QP) | ⚖️Exceptions row has a version but no asset → copies the version's asset into 👛Asset. Backstop only: the MCP sets the link at creation |
| ⚖️Denied exception w/o rejection — daily sweep | [`wflcn4fLNsPCNzCpX`](https://airtable.com/appMoIgXMTTTNIc3p/wflcn4fLNsPCNzCpX) | Cron, daily 9:00 AM Central (created 8/13 after Sparkfive v7). Finds versions with `⚖️Exception Status = ❌Denied` still sitting `⏸️On Hold` + `Pending Exception Decision` — a denial recorded but never released — and posts one reminder per stuck record to the channel until the version leaves On Hold. Safety net behind the auto-release; catches pre-automation denials and nothing-to-send fallbacks |
| ⚖️Intake hold — undecided exceptions on the app | [`wflMSqzPwS501b7Ar`](https://airtable.com/appMoIgXMTTTNIc3p/wflMSqzPwS501b7Ar) | **OFF since 11/4/2026.** Historical: Deployed (first fire 8/19, Storesynk v68). recordMatchesConditions: app-type version 🆕Ready for Review while `⚖️Asset Undecided Exceptions > 0` → atomic ⏸️On Hold + Pending Exception Decision + explanatory notes, DM to the assigned reviewer. The channel post comes free via ⏸️App On Hold. Escape hatch: 🏃🏾In Review doesn't match the trigger. Not retroactive — fires on new matches only. **9/16: Hold Notes + DM text rewritten as a DRAFT via MCP** (verify claimed fixes now with the resolve tool; only policy rows wait; developer is notified automatically) — **publish with the Update button** |
| ⚖️Exception release — resume versions when all items decided | [`wfleu2e0kOz68y9xK`](https://airtable.com/appMoIgXMTTTNIc3p/wfleu2e0kOz68y9xK) | **OFF since 11/4/2026.** Historical: DRAFT 8/18 — enable BEFORE pending decisions land** (else already-held versions need a manual flip). recordMatchesConditions: ⏸️On Hold + Pending Exception Decision + `⚖️Asset Undecided Exceptions = 0` (app-type); branch checks the version-level ⚖️Exception Status is settled/empty → flip 🆕Ready for Review + reviewer DM + channel post. Race-free: fires when the rollup recomputes to 0, no findRecords racing stale rollups. Mutually exclusive with the intake hold (>0 vs =0) — no ping-pong. Hold Reason/Notes left as history |

## ⚠️ Stopgap caveat + race-free upgrade (UI recipe — the one remaining open item)

`⚖️Approval Gate + Partnership Shield` runs in parallel with `🖌️Review Status Trigger`, so on a stray approval/rejection the creator email can fire before the revert lands (the revert + Slack posts still make the state loud and consistent within seconds). The race-free fix is moving the four blocking branches INTO `🖌️Review Status Trigger` — branches in one conditional group are first-match-wins, so a matched guard prevents the notification script from ever running.

**This is UI-only — confirmed 8/7/2026.** An MCP `update_automation` attempt was rejected by Airtable's API: *"This automation contains a read-only node (customScript) that cannot be edited through the API."* Any automation with a Run-a-script action (the Review Status Trigger has five) is read-only to the API. Don't retry via MCP; it's a ~5-minute UI edit.

In the `🖌️Review Status Trigger` automation editor, add four branches to the existing conditional group (copy conditions/actions/message text from the corresponding `⚖️Approval Gate + Partnership Shield` branches, which remain live as the reference):

1. **"🤝Partnership Rejection — no creator email"** — insert ABOVE "🚨Error: Rejection Reason Missing".
   Conditions: `📝Review Status` is `❌Rejected` AND `🤝Partnership App` is not empty.
   Actions: Update record → `📝Review Status = ❌Rejected (No Notification)`; Send Slack (Marketplace Asset Bot → #app-review-exceptions).
2. **"🚨Approval blocked: exception undecided"** — insert ABOVE "🚨Error: Publishing Checklist Incomplete".
   Conditions: `📝Review Status` is any of `✅Approved`, `✅Approved (No Notification)` AND `⚖️Exception Status` is any of `🆕Requested`, `👀Under Review`.
   Actions: Update record → `📝Review Status = ⏸️On Hold`, `⏸️Hold Reason = Pending Exception Decision`; Send Slack to #app-review-exceptions; Send Slack DM to Last Modified By's email.
3. **"🚨Approval blocked: exception items undecided"** — insert directly after branch 2.
   Conditions: `📝Review Status` is any of `✅Approved`, `✅Approved (No Notification)` AND `⚖️Undecided Items` > 0.
   Actions: same as branch 2.
4. **"🚨Approval blocked: undecided exception on a prior version"** — insert directly after branch 3.
   Conditions: `📝Review Status` is any of `✅Approved`, `✅Approved (No Notification)` AND `⚖️Asset Undecided Exceptions` > 0.
   Actions: same as branch 2 (message references ⚖️Asset Exception History).

Then delete branches 1–4 in `⚖️Approval Gate + Partnership Shield` (keep the two ⚠️denied-warning branches — as post-hoc warnings they don't need to win a race) and publish both automations, trigger first.

**Delivery model (decided 8/7, revised same day for non-MCP users):** the native `sendToSlack` actions in the Airtable automations are the **permanent backstop, not a stopgap**. They are the ceiling of what native (API-manageable, AI-native) automation actions can do — native actions cannot thread, return a message TS, write the acting user to a collaborator field, write to another base, or call a webhook; adding any of those natively requires a Run-a-script action, which the automations API cannot create or edit. Everything beyond that ceiling belongs in the **app-review MCP worker** (this package) — repo-owned TypeScript, tests, wrangler deploys, fully agent-manageable — not in Zapier or pasted scripts.

Because not everyone works through the MCP tools, the worker's trigger is the **Airtable Webhooks API** (a first-class Web API feature: `webhook:manage` PAT scope — no Zapier, no scripts): a webhook subscription on `🖌️Asset Versions` + `⚖️Exceptions` watching the ⚖️/⏸️ fields pings the worker on ANY edit, from any surface — Airtable UI, the interface, the MCP, or the API. On each event the worker fetches the payload (which identifies the acting user for UI edits via the payload's source metadata) and enriches: threaded post in #app-review-exceptions + `🔔Exception Slack TS` write-back; threaded decision reply into the version's submission thread (`🔔Slack TS`, per Pablo's 8/7 ask); `⚖️Requested By` / `⚖️Decision By` stamping; auto-proposal of approved exceptions into the reviewer-exceptions base. Design notes: webhook pings carry no data (fetch payloads by cursor; needs KV/D1 for cursor state); subscriptions expire after 7 days unless refreshed (cron trigger in the same worker); payloads MAC-signed (verify with the webhook secret); **skip `source = automation` payloads** so the loop's own revert/stamp writes don't re-trigger enrichment. Secrets: Marketplace Asset Bot Slack token + an Airtable PAT with `webhook:manage`, both as wrangler secrets. The native automations keep firing instantly as the loud, zero-dependency layer; the webhook leg adds the enrichment within seconds and degrades gracefully if it's ever down.

All `Open Asset Version` links are view-scoped to the **⚖️Exception Decisions** view (`viwM48eXQT4Mxc4Ak`, collaborative grid on `🖌️Asset Versions`: filter `⚖️Exception Status is not empty OR ⏸️Hold Reason is not empty`, only the decision-relevant ~14 fields visible). Rationale: the bare record URL resolved to each viewer's last-used view, where the ⚖️ fields are hidden — a partner-lead couldn't find `⚖️Exception Status` (Greg, 8/5). Link format: `https://airtable.com/appMoIgXMTTTNIc3p/tblHxZ2hgSFLZxsZu/viwM48eXQT4Mxc4Ak/{recordId}`. Views cannot be created or configured via Airtable's API — this view is UI-managed; if it's ever deleted, links fall back to record-only URLs and the hidden-field problem returns. Any worker-built links must keep this view-scoped format (build from `recordId`).

## ~~The Zap: "Exception Notifications (Webhook→Slack)"~~ — RETIRED 8/7, do not build

> **Retired (Micah, 8/7/2026):** Zapier + pasted scripts are not AI-native to manage — no agent can inspect, test, or safely change them. Delivery beyond the native-action ceiling goes through the app-review MCP worker instead (see Delivery model above). The Zap spec and scripts below are kept for reference only — the payload contract and message copy carry over to the worker implementation. (Historical validation, 8/4: Zapier's Slack connection posts as the same **Marketplace Assets Bot** identity `bot_id B012CB9CF5M`, threads in the private channel, and returns `ts` — proof the bot-identity approach works for whatever posts the threads.)

Build as a new Zap (or duplicate 206974173 and strip it down). **Do not reuse the existing hook** — its write-back targets `🔔Slack TS` and its Zendesk leg emails creators, which exception/hold events must never do.

**Webhook payload contract** (what the Airtable scripts POST):

```json
{
  "recordId": "rec…",          // Asset Version record ID
  "existingTs": "",            // 🔔Exception Slack TS if the thread already exists, else ""
  "messageText": "…",          // Slack mrkdwn for the main message
  "feedbackText": ""           // optional; posted as a threaded follow-up reply
}
```

**Zap structure:**

1. **Webhooks by Zapier — Catch Hook** — `https://hooks.zapier.com/<REDACTED — retrieve from the Zap's trigger settings in Zapier; treat as a secret>` (the `webhookUrl` script input)
2. **Paths:**
   - **Path A — New thread** (filter: `existingTs` is empty)
     1. *Slack: Send Private Channel Message* — Channel `C0BN54FQU84`, Message Text = `messageText`, Send as bot = yes, Bot Name `Marketplace Asset Bot`, Bot Icon `:scales:`, Auto-Expand Links = no, Include automation link = no
     2. *Airtable: Update Record* — base `appMoIgXMTTTNIc3p`, table `🖌️Asset Versions`, record = `recordId`, field `🔔Exception Slack TS` = step 1's `Ts`
     3. *(nested filter: `feedbackText` is not empty)* *Slack: Send Private Channel Message* — same config, Thread = step 1's `Ts`, Message Text = `feedbackText`
   - **Path B — Thread reply** (filter: `existingTs` is not empty)
     1. *Slack: Send Private Channel Message* — same config, Thread = `existingTs`, Message Text = `messageText`
     2. *(nested filter: `feedbackText` is not empty)* second Slack message, Thread = `existingTs`, Message Text = `feedbackText`

This gives one transparency thread per version: the root is whichever event fires first (exception request or hold), and every later event threads onto it. The async TS write-back is handled inside the Zap, so the scripts stay simple.

## ~~Airtable scripts (paste into the automations)~~ — RETIRED 8/7 with the Zap (reference only)

In each automation: **delete the conditional group with the Send-to-Slack actions** and add a single **Run a script** action directly under the trigger (the script does its own branching — no UI conditions needed). Leaving native Slack actions alongside the script will double-post.

Optional input for auto-promotion of approved exceptions: an Airtable PAT with `data.records:write` on the reviewer-exceptions base `appXfYXnivsUT1kLg` (or set the input to `SKIP`).

### Script A — exception loop (`wflBcRnidEULHXzUn`)

Input variables (name → value from trigger record):

```
recordId        → Airtable record ID
exceptionStatus → ⚖️Exception Status (name)
exceptionType   → ⚖️Exception Type (name)
rationale       → ⚖️Exception Rationale
decisionNotes   → ⚖️Exception Decision Notes
reviewFeedback  → 📝Review Feedback
versionName     → Name
creatorName     → 🎨Creator Name
recordUrl       → Airtable record URL
existingTs      → 🔔Exception Slack TS
actorName       → last modified by → name
actorEmail      → last modified by → email
webhookUrl      → (static: https://hooks.zapier.com/<REDACTED — retrieve from the Zap's trigger settings in Zapier; treat as a secret>)
airtablePat     → (static: PAT for promotion, or "SKIP")
```

```js
const cfg = input.config();
const status = cfg.exceptionStatus;
if (!status) return;

const table = base.getTable('🖌️Asset Versions');
const header = `\`${cfg.versionName}\`${cfg.creatorName ? ` by ${cfg.creatorName}` : ''}`;
const updates = {};

async function sendToZap(messageText, feedbackText) {
  const r = await fetch(cfg.webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recordId: cfg.recordId,
      existingTs: (cfg.existingTs || '').trim(),
      messageText,
      feedbackText: feedbackText || '',
    }),
  });
  console.log(`Zap hook: ${r.status}`);
}

let messageText = '';
let feedbackText = '';

if (status === '🆕Requested') {
  messageText = [
    `:scales: *Exception Requested* — ${header}`,
    cfg.exceptionType ? `*Type:* ${cfg.exceptionType}` : null,
    cfg.actorName ? `*Raised by:* ${cfg.actorName}` : null,
    cfg.rationale ? `\n*Rationale:*\n${cfg.rationale}` : null,
    `\n:thread: Discuss here. Approve/deny via ⚖️Exception Status: <${cfg.recordUrl}|Open Asset Version>`,
  ].filter(Boolean).join('\n');
  const fb = (cfg.reviewFeedback || '').trim();
  if (fb) {
    feedbackText = `:memo: *Latest review feedback* (from 📝Review Feedback):\n${fb.slice(0, 3500)}${fb.length > 3500 ? '\n…(truncated — full feedback on the record)' : ''}`;
  }
  updates['📅Exception Requested Datetime'] = new Date().toISOString();
  if (cfg.actorEmail) updates['⚖️Exception Requested By'] = { email: cfg.actorEmail };
} else if (status === '👀Under Review') {
  messageText = `:eyes: Exception now *under review*${cfg.actorName ? ` (${cfg.actorName})` : ''}.`;
} else if (status === '✅Approved' || status === '❌Denied') {
  const approved = status === '✅Approved';
  let promotionNote = '';

  // Auto-propose approved exceptions as reviewer guidance (appXfYXnivsUT1kLg)
  if (approved && cfg.airtablePat && cfg.airtablePat !== 'SKIP') {
    const res = await fetch('https://api.airtable.com/v0/appXfYXnivsUT1kLg/tblqkbW0SptshgPiw', {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.airtablePat}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: [{ fields: {
        'Title': `App exception: ${cfg.versionName}${cfg.exceptionType ? ` — ${cfg.exceptionType}` : ''}`,
        'Guidance': cfg.decisionNotes || cfg.rationale || '',
        'Knowledge Status': 'Proposed',
        'Scope': 'App Review',
        'Source Type': 'Airtable Record',
        'Source Record ID': cfg.recordId,
        'Source URL': cfg.recordUrl,
        'Review Decision Impact': 'Temporary exception',
        'Applies To': ['App'],
      }}]}),
    });
    const pd = await res.json();
    promotionNote = (pd.records && pd.records[0])
      ? `\n\n:books: Proposed as reviewer-exception guidance (\`${pd.records[0].id}\`) — needs curation before it becomes Active.`
      : `\n\n:warning: Auto-promotion to the exceptions base failed: ${JSON.stringify(pd.error || pd)}`;
  }

  messageText = [
    `${approved ? ':white_check_mark: *Exception APPROVED*' : ':x: *Exception DENIED*'} — ${header}`,
    cfg.actorName ? `*Decision by:* ${cfg.actorName}` : null,
    cfg.decisionNotes ? `\n*Decision notes:*\n${cfg.decisionNotes}` : null,
  ].filter(Boolean).join('\n') + promotionNote;

  updates['📅Exception Decision Datetime'] = new Date().toISOString();
  if (cfg.actorEmail) updates['⚖️Exception Decision By'] = { email: cfg.actorEmail };
} else if (status === '🔙Withdrawn') {
  messageText = `:leftwards_arrow_with_hook: Exception request *withdrawn*${cfg.actorName ? ` (${cfg.actorName})` : ''}.`;
}

if (messageText) await sendToZap(messageText, feedbackText);
if (Object.keys(updates).length) await table.updateRecordAsync(cfg.recordId, updates);
```

### Script B — hold loop (`wflZxJWJUDm58R5r6`)

Input variables:

```
recordId       → Airtable record ID
reviewStatus   → 📝Review Status (name)
slackChannel   → 🔔Slack Channel
holdReason     → ⏸️Hold Reason (name)
holdNotes      → ⏸️Hold Notes
reviewFeedback → 📝Review Feedback
versionName    → Name
creatorName    → 🎨Creator Name
recordUrl      → Airtable record URL
existingTs     → 🔔Exception Slack TS
actorName      → last modified by → name
webhookUrl     → (static: https://hooks.zapier.com/<REDACTED — retrieve from the Zap's trigger settings in Zapier; treat as a secret>)
```

```js
const cfg = input.config();
if (cfg.reviewStatus !== '⏸️On Hold') return;
if (cfg.slackChannel !== 'C04DDRJ5VGT') return; // apps only

const messageText = [
  `:double_vertical_bar: *App placed On Hold* — \`${cfg.versionName}\`${cfg.creatorName ? ` by ${cfg.creatorName}` : ''}`,
  `*Reason:* ${cfg.holdReason || '⚠️ not set'}`,
  cfg.actorName ? `*Placed by:* ${cfg.actorName}` : null,
  cfg.holdNotes ? `\n*Notes:*\n${cfg.holdNotes}` : null,
  `\n<${cfg.recordUrl}|Open Asset Version>`,
].filter(Boolean).join('\n');

const fb = (cfg.reviewFeedback || '').trim();
const feedbackText = fb
  ? `:memo: *Latest review feedback* (from 📝Review Feedback):\n${fb.slice(0, 3500)}${fb.length > 3500 ? '\n…(truncated — full feedback on the record)' : ''}`
  : '';

const r = await fetch(cfg.webhookUrl, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    recordId: cfg.recordId,
    existingTs: (cfg.existingTs || '').trim(),
    messageText,
    feedbackText,
  }),
});
console.log(`Zap hook: ${r.status}`);
```

## Suggested channel kickoff message (pin it)

> :wave: This channel is the transparency surface for **app review exceptions and holds**.
> • Reviewers raise exceptions in Airtable (`⚖️Exception Status = 🆕Requested`) — each one creates a thread here.
> • Discussion happens in the thread; the **decision is made in Airtable** (✅Approved / ❌Denied) and posts back automatically.
> • Apps placed ⏸️On Hold surface here with their reason.
> Nothing here is a decision record — the Asset Version record is.

## Developer-facing hold notices (worker, 9/16/2026)

**Why:** the intake hold DM'd the reviewer and posted to the channel, and told the developer nothing. Both Flowout tickets (ZD 1178628, 1178490) carried only the 8/18 "no action required" auto-reply for 29 days; the partner escalated twice through Greg. The hold itself was correct; the silence was the failure.

**What runs:** `src/hold-notices.ts` in `packages/webflow-app-review-mcp`, wired through the existing webhook leg and cron.

| Touch | Trigger | What the developer sees | Guard |
|---|---|---|---|
| Notice | Webhook payload where ⏸️Hold Reason becomes `Pending Exception Decision` on a version with a linked Zendesk ticket (`handleVersionHold` → `sendDeveloperHoldNotice`) | Public ticket comment: received, waiting on an internal policy decision, nothing to do, "if this version already fixed items, reply and tell us which" | Once per hold (D1 record `hold-notice:<versionId>` in the webhook state table); independent of the Slack thread. **Race (hit on Awesome Popups v6, 9/17):** the intake hold fires within seconds of the version record, but the Zap writes the Zendesk ticket ID back ~20 s later, so the webhook leg can see no ticket. It then stores a *pending* record (`ticketId: null`, `pendingSince`) and the next sweep completes the notice once the ticket exists, posting a `:mailbox_with_mail:` trace to the channel |
| Reminder | Worker cron (`11 */6 * * *`) → `sendPendingHoldReminders` | Public ticket comment: still on hold N days, sorry for the wait, still nothing to do; plus an `:hourglass_flowing_sand:` nudge in #app-review-exceptions so decision-makers see the clock | Every `HOLD_REMINDER_INTERVAL_DAYS` (7) since the notice or last reminder; **only for holds whose notice the worker recorded** — legacy holds never get an auto-reminder on top of a hand-written message; records close silently when the version leaves the hold |

**Comment route (12/15/2026).** A version with a Zendesk ticket keeps the ticket route above. A version with no ticket is on comment routing: with `HOLD_NOTICE_ACTOR_EMAIL` set on the worker (plus `REVIEW_COMMENTS_URL` and `REVIEW_COMMENTS_API_KEY`), the same notice and reminder text goes on the version's review comment thread and the comments service sends its notice email (`notify.kind: policy_notice`). The record gets `route: "comments"` and reminders follow it. A release sends every draft on a version, so the worker releases only when its own message is the only draft; when a reviewer has drafts there, the message waits as a draft and the next sweep (every 6 hours) tries again. The record keeps the id of that waiting draft (`draftId`); when the hold reason changes or the sweep closes the record, the worker removes the draft, so a later release of the reviewer's feedback cannot send an out-of-date notice. If the message is released but the email fails, the record gets `emailPending` and each sweep repeats the send for 24 hours (the time the service keeps an unsent email). Unset, a version with no ticket stays pending, as before. Set the variable at the app cutover, not before: while the Zap still makes tickets, a notice would go on the thread seconds before the ticket ID lands. `/health` reports `holdNotices.commentRouteConfigured`.

Copy is creator-facing (greeting, sign-off, plain language, no "exception"/"Airtable"/"blocker"/⚖️) and renders through `renderCreatorFacingHtml`, the same escape-first path as review emails. Requires `ZENDESK_API_TOKEN` + `ZENDESK_API_EMAIL` on the worker (already provisioned for `app_review_send_ticket_followup`); kill switch `HOLD_NOTICES_DISABLED=1`. `/health` reports `holdNotices.enabled` + `zendeskConfigured`; the bearer-authenticated `GET /webhooks/airtable/status` lists every hold-notice record (pending, sent, closed) for debugging — the D1 table is not readable from a laptop wrangler session without the D1 API scope.

**Flowout (the case that surfaced this):** held 8/18 by hand, before the automation and before this leg — no notice record exists, so no auto-reminder will fire; the developer updates for Optibase v102 and Awesome Popups v5 are sent by hand via `app_review_send_ticket_followup`. Optibase item #9 was re-examined 9/16 and downgraded from "development build" to a webflow.json telemetry cleanup (row `recberK0eRiEM9AQ1` rewritten; see memory `optibase-v102-exceptions`).

## Review-ticket CC for the Webflow account email (worker, CRE-2567)

**Why:** all review email goes to the ticket requester, which is the "Review contact email" from the submission form. In October 2026 a developer entered a support inbox there and missed two rounds of feedback. Their monitored address was the Webflow account email.

**What runs:** `src/ticket-account-cc.ts`, wired through the webhook leg. The versions subscription also watches 🧘ZD ID. When the Zap writes the ticket ID to an app version, the worker reads the asset's `🎨📧 Creator WF Account Email` (the 👀 Override wins) and adds it to the ticket as an email CC when it is not the requester. The update has no comment, so Zendesk sends nothing at that time. The CC address gets the later public comments.

- **Limit:** the Zap posts the first "thank you" comment before it writes the ticket ID, so the CC address does not get that first email.
- **Skips:** template and library versions, a ticket outside the Marketplace Review group, a closed ticket, an empty or invalid account email, and an address that is already the requester or a CC. The action log shows `ticket-cc <versionId> ...` with no address.
- **Best effort:** an Airtable or Zendesk error in this step is recorded as `ticket-cc <versionId> failed: <code>` and the payload continues. It is not retried, so that a Zendesk problem cannot hold back exception and hold changes.
- **Kill switch:** `TICKET_ACCOUNT_CC_DISABLED=1`. `/health` reports `ticketAccountCc.enabled` + `zendeskConfigured`.
- **Go-live:** a subscription keeps the field list it was created with. After the deploy, run `POST /webhooks/airtable/register?force=1` (bearer-authenticated) so the versions subscription watches 🧘ZD ID.
- **Not changed:** the review notification Zap and the Airtable notification scripts. Zapier blocks a publish of that Zap until its Zendesk steps move from app version 1.13.0 to 2.2.0 (deadline 2027-04-30). When that upgrade is done, the Create Ticket step can take the CC (`Email CC` field) and this leg can go.

## Not done / future

- **Decision-chain retirement + AI-native pipeline (direction 9/10/2026)**: see the **Direction (9/10/2026)** section near the top. Greg's partner-lead lane ends, Adam & team decide directly, Daybreak Blue enters as an independent AI security reviewer, developer docs and skills go AI-native. Checklist there; nothing live changed yet.
- **Race-free gate** (the only remaining hole): apply the UI recipe above, then delete branches 1–4 of the stopgap automation. UI-only — the automations API refuses to edit script-bearing automations (verified 8/7).
- **Webhook delivery leg in the worker — LIVE since 8/14** (replaces the retired Zapier/script upgrade — see Delivery model). Dedicated "Marketplace Asset Bot" Slack app approved + installed 8/14; `SLACK_BOT_TOKEN` + `AIRTABLE_WEBHOOK_API_KEY` provisioned; registration returned 201 with webhooks on 🖌️Asset Versions + ⚖️Exceptions, cron-refreshed every 6h (subscriptions expire after 7 idle days). Still to observe on the first organic event: the worker's thread root alongside the native post, `🔔Exception Slack TS` write-back, and Requested/Decision By stamping for UI edits. Build history: Code: `src/exception-webhook.ts` + `src/slack.ts`, wired in `worker/index.ts`; state in the existing `TELEMETRY_DB` D1 (`app_review_webhook_state`, lazily created — no new infra); cron `11 */6 * * *` refreshes the subscriptions and sweeps missed payloads; 48/48 tests. Endpoints (workers.dev surface): `POST /webhooks/airtable` (Airtable ping, MAC-verified), and bearer-authed (`MCP_API_KEY`) `POST /webhooks/airtable/register[?force=1]`, `GET /webhooks/airtable/status`, `POST /webhooks/airtable/process` (manual sweep). **DEPLOYED 8/7** (version `191fdf74`, via `wrangler login` OAuth — the Infisical prod-root `CLOUDFLARE_API_TOKEN` was found revoked 8/7 and still needs replacing for headless deploys). Health endpoint reports the leg's remaining gaps live (`exceptionWebhookLeg.missing`). Auto-proposal is wired to the worker's existing `AIRTABLE_REVIEWER_EXCEPTIONS_API_KEY` secret — no new KB secret needed. **Remaining to go live** (in order):
  1. `wrangler secret put SLACK_BOT_TOKEN` (in `worker/`) — via a **dedicated Slack app** (manifest ready to paste: [`slack-app-manifest.yaml`](./slack-app-manifest.yaml); create-from-manifest → Request to Install → Flowbot approval → invite the bot to `C0BN54FQU84` + `C04DDRJ5VGT` → token to 1Password Marketplace vault + wrangler secret). Investigated 8/7: there is **no existing "Marketplace Asset Bot" Slack app** — that name is a username override stamped by the Airtable/Zapier integrations (`B012CB9CF5M` is Zapier's). The `[eif bot] SLACK_BOT_TOKEN` in the shared 1Password vault is the **production incident bot (firefighter_bot)** — do not borrow it.
  2. `webhook:manage` scope on `appMoIgXMTTTNIc3p`: add it to the existing `AIRTABLE_API_KEY` PAT, or `wrangler secret put AIRTABLE_WEBHOOK_API_KEY` with a dedicated PAT. (If missing, the register call fails with a 403 — that's the tell.)
  3. Register: `curl -X POST https://webflow-app-review-mcp.createsomething.workers.dev/webhooks/airtable/register -H "Authorization: Bearer $MCP_API_KEY"`, then flip a test exception and check `GET /webhooks/airtable/status`.

  Behavior notes: only `source: client` payloads stamp `⚖️Requested By`/`⚖️Decision By` (API-sourced payloads attribute the PAT owner; automation-sourced have no user). The worker's own writes touch only unwatched fields (Slack TS, stamps), so they never re-trigger. The one visible duplication: a request event produces both the native automation's channel post and the worker's thread root — if that reads as noise later, drop the native 🆕Requested Slack action via an MCP draft edit (keep the rest of the native layer).
- **Ownership questions raised 8/7 — ANSWERED 8/17**: the partner-lead communicates exemption scope + open items to the developer, composing from the records via the decision MCP's `draft_developer_update` (exempted / requires-fixes / pending sections, plain English, developer skills toolkit included) and sending through their own channel. Denials need no manual comms at all — the auto-release emails the feedback. Queue re-entry stays mechanical (new bundle → new version row → normal intake).
- **Per-item-only denials are uncovered (identified 8/17)**: the denial auto-release, the daily sweep, and the shield's denial exclusion all key on the VERSION-level `⚖️Exception Status`. If decisions happen only on ⚖️Exceptions rows and the aggregate is never flipped to ❌Denied, no release fires, the sweep can't see it, and a manual ❌Rejected gets shield-converted to No Notification. Convention for now: **flip the version-level aggregate after the last item decision**. **Partially closed 8/18**: the release automation (above, draft) auto-resumes a held version once every item is decided — including all-denied — so the resume path no longer depends on the aggregate flip. Still uncovered: the shield's denial exclusion keys on the version-level status, so a manual ❌Rejected with only per-item denials still converts to No Notification. Convention until fixed: flip the version-level aggregate to ❌Denied when the rejection should release feedback (the auto-release branches take it from there); shield fix when wanted: extend the exclusion to check `⚖️Denied Items > 0 AND ⚖️Undecided Items = 0`.
- **Interface/view refresh**: add the ⚖️Asset fields (history + counts) to the ⚖️Exceptions interface page and the ⚖️Exception Decisions view (`viwM48eXQT4Mxc4Ak`) — views are UI-only.
- **Collaborator stamping**: datetime stamps are automatic (8/6), but ⚖️Requested By / ⚖️Decision By on both surfaces stay manual until the MCP-worker delivery leg (native actions can't write the acting user; the worker knows the authenticated caller).
- **Partnership flag at submission**: backfill is done (8/6), but new partnership-app submissions don't auto-flag — the reviewer (or a future automation matching the sheet) must check `🤝Partnership App` when the asset is created. Watch for: Straker Translations, Paddle, Turso Tech, Calendly, Moz SEO, Worldpay, AppFit, Teachable, Marker, Statsig, Gridly, Google Site Tools, and Stripe Inc.'s own app.
- **Governance receipts**: register `C0BN54FQU84` as a source in app-governance-db and include it in the agent-mediated cursor sync so exceptions become findings/receipts.
- **Hold digest**: a scheduled reminder for versions sitting in ⏸️On Hold > N days (an Airtable view on Review Status + `⏱️Days in Current Stage` covers this manually for now).
- **Slack approve/deny buttons (v2)**: interactivity endpoint on the app-governance worker writing back to Airtable.
