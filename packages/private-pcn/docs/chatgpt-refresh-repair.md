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
