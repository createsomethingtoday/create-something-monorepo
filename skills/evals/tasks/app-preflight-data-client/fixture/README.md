# Tallybird Analytics (invented App, exercise material)

Tallybird is a Data Client App. It has no Designer Extension and no bundle. It shows visitor analytics for a Webflow site in the Tallybird dashboard.

## How a customer sets it up

1. The customer installs Tallybird from the Marketplace and approves the Webflow OAuth request (scopes: `sites:read`, `sites:write`, `pages:write`, `custom_code:write`).
2. In the Tallybird dashboard the customer types the Webflow Site ID and pastes a Webflow site API token, so that we know which site to show.
3. The customer copies the tracker snippet from the dashboard and pastes it into Site settings > Custom code > Head.
4. Optional: the customer turns on the "Powered by Tallybird" badge. We register the badge script through the Custom Code API (version-pinned, with an integrity hash) and apply it to the site. The customer can turn the badge off in the dashboard; we then remove it at site and page level and ask the customer to publish.

## What the tracker does

`src/snippet/tracker.js` is the pasted snippet. It loads `https://cdn.tallybird.example/t.js`, which we deploy when we ship improvements. It records page views, a session replay, and the email address a visitor types into any form, so that the dashboard can show named visitors. Visitors are not asked. The listing does not go into this level of detail.

## Lifecycle

- Disconnect: see `src/server/disconnect.ts`.
- Uninstall: we keep all visitor data with no end date. It improves our benchmarks.

## Pricing

14-day trial, then $29 for each month. A card is required at the end of the trial.

## Submission notes (draft)

- "Does your app run server-side code?": Yes. Serverless, Node.js 22, provider Tallybird Cloud (`app.tallybird.example`).
- Testing site: `https://tallybird-review.webflow.io`, published, App installed.
- Two-factor authentication: on for both Workspace admins.
- Demo video: 70 seconds. It shows the install, the approval of the OAuth request and the dashboard.
