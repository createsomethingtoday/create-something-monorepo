# PCN ChatGPT preview deployment evidence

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

## Remaining acceptance

Ego task space **2**, page **p1**, is handed to Micah at Identity's email/password
form. Credential entry remains a human step. Account authorization, completed
OAuth linking and a working connection are not yet confirmed; no credential entry
or authorization submission has been performed by the agent. Resume that same
task space after Micah confirms sign-in. Do not submit the stale Safari form or
create another connection.
Actual ChatGPT desktop/mobile layouts, signed playback, renewal, PiP,
source/timestamp context and durable progress acceptance remain pending. Local
tests and public endpoint checks do not establish those host/provider results.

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
