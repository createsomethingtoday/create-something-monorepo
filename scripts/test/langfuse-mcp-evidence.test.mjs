import test from 'node:test';
import assert from 'node:assert/strict';
import { validateEvidence, classifyCases } from '../langfuse-mcp-evidence.mjs';
import { expectedManifest } from '../langfuse-mcp-manifest.mjs';
import { livePrerequisites } from '../langfuse-mcp-prereqs.mjs';

const target = 'scripts/test/fixtures/langfuse-mcp/pass.eval.ts';
function evidence(selectedTarget = target, live = false) {
  const plan = expectedManifest(selectedTarget, { live });
  return {
    version: 1, mode: live ? 'live' : 'offline',
    files: plan.selected.map((entry) => entry.file),
    excluded: plan.excluded.map((entry) => ({ file: entry.file, status: 'live_disabled', reason: 'Synthetic offline exclusion' })),
    coverage: { prerequisiteUnavailable: 0, actualFailures: 0 },
    suites: plan.selected.map((entry) => ({ experimentName: entry.experimentName, total: entry.total, failed: 0, skipped: 0, emittedToLangfuse: live })),
    cases: plan.selected.flatMap((entry) => Array.from({ length: entry.total }, (_, index) => ({ eval: entry.experimentName, case: index + 1, ok: true, scores: entry.scores.map((name) => ({ name, score: 1 })) }))),
  };
}
const validate = (e, options = {}) => validateEvidence(e, { target, ...options });

test('offline evidence cannot claim live verification; synthetic controls cannot certify providers', () => {
  assert.equal(validate(evidence()).liveVerified, false);
  assert.throws(() => validate(evidence(), { live: true }));
});
test('reject malformed, empty, missing, partial, false-positive and failed evidence', () => {
  for (const mutate of [e => { e.version = 2; }, e => { e.files = []; }, e => { e.suites = []; }, e => { e.cases = []; }, e => { e.cases[0].ok = false; }, e => { e.suites[0].failed = 1; }, e => { e.suites[0].total = -1; }, e => { e.suites[0].skipped = 1; }, e => { e.suites[0].emittedToLangfuse = true; }, e => { e.cases[0].scores = []; }, e => { e.cases[0].scores[0].score = null; }, e => { e.cases[0].scores[0].score = 0; }, e => { e.cases[0].case = 2; }, e => { e.excluded = [{ file: 'live.eval.ts' }]; }]) {
    const e = evidence(); mutate(e); assert.throws(() => validate(e));
  }
  assert.throws(() => validate(null));
});
test('full live matrix requires every expected suite to emit, not any one suite', () => {
  // Synthetic validator input only, never a provider receipt.
  const e = evidence('evals/langfuse/mcp', true);
  const options = { live: true, target: 'evals/langfuse/mcp' };
  assert.equal(validateEvidence(e, options).liveVerified, true);
  e.suites[1].emittedToLangfuse = false;
  assert.throws(() => validateEvidence(e, options), /emission/);
});
test('missing prerequisites, disabled execution and actual failures remain distinct', () => {
  assert.equal(livePrerequisites({}, true).status, 'prerequisite_unavailable');
  assert.equal(livePrerequisites({}, false).status, 'live_disabled');
  assert.equal(livePrerequisites({ LANGFUSE_PUBLIC_KEY: 'synthetic', LANGFUSE_SECRET_KEY: 'synthetic' }, true).enabled, true);
  const e = evidence(); e.suites[0].failed = 1; e.cases[0].ok = false;
  assert.throws(() => validate(e), /actual evaluator failure/);
});
test('unavailable prerequisites do not conceal a simultaneous actual failure', () => {
  const missing = { eval: 'synthetic', case: 1, ok: false, scores: [{ name: 'configured_for_live_run', score: 0, metadata: { reason: 'Synthetic missing config' } }, { name: 'reachable', score: null }] };
  const both = { ...missing, case: 2, scores: [...missing.scores, { name: 'contract', score: 0 }] };
  assert.deepEqual(classifyCases([missing, both, { ok: false, error: 'exception' }]), { prerequisiteUnavailable: 2, actualFailures: 2 });
});
test('expected full matrix rejects dropped files, cases, scorers and unknown suites', () => {
  for (const mutate of [
    e => { e.suites[0].total--; e.cases = e.cases.filter((row) => !(row.eval === e.suites[0].experimentName && row.case === 8)); },
    e => { e.cases[0].scores.pop(); },
    e => { e.suites[0].experimentName = 'forged'; e.cases.filter(row => row.eval === 'account_isolation').forEach(row => { row.eval = 'forged'; }); },
  ]) {
    const e = evidence('evals/langfuse/mcp', true); mutate(e);
    assert.throws(() => validateEvidence(e, { target: 'evals/langfuse/mcp', live: true }));
  }
});
