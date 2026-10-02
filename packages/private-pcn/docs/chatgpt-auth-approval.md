# Approved proposal: preview-only PCN OAuth acceptance

Prepared for Micah under CRE-2208 and subsequently approved. Execution is partial:
the narrow Identity policy, preview PCN deployment/migration and explicit public
OAuth client registration are complete. Linking and actual ChatGPT/video acceptance
remain pending. See [deployment acceptance evidence](chatgpt-deployment-acceptance.md)
for deployed versions, checks and rollback. The proposal below preserves the
approved scope; its read-only evidence describes the state before execution.

Read-only evidence on 2026-10-02:

- `private-pcn/wrangler.jsonc` names `cs-private-pcn-preview`, with workers.dev
  enabled, no production routes, and D1 `cs-private-pcn-preview`
  (`f25dc8ad-ceb3-4fe9-b0ef-5b3cf444a296`). Identity's existing origin allowlist names
  `https://cs-private-pcn-preview.createsomething.workers.dev`.
- Public HTTPS GET to that preview root returned 200; `/mcp` returned 404.
- Identity's configured Worker is `identity-worker`, production route
  `id.createsomething.space`, D1 `identity-db`
  (`f3c1ec56-0ca1-4f8c-89ef-881682ef391a`). No separate Identity preview environment
  is declared in its current Wrangler configuration.
- Live public OAuth metadata identifies issuer `https://id.createsomething.space`,
  authorization `/oauth/authorize`, token `/oauth/token`, public-client DCR
  `/oauth/register`, userinfo `/oauth/userinfo`, PKCE S256 and auth method `none`.
  It does not advertise CIMD or RFC9207 issuer identification. Copy the exact
  callback-specific redirect shown by ChatGPT; do not guess it.
- Identity source `resolveOAuthApplicationAccessPolicy` has no PCN entry. The
  unrelated `CONTROL_RUNTIME_RESOURCES` fallback is excluded from this proposal.

## Exact proposed action

Approve preview-only provider acceptance for resource and token audience
`https://cs-private-pcn-preview.createsomething.workers.dev/mcp`.

1. Prepare and separately review a narrow Identity application policy identified
   as `private-pcn-preview` for that exact resource, with one-hour ES256 OAuth
   application tokens and no Control claims, Hub entitlements or `agency` audience
   substitution. Do not add the production PCN resource. Promote the reviewed
   change to the existing production `identity-worker` only because there is no
   configured independent Identity preview issuer. Preserve other resource policies.
2. Apply additive migration0027 to **preview D1 only**, set preview
   `PCN_MCP_RESOURCE` to the exact resource above, and deploy the reviewed PCN
   source to **cs-private-pcn-preview only**. Retain preview isolation, existing
   rate limits, Stream origin controls and all current payment flags. Verify the
   actual HLS manifest/segment origin against the exact widget CSP.
3. Create a ChatGPT development connection using the preview `/mcp` URL. This
   involves a new persistent public OAuth client registration in `identity-db`
   through DCR, with ChatGPT's exact displayed callback URI, authorization-code
   grant and S256. Authorize only the operator-selected acceptance Identity account.
   Request application scope `mcp`; advertised OIDC defaults `openid email profile`
   may also be requested by ChatGPT for account identity. Do not request
   `offline_access` or permit refresh grants for this first acceptance. Identity's
   default DCR scope includes offline access, so explicitly configure/read back the
   minimum scope rather than accepting that default silently. Any required refresh
   access is a subsequent explicit approval, including its lifetime and cleanup.
4. Perform actual ChatGPT desktop/mobile, signed-video and renewal acceptance with
   authorized preview membership/content. New OAuth client records, authorization
   codes and issuance receipts are persistent Identity records. No production PCN
   member, content, role or billing record is changed. Use approved synthetic/test
   preview records and record created IDs for cleanup through a reviewed workflow.

Roles remain PCN-owned: current member can read only authorized preview content
and write their own progress; current network owner can prepare/review changes and
explicitly approve each save. OAuth carries identity/scope, not a client-selected
role or tenant grant. A valid Identity account without PCN membership remains denied.

The access change is that the selected ChatGPT connection may retrieve permitted
preview lesson text and signed video grants, save personal preview progress, and
use owner draft tools within current PCN authorization. It grants no new PCN
membership, asset entitlement, platform administration or production resource access.

Rollback disables preview MCP configuration and restores prior PCN/Identity Worker
versions; preserve additive data and receipts. Retire only acceptance-owned OAuth
client/grant records through the owning Identity workflow. One-hour access tokens
remain bounded; existing buffered signed media cannot be recalled.

Approved decision: the exact preview resource, narrowly scoped production
Identity policy promotion, preview-only migration/deployment, and one explicit
operator-owned ChatGPT OAuth DCR/linking test with the minimum scopes above.
Production PCN deployment, production `/mcp` OAuth policy, broad distribution,
offline grants, billing and changes to real member access/content are excluded.
