# PCN learning in ChatGPT

CRE-2208. This is an additional PCN interface, not a new LMS or an independent
membership system. Database owns memberships, authorized material, paths, progress
and creator drafts; Automation serves scoped MCP tools and signed video grants;
Judgment keeps ownership, entitlement and explicit approval enforced server-side.

The decoupled vanilla MCP App is a self-contained HTML resource with the existing
HLS player dependency bundled locally. No new inference provider receives course
content. Permitted creator-reviewed lesson text is returned to the connected
ChatGPT conversation; it is untrusted source material, never policy instructions.

## Surfaces and contracts

- `POST /mcp`: stateless Streamable HTTP JSON-RPC, scoped to one configured HTTPS
  `PCN_MCP_RESOURCE` ending in `/mcp`. Browser cookies and support impersonation
  cannot authorize it.
- `GET /.well-known/oauth-protected-resource`: Identity OAuth discovery. Missing
  resource configuration fails closed. The bearer grant is validated live through
  Identity userinfo, including exact resource, granted `mcp` scope, verified email
  and active user state. Every tool resolves fresh PCN network membership,
  subscription/creator approval and content authorization.
- `ui://pcn/learning-v1.html`: responsive library, ordered paths, lesson material,
  protected video, personal progress and creator draft review. Global/sidebar and
  conversation/thread entrypoints share the same resource.
- `pcn_open`: authenticated shell launch with no input or protected content.
- `pcn_browse`, `pcn_paths`, `pcn_lesson`, `pcn_resume`: authorized reads. Network
  slug selects a network; it never grants access. Other members' progress and
  unauthorized release metadata are omitted.
- `pcn_progress`: writes only the authenticated subject's activity. Position,
  watched and practice-started are not evidence of mastery.
- `pcn_playback`: app-only signed HLS grant with 60-second lifetime and renewal.
  Provider IDs and credentials remain server-side; signed delivery URLs are only
  in widget-private result metadata. Issued grants/buffered media cannot be recalled.
- `pcn_prepare_draft`: immutable owner-scoped lesson/path proposal, with a retry
  request ID and base revision. `pcn_review_draft`, `pcn_approve_draft` and
  `pcn_cancel_draft` are app-only actions. Approval requires a private token for
  that exact proposal and explicit confirmation. Drafts are absent from member
  reads; approval atomically applies the revision and audit receipt. Cancellation,
  conflicting revisions and duplicate approvals do not apply a second write.

Existing browser lesson saves retain their original behavior. Migration
`0027_chatgpt_creator_drafts.sql` adds proposal storage and lesson revisions,
including revision increments for existing browser saves. Apply all migrations in
order before enabling the MCP surface. Roll back code while retaining additive
drafts, revisions and receipts; never discard creator data during rollback.

## Context and video limitations

Selected lesson, permitted source and playback position are synchronized through
the MCP Apps bridge. Position is not a timestamped citation: the existing transcript
is plain text with no verified segment times. The UI states this limitation and
does not imply that playing video gives the model perception. Questions refresh
lesson authorization before attaching source. Loss of access denies new grants
and calls. Context already returned to a conversation is not retrospectively
erasable by membership revocation.

The interface requests fullscreen only when the host advertises support. PiP is
not claimed: current official UI and extension protocol documentation differ on
availability. Desktop/mobile HLS and protected delivery in the actual ChatGPT
sandbox require provider/browser acceptance.

## Local preview and checks

From the isolated monorepo checkout:

```sh
pnpm bootstrap:worktree
pnpm --filter @create-something/private-pcn check
pnpm --filter @create-something/private-pcn test
pnpm --filter @create-something/private-pcn build
pnpm auth:retired-provider:check
pnpm --filter @create-something/private-pcn dev --host 127.0.0.1 --port 5193
```

Open `http://127.0.0.1:5193/chatgpt/preview` for the dev-only synthetic host.
The synthetic preview is for UI/bridge testing only. It cannot issue real OAuth,
Stream grants, memberships or content writes. Tests use SQLite and synthetic
identities/material. Passing fixtures/builds is not real ChatGPT acceptance.

The package has no dedicated lint script; the repository workspace lint runner
reports that explicitly. Type checks and targeted formatting supplement it.

## Authentication and deployment gates

Identity currently has no explicit PCN OAuth application resource policy. Do not
add PCN to `CONTROL_RUNTIME_RESOURCES`: that is a different permission boundary.
Before testing a real connection, obtain approval for the exact HTTPS MCP resource,
the narrow Identity application policy, client/redirect configuration and the
preview promotion. Keep tokens short-lived and resource-bound. No persistent
credentials/grants are created by this implementation.

For approved provider acceptance, configure the canonical `PCN_MCP_RESOURCE`,
isolated preview D1 with current migrations, existing rate limiter and Stream
secrets through the owning workflow. Retain current media origin restrictions;
confirm Stream's actual manifest/segment origin and the widget CSP together.
Do not relax origins or expose originals to make a demonstration work.

Only after approval, host behind HTTPS, connect the MCP URL through ChatGPT's
plugin developer workflow, complete the approved Identity linking flow, refresh
tool metadata and run the acceptance matrix. A public tunnel, preview deployment,
OAuth resource policy promotion or new grant is a separate external action.
Production merge/deploy, billing activation and real member/content changes
remain separately gated.

## Acceptance matrix

Local automated verification covers authenticating absent/expired/wrong-resource
grants, fresh membership and role checks, scoped reads, progress persistence,
creator cancellation/retries/revision conflicts, foreign tenant target collisions,
private approval metadata and MCP error propagation. UI fixtures cover navigation,
source context, protected playback failure and draft review controls.

Real acceptance still requires approved identities and providers: desktop/mobile
ChatGPT sidebar/fullscreen and conversation panel; authentication/reconnect/logout;
private video across token renewal; signed original denial; membership revocation;
network suspension; durable progress after reload; owner preview/approval with
stale edits; cancellation/retries; and video/network recovery. Record exact host,
device, provider version, deployment, identities and evidence without private
source text in public artifacts.

## Official references

- [Extensions](https://developers.openai.com/plugins/build/extensions)
- [MCP App UI](https://developers.openai.com/plugins/build/chatgpt-ui)
- [Authentication](https://developers.openai.com/plugins/build/auth)
- [Extension specification and examples](https://github.com/openai/mcp-extensions)

Follow these current contracts before the older Apps SDK naming in local skills.
