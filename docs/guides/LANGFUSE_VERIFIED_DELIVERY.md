# Verified Langfuse delivery (CRE-2755)

This change prepares a local, reversible cutover. It does not establish live account ownership, ingestion, hosted CI acceptance, or production permission. Historical entrypoint paths remain; there is no automatic fallback to their former exporters.

## Destination contract

All scoped runtime and MCP evaluation paths use `packages/mcp-core/src/langfuse-binding.ts`:

- `LANGFUSE_DELIVERY_MODE=verified` explicitly enables the new path. Absent, `off`, `disabled` and unknown modes emit nothing.
- Require `LANGFUSE_BASE_URL`, `LANGFUSE_PROJECT_ID`, `LANGFUSE_PROJECT_NAME`, `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY`. The URL must be an explicit HTTPS origin, without credentials, path, query or fragment.
- `LANGFUSE_HOST` remains a compatibility alias; conflicting hosts fail closed. `LANGFUSE_PROJECT` cannot disagree with the canonical name. Never derive a host from `LANGFUSE_MCP_ENDPOINT`.
- Credential-authenticated `/api/public/projects` readback must return exactly the intended project ID and name before emission. A project name in trace metadata is not a credential binding.
- Initializers in shared observability now return promises. Await `initObservability`, `initLangfuse` and `registerOpenAIAgentsLangfuseTracing` before depending on tracing. The MCP wrapper awaits its initialization. Invalid reinitialization invalidates previously exposed handles.

The generic SDK wrapper emits only bounded identifiers, timing fields, level, model and numeric score values. Inputs, outputs, arbitrary metadata, user/session identity, error text and comments are stripped, including later handle updates. Shared and Hub SDK clients additionally wrap their own transport before it reaches SDK-owned diagnostics: HTTP and partial-rejection bodies, parsing failures and network exception causes become stable errors; process logging is never intercepted. Revoked generations cannot dispatch queued SDK requests. MCP-core emits invocation metadata and stable error codes. Bearer tokens never become telemetry identity. Webflow local telemetry records payload kinds and stable error codes.

## Inventory and ownership

| Surface | Runtime or entrypoint | Treatment |
| --- | --- | --- |
| Remote CREATE SOMETHING Hub | `packages/cs-mcp-hub-remote/index.ts` | Explicit binding verified before each metadata-only SDK client; no global credential reuse |
| Local Hub | `packages/cs-mcp-hub` | No independent Langfuse exporter found; remote Hub owns the active exporter |
| Shared observability | `packages/observability/src/{index,langfuse,mcp,openai-agents}.ts` | Single verified initialization path; emitting SDK handles strip payloads and revoke on rollback |
| Shared telemetry | `packages/mcp-core/src/telemetry.ts` | Per-server binding, project verification, metadata-only OTLP, sanitized metering errors |
| Webflow analyzer | `packages/webflow-site-analyzer-mcp/src/{mcp-tracing,worker,observability}.ts` | Binding passed through worker compatibility environment; bearer fallback removed; summaries/errors minimized |
| Webflow template review | `packages/webflow-template-review-mcp` | No independent Langfuse constructor found; auth and client execution untouched |
| Playbook | `packages/playbook-mcp/worker/index.ts` | Canonical binding into MCP-core; native Agents tracing stays disabled because key presence does not install a verified sanitized processor |
| Bettermode | `packages/bettermode-creator-mcp/worker/index.ts` | Canonical binding into MCP-core; health does not claim delivery from key presence |
| MCP evals | `evals/langfuse/{harness,delivery}.ts`, `scripts/langfuse-eval-runner.ts` | Explicit score contracts, complete manifest, bound readback receipts |
| Promptfoo Hub | `evals/promptfoo/hub/assertions` | Four assertions retained and reused; skipped/missing configuration fails |
| Root aliases | `package.json` `langfuse:eval*` | All `:local` aliases explicitly offline; unknown/retired targets fail before import |
| Historical smoke paths | `scripts/langfuse-{openai,mcp-telemetry,playbook-mcp}-smoke.ts` | Files and aliases preserved but visibly blocked before secret/provider work; trigger-only/raw-payload paths cannot certify delivery |
| Dify evaluations | `evals/langfuse/dify`, `langfuse:eval:dify*` | Historical, not an active provider path; runner refuses unmanifested targets |
| Client-specific sync exporters | `packages/halfdozen-blondish-sync-mcp` | Protected client source unchanged; retained source/HTTP health checks are offline compatibility evidence, not verified delivery acceptance |
| Ink/operator quality aliases | `ink:langfuse-quality`, `operator:langfuse-quality` | Client/Ink integration outside this cutover; inventoried, never invoked |

## Local isolation and evidence

`pnpm langfuse:eval:mcp:local` first compiles the committed offline matrix with the installed esbuild. Evaluation runs as a separate process with an allowlist of environment variables, exact public source-file reads, one evidence write path, and no Node subprocess or worker permission. macOS additionally denies all networking with Seatbelt; Linux workflows use privileged system `unshare` only to create private network/PID/mount namespaces and a private proc mount, then immediately execute system `setpriv` to the original non-root UID/GID, clear supplementary groups and every capability set, and set no-new-privileges before any repository code runs. User namespaces and UID mapping are not used. There is no insecure fallback. macOS verifies an OS-level loopback denial before installing JavaScript guards; this is a local socket probe, not a provider request. Direct fetch/socket/datagram guards and explicit Infisical denial give deterministic failures.

Compilation is outside the evaluator capability boundary and executes no task. Bundled artifacts contain source code, not source maps, credentials or client responses. The evaluator cannot read ignored `.env` files even under the repository root. Synthetic controls prove secret-file denial, environment scrubbing, secret resolver denial, subprocess/worker denial and transport denial. Linux nested processes independently verify the inherited kernel process/interface/route state and a denied TEST-NET socket route; they never retry namespace creation. Host sysctl/AppArmor policy is unchanged. Linux kernel acceptance still requires an actual hosted re-test; synthetic proc fixtures are not that evidence.

The manifest binds file, suite, case count, named score set and minimum thresholds. Every current minimum is explicitly 1. Empty cases, missing scorers, duplicate names, null/non-finite values, fractions below threshold and missing configuration fail. Synthetic Hub controls reuse all four Promptfoo assertions: missing session, management-only listing, direct-proxy denial and structured discovery. Positive and negative fixtures execute locally; they are not live Hub security certification.

`bash scripts/langfuse-mcp-ci.sh offline <new-directory>` retains structured evidence, sanitized runner output, validation output and all pipeline exit statuses. Existing receipts are not overwritten. A failing runner or tee remains failing. Import/setup failures retain a stable failure receipt. CI always publishes excluded live coverage; live execution requires manual dispatch on main, successful local checks and the explicit destination switch/configuration. Pushes and schedules do not silently emit live telemetry.

Delivery checks actual readbacks for project ID/name, trace ID/name/session, observation ID/name/trace and every score ID/name/value/data type/trace subject. Readback uses four finite attempts with 0/100/300/600 ms delays and five-second request timeouts. A successful submission or client construction alone cannot set `emittedToLangfuse`. The evidence validator additionally requires matching configured destination and unique complete proof sets. Offline fabricated proofs prove validator behavior only; live API compatibility and account acceptance remain untested.

## Promotion, rollback and retirement

1. Fresh Sol retest the exact implementation revision against the private BRIEF and synthetic evidence. Do not substitute builder conclusions for independent checks.
2. Separately authorize live account inspection and a synthetic canary; obtain the intended project ID/name/HTTPS host through the owning account. No credentials belong in source or retained evidence.
3. Verify hosted offline checks on the exact revision, including Linux isolation and retained intentional-failure artifacts. If namespace permissions are unavailable, repair the execution environment; do not weaken isolation.
4. Set explicit bindings only on the authorized runtime/eval canary, then enable `verified`. Verify project, trace, observation and complete score readbacks before widening the cutover. No actual provider verification was run during implementation.
5. Roll back by setting `LANGFUSE_DELIVERY_MODE=off` (or removing it). Invalid/missing bindings fail closed; business tool results and the existing MCP metering path continue. Re-run the binding rollback and revoked-handle tests. Do not restore bearer identity or raw-payload defaults.
6. Retain existing scripts, aliases and Promptfoo assertions through one independently accepted cutover checkpoint and an operator-approved observation period. Retire duplicate/blocked paths only in a separately reviewed change with caller inventory and rollback evidence. Client exporters require their own authorized migration.

## Scoped synthetic review branch

The proposed public branch is `ci/mcp-evals/cre-2755-synthetic`. Only `langfuse-mcp-synthetic.yml` matches its push event; the existing eval workflow accepts main pushes only and its live job is main-only even on manual dispatch. The dedicated job has read-only contents permission, no secrets or repository variables, no live input, and no publish/deploy step. It disables checkout credential persistence, installs without lifecycle execution, and runs controls after system-only namespace creation and an irreversible unprivileged capability drop, with no insecure fallback.

The job runs the CLI controls, full offline matrix and retained pass/fail controls, then checks artifact shape, sensitive marker absence, non-emission and expected negative status. An additional safety step gates artifact upload. Workflow-event tests inspect all repository push filters, so a later deploy trigger widening onto the proposed branch fails the synthetic gate. Hosted namespace availability and public diff/log/artifact acceptance still require independent exact-revision review and separately authorized CI; local preparation does not push.

Webflow `initMcpTracing()` returns awaited readiness and always enters the shared revocation path, including missing or disabled configuration. Its local state follows the verified result. Pending verification generations and old invocation contexts cannot become active after reinitialization or shutdown; a new valid initialization creates a fresh usable generation. Normal eval CI builds MCP-core before running the retained Hub runtime test glob; its Node version matches the pinned 22.23.4 runtime. Workflow branch safety audits use bounded tracked-path enumeration and do not depend on historical Git objects being present in a shallow checkout.

## Linux hosted isolation recovery

The bootstrap requires the existing hosted runner sudo capability only for absolute `/usr/bin/unshare` and `/usr/bin/setpriv`. No repository script, Node program or shell target executes as root. Private mount propagation and a fresh proc/PID namespace hide host runner processes, and no-new-privileges plus zero capability bounds prevent descendants from regaining privilege. Repository-owned artifact scanners use the same isolated setup. Tests, compilation and ordinary nested evaluators inherit the namespace; Node evaluator permissions still deny child processes, workers and credential-file access. The entry verifies an actual descendant before launching the harness and bounds its target at 15 minutes.

A bootstrap or proof failure exits nonzero. If an isolated artifact scanner cannot start, only the outer trusted shell's fixed numeric isolation-status file may upload; the arbitrary artifact tree remains blocked. The PID namespace terminates descendants on entry exit, and namespace mounts are private: no host policy was changed and no host setting needs restoration. Rollback means disabling the affected CI lane or reverting this scoped change for review; it never means dropping isolation or running connected. Local fixture controls, a Mac refusal and the prior hosted UID-map failure cannot certify the new Linux syscall path; obtain fresh independent safety review and exact-revision hosted evidence before claiming that gate passed.


### Fixed Linux failure diagnostics

The entry logs only allowlisted checkpoints and bounded `{status, phase, stage, kind, stageCode}` failure records. It never copies exception text, proc contents, paths, child output or environment values. The append-only stage table lives in `scripts/langfuse-linux-isolation.mjs`: 80–103 identify setup/kernel/proc checks, 104–107 descendant checks, 108–109 receipt operations, 110–111 target startup/timeout, 112 command receipt and 113 an unclassified guard. Code 79 distinguishes a target exit colliding with that reserved range; `linux-command-status.json` retains the actual target exit. Ordinary nonzero target exits remain nonzero. The trusted shell retains only numeric exit and allowlisted stage code when the isolated scanner fails, using the existing atomic replacement and upload gate.

PID1 may reuse its own status and namespace only when both the kernel PID and proc status identify PID 1. Descendants must still read the real PID1 status and namespace; a denied read refuses execution. Synthetic fixtures prove alias-denial handling, proc-view rejection, descendant permission refusal and path-error containment. They do not establish why hosted run 49164563667 failed: its catch-all message proved only that the unprivileged entry ran. PID1/descendant proc permissions remain a hosted hypothesis until an exact-revision diagnostic run supplies evidence. No privilege, capability, namespace, route or native Node permission check is relaxed. Rollback disables the lane or reverts this scoped commit; connected execution is never a recovery option.

### Linux proc network tables

The network proof requires the complete IPv4 route header, permits Linux's horizontal header padding, and rejects every IPv4 route row. The loopback device table must have both complete headers and exactly 16 unsigned counters on its sole `lo` row. IPv6 is read through the additional exact native permission `/proc/self/net/ipv6_route`: only an empty table or the kernel's all-zero, maximum-metric `RTF_REJECT | RTF_NONEXTHOP` null entries on `lo` are accepted. Those entries discard packets; local, forwarding, foreign-interface, malformed or unknown entries fail closed. An absent/unreadable table also fails closed. Layouts are checked against the [Linux IPv4 writer](https://github.com/torvalds/linux/blob/v6.8/net/ipv4/fib_trie.c), [device writer](https://github.com/torvalds/linux/blob/v6.8/net/core/net-procfs.c), [IPv6 writer](https://github.com/torvalds/linux/blob/v6.8/net/ipv6/ip6_fib.c) and [null-entry definition](https://github.com/torvalds/linux/blob/v6.8/net/ipv6/route.c).

At the existing numeric stages 100 and 102, fixed `kind` values distinguish interface format, IPv4 header/format/present-route and IPv6 format/present-route failures. No raw proc row, address, counter or table is logged or retained. Run 49167129147 stopped at the parent IPv4 route check; the padded empty-header fixture already passes on that revision, so this does not prove header padding caused the hosted failure. The new checks repair reproduced malformed-input/unchecked-IPv6 gaps and improve safe diagnosis without admitting IPv4 routes or dropping any kernel, privilege, namespace, descendant or scanner requirement. Exact hosted acceptance still requires independent review and separately authorized CI; rollback remains disabling the lane or reverting the scoped commit, never connected execution.
