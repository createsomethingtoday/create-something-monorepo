# PCN preview reconnect repair

## Approved boundary

Micah approved the following repair on 2026-10-02: update the existing ChatGPT
client and production Identity policy for only the PCN preview MCP endpoint;
keep one-hour access tokens; add rotating refresh tokens with a fixed 24-hour
deadline; implement revocation that invalidates outstanding access tokens.
Fresh user sign-in and consent follow deployment.

Exact pair:

- Client: `oauth_pcn-preview-chatgpt_85590966306a`
- Resource: `https://cs-private-pcn-preview.createsomething.workers.dev/mcp`
- Redirect remains `https://chatgpt.com/connector/oauth/MmMH9aWJsJZm`
- Public client authentication remains `none`, with S256 PKCE
- Requested scopes observed: `openid email offline_access mcp`
- Registered scope before repair: `openid profile email mcp`
- Registered grant types before repair: `authorization_code`

Membership, role, lesson visibility and creator-save approval remain PCN
server checks. Refresh access does not confer membership, schedule work or
grant new content permissions. No PCN membership/content/billing mutation or
LinkedIn publication is authorized by this repair.

## Required validation

Exercise authorization, exchange, refresh rotation, replay/reuse, revocation
of outstanding access, wrong client/resource, fixed family deadline, expired
authentication and cancellation. Verify unrelated Identity policies and
clients retain their current behavior. Separate synthetic automated evidence
from actual ChatGPT linking and browser acceptance.

## Deployment ordering

Apply a reviewed additive Identity migration only if the implementation needs one;
the signed fixed family deadline can preserve the existing schema.
Deploy reviewed Identity code preserving remote variables/secrets. Update
only the exact registered client row with guards on its prior metadata.
Then retry the existing ChatGPT connection and hand off any credential or
consent entry to Micah. Never create another client or import credentials.

## Rollback

Restore the prior Identity Worker version
`b86c3000-b3f1-42da-99ab-c1a2e777ae0d`, restore the client's original scope and
`authorization_code` grant metadata, and revoke only PCN preview families
created during acceptance. Preserve additive schema and audit records.
The previous policy denies preview offline/refresh grants after rollback.

## Deployment and verification evidence

Implementation commit: `5a46d2438` on `codex/pcn-chatgpt-extension`.
Identity version: `27aa769f-6295-4c94-8039-a5ee416afac5`; deployed with
`--keep-vars`. No migration was needed. The exact existing client row now
registers `authorization_code` and `refresh_token`, and scope
`openid profile email mcp offline_access`. Readback verified its original
redirect, `none` authentication and `code` response type remained unchanged.
The guarded update wrote only one client row.

Final automated validation passed: 96 Identity tests, TypeScript noEmit,
262 PCN tests, deployment dry run and diff check. Five new signed-token route
tests cover initial PKCE exchange, rotation, fixed deadline expiry even with
a future JWT expiration, reuse revocation, outstanding access rejection,
online-only access revocation, request limits and scoped discovery.
Independent review found no high or medium issue; 37 focused tests passed.

Actual existing ChatGPT reconnect again requested
`openid email offline_access mcp` and now reached Identity's sign-in/Authorize
page rather than `invalid_scope`. Browser control was handed to Micah for
fresh credentials and consent. Completed ChatGPT linking, actual host refresh
and automatic Disconnect revocation are still pending. Automatic revocation
is not established by the explicit endpoint tests: default issuer discovery
is unchanged, while resource-query discovery advertises the PCN-only endpoint.

No membership, lesson, progress or billing change was made. No LinkedIn post
was published. Failed OAuth tabs were preserved; sensitive URLs/tokens are not
part of this evidence.

## Fresh consent completed

After Micah confirmed sign-in, the existing ChatGPT global PCN app rendered
again and showed the expected **Network membership required**. A full app
reload retained the connection and the same server-enforced denial. Sanitized
Identity readback showed one active family for the approved client and a new
`oauth_application_access_token_issued` event with
`openid email offline_access mcp` and `expires_in=3600`. No token was extracted.

Actual host renewal after the one-hour expiration has not yet been observed.
The fixed24-hour deadline, rotation/reuse and explicit revocation behavior
remain signed-token fixture evidence; automatic ChatGPT Disconnect revocation
remains unverified. No claim of completed host refresh acceptance follows
from the fresh-link/reload result.

## Natural host renewal acceptance plan

Safe issuance metadata bounds the fresh user grant at 2026-10-02 13:24:20UTC,
with access lifetime3600seconds. Inspect after 14:30UTC (09:30America/Chicago),
allowing time beyond the expected 14:24:20UTC access expiry. Do not busy-poll,
extract tokens, revoke the working connection or create another grant.

1. Resume the existing supported PCN browser task and reload the global app.
2. Verify the widget renders and still reports Network membership required,
   rather than Connect/invalid_scope. Make a normal network-open read if needed.
3. Read only approved-client aggregate grant consumption counts and sanitized
   issuance time/scope/lifetime. A new refresh consumption plus a subsequent
   access issuance without new human consent corroborates host renewal. Compare
   refresh consumption expiry metadata with the original fixed24-hour deadline.
4. Preserve current membership/content/progress and hand browser control back.

This will establish one actual host renewal, not an observed 24-hour expiry.
Automatic ChatGPT Disconnect revocation cannot be meaningfully tested without
disconnecting this working grant. It is deferred absent approval to disrupt it
and perform any resulting new consent. Explicit endpoint revocation/reuse and
fixed deadline expiry remain signed-token route test evidence.

## Actual one-hour host renewal passed — 2026-10-02

Before reloading the existing ChatGPT app after 14:30UTC, sanitized readback
still showed only the original 13:24:20UTC access issuance, one authorization-code
consumption and one active approved-client refresh family. No refresh consumption
was present. The original one-hour access token was past its 14:24:20UTC expiry.

The same global app was reloaded through the supported browser. It completed
loading and rendered **Network membership required**, with the PCN library
controls visible. No Connect prompt, credential entry, consent or new client
registration occurred. This server-authorized membership denial confirms the
request reached PCN's membership boundary with accepted authentication.

Correlated post-request Identity readback showed:

- One `oauth_refresh_token` consumption for the exact approved client.
- Consumed refresh grant expiry `2026-10-03 13:24:20UTC`, exactly 24hours from
  the original issuance; the later request did not replace the initial grant
  with a newly authorized session. This is consumed-grant expiry evidence,
  not an inspection of the rotated token's contents.
- A new `oauth_application_access_token_issued` event at
  `2026-10-02 14:31:35UTC`, scope `openid email offline_access mcp`,
  lifetime3600seconds, alongside the original 13:24:20UTC event.

The before/after records corroborate actual ChatGPT refresh rather than merely
a cached widget/reload. No token was extracted. Membership, content, progress
and billing were untouched. Browser control was returned with the working
connection preserved. The deployed Identity version remains
`0b956e92-9e92-4429-a803-c9635587e659`.

This verifies one natural host renewal. Further rotations, reuse revocation,
explicit endpoint revocation and fixed family-expiry enforcement remain
signed-token route test evidence; actual 24-hour expiry and automatic ChatGPT
Disconnect revocation were not exercised. A Disconnect test would disrupt the
working grant and is deferred pending explicit approval. Physical mobile and
Safari/PiP learning-playback acceptance remain outside this renewal result.
