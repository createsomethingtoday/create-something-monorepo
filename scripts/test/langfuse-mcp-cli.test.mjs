import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { expectedManifest } from '../langfuse-mcp-manifest.mjs';
import { validateEvidence } from '../langfuse-mcp-evidence.mjs';

const target = 'evals/langfuse/mcp';
function validEvidence(selectedTarget = target) {
  const plan = expectedManifest(selectedTarget);
  return {
    version: 1, mode: 'offline', coverage: { prerequisiteUnavailable: 0, actualFailures: 0 },
    files: plan.selected.map(entry => entry.file),
    suites: plan.selected.map(entry => ({ experimentName: entry.experimentName, total: entry.total, failed: 0, skipped: 0, emittedToLangfuse: false })),
    cases: plan.selected.flatMap(entry => Array.from({ length: entry.total }, (_, i) => ({ eval: entry.experimentName, case: i + 1, ok: true, scores: entry.scores.map(name => ({ name, score: 1 })) }))),
    excluded: plan.excluded.map(entry => ({ file: entry.file, status: 'live_disabled', reason: 'Synthetic CLI fixture; no provider execution' })),
  };
}
function withEvidence(value, run) {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-cli-'));
  try {
    const path = join(dir, 'evidence.json');
    writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value));
    run((...args) => spawnSync(process.execPath, ['scripts/langfuse-mcp-evidence.mjs', path, ...args], { encoding: 'utf8' }));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('R1: omitted and explicit default target validate identically through the public CLI', () => {
  const evidence = validEvidence();
  assert.equal(validateEvidence(evidence).cases, 11);
  withEvidence(evidence, cli => {
    const explicit = cli('--target', target);
    const omitted = cli();
    assert.equal(explicit.status, 0, explicit.stderr);
    assert.equal(omitted.status, 0, omitted.stderr);
    assert.deepEqual(JSON.parse(omitted.stdout), JSON.parse(explicit.stdout));
    assert.equal(omitted.stderr, explicit.stderr);
  });
});
for (const args of [['--target'], ['--target', '--live']]) test(`R1: missing target value rejects ${args.join(' ')}`, () => {
  withEvidence(validEvidence(), cli => {
    const result = cli(...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--target requires a value/);
    assert.equal(result.stdout, '');
  });
});
test('R1: invalid explicit target still rejects', () => {
  withEvidence(validEvidence(), cli => {
    const result = cli('--target', 'unknown-synthetic-target');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Unknown MCP manifest target/);
  });
});
test('R1: malformed evidence still rejects with omitted and explicit default targets', () => {
  for (const value of ['{invalid-json', null, {}]) withEvidence(value, cli => {
    for (const args of [[], ['--target', target]]) {
      const result = cli(...args);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
    }
  });
});
test('R1: explicit workflow control target remains valid', () => {
  const control = 'scripts/test/fixtures/langfuse-mcp/pass.eval.ts';
  withEvidence(validEvidence(control), cli => {
    const result = cli('--target', control);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).validated.liveVerified, false);
  });
});
