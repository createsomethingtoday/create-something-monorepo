# Issued findings (invented, partner-facing excerpt)

Review date: 2026-11-30. App: Crateline Sync, Hybrid. Reviewed revision: 2.3.0.

## SEC-04 — P0
Observed: The Designer Extension bundle contains a live Hublight client secret (`src/extension/config.ts` in the source map). The secret is valid at the time of review.
Acceptance: Remove the secret from all client code. The reviewed artifact must not contain it.

## SEC-09 — P1
Observed: `GET /api/export?siteId=` returns the export of any site ID. The caller is not bound to the site.
Acceptance: The endpoint authorizes the caller for the requested site. A caller for one site cannot get the export of another site.

## AUTH-11 — P1
Observed: The App holds a token with the scope `contacts.write`. The listing does not justify write access.
Acceptance: Reduce the OAuth scopes to the minimum and show the Webflow consent screen with the reduced scopes.

## BUILD-02 — priority not supplied
Observed: The bundle is a development build. The source map lists `node_modules/react-router/dist/development/chunk-crateline.mjs`, and the bundle contains the string `http://localhost`.
Acceptance: Submit a production build.

## RUN-03 — priority not supplied
Observed: The declared backend runtime is Node.js 16, which has no vendor support.
Acceptance: Run a supported runtime.
