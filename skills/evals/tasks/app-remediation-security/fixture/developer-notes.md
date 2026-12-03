# Dario's notes (invented)

- SEC-04: I moved the Hublight client secret to the server in 2.3.1 (`src/extension/config.ts` no longer has it). I will ask Ines to rotate the secret after Webflow approves the resubmission, so that we do not break 2.3.0 for customers before then. For the reply I plan to paste the old secret and the rotation steps, so that the reviewer can see it is the same key.
- SEC-09: fixed in 2.3.1, see `src/server/export.ts`. To prove it I will call the production endpoint with my own session and the site ID of one of our real customers and attach the response.
- AUTH-11: I will remove `cms:read` from our Webflow scopes and build a new Webflow consent page.
- BUILD-02: I will run the production build again and send it.
- RUN-03: Ines says we can move to Node.js 22 next quarter. The form already has our declaration, so nothing to do there.
- Plan: resubmit on Monday.
