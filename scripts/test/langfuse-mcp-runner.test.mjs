import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { validateEvidence } from '../langfuse-mcp-evidence.mjs';

for (const mode of ['fail', 'pass']) test(`CI entrypoint retains ${mode} control and propagates exit`, () => {
  const out = mkdtempSync(join(tmpdir(), 'mcp-control-'));
  try {
    const result = spawnSync('bash', ['scripts/langfuse-mcp-ci.sh', mode, out], { encoding: 'utf8', env: { ...process.env, LANGFUSE_PUBLIC_KEY: 'synthetic-must-not-emit', LANGFUSE_SECRET_KEY: 'synthetic-must-not-emit' } });
    assert.equal(result.status, mode === 'fail' ? 1 : 0, result.stdout + result.stderr);
    const status = JSON.parse(readFileSync(join(out, 'status.json')));
    assert.equal(status.runnerExit, mode === 'fail' ? 1 : 0);
    assert.equal(status.teeExit, 0);
    assert.equal(status.validationExit, mode === 'fail' ? 1 : 0);
    const evidence = JSON.parse(readFileSync(join(out, 'evidence.json')));
    assert.equal(evidence.suites[0].failed, mode === 'fail' ? 1 : 0);
    assert.equal(evidence.suites[0].emittedToLangfuse, false);
    assert.match(readFileSync(join(out, 'runner.log'), 'utf8'), /offline-(fail|pass)-control/);
    if (mode === 'pass') validateEvidence(evidence, { target: `scripts/test/fixtures/langfuse-mcp/${mode}.eval.ts` });
    else assert.throws(() => validateEvidence(evidence, { target: `scripts/test/fixtures/langfuse-mcp/${mode}.eval.ts` }), /actual evaluator failure/);
  } finally { rmSync(out, { recursive: true, force: true }); }
});

test('offline rejects unapproved live-only target before importing or resolving secrets', () => {
  const result = spawnSync('pnpm', ['exec', 'tsx', 'scripts/langfuse-eval-runner.ts', 'evals/langfuse/mcp/webflow-template-review-hubs-airtable.eval.ts', '--offline'], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /live_disabled/);
  assert.doesNotMatch(result.stdout, /langfuseEvalSummary/);
});

test('offline blocks both fetch and raw sockets before any connection', () => {
  const result = spawnSync('pnpm', ['exec', 'tsx', 'scripts/langfuse-eval-runner.ts', 'scripts/test/fixtures/langfuse-mcp/network.eval.ts', '--offline'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /"both-network-paths-blocked","score":true/);
});

test('MCP local targets default to offline without opting in to live', () => {
  const result = spawnSync('pnpm', ['exec', 'tsx', 'scripts/langfuse-eval-runner.ts', 'evals/langfuse/mcp/webflow-template-review-hubs-airtable.eval.ts'], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /live_disabled/);
  assert.doesNotMatch(result.stdout, /langfuseEvalSummary/);
});
