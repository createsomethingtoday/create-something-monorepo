import test from 'node:test';
import assert from 'node:assert/strict';
import { validateEvidence } from '../langfuse-mcp-evidence.mjs';
import { livePrerequisites } from '../langfuse-mcp-prereqs.mjs';
const evidence = () => ({ version: 1, mode: 'offline', files: ['synthetic.eval.ts'], excluded: [], suites: [{ experimentName: 'control', total: 1, failed: 0, skipped: 0, emittedToLangfuse: false }], cases: [{ eval: 'control', case: 1, ok: true, scores: [{ name: 'control', score: 1 }] }] });
test('offline evidence cannot claim live verification', () => {
  assert.equal(validateEvidence(evidence()).liveVerified, false);
  assert.throws(() => validateEvidence(evidence(), { live: true }));
});
test('reject malformed, empty, missing, partial, false-positive and failed evidence', () => {
  for (const mutate of [e => { e.version = 2; }, e => { e.files = []; }, e => { e.suites = []; }, e => { e.cases = []; }, e => { e.cases[0].ok = false; }, e => { e.suites[0].failed = 1; }, e => { e.suites[0].total = -1; }, e => { e.suites[0].skipped = 1; }, e => { e.suites[0].emittedToLangfuse = true; }, e => { e.cases[0].scores = []; }, e => { e.cases[0].scores[0].score = null; }, e => { e.cases[0].scores[0].score = 0; }, e => { e.cases[0].case = 2; }, e => { e.excluded = [{ file: 'live.eval.ts' }]; }]) {
    const e = evidence(); mutate(e); assert.throws(() => validateEvidence(e));
  }
  assert.throws(() => validateEvidence(null));
});
test('live requires every suite to emit, not any one suite', () => {
  const e = evidence(); e.mode = 'live';
  assert.throws(() => validateEvidence(e, { live: true }));
  e.suites[0].emittedToLangfuse = true;
  assert.equal(validateEvidence(e, { live: true }).liveVerified, true);
  e.files.push('second.eval.ts'); e.suites.push({ ...e.suites[0], experimentName: 'second', emittedToLangfuse: false }); e.cases.push({ ...e.cases[0], eval: 'second' });
  assert.throws(() => validateEvidence(e, { live: true }));
});
test('missing prerequisites, disabled execution and actual failures remain distinct', () => {
  assert.equal(livePrerequisites({}, true).status, 'prerequisite_unavailable');
  assert.equal(livePrerequisites({}, false).status, 'live_disabled');
  const ready = livePrerequisites({ LANGFUSE_PUBLIC_KEY: 'synthetic', LANGFUSE_SECRET_KEY: 'synthetic' }, true);
  assert.equal(ready.enabled, true);
  const e = evidence(); e.excluded.push({ file: 'provider.eval.ts', status: 'prerequisite_unavailable', reason: 'Synthetic absent prerequisite' });
  assert.equal(validateEvidence(e).excluded, 1);
  e.suites[0].failed = 1; e.cases[0].ok = false;
  assert.throws(() => validateEvidence(e), /actual evaluator failure/);
});

test('unavailable prerequisites do not conceal a simultaneous actual failure', async () => {
  const { classifyCases } = await import('../langfuse-mcp-evidence.mjs');
  const missing = { eval: 'synthetic', case: 1, ok: false, scores: [{ name: 'configured_for_live_run', score: 0, metadata: { reason: 'Synthetic missing config' } }, { name: 'reachable', score: null }] };
  const both = { ...missing, case: 2, scores: [...missing.scores, { name: 'contract', score: 0 }] };
  assert.deepEqual(classifyCases([missing, both, { ok: false, error: 'exception' }]), { prerequisiteUnavailable: 2, actualFailures: 2 });
});
