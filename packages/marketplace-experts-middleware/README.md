# marketplace-experts-middleware

Worker between the Webflow Certified Partners site (`experts.webflow.com`), Jotform and the Experts Airtable base. It replaces the Pipedream workflows. Pipedream Workflows ends on 2027-03-31.

## Routes

| Route | Pipedream workflow it replaces | Response |
| --- | --- | --- |
| `GET /expert?expertId=` | Get Single Expert from Airtable | `{ id, createdTime, fields }` |
| `GET /project?uid=` | Get Project Data | `{ records }` |
| `GET /matches?uid=` | Experts Recommended Matches | `{ records }` |
| `POST /intake/<key>` | Jotform Project Submission | `{ status }` |
| `GET /health` | none | `{ ready, intakeMode, problems }` |

The read responses have the same shape as on Pipedream: `fields` uses field ids and holds the allowed fields only. The "keep warm" timer has no replacement, because a Worker does not need one.

## Differences from Pipedream

- A read route answers only a page on an origin in `ALLOWED_ORIGINS`. This stops other sites. It does not stop a script, so the `uid` stays the access control, as before.
- `uid` and `expertId` are checked before they go into an Airtable request.
- Each IP address gets 15 read requests in 10 seconds for each route. The matches page polls one time each second, up to 17 times, and stays below this limit.
- The request URL is not logged. It holds the `uid` and the webhook key.
- The intake needs the key in the URL. It looks for the Jotform submission id before it writes, and a later delivery does not change a record that is there. The write is an Airtable upsert on that id, so one submission makes one record, also when two deliveries arrive at the same time. Airtable does the match in one request, but its documentation does not call the match atomic.
- The intake tries a write 3 times after a server error. After a 429 it waits 30 seconds one time, because Airtable refuses each request during that time. The write continues if Jotform closes the connection during the wait.
- The spam check ignores case.
- No Airtable id, field name or blocklist entry is in this repo. They come from secrets, and a missing or partial secret stops the request before any Airtable call.

## Configuration

Secrets (`wrangler secret put <NAME>`, each one smaller than 5 KB):

| Name | Content |
| --- | --- |
| `AIRTABLE_TOKEN` | Personal access token for the Experts base only, with `data.records:read` and `data.records:write`. |
| `EXPERTS_SCHEMA` | JSON, see below. |
| `EXPERTS_INTAKE` | JSON, see below. |
| `JOTFORM_WEBHOOK_KEY` | Random string, 24 characters or more. It is the last part of the webhook URL. |
| `ALERT_WEBHOOK_URL` | Optional. Gets `{ "text": "..." }` when an intake write fails. |

```jsonc
// EXPERTS_SCHEMA
{
  "baseId": "app…",
  "expert":  { "tableId": "tbl…", "fields": ["fld…"] },
  "project": { "tableId": "tbl…", "uidField": "<field name>", "fields": ["fld…"] },
  "matches": { "tableId": "tbl…", "viewId": "viw…", "uidField": "<field name>", "fields": ["fld…"] }
}

// EXPERTS_INTAKE. Records go to the project table.
{
  "formId": "<Jotform form id, optional>",
  "submissionIdField": "<Airtable field name>",
  "fieldMap": { "<Airtable field name>": "<Jotform answer key>" },
  "emptyToNull": ["<Jotform answer key>"],
  "spam": [{ "key": "<Jotform answer key>", "contains": ["<text>"] }],
  "typecast": false
}
```

Variables in `wrangler.jsonc`: `ALLOWED_ORIGINS` (comma-separated) and `INTAKE_MODE`. With `dry-run`, the intake reads, checks and logs each submission and writes nothing. Only `live` writes to Airtable.

## Cutover

1. Set the secrets and deploy. `GET /health` must return `"ready": true`.
2. Compare before a caller changes. Call each read route and the Pipedream endpoint with the same id; the bodies must be the same. Compare the intake mapping with the values that Pipedream sent for past submissions. With `INTAKE_MODE` set to `dry-run`, a test submission writes nothing.
3. Change the page code on the site to call the read routes. Publish to the staging site first and check the pages there.
4. With `INTAKE_MODE` set to `live`, replace the Pipedream webhook URL on the Jotform form with `https://<worker host>/intake/<key>`. Do not keep the two webhooks: Pipedream does not look for a record that is there, so one submission can make two records.
5. Look for traffic that still arrives at Pipedream. It shows a caller that is not known. Then turn the workflows off and revoke the old Airtable token.

Keep `INTAKE_MODE` set to `live` in `wrangler.jsonc` after the cutover. A deploy with `dry-run` drops each submission without an error.

If the write fails, the Worker answers 502, writes an `intake_failed` log line with the submission id and sends the alert. The submission stays in the Jotform inbox.

## Commands

```bash
pnpm --filter marketplace-experts-middleware check    # type check and tests
pnpm --filter marketplace-experts-middleware deploy   # Webflow Hosting account; needs approval first
```
