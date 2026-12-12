import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Package-only changes must trigger the MCP workflow. This also exercises its
// routing evaluator through the public runner with ambient synthetic keys.
test('routing evaluator defaults to offline even when Langfuse keys are present', () => {
  const result = spawnSync('pnpm', [
    'exec', 'tsx', 'scripts/langfuse-eval-runner.ts',
    'evals/langfuse/mcp/hub-intent-routing-quality.eval.ts',
  ], {
    cwd: fileURLToPath(new URL('../../../', import.meta.url)),
    encoding: 'utf8',
    env: { ...process.env, LANGFUSE_PUBLIC_KEY: 'synthetic-not-a-key', LANGFUSE_SECRET_KEY: 'synthetic-not-a-key' },
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /"eval":"hub_intent_routing_quality"/);
  assert.match(result.stdout, /"emittedToLangfuse": false/);
  assert.doesNotMatch(result.stdout, /"ok":false/);
});
