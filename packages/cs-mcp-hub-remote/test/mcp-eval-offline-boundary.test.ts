import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Package-only changes must trigger the MCP workflow. This also exercises its
// routing evaluator through the public runner with ambient synthetic keys.
test('routing evaluator defaults to offline even when Langfuse keys are present', () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const out = mkdtempSync(join(tmpdir(), 'routing-eval-boundary-'));
  const evidencePath = join(out, 'evidence.json');
  const target = 'evals/langfuse/mcp/hub-intent-routing-quality.eval.ts';
  try {
    const result = spawnSync('pnpm', [
      'exec', 'tsx', 'scripts/langfuse-eval-runner.ts', target, '--evidence', evidencePath,
    ], {
      cwd: root, encoding: 'utf8',
      env: { ...process.env, LANGFUSE_PUBLIC_KEY: 'synthetic-not-a-key', LANGFUSE_SECRET_KEY: 'synthetic-not-a-key' },
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /"eval":"hub_intent_routing_quality"/);
    assert.match(result.stdout, /"emittedToLangfuse": false/);
    assert.doesNotMatch(result.stdout, /"ok":false/);
    const evidence = JSON.parse(readFileSync(evidencePath, 'utf8'));
    assert.deepEqual(evidence.files, [target]);
    assert.deepEqual(evidence.coverage, { prerequisiteUnavailable: 0, actualFailures: 0 });
    assert.equal(evidence.suites[0].experimentName, 'hub_intent_routing_quality');
    const validation = spawnSync('node', ['scripts/langfuse-mcp-evidence.mjs', evidencePath, '--target', target], { cwd: root, encoding: 'utf8' });
    assert.equal(validation.status, 0, validation.stdout + validation.stderr);
    assert.match(validation.stdout, /"liveVerified":false/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
