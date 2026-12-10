# Check Asset Name Worker

Cloudflare Worker replacement for the legacy `check-asset-name.vercel.app` validation helper used by Webflow Marketplace forms.

## Endpoints

- `POST /api/checkTemplatename`
- `POST /api/checkTemplateNameRules`
- `POST /api/checkTemplateNameIndexed`
- `POST /api/refreshTemplateNameIndex`
- `POST /api/checkTemplateuser`
- `POST /api/checkTemplateemail`
- `POST /api/checkLibraryname`
- `POST /api/checkLibraryuser`
- `POST /api/checkLibraryemail`

Template endpoints preserve the existing template submission contract. Library endpoints provide migration support for the archived `webflow.com/libraries/submit` flow, but they are not a complete Library submission app.

## Template name rules

`POST /api/checkTemplateNameRules` with `{ "templatename": "...", "labels": ["Agency", "Clinic & Pharmacy"] }` returns `{ findings, checked }`. A finding is a category or tag word in the name (`rule: "category-word"`) or a live template name one edit away (`rule: "near-name"`), each with a `kind`. The caller sends the labels and decides which kinds count and what a finding does; the endpoint never refuses a name. `checked.nearName` is `false` when the live-name read failed or took more than 8 seconds. The logic is in `src/template-name-rules.ts`. A word of the name that is a different real word (`src/real-words-near-label-words.ts`) is not reported as a misspelled category word.

## Name index

A copy of the asset names in D1 (`src/name-index.ts`, `migrations/0001_name_index.sql`), so that a name check does not wait for Airtable. Airtable is the record of truth; the worker only reads it.

- `POST /api/checkTemplateNameIndexed` with `{ "templatename": "...", "labels": [...] }` answers from the index and makes no Airtable request: `{ indexed: true, reserved, taken, findings, checked, index }`. `reserved`: an asset that is not rejected has the same name (case, spaces, hyphens, underscores and full stops do not count). `taken`: the answer of `/api/checkTemplatename`. `findings`: the answer of `/api/checkTemplateNameRules`. A name with "agent" or the standalone term "AI" gets the 400 answer of `/api/checkTemplatename`.
- `{ indexed: false, reason, index }` means the answer says nothing about the name, and the caller reads Airtable as before. Reasons: `off` (the setting), `no-database` (no binding), `empty` (never filled, or fewer rows than the minimum), `stale` (the last good sync is older than 20 minutes), `error` (D1 failed).
- `POST /api/checkTemplateNameRules` takes its near-name candidates from the index while it is usable (`source: "index"` in the answer), and from the Airtable formula when it is not.
- `POST /api/refreshTemplateNameIndex` with `{ "assetId": "rec..." }` copies one record from Airtable to the index. The form calls it after an accepted submission. The caller gives only the id; the name comes from Airtable.
- `GET /health` has `nameIndex`: `usable`, `reason`, `rows`, `lastSyncAt`, `ageSeconds`, `maxAgeSeconds`, `lastFullBuildAt`, `lastErrorAt`. It has no name.

How the index stays current (cron triggers in `wrangler.toml`):

| When | What | Airtable requests |
|---|---|---|
| Every 5 minutes | Records created since the last run, or whose name, status or type changed (a rename, a delist, a new submission) | 1 in the usual case |
| Minute 8 of each hour, when the last full build is older than 23 hours | All records, then the rows that Airtable no longer has are removed (a deleted record) | About 180, at 2 a second or less |
| First run with an empty index | The full build | As above |

A request to Airtable that takes more than 8 seconds ends the run. The run does not try again; the next scheduled run does. A full build that fails part-way, or reads less than 80% of the rows the index holds, removes nothing.

Settings (`[vars]`):

- `NAME_INDEX_READS`: `on` lets the checks read the index. Any other value: the checks read Airtable as before the index. This is the one setting that turns the index off.
- `NAME_INDEX_SYNC`: `off` stops the scheduled reads and the refresh route. The index then goes stale by itself.
- `NAME_INDEX_MAX_AGE_SECONDS` (default 1200) and `NAME_INDEX_MIN_ROWS` (default 1000): the stale and the empty limits.

The rows: the record id, the name, two normal forms of the name, the Marketplace status, the asset type and the time of the copy. Names of assets that are not live are internal. No route returns a row; only people with access to the Cloudflare account can read the database.

The index applies the filter of the Airtable view that `/api/checkTemplatename` reads (the status is not Delisted) from the stored status. If the filter of that view changes, change `NOT_IN_FORM_VIEW` in `src/name-index.ts`.

The tests use `node:sqlite` with the real migration, so they need Node 22.5 or later.

## Library Configuration

Library name checks query the Airtable Assets table and scope matches to the configured Library asset type, defaulting to `Library📚`.

Optional Library user overrides:

- `AIRTABLE_LIBRARY_USERS_TABLE_ID`
- `AIRTABLE_LIBRARY_USERS_VIEW_ID`
- `AIRTABLE_LIBRARY_USER_EMAIL_FIELDS`
- `AIRTABLE_LIBRARY_PERMISSION_TABLE_ID`
- `AIRTABLE_LIBRARY_PERMISSION_VIEW_ID`
- `AIRTABLE_LIBRARY_PERMISSION_EMAIL_FIELDS`
- `AIRTABLE_LIBRARY_PERMISSION_FIELD`
- `AIRTABLE_LIBRARY_PERMISSION_ALLOWED_VALUES`
- `AIRTABLE_LIBRARY_ASSET_TYPE`

Confirm the production Airtable Library user table/view and permission field before routing public `/api/checkLibraryuser` traffic here.

## Validation

```bash
corepack pnpm --filter @create-something/check-asset-name-worker test
```

## Creator identity check (second layer at submit)

`POST /api/checkTemplateuser` also asks the creator verification service (`src/verification-gate.ts`, contract v1.1, `POST /v1/status`) whether the creator has a pass. This worker is on another Cloudflare account than the service, so the call is HTTPS with a shared key.

- Only a creator profile made on or after `VERIFICATION_START_DATE` (ISO, UTC) is checked. The date is the Airtable `createdTime` of the creator record, from the creator query that already runs. An earlier profile never calls the service. An empty date turns the layer off.
- `VERIFICATION_SHADOW` (default `"true"`): log "would refuse" and refuse nothing. `"false"`: a profile with no pass gets `hasError: true`, `verificationRequired: true` and the creator message "Your identity check is not complete. Finish it in the Become a Creator step, or contact Support." (the staff reason is only in the log).
- The service answers `enforced: false` (its switch is off, or test mode and the email is not on its allowlist): nothing is checked.
- The creator record's `📧Email` can hold several values (an array or comma-joined). They are lowercased, de-duplicated and capped at 5, and `/v1/status` is asked for each one, one by one. A pass on any one passes. Enforced if any answer is enforced. An empty value is `no-primary-email` and means no pass, whatever the outage mode (there is no email to ask about): shadow logs `would refuse: link a Primary 📧Emails record that belongs to this creator only`; enforce refuses when the record's `createdTime` is on or after the start date. The value is empty when the creator record was made by hand with only a WF Account email, or when its Primary `📧Emails` record is linked to more than one creator.
- `VERIFICATION_OUTAGE_MODE` (default `allow_and_log`): the service is down when a call times out (5 s in total for all calls and retries of one submit check, no retry after a timeout), answers 5xx or fails on the network (one retry), answers any 4xx (no retry, logged at error level) or answers a body that cannot be read. If any call is down and no answer has a pass, the mode applies: the submit is allowed and the event is logged, also in enforce mode. `refuse` refuses instead (in shadow mode it only logs).
- `VERIFICATION_SERVICE_URL` is the base URL. Secret: `CREATOR_VERIFICATION_KEY`.
- The log holds the creator record id and the reason, never an email.
