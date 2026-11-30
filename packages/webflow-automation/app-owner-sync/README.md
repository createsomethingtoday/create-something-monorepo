# app-owner-sync

Sync of Marketplace app ownership from Webflow (Snowflake `OAUTH_APPLICATIONS` + workspace owners) into the review base, so the submission form's ownership rule (`wf-app-form-cloud` `lib/submissionOwnership.js`) stays correct after app transfers.

**Status:** the daily launchd job was retired on 2026-11-02. A Census sync now writes the asset workspace override each day. This tool stays for manual dry runs and one-time backfills. The plist in this folder is not loaded.

Writes, only when the live value differs or the field is empty:

| Table | Field | Written when |
|---|---|---|
| 👛Assets | 👀🔄Workspace ID (Override) | live owner workspace ≠ rollup/override |
| 👛Assets | 👀🎨📧 Creator WF Account Email (Override) | the field holds a non-email (URL) |

The tool does not read or write creator fields. The creator email and user id are authentication fields that every asset of a creator accepts, so ownership identity stays on the asset. Apps whose client ID is no longer registered are listed under `unmatched` and untouched. Apps whose owner is not a workspace are listed under `conflicts` and untouched.

Configuration (nothing identifying is committed):

- Airtable ids come from a schema JSON shaped like `schema.example.json`: env `APP_OWNER_SYNC_SCHEMA` (JSON string), else the file in `APP_OWNER_SYNC_SCHEMA_FILE` (default `~/.config/webflow-automation/app-owner-sync.schema.json`). Missing or malformed keys are listed and the run exits non-zero before any network call. `node sync.mjs --check` validates the schema and loads owners without calling Airtable.
- `SNOWFLAKE_USER`: Snowflake login (required).
- `SNOWFLAKE_KEYCHAIN_ACCOUNT`: keychain account for the `snowflake-pat-popularity-sync` token; unset skips the lookup (SSO only).
- PAT fallback: if a PAT is set and Snowflake rejects it as an authentication failure, the job logs one line and retries once with cached Okta SSO. Query errors are not retried.

Run: `./run.sh` (dry run, writes `runs/plan-*.json`) or `./run.sh --execute`. Backfill 2026-10-26: 20 workspace overrides, 122 email-override fixes, 589 creator user ids, 550 creator emails. The creator counts came from an older version of this tool that also filled creator fields; the current version does not.
