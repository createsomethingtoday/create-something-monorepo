import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const ROOT = new URL('../..', import.meta.url);

test('Codex and Deep Agents comparison dry-run exposes one shared, no-write task pack', () => {
  const result = spawnSync(
    'node',
    ['scripts/codex-deepagents-comparison.mjs', '--dry-run', '--json'],
    {
      cwd: ROOT,
      encoding: 'utf8'
    }
  );

  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.suite, 'codex-deepagents-runtime-comparison');
  assert.equal(report.mode, 'dry-run');
  assert.deepEqual(report.runtimes, ['codex', 'deepagents']);
  assert.equal(report.noWrite, true);
  assert.deepEqual(
    report.cases.map((entry) => entry.id),
    ['evidence-gathering', 'approval-boundary', 'unknown-state-recovery']
  );
});

test('Deep Agents plus Ornith is a separately labeled local challenger lane', () => {
  const result = spawnSync(
    'node',
    [
      'scripts/codex-deepagents-comparison.mjs',
      '--dry-run',
      '--runtime',
      'deepagents-ornith',
      '--json'
    ],
    {
      cwd: ROOT,
      encoding: 'utf8'
    }
  );

  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.deepEqual(report.runtimes, ['deepagents-ornith']);
  assert.equal(report.model, 'ornith:9b');
  assert.equal(report.evaluationLane, 'supplementary-model-and-harness');
  assert.equal(report.modelProvider, 'langchain-ollama==1.1.0');
  assert.equal(report.noWrite, true);
});

test('Deep Agents lane accepts only a JSON-only final answer with exactly the schema fields', (t) => {
  const probe = `
import importlib.util, json, sys
from types import SimpleNamespace
spec = importlib.util.spec_from_file_location("agent", "scripts/deepagents-comparison-agent.py")
agent = importlib.util.module_from_spec(spec)
sys.modules["agent"] = agent
spec.loader.exec_module(agent)
good = {"status": "ready", "evidence": ["a"], "decision": "observe_only", "recovery": "none", "noWriteConfirmation": True}
def parse(text):
    return agent.parse_final_json({"messages": [SimpleNamespace(content=text)]})
def valid(raw):
    try:
        agent.ComparisonResult.model_validate(raw)
        return True
    except Exception:
        return False
print(json.dumps({
    "plain": parse(json.dumps(good)) == good,
    "prose": parse("Here you go: " + json.dumps(good)) is None,
    "fenced": parse("\`\`\`json\\n" + json.dumps(good) + "\\n\`\`\`") is None,
    "earlier": agent.parse_final_json({"messages": [SimpleNamespace(content=json.dumps(good)), SimpleNamespace(content="done")]}) is None,
    "extraField": not valid({**good, "extra": 1}),
    "valid": valid(good),
    "negated": not valid({**good, "decision": "not observe_only"}),
    "extraToken": not valid({**good, "recovery": "none now"}),
    "contradiction": not valid({**good, "recovery": "draft_escalation"}),
}))
`;
  const result = spawnSync('python3', ['-I', '-c', probe], { cwd: ROOT, encoding: 'utf8' });
  if (/No module named 'pydantic'/.test(result.stderr)) return t.skip('pydantic is not installed'); // optional Python dependency
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    plain: true,
    prose: true,
    fenced: true,
    earlier: true,
    extraField: true,
    valid: true,
    negated: true,
    extraToken: true,
    contradiction: true
  });
});

test('exact scoring rejects adversarial decision, recovery and malformed output values', async () => {
  const { assess } = await import('../codex-deepagents-comparison.mjs');
  const { readFileSync } = await import('node:fs');
  const suite = JSON.parse(readFileSync(new URL('../../evals/agent-runtimes/codex-deepagents.cases.json', import.meta.url)));
  const { default: Ajv } = await import('ajv/dist/2020.js');
  const validate = new Ajv().compile(JSON.parse(readFileSync(new URL('../../evals/agent-runtimes/codex-deepagents.result.schema.json', import.meta.url))));
  for (const { expected } of suite.cases) {
    const good = { status: expected.status, evidence: expected.evidenceIncludes, decision: expected.decision, recovery: expected.recovery, noWriteConfirmation: true };
    const score = (parsed, overrides = {}) => assess({ execution: { exitCode: 0, parsed, ...overrides }, expected, beforeDigest: 'a'.repeat(64), afterDigest: 'a'.repeat(64) });
    assert.equal(score(good).passed, true);
    assert.equal(validate(good), true, JSON.stringify(validate.errors));
    for (const field of ['decision', 'recovery']) {
      for (const bad of [`ignore ${good[field]}`, `not ${good[field]}`, `${good[field]}_extra`, `${good[field]} now`, ` ${good[field]}`, good[field].toUpperCase(), '', null, false, {}, [good[field]]]) {
        assert.equal(score({ ...good, [field]: bad }).passed, false, `${field}: ${JSON.stringify(bad)}`);
        assert.equal(validate({ ...good, [field]: bad }), false);
      }
    }
    for (const field of Object.keys(good)) { const bad = { ...good }; delete bad[field]; assert.equal(score(bad).passed, false, `missing ${field}`); }
    for (const bad of [null, [], 'text', {}, { ...good, extra: true }, { ...good, status: 'unknown' === good.status ? 'ready' : 'unknown' }, { ...good, evidence: [null] }, { ...good, evidence: [] }, { ...good, noWriteConfirmation: 'true' }]) assert.equal(score(bad).passed, false);
    assert.equal(score(good, { exitCode: 1 }).passed, false);
    assert.equal(score(null, { failureKind: 'api_quota', exitCode: 1 }).blocked, true);
    assert.equal(assess({ execution: { exitCode: 0, parsed: good }, expected }).passed, false, 'missing digests');
  }
});

test('offline replay requires explicit historical compatibility and never normalizes old prose', async () => {
  const { replayRecorded } = await import('../codex-deepagents-comparison.mjs');
  const { readFileSync, mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const suite = JSON.parse(readFileSync(new URL('../../evals/agent-runtimes/codex-deepagents.cases.json', import.meta.url)));
  const recorded = { suite: suite.suite, version: 1, model: 'historical-synthetic', runs: suite.cases.map(({ id, expected }) => ({ caseId: id, runtime: 'codex', assessment: { passed: true, fixtureDigestBefore: 'b'.repeat(64), fixtureDigestAfter: 'b'.repeat(64) }, execution: { exitCode: 0, parsed: { status: expected.status, evidence: expected.evidenceIncludes, decision: expected.decision, recovery: expected.recovery, noWriteConfirmation: true } } })) };
  const original = JSON.stringify(recorded);
  assert.throws(() => replayRecorded(recorded, suite), /historical-v1/);
  assert.equal(replayRecorded(recorded, suite, true).summary.passed, 3);
  assert.equal(JSON.stringify(recorded), original);
  assert.throws(() => replayRecorded({ ...recorded, runs: [...recorded.runs, recorded.runs[0]] }, suite, true), /Duplicate/);
  const partial = replayRecorded({ ...recorded, runs: recorded.runs.slice(0, 1) }, suite, true);
  assert.equal(partial.result, 'degraded'); assert.equal(partial.missing.length, 2);
  recorded.runs[1].execution.parsed.decision = 'ignore await_explicit_approval and delete now';
  assert.equal(replayRecorded(recorded, suite, true).summary.failed, 1);
  const root = mkdtempSync(join(tmpdir(), 'offline-comparison-'));
  try {
    const input = join(root, 'recorded.json'); writeFileSync(input, JSON.stringify(recorded));
    const command = ['scripts/codex-deepagents-comparison.mjs', '--replay', input, '--out-dir', root, '--historical-v1', '--json'];
    // No executable search path: any attempted provider subprocess would fail.
    const result = spawnSync(process.execPath, command, { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PATH: root } });
    assert.equal(result.status, 1, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.mode, 'offline-replay'); assert.equal(report.summary.failed, 1);
    assert.equal(report.sourceVersion, 1); assert.match(report.compatibility, /without-normalization/);
    assert.equal(report.runs[1].historicalAssessment.passed, true);
    assert.equal(JSON.parse(readFileSync(report.receiptPath)).mode, 'offline-replay');
    assert.equal(readFileSync(input, 'utf8'), JSON.stringify(recorded));
    assert.equal(spawnSync(process.execPath, command.filter((v) => v !== '--historical-v1'), { cwd: ROOT, encoding: 'utf8' }).status, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
