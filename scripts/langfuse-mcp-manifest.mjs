import { relative, resolve } from 'node:path';

// Committed full-matrix contract, independent of the evidence under validation.
// A narrowed live run cannot certify this full manifest. Case/scorer changes
// require an explicit contract update alongside the owning evaluator.
export const MCP_MANIFEST = Object.freeze([
  { file: 'scripts/test/fixtures/langfuse-mcp/import-fail.eval.ts', experimentName: 'offline-import-fail', total: 1,
    scores: ['unreachable'], offline: true, synthetic: true },
  { file: 'scripts/test/fixtures/langfuse-mcp/isolation.eval.ts', experimentName: 'offline-isolation-contract', total: 1,
    scores: ['all-capabilities-denied'], offline: true, synthetic: true },
  { file: 'evals/langfuse/mcp/hub-security-contract.eval.ts', experimentName: 'hub_security_contract', total: 4,
    scores: ['positive_accepts', 'negative_rejects', 'missing_config_fails'], offline: true },
  {
    "file": "evals/langfuse/mcp/account-isolation.eval.ts",
    "experimentName": "account_isolation",
    "total": 8,
    "scores": [
      "configured_for_live_run",
      "account_route_reachable",
      "account_signal_present",
      "account_signal_correct",
      "account_isolation_enforced"
    ],
    "offline": false
  },
  {
    "file": "evals/langfuse/mcp/exa-workload-latency.eval.ts",
    "experimentName": "exa_workload_latency",
    "total": 4,
    "scores": [
      "configured_for_live_run",
      "route_ok",
      "tool_success",
      "structured_data",
      "duration_budget",
      "research_id_present"
    ],
    "offline": false
  },
  {
    "file": "evals/langfuse/mcp/fleet-error-path-tracing.eval.ts",
    "experimentName": "fleet_error_path_tracing",
    "total": 1,
    "scores": [
      "configured_for_live_run",
      "non_2xx_observed",
      "auth_status_code",
      "structured_error_payload"
    ],
    "offline": false
  },
  {
    "file": "evals/langfuse/mcp/fleet-telemetry-contract.eval.ts",
    "experimentName": "fleet_telemetry_contract",
    "total": 1,
    "scores": [
      "configured_for_live_run",
      "route_ok",
      "structured_json",
      "success_flag",
      "latency_budget"
    ],
    "offline": false
  },
  {
    "file": "evals/langfuse/mcp/halfdozen-blondish-sync-mcp.eval.ts",
    "experimentName": "halfdozen_blondish_sync_mcp_contract",
    "total": 4,
    "scores": [
      "all_checks_pass",
      "runtime_telemetry",
      "operator_guardrails",
      "sanitized_summary",
      "scale_path"
    ],
    "offline": true
  },
  {
    "file": "evals/langfuse/mcp/hub-coverage-matrix.eval.ts",
    "experimentName": "hub_coverage_matrix",
    "total": 8,
    "scores": [
      "hub_reachable",
      "tools_available",
      "latency_budget"
    ],
    "offline": false
  },
  {
    "file": "evals/langfuse/mcp/hub-intent-routing-quality.eval.ts",
    "experimentName": "hub_intent_routing_quality",
    "total": 7,
    "scores": [
      "route_resolved",
      "expected_tool",
      "expected_server",
      "expected_source",
      "avoids_disallowed_route"
    ],
    "offline": true
  },
  {
    "file": "evals/langfuse/mcp/public-trust-catalog.eval.ts",
    "experimentName": "public_mcp_trust_cards",
    "total": 3,
    "scores": [
      "endpoint_reachable",
      "auth_not_required",
      "tools_listed",
      "expected_tools_present",
      "tool_call_ok",
      "grounded_content",
      "no_credential_material",
      "latency_budget"
    ],
    "offline": false
  },
  {
    "file": "evals/langfuse/mcp/webflow-template-review-hubs-airtable.eval.ts",
    "experimentName": "webflow_template_review_hubs_airtable",
    "total": 4,
    "scores": [
      "configured_for_live_run",
      "hub_health",
      "template_review_enabled",
      "proxy_tools_visible",
      "template_review_airtable_health",
      "latency_budget"
    ],
    "offline": false
  },
  {
    "file": "scripts/test/fixtures/langfuse-mcp/pass.eval.ts",
    "experimentName": "offline-pass-control",
    "total": 1,
    "scores": [
      "deliberate-control"
    ],
    "offline": true,
    "synthetic": true
  },
  {
    "file": "scripts/test/fixtures/langfuse-mcp/fail.eval.ts",
    "experimentName": "offline-fail-control",
    "total": 1,
    "scores": [
      "deliberate-control"
    ],
    "offline": true,
    "synthetic": true
  },
  {
    "file": "scripts/test/fixtures/langfuse-mcp/network.eval.ts",
    "experimentName": "offline-network-boundary",
    "total": 1,
    "scores": [
      "both-network-paths-blocked"
    ],
    "offline": true,
    "synthetic": true
  }
].map((entry) => Object.freeze({ ...entry, scores: Object.freeze(entry.scores), thresholds: Object.freeze(Object.fromEntries(entry.scores.map(name => [name, 1]))) })));

export function expectedManifest(target, { live = false } = {}) {
  if (typeof target !== 'string' || !target) throw new Error('Expected MCP target is required');
  const normalized = relative(process.cwd(), resolve(target)).replaceAll('\\', '/');
  const entries = MCP_MANIFEST.filter((entry) => entry.file === normalized || entry.file.startsWith(`${normalized}/`));
  if (!entries.length) throw new Error(`Unknown MCP manifest target: ${normalized}`);
  if (live && entries.some((entry) => entry.synthetic)) throw new Error('Synthetic controls cannot certify live provider execution');
  return {
    selected: entries.filter((entry) => live || entry.offline),
    excluded: entries.filter((entry) => !live && !entry.offline),
  };
}
