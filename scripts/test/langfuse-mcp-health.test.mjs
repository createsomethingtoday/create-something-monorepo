import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('real isolated health route exposes configuration booleans and no synthetic secrets', () => {
  const result = spawnSync('pnpm', ['exec', 'tsx', '--eval', `
    import { checkIsolatedHealth } from './evals/langfuse/mcp/isolated-health.ts';
    checkIsolatedHealth().then(checks => {
      if (!Object.values(checks).every(Boolean)) process.exitCode = 1;
      console.log(JSON.stringify(checks));
    });
  `], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /"langfuse_flags_correct":true/);
  assert.match(result.stdout, /"no_secret_values":true/);
  assert.match(result.stdout, /"no_external_io":true/);
  assert.doesNotMatch(result.stdout, /synthetic-secret-marker/);
});

test('health probe detects leaked credentials and wrong configuration flags', () => {
  const result = spawnSync('pnpm', ['exec', 'tsx', '--eval', `
    import { checkIsolatedHealth } from './evals/langfuse/mcp/isolated-health.ts';
    const worker = { fetch: async () => new Response(JSON.stringify({
      ok: true, config: { langfuse: { enabled: true } }, leaked: 'synthetic-secret-marker',
    }), { headers: { 'Content-Type': 'application/json' } }) };
    checkIsolatedHealth(worker).then(checks => {
      if (checks.no_secret_values || checks.langfuse_flags_correct) process.exitCode = 1;
      console.log(JSON.stringify(checks));
    });
  `], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /"no_secret_values":false/);
  assert.match(result.stdout, /"langfuse_flags_correct":false/);
});
