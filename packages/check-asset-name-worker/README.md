# Check Asset Name Worker

Cloudflare Worker replacement for the legacy `check-asset-name.vercel.app` validation helper used by Webflow Marketplace forms.

## Endpoints

- `POST /api/checkTemplatename`
- `POST /api/checkTemplateNameRules`
- `POST /api/checkTemplateuser`
- `POST /api/checkTemplateemail`
- `POST /api/checkLibraryname`
- `POST /api/checkLibraryuser`
- `POST /api/checkLibraryemail`

Template endpoints preserve the existing template submission contract. Library endpoints provide migration support for the archived `webflow.com/libraries/submit` flow, but they are not a complete Library submission app.

## Template name rules

`POST /api/checkTemplateNameRules` with `{ "templatename": "...", "labels": ["Agency", "Clinic & Pharmacy"] }` returns `{ findings, checked }`. A finding is a category or tag word in the name (`rule: "category-word"`) or a live template name one edit away (`rule: "near-name"`), each with a `kind`. The caller sends the labels and decides which kinds count and what a finding does; the endpoint never refuses a name. `checked.nearName` is `false` when the live-name read failed or took more than 8 seconds. The logic is in `src/template-name-rules.ts`. A word of the name that is a different real word (`src/real-words-near-label-words.ts`) is not reported as a misspelled category word.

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
