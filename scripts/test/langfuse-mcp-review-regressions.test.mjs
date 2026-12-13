import test from 'node:test';
import assert from 'node:assert/strict';
import { validateEvidence } from '../langfuse-mcp-evidence.mjs';
import { expectedManifest } from '../langfuse-mcp-manifest.mjs';
const target = 'scripts/test/fixtures/langfuse-mcp/pass.eval.ts';
const evidence = () => ({ version: 1, mode: 'offline', files: [target], excluded: [], coverage: { prerequisiteUnavailable: 0, actualFailures: 0 }, suites: [{ experimentName: 'offline-pass-control', total: 1, failed: 0, skipped: 0, emittedToLangfuse: false }], cases: [{ eval: 'offline-pass-control', case: 1, ok: true, scores: [{ name: 'deliberate-control', score: 1 }] }] });
const validate = (e, options = {}) => validateEvidence(e, { target, ...options });
for (const status of ['live_disabled', 'prerequisite_unavailable']) test(`review: no partial live verification with ${status}`, () => {
    const liveTarget = 'evals/langfuse/mcp/hub-intent-routing-quality.eval.ts';
    const entry = expectedManifest(liveTarget, { live: true }).selected[0];
    const e = evidence(); e.mode = 'live'; e.files = [entry.file];
    e.suites = [{ experimentName: entry.experimentName, total: entry.total, failed: 0, skipped: 0, emittedToLangfuse: true }];
    e.cases = Array.from({ length: entry.total }, (_, index) => ({ eval: entry.experimentName, case: index + 1, ok: true, scores: entry.scores.map(name => ({ name, score: 1 })) }));
    assert.throws(() => validate(e, { target: liveTarget, live: true }), /binding required/);
    e.excluded.push({ file: 'omitted-live.eval.ts', status, reason: 'Synthetic omitted live suite' });
    assert.throws(() => validate(e, { target: liveTarget, live: true }), /partial live coverage/);
});
test('review: required manifest binds filenames to suite identities', () => {
  const e = evidence(); e.files[0] = 'evals/langfuse/mcp/hub-intent-routing-quality.eval.ts';
  assert.throws(() => validate(e));
});
test('review: dropping a whole suite/file/case group is rejected', () => {
  assert.throws(() => validate(evidence(), { target: 'evals/langfuse/mcp' }));
});
test('review: coverage must agree with recomputed case counts', () => {
  const e = evidence(); e.coverage = { prerequisiteUnavailable: 100, actualFailures: 100 };
  assert.throws(() => validate(e));
});
for (const [name, mutate] of [
  ['missing coverage', e => { delete e.coverage; }],
  ['missing score name', e => { delete e.cases[0].scores[0].name; }],
  ['duplicate score name', e => { e.cases[0].scores.push({ ...e.cases[0].scores[0] }); }],
]) test(`review: ${name} rejects`, () => {
  const e = evidence(); mutate(e); assert.throws(() => validate(e));
});
test('review: previously rejected missing scores, partial cases and nonemission remain rejected', () => {
  for (const mutate of [e => { e.cases[0].scores = []; }, e => { e.cases = []; }, e => { e.mode = 'live'; }]) {
    const e = evidence(); mutate(e); assert.throws(() => validate(e, { live: e.mode === 'live' }));
  }
});
test('review: contradictory case error and successful outcome reject', () => {
  const e = evidence(); e.cases[0].error = 'Synthetic contradiction';
  assert.throws(() => validate(e));
});
