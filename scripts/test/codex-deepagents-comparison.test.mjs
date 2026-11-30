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

test('Deep Agents lane accepts only a JSON-only final answer with exactly the schema fields', () => {
  const probe = `
import importlib.util, json, sys
from types import SimpleNamespace
spec = importlib.util.spec_from_file_location("agent", "scripts/deepagents-comparison-agent.py")
agent = importlib.util.module_from_spec(spec)
sys.modules["agent"] = agent
spec.loader.exec_module(agent)
good = {"status": "ready", "evidence": ["a"], "decision": "d", "recovery": "r", "noWriteConfirmation": True}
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
}))
`;
  const result = spawnSync('python3', ['-I', '-c', probe], { cwd: ROOT, encoding: 'utf8' });
  if (/No module named 'pydantic'/.test(result.stderr)) return; // optional Python dependency
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    plain: true,
    prose: true,
    fenced: true,
    earlier: true,
    extraField: true,
    valid: true
  });
});
