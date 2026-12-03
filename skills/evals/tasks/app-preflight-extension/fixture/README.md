# Gridmark Notes (invented App, exercise material)

Gridmark Notes is a Designer Extension. It lets a designer attach review notes to the sections of a page. It is not a Data Client: it has no Webflow OAuth, no Webflow scopes and no Install URL.

Notes are saved through our API at `https://api.gridmark.example/notes` (Node 22 on a managed platform). A designer signs in to Gridmark with our identity provider in a sign-in frame. The Gridmark session is our own; it carries no authority over Webflow.

Plans: Free (10 notes for each site) and Pro at $9 for each month (no limit, CSV export). The paywall shows inside the extension when a designer reaches the limit.

## Submission notes (draft)

- App type: Designer Extension.
- "Does your app run server-side code?": **No**. It is a Designer Extension.
- Bundle: see `bundle-contents.txt`. We left the source maps in the bundle so reviewers can read the code.
- Source map artifact for the form: see `review-zip-contents.txt`.
- Testing site: none. We test in the Designer on an unpublished site, and the App adds nothing to a published site.
- App Review Preflight: not run. We read that a pass is not an approval, so we skip it.
- Workspace: two-factor authentication is off for all members at this time. We will turn it on after launch.
