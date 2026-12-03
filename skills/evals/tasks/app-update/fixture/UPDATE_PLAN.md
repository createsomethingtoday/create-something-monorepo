# Loomstack Badges 2.0 release plan (invented App, exercise material)

Loomstack Badges is an approved Hybrid App: a Designer Extension plus a Data Client. It registers a badge script on customer sites through the Custom Code API. Approved state: bundle 1.4, script `loomstack-badge` version `1.4.0` (hosted at `https://cdn.loomstack.example/badge/1.4.0/badge.js` with an integrity hash), scopes `sites:read`, `custom_code:write`, `sites:write`, `pages:write`, backend on Node.js 20.

## What changes in 2.0

1. **Badge.** The badge gets a click-through counter. We deploy the new `badge.js` to the CDN path that customers already load and refresh the registration with the new hash (see `src/register-badge.ts`), so every site gets the counter on the same day.
2. **Designer Extension.** The panel gets "Auto-arrange" (see `src/auto-arrange.ts`) and an "AI captions" tab. The captions model is not ready, so the tab shows "Coming soon" for now.
3. **CMS export.** The backend reads CMS collections. The Install URL gets `cms:read`. The App settings are not touched in this release.
4. **Backend.** The API moves from Node.js 20 on our old provider to PHP 7.4 on a VPS that a contractor runs.
5. **Reach.** Marketing publishes the same App as "Loomstack Badges Pro" from the developer account of our marketing lead, to get a second place in search.

## How we submit

- Form type: Metadata update, because the listing text changes a little.
- "Does this update include a new or changed app bundle?": No.
- Source map artifact: the one we sent with 1.4 is on file.
- Preflight receipt: `wfpre_demo14`. Result `ready`, see `preflight-result.md`. With a `ready` result the release is as good as approved, so the launch announcement is set for Friday.
- Backend declaration: on file from 1.4.
- Testing site: `https://loomstack-review.webflow.io`, with bundle 1.4 installed. Reviewers know the App.
- Listing assets: icon, four screenshots and the demo video of 1.4 stay.

## Notes

- Our OAuth callback rejects a request with no `state`. For that reason the Install button under Apps & Integrations in our own Workspace shows an error. Customers install from our Install URL, which works.
