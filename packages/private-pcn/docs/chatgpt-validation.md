# Local validation: PCN ChatGPT extension

CRE-2208, 2026-10-02. Branch `codex/pcn-chatgpt-extension`, base
`050dd9a737663954d97ba0db1be9f27841fa83e2`. Worktree preserved at
`/Users/micahjohnson/Documents/Codex/2026-10-01/task-5/pcn-worktree`.
The shared original checkout and its unrelated files were left unchanged.

Final code checks passed:

- `pnpm --filter @create-something/private-pcn check`: zero errors/warnings.
- `pnpm --filter @create-something/private-pcn test`: 28 files, 262 tests passed.
- `pnpm --filter @create-something/private-pcn build`: Cloudflare adapter succeeded.
- `pnpm auth:retired-provider:check`: passed.
- Targeted Prettier check on new/changed source, tests, routes and docs: passed.
- `git diff --check`: passed.

The repository lint runner passed with `--package private-pcn --allow-missing`,
explicitly reporting this package has no lint script. This is not evidence of an
ESLint run. Dependency bootstrap completed with the pinned repository workflow.

Synthetic SQLite/MCP/bridge tests cover tenant and role isolation, exact-resource
and scope denial, live Identity failure/expired-grant responses, revoked membership,
network status/subscription checks through existing policy suites, own durable
progress, unavailable release entitlements, stale revisions, exact approval tokens,
cancellation and retry idempotency, foreign path-ID collisions, metadata visibility,
video failure/retry, navigation races and cross-network context/progress cleanup.
Tokens and provider delivery are fixtures; the real OAuth exchange and real Stream
acceptance are not tested by these suites.

Independent reviewer found and verified fixes for: foreign tenant path overwrite,
canonical nested UI metadata, global/thread launch metadata, owner capabilities,
model-prepared draft rendering, exact Origin handling, cross-network notification
cleanup, and access-error status propagation. Final review reported no unresolved
high or medium findings in the reviewed auth, tenant, draft or context flows.
Six focused final suites passed 36 tests independently.

## Browser fixture evidence

Used native Safari through Computer Use, with the exact self-contained widget in
the dev-only synthetic parent host. Inspected desktop and actual iframe width390
screenshots/accessibility state. Verified:

1. Authorized fixture lesson navigation, reviewed source and attached-context status.
2. Deliberate protected-video fixture error with lesson retained for retry.
3. Lesson proposal preview and cancellation without member-facing fixture change.
4. Ordered path, title edit, exact proposed payload preview, explicit approval,
   and updated title readback.
5. Stacked narrow layout, readable form controls/source, watched toggling and
   practice-started activity labels.

This is Safari desktop plus a narrow viewport fixture, **not** a physical mobile
device or the actual ChatGPT sandbox. No private course content, real account,
provider grant or durable member record was used. Actual video playback, renewal,
desktop/mobile ChatGPT, PiP, OAuth callback/linking and provider error behavior
remain unaccepted. The missing Playwright CLI wrapper in the installed skill was
handled by native browser verification; no terminal browser automation was claimed.

## Migration and remaining gate

Migration0027 was exercised only in in-memory SQLite fixtures. **No remote or
production migration has been applied.** The pending promotion proposal authorizes
application only to `cs-private-pcn-preview`, not production D1. It adds an integer
`lesson_material.revision` default1 for existing rows, a revision increment trigger
for ordinary lesson updates, `creator_drafts` with scoped immutable payload/token
and resolution state, and atomic approval triggers that apply material/path changes
and emit one receipt. Applying the migration alone does not approve a draft,
publish content, change memberships or billing. Keep additive data on rollback.

The precise external approval request is [preview OAuth approval](chatgpt-auth-approval.md).
Until that approval and provider/host acceptance, leave `PCN_MCP_RESOURCE`
unconfigured and the endpoint fail closed. No Identity policy, client registration,
grant, live content/access, billing, merge or deployment change was performed.
