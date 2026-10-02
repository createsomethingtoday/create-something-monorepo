# PCN ChatGPT preview deployment evidence

This records the initial deployment and lesson acceptance. The later approved
[reconnect repair](chatgpt-refresh-repair.md) supersedes its no-refresh policy
for the exact preview client/resource pair and records the current Identity
version and successful fresh linking. The lesson/progress cleanup below remains
in effect.

CRE-2208 · 2026-10-02 · Approved scope: [preview OAuth proposal](chatgpt-auth-approval.md).
Source commits: `ff6be62f5` and `411225b89`.

## Completed deployment

| Surface            | Deployed version                       | Prior version                          |
| ------------------ | -------------------------------------- | -------------------------------------- |
| PCN preview Worker | `d2f6306c-83f7-4734-8302-3b7858d898e7` | `060d094b-4319-4509-9a0a-6e67d8a2ecde` |
| Identity Worker    | `b86c3000-b3f1-42da-99ab-c1a2e777ae0d` | `331ca807-938a-42ad-9fd6-a325ada0bce8` |

Deployment preserved existing provider variables with `--keep-vars`. Identity
permits only the exact preview resource
`https://cs-private-pcn-preview.createsomething.workers.dev/mcp`, one-hour access
tokens and scopes `mcp`, `openid`, `email`, `profile`. Offline scopes and refresh
grants are rejected. Existing Identity policies remain in place.

Preview D1 migration `0027_chatgpt_creator_drafts.sql` is applied. The first remote
attempt failed with `incomplete input` in nested `CASE` trigger statements; full
rollback was verified. Equivalent `RAISE` statements with `WHERE` guards replaced
those statements. Twelve local tests and a fresh local Wrangler migration passed
before the successful remote retry. No preview migrations remain pending.

## Observed acceptance

- Unauthenticated live preview `/mcp` returns 401 with `WWW-Authenticate` resource
  metadata; the protected-resource metadata names the exact preview resource.
- Live Identity authorization rejects `offline_access` with `invalid_scope`.
- Safari ChatGPT setup discovered the authorization/token endpoints and displayed
  callback `https://chatgpt.com/connector/oauth/MmMH9aWJsJZm`. The scope field was
  narrowed to `mcp` plus `openid email profile`.
- Explicit public OAuth registration completed with HTTP 201. Client ID:
  `oauth_pcn-preview-chatgpt_85590966306a`; exact redirect:
  `https://chatgpt.com/connector/oauth/MmMH9aWJsJZm`; scopes:
  `openid profile email mcp`; grant types: `authorization_code` only;
  token endpoint authentication: `none`. No `client_secret` is present.
- After Mac unlock and explicit final Create approval, native `cua_repl` was
  unavailable. The installed Ego browser supplied a supported alternate route;
  no profiles, sessions or credentials were imported.
- Ego's personal PCN plugin search returned **No plugins found** before submission.
  Its fresh form displayed the same callback, so the existing exact-matched
  public client was reused and no additional client was registered.
- ChatGPT accepted **Create** and **Continue to PCN Learning Preview**, then
  navigated to Identity's **Authorize MCP Access** page. The page displayed the
  exact preview resource and requested scopes `openid email mcp`.
- After Micah completed sign-in, ChatGPT showed plugin
  `plugin_asdk_app_6abf0cb657e48191935294d9b5fc1623` installed and connected to
  `micah@createsomething.io`. **Open plugin** launched the actual global app at
  `/mcp-app/asdk_app_6abf0cb657e48191935294d9b5fc1623/pcn_open`; the PCN widget and
  conversation panel rendered on desktop.
- The default `create-something` network returned **Network membership required**,
  verifying OAuth identity and platform operator status do not confer membership.
  Switching to the existing operator-owned `private-acceptance-lab` returned
  **No authorized lessons available**. Network navigation worked via supported
  visual input after Ego nested-frame element references could not resolve.
- Schema-scoped preview readback found the operator-owned acceptance networks
  suspended and empty. The only preview video is
  `03865b3f-312b-4994-a98e-9d57951257cd`, **Long playback acceptance — TEST ONLY**,
  ready but archived in the active default network. At the pre-test baseline the
  selected account had no membership there.

## Completed temporary fixture acceptance

Micah separately approved temporary regular-member access and members-only
publication of the exact TEST ONLY video, followed by restoration of membership,
publication and prior progress. The immediate audience check found zero other
active members; the same count remained zero during testing. No owner/admin role
was granted. Baseline membership, video metadata and this account's prior progress
were saved before guarded activation.

- The authorized lesson and reviewed synthetic source rendered in actual ChatGPT.
  The source contains no educational or personal material; its literal script
  tags remained plain text. No timestamped transcript was invented.
- The actual protected Stream test pattern loaded at the saved 30-second position
  and played through the approximately 125-second fixture. Playback continued past
  the initial 60-second grant lifetime. Six playback-grant receipts were observed
  during the test window, including reauthorization; no signed URL or token was
  extracted or placed in model context. Exact manifest/segment origins were not
  separately captured in a browser network trace.
- ChatGPT used the attached transcript in its answer and explicitly said it was
  not timestamp-aligned. A subsequent question returned **124 seconds** from the
  selected lesson's attached saved-position context.
- D1 readback confirmed progress writes. A full ChatGPT reload followed by
  **Resume** showed **2:04**, and reopening the lesson showed the same persisted
  position. Existing watched/practice activity remained activity, not mastery.
- Actual ChatGPT at a 390-pixel emulated desktop viewport showed the stacked
  library/lesson layout and wrapped title. This is responsive desktop coverage,
  not a physical mobile-device or mobile-app acceptance result. The original
  1343×746 desktop viewport was restored afterward.
- Before restoration, the app was left so playback and save callbacks stopped.
  The SQL-import endpoint returned Cloudflare authentication error 10000 before
  any cleanup mutation. Retrying the identical approved SQL through the normal
  Wrangler query endpoint succeeded.
- Full post-cleanup readback matched every saved baseline result: zero other
  active members; selected membership absent; video archived/members with its
  original updated timestamp; prior position 30.011345, watched/practice timestamps
  and progress updated timestamp restored exactly. Playback/audit receipts were
  retained. Test progress does not remain; the synthetic test conversation remains
  in the operator's ChatGPT history.
- A fresh actual ChatGPT app launch after restoration returned **Network
  membership required** again and exposed no test lesson/source.

## Remaining acceptance

OAuth linking, desktop app rendering, permitted source grounding, saved timestamp
context, protected playback/renewal, durable resume and restored membership denial
are confirmed. The agent did not enter credentials. The scoped ChatGPT connection
remains installed; do not submit the stale Safari form or create another connection.

Physical mobile/mobile-app playback, actual Safari protected playback, PiP, and
browser network-trace origin inspection remain unverified. Actual ordered-path
learning and owner draft save acceptance were not performed against remote content;
synthetic/local integration tests cover those flows and authorization/revision
boundaries. One-hour expiry was not awaited in the host; expired-auth behavior is
covered by local tests. No production launch or broad compatibility claim follows
from this single desktop host acceptance.

Production PCN deployment, member access, content and billing remain unchanged.
Only preview PCN and the approved narrow preview policy in Identity were promoted.

## Rollback

Restore PCN preview to `060d094b-4319-4509-9a0a-6e67d8a2ecde` and Identity to
`331ca807-938a-42ad-9fd6-a325ada0bce8` through the owning Worker version rollback
workflow. Preserve provider variables; use `--keep-vars` if rollback requires a
redeploy. The Identity rollback removes issuance support for the preview policy.
Keep additive migration0027 schema, drafts and receipts in place; do not perform
a destructive database restore. Retire any confirmed acceptance-owned OAuth
records through the reviewed Identity workflow. Existing signed media already
buffered by a client cannot be recalled.

## Reconnect investigation — 2026-10-02

A fresh reload of the existing ChatGPT app returned **App unavailable / Connect
this app to open it**. Following Connect and Continue on the existing client
reproduced Identity's `invalid_scope` response. The authorization request's scope
parameter was `openid email offline_access mcp`. Thus the previously suspected
offline-scope mismatch is now observed, not inferred. No authorization consent,
credentials, replacement client or membership changes were submitted.

Escape dismissed ChatGPT's stalled **Finishing connection…** dialog and restored
the Connect screen. Existing plugin settings and details provided Connect and
name/description management, but no requested-scope editor was visible. The
failed OAuth tab was preserved and browser control returned to the operator.

The deployed policy rejects offline scopes and refresh grants as approved.
Repair that changes Identity's scope policy, enables refresh, or replaces client
registration needs a separately reviewed approval; no such change was made.
Desktop lesson acceptance remains historical evidence, not proof of successful
reconnection. The approved LinkedIn copy remains unpublished.

Diagnostic hygiene: the failed Identity page used its full authorization URL as
its title, unexpectedly exposing authorization parameters in one tool output.
Those values are omitted here. Further OAuth observations excluded page titles
and full URLs and read only the scope parameter and visible error text.
