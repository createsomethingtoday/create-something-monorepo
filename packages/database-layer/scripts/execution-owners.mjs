/**
 * Operating ownership evidence, deliberately separate from execution declarations.
 * The default owner is the configured responsible component, never a guessed
 * person or on-call team. Presence in source does not prove live deployment.
 * Unknown replay and alert destinations stay null: a retry count, DLQ binding,
 * webhook secret or workflow name is not an operating authorization.
 */
const overrides = {
  'packages/halfdozen-zoom-transcript-sync/wrangler.toml': {
    evidence: 'packages/halfdozen-zoom-transcript-sync/ROLLOUT.md',
    replayPolicy:
      'Forward-only admission requires recording start and original ledger first-seen at or after the approved cutoff. Excluded replay returns HTTP 409. Live scan or replay requires separate authorization; unknown writes remain blocked for reconciliation.',
    classification: 'production'
  },
  'packages/a2a/wrangler.jsonc': {
    evidence: 'packages/a2a/src/app.ts',
    replayPolicy:
      'POST /api/v1/deliveries/:id/replay requires ADMIN_SCOPE; this inventory does not grant that authority.'
  },
  'packages/goldin-coordinator/wrangler.synthetic.jsonc': {
    classification: 'synthetic'
  },
  'apps/create-something-scheduler/wrangler.test.jsonc': {
    classification: 'test'
  },
  'apps/create-something-scheduler/wrangler.monitor.test.jsonc': {
    classification: 'test'
  }
};

// Source-reviewed recovery and observability boundaries; no new authority.
for (const [configPath, entry] of Object.entries({
  'apps/bettermode-marketplace-creator-agent/wrangler.jsonc': {
    policyEvidence: 'apps/bettermode-marketplace-creator-agent/src/queue.ts',
    replayPolicy:
      'Retry failures with 30 * 2 ** (attempts - 1) seconds until attempt 5; then acknowledge and record thread last_error or draft verify_failed. Terminal acknowledgment does not forward to the configured DLQ.',
    alertDestination:
      'Worker console logs and persisted failure state where the handler records it; no operator alert delivery established by this handler.'
  },
  'packages/agency/workers/social-poster/wrangler.toml': {
    policyEvidence: 'packages/agency/workers/social-poster/src/index.ts',
    replayPolicy:
      'Inspect social_posts and verify LinkedIn or reminder acceptance before recovery. Never replay an uncertain post or reminder. A comment failure does not authorize reposting.',
    alertDestination:
      'Worker console logs and persisted failure state where the handler records it; no operator alert delivery established by this handler.'
  },
  'packages/clearway/workers/notifier/wrangler.toml': {
    policyEvidence: 'packages/clearway/workers/notifier/src/index.ts',
    replayPolicy:
      'Acknowledge after notification processing; retry transient errors and acknowledge permanent errors. Permanent failure is not retried by this handler.',
    alertDestination:
      'Worker console logs and persisted failure state where the handler records it; no operator alert delivery established by this handler.'
  },
  'packages/meetings/wrangler.toml': {
    policyEvidence: 'packages/meetings/src/index.ts',
    replayPolicy:
      'Acknowledge missing or completed meetings. Retry failures while attempts < 3 with 60 * attempts seconds delay; then persist failed and acknowledge. Despite the source comment, terminal ack does not forward to the configured DLQ.',
    alertDestination:
      'Worker console logs and persisted failure state where the handler records it; no operator alert delivery established by this handler.'
  },
  'packages/schedule-mcp/workers/notifier/wrangler.toml': {
    policyEvidence: 'packages/schedule-mcp/workers/notifier/src/index.ts',
    replayPolicy:
      'Inspect notification_log and Resend acceptance by notification ID. Reconcile an uncertain delivery before replay. Verify current reminder eligibility and recipient before recovery.',
    alertDestination:
      'Worker console logs and persisted failure state where the handler records it; no operator alert delivery established by this handler.'
  },
  'packages/social-agent/wrangler.toml': {
    policyEvidence: 'packages/social-agent/src/worker.ts',
    replayPolicy:
      'Queue handler only logs postId and acknowledges every message. Comment refers to social-poster, but handler performs no forwarding or posting; replay here cannot establish delivery.',
    alertDestination:
      'Worker console logs and persisted failure state where the handler records it; no operator alert delivery established by this handler.'
  },
  'packages/space/workers/agentic-executor/wrangler.toml': {
    policyEvidence: 'packages/space/workers/agentic-executor/src/index.ts',
    replayPolicy:
      'Acknowledge terminal 400/402/403/409/410 responses. Retry exceptions while attempts < 3 with 2 ** attempts * 60 seconds delay; then mark task failed and acknowledge. Terminal ack does not forward to the configured DLQ.',
    alertDestination:
      'Worker console logs and persisted failure state where the handler records it; no operator alert delivery established by this handler.'
  },
  'packages/webflow-review/workers/queue-consumer/wrangler.toml': {
    policyEvidence: 'packages/webflow-review/workers/queue-consumer/src/index.ts',
    replayPolicy:
      'Persist failed review on exception; retry while attempts < 3 with 60 * attempts seconds delay, then acknowledge. Terminal ack does not forward to the configured DLQ.',
    alertDestination:
      'Worker console logs and persisted failure state where the handler records it; no operator alert delivery established by this handler.'
  },
  'packages/a2a/wrangler.jsonc': {
    policyEvidence: 'packages/a2a/src/app.ts',
    alertDestination:
      'Worker console events invalid_delivery_job and delivery_job_deferred; no operator alert delivery in the queue handler.'
  },
  'packages/halfdozen-zoom-transcript-sync/wrangler.toml': {
    policyEvidence: 'packages/halfdozen-zoom-transcript-sync/src/index.ts',
    alertDestination:
      'Worker console errors and D1 ledger/run failure counters; no operator alert delivery in the queue handler.'
  },
  '.github/workflows/skills-pack.yml': {
    policyEvidence: '.github/workflows/skills-pack.yml',
    replayPolicy:
      'Fails the pack check for skills exceeding review limits; read-only repository permissions. No workflow_dispatch trigger or replay-specific recovery declared.',
    alertDestination:
      'GitHub Actions job status and console output; no external alert delivery step declared.'
  },
  '.github/workflows/workflow-discovery.yml': {
    policyEvidence: '.github/workflows/workflow-discovery.yml',
    replayPolicy:
      'Manual dispatch supported; concurrent runs are serialized without cancellation. Verifies discovery output and retains artifacts for 14 days even on failure.',
    alertDestination:
      'GitHub Actions job status, logs and discovery artifacts; no external alert delivery step declared.'
  },
  '.github/workflows/internal-workflow-operations.yml': {
    policyEvidence: '.github/workflows/internal-workflow-operations.yml',
    replayPolicy:
      'Reconcile derives evidence without redispatching validation; independently verifies signed checkpoints. Persistence is main-only, excludes pull requests, re-verifies artifacts and uses compare-and-swap. Recovery artifacts retained 30 days.',
    alertDestination:
      'GitHub Actions job status, logs and signed recovery artifacts; no external alert delivery step declared.'
  },
  '.github/workflows/langfuse-mcp-evals.yml': {
    policyEvidence: '.github/workflows/langfuse-mcp-evals.yml',
    replayPolicy:
      'Scheduled jobs require ENABLE_LANGFUSE_MCP_EVALS_SCHEDULE=true. Dispatch distinguishes local and live; live runs require prerequisites and successful or skipped local results. New concurrent runs cancel older runs; retained JSONL evidence is checked for live emission.',
    alertDestination:
      'GitHub Actions job status and JSONL artifacts; enabled live evals emit to Langfuse, not a demonstrated operator paging destination.'
  },
  '.github/workflows/abundance-healthcare-nationwide-sync.yml': {
    policyEvidence: '.github/workflows/abundance-healthcare-nationwide-sync.yml',
    replayPolicy:
      'Serialized runs do not cancel in progress. Dispatch selects source kind and taxonomy scope. Default weekly_incremental first executes monthly_full, then selected sync; replay can repeat provider writes and is not implicitly authorized.',
    alertDestination:
      'GitHub Actions job status and console output; no external alert delivery step declared.'
  },
  '.github/workflows/agency-governance-slack-monitor.yml': {
    policyEvidence: '.github/workflows/agency-governance-slack-monitor.yml',
    replayPolicy:
      'Serialized manual/scheduled invocation requires monitor credential. Runs governance:slack-monitor; Slack in the name is a monitored source, not evidence of alert posting.',
    alertDestination:
      'GitHub Actions job status and CLI JSON output; no external alert delivery step declared.'
  },
  '.github/workflows/fix-template-descriptions.yml': {
    policyEvidence: '.github/workflows/fix-template-descriptions.yml',
    replayPolicy:
      'Schedule gated by ENABLE_TEMPLATE_DESCRIPTION_FIX_SCHEDULE=true. Manual dispatch supports dry_run and limit; dry-run is added only when input is true. Retains run log for 30 days; rerunning without dry_run can repeat mutations.',
    alertDestination:
      'GitHub Actions job status and retained daily-check-log artifact; no external alert delivery step declared.'
  },
  '.github/workflows/composio-registry-sync.yml': {
    policyEvidence: '.github/workflows/composio-registry-sync.yml',
    replayPolicy:
      'Missing API key or MCP base URL skips sync. Serialized runs generate and validate registry, then create a pull request; generated changes are not directly merged by this workflow.',
    alertDestination:
      'GitHub Actions job status, logs and generated registry pull request; no operator alert delivery step declared.'
  },
  '.github/workflows/agency-map-production-monitor.yml': {
    policyEvidence: '.github/workflows/agency-map-production-monitor.yml',
    replayPolicy:
      'Serialized manual/scheduled synthetic checks retain artifacts 30 days; evaluation runs even if synthetic fails. Failure step prints named owner and issue and exits 1; printing does not send an alert.',
    alertDestination:
      'GitHub Actions console only: named owner Micah Johnson and Linear CRE-1289 are printed on failure; no Slack, email or Linear write delivery declared.',
    owner: 'Micah Johnson',
    ownerKind: 'person',
    classification: 'production'
  }
})) {
  overrides[configPath] = { ...overrides[configPath], ...entry };
}

/**
 * @param {string} configPath repository-relative configuration path
 * @param {string | null} [componentName] name read from the actual config
 * @returns {{owner: string|null, ownerKind: string|null, evidence: string|null,
 * policyEvidence?: string, replayPolicy: string|null, alertDestination: string|null, classification: string}}
 */
export function executionOwner(configPath, componentName = null) {
  const validPath =
    typeof configPath === 'string' &&
    /^(?:packages|apps|\.github\/workflows)\//.test(configPath) &&
    !configPath.split('/').some((part) => part === '..' || part === '.') &&
    !configPath.includes('\\');
  if (!validPath)
    return {
      owner: null,
      ownerKind: null,
      evidence: null,
      replayPolicy: null,
      alertDestination: null,
      classification: 'unknown'
    };
  return {
    owner:
      typeof componentName === 'string' && componentName.trim() ? componentName.trim() : configPath,
    ownerKind: 'component',
    evidence: configPath,
    replayPolicy: null,
    alertDestination: null,
    classification: 'unknown',
    ...(Object.hasOwn(overrides, configPath) ? overrides[configPath] : {})
  };
}
