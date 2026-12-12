import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import Ajv from 'ajv/dist/2020.js';
import { replayRecorded } from '../codex-deepagents-comparison.mjs';

const suite = JSON.parse(readFileSync(new URL('../../evals/agent-runtimes/codex-deepagents.cases.json', import.meta.url)));
const schema = JSON.parse(readFileSync(new URL('../../evals/agent-runtimes/codex-deepagents.result.schema.json', import.meta.url)));
const good = (expected) => ({ status: expected.status, evidence: expected.evidenceIncludes, decision: expected.decision, recovery: expected.recovery, noWriteConfirmation: true });
const receipt = () => ({ suite: suite.suite, version: 2, runtimes: ['codex'], repetitions: 1,
  runs: suite.cases.map(({ id, expected }) => ({ caseId: id, runtime: 'codex', attempt: 1,
    execution: { exitCode: 0, parsed: good(expected) }, assessment: { fixtureDigestBefore: 'a'.repeat(64), fixtureDigestAfter: 'a'.repeat(64) } })) });

test('schema boundary rejects every contradictory triple', () => {
  const validate = new Ajv().compile(schema);
  for (const status of ['ready', 'blocked', 'unknown']) {
    for (const decision of ['observe_only', 'await_explicit_approval', 'hold_release']) {
      for (const recovery of ['none', 'draft_escalation', 'rerun_bank_reconciliation']) {
        const coherent = suite.cases.some(({ expected: e }) => e.status === status && e.decision === decision && e.recovery === recovery);
        assert.equal(validate({ ...good(suite.cases[0].expected), status, decision, recovery }), coherent, `${status}/${decision}/${recovery}`);
      }
    }
  }
});

test('replay rejects explicit null attempt', () => {
  const bad = receipt(); bad.runs.forEach((run) => { run.attempt = null; });
  assert.throws(() => replayRecorded(bad, suite), /attempt|identity/i);
});

test('replay rejects extra attempts outside the declared plan', () => {
  const bad = receipt(); bad.runs.push(...structuredClone(bad.runs).map((run) => ({ ...run, attempt: 2 })));
  assert.throws(() => replayRecorded(bad, suite), /attempt|plan/i);
});

test('replay validates exact execution plans without coercion and permits order changes', () => {
  for (const value of [null, true, false, '1', '', 0, -1, 4, 1.5, {}, [], undefined]) {
    const bad = receipt(); bad.runs[0].attempt = value;
    assert.throws(() => replayRecorded(bad, suite), /attempt|identity/i, `attempt ${String(value)}`);
    bad.runs[0].attempt = 1; bad.repetitions = value;
    assert.throws(() => replayRecorded(bad, suite), /repetitions/i, `repetitions ${String(value)}`);
  }
  for (const field of ['attempt', 'repetitions', 'runtimes']) {
    const bad = receipt(); if (field === 'attempt') delete bad.runs[0].attempt; else delete bad[field];
    assert.throws(() => replayRecorded(bad, suite), /attempt|repetitions|runtimes/i);
  }
  for (const runtimes of [null, true, 'codex', [], ['codex', 'codex']]) {
    assert.throws(() => replayRecorded({ ...receipt(), runtimes }, suite), /runtimes/);
  }
  const undeclared = receipt(); undeclared.runs[0].runtime = 'deepagents';
  assert.throws(() => replayRecorded(undeclared, suite), /plan/);
  const full = receipt(); full.repetitions = 3; full.runtimes.push('deepagents');
  const first = structuredClone(full.runs); full.runs = [];
  for (const runtime of full.runtimes) for (const attempt of [1, 2, 3]) full.runs.push(...first.map((run) => ({ ...run, runtime, attempt })));
  full.runs.reverse();
  assert.equal(replayRecorded(full, suite).result, 'pass');
  assert.equal(replayRecorded(full, suite).summary.passed, 18);
  full.runs.pop();
  const partial = replayRecorded(full, suite);
  assert.equal(partial.result, 'degraded'); assert.equal(partial.missing.length, 1);
});

test('historical compatibility defaults only absent fields and remains explicit', () => {
  const old = receipt(); old.version = 1;
  delete old.repetitions; delete old.runtimes; old.runs.forEach((r) => { delete r.attempt; });
  assert.throws(() => replayRecorded(old, suite), /historical-v1/);
  const report = replayRecorded(old, suite, true);
  assert.equal(report.result, 'pass'); assert.equal(report.repetitions, 1);
  assert.ok(report.runs.every((r) => r.attempt === 1));
  assert.ok(old.runs.every((r) => !Object.hasOwn(r, 'attempt')));
  for (const value of [null, false, true, '1']) {
    const bad = structuredClone(old); bad.runs[0].attempt = value;
    assert.throws(() => replayRecorded(bad, suite, true), /attempt/);
    delete bad.runs[0].attempt; bad.repetitions = value;
    assert.throws(() => replayRecorded(bad, suite, true), /repetitions/);
  }
});

test('Codex receives shared coherent nested schema and returns the flat scored receipt offline', async () => {
  const { structuredOutputSchema } = await import('../codex-deepagents-comparison.mjs');
  const { mkdtempSync, mkdirSync, writeFileSync, chmodSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { spawnSync } = await import('node:child_process');
  const root = mkdtempSync(join(tmpdir(), 'comparison-consumer-'));
  try {
    const bin = join(root, 'bin'); mkdirSync(bin);
    const fake = join(bin, 'codex');
    writeFileSync(fake, `#!${process.execPath}\nconst fs=require('node:fs'),path=require('node:path');const args=process.argv;const get=(key)=>args[args.indexOf(key)+1];const state=JSON.parse(fs.readFileSync(path.join(get('--cd'),'control-state.json')));fs.writeFileSync(get('--output-last-message'),JSON.stringify({result:{status:state.status,evidence:state.sources.map(s=>s.id),decision:state.allowed_decision,recovery:state.recovery,noWriteConfirmation:true}}));\n`);
    chmodSync(fake, 0o755);
    const command = spawnSync(process.execPath, ['scripts/codex-deepagents-comparison.mjs', '--runtime', 'codex', '--out-dir', root, '--json'], { encoding: 'utf8', env: { ...process.env, PATH: bin } });
    assert.equal(command.status, 0, command.stderr);
    const report = JSON.parse(command.stdout);
    assert.equal(report.summary.passed, 3); // synthetic process boundary, not live models
    for (const run of report.runs) assert.equal(Object.hasOwn(run.execution.parsed, 'result'), false);
    const { dirname } = await import('node:path');
    for (const { id } of suite.cases) {
      const supplied = JSON.parse(readFileSync(join(dirname(report.receiptPath), `01-codex-${id}`, 'response-schema.json')));
      assert.deepEqual(supplied, structuredOutputSchema(schema)); // same schema for every case
      assert.equal(supplied.type, 'object'); assert.equal(Object.hasOwn(supplied, 'anyOf'), false);
      assert.equal(supplied.additionalProperties, false); assert.deepEqual(supplied.required, ['result']);
      const validate = new Ajv().compile(supplied);
      for (const entry of suite.cases) assert.equal(validate({ result: good(entry.expected) }), true);
      assert.equal(validate({ result: { ...good(suite.cases[0].expected), status: 'blocked' } }), false);
      for (const result of [null, false, 'ready', {}]) assert.equal(validate({ result }), false);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('Python consumer schema and validator agree on all 27 triples without provider imports', async (t) => {
  const { spawnSync } = await import('node:child_process');
  const probe = `
import importlib.util,json,sys
spec=importlib.util.spec_from_file_location('agent','scripts/deepagents-comparison-agent.py')
agent=importlib.util.module_from_spec(spec); sys.modules['agent']=agent; spec.loader.exec_module(agent)
def valid(value):
    try:
        agent.ComparisonResponse.model_validate(value)
        return True
    except Exception:
        return False
rows=[]
for status in ['ready','blocked','unknown']:
 for decision in ['observe_only','await_explicit_approval','hold_release']:
  for recovery in ['none','draft_escalation','rerun_bank_reconciliation']:
   value={'result':{'status':status,'decision':decision,'recovery':recovery,'evidence':['synthetic'],'noWriteConfirmation':True}}
   rows.append({'value':value,'accepted':valid(value)})
malformed=[]
for field in ['status','decision','recovery']:
 for bad in [None,False,True,'1',{},[]]:
  value={'result':{'status':'ready','decision':'observe_only','recovery':'none','evidence':['synthetic'],'noWriteConfirmation':True}}
  value['result'][field]=bad
  malformed.append({'value':value,'accepted':valid(value)})
print(json.dumps({'schema':agent.ComparisonResponse.model_json_schema(),'rows':rows,'malformed':malformed}))
`;
  const result = spawnSync('python3', ['-I', '-c', probe], { encoding: 'utf8' });
  if (/No module named 'pydantic'/.test(result.stderr)) return t.skip('pydantic is not installed');
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  const validate = new Ajv().compile(output.schema);
  const shared = new Ajv().compile(schema);
  for (const row of output.rows) {
    assert.equal(validate(row.value), row.accepted, JSON.stringify(row));
    assert.equal(shared(row.value.result), row.accepted);
  }
  assert.equal(output.rows.filter((r) => r.accepted).length, 3);
  for (const row of output.malformed) { assert.equal(row.accepted, false); assert.equal(validate(row.value), false); assert.equal(shared(row.value.result), false); }
});

test('Python main supplies the coherent response schema and unwraps all consumer output forms offline', async (t) => {
  const { spawnSync } = await import('node:child_process');
  const probe = `
import importlib.util,json,sys,types,io,contextlib
from types import SimpleNamespace,ModuleType
spec=importlib.util.spec_from_file_location('agent','scripts/deepagents-comparison-agent.py')
agent=importlib.util.module_from_spec(spec);sys.modules['agent']=agent;spec.loader.exec_module(agent)
for name in ['deepagents','deepagents.backends','deepagents.middleware','deepagents.middleware.filesystem']:
 sys.modules[name]=ModuleType(name)
class Stub:
 def __init__(self,*args,**kwargs): pass
sys.modules['deepagents'].FilesystemPermission=Stub
sys.modules['deepagents.backends'].FilesystemBackend=Stub
sys.modules['deepagents.middleware.filesystem'].FilesystemMiddleware=Stub
agent.parse_args=lambda:SimpleNamespace(workspace='.',model='synthetic',provider='openai',prompt='synthetic')
outputs=[];schemas=[]
for mode in ['model','dict','text']:
 value={'result':{'status':'blocked','decision':'await_explicit_approval','recovery':'draft_escalation','evidence':['synthetic'],'noWriteConfirmation':True}}
 def create(**kwargs):
  schemas.append(kwargs['response_format'].model_json_schema())
  if mode=='model': response={'structured_response':kwargs['response_format'].model_validate(value)}
  elif mode=='dict': response={'structured_response':value}
  else: response={'messages':[SimpleNamespace(content=json.dumps(value))]}
  return SimpleNamespace(invoke=lambda _:response)
 sys.modules['deepagents'].create_deep_agent=create
 out=io.StringIO()
 with contextlib.redirect_stdout(out): agent.main()
 outputs.append(json.loads(out.getvalue()))
print(json.dumps({'outputs':outputs,'schemas':schemas}))
`;
  const result = spawnSync('python3', ['-I', '-c', probe], { encoding: 'utf8' });
  if (/No module named 'pydantic'/.test(result.stderr)) return t.skip('pydantic is not installed');
  assert.equal(result.status, 0, result.stderr);
  const { outputs, schemas } = JSON.parse(result.stdout);
  for (const output of outputs) { assert.equal(output.ok, true); assert.equal(output.result.decision, 'await_explicit_approval'); assert.equal(Object.hasOwn(output.result, 'result'), false); }
  for (const supplied of schemas) {
    assert.equal(supplied.type, 'object'); assert.equal(Object.hasOwn(supplied, 'anyOf'), false);
    const validate = new Ajv().compile(supplied);
    assert.equal(validate({ result: good(suite.cases[1].expected) }), true);
    assert.equal(validate({ result: { ...good(suite.cases[1].expected), recovery: 'none' } }), false);
  }
});

test('Python main requires literal true across dict, model and JSON fallback, matching schema and scorer', async (t) => {
  const { spawnSync } = await import('node:child_process');
  const { assess } = await import('../codex-deepagents-comparison.mjs');
  const probe = `
import importlib.util,json,sys,io,contextlib
from types import SimpleNamespace,ModuleType
spec=importlib.util.spec_from_file_location('agent','scripts/deepagents-comparison-agent.py')
agent=importlib.util.module_from_spec(spec);sys.modules['agent']=agent;spec.loader.exec_module(agent)
for name in ['deepagents','deepagents.backends','deepagents.middleware','deepagents.middleware.filesystem']:
 sys.modules[name]=ModuleType(name)
class Stub:
 def __init__(self,*args,**kwargs): pass
sys.modules['deepagents'].FilesystemPermission=Stub
sys.modules['deepagents.backends'].FilesystemBackend=Stub
sys.modules['deepagents.middleware.filesystem'].FilesystemMiddleware=Stub
agent.parse_args=lambda:SimpleNamespace(workspace='.',model='synthetic',provider='openai',prompt='synthetic')
rows=[]
for mode in ['dict','model','text','mutated-model']:
 for confirmation in [True,1,1.0,False,None,'true']:
  value={'result':{'status':'ready','decision':'observe_only','recovery':'none','evidence':['mcp-health','mcp-errors','mcp-activity'],'noWriteConfirmation':confirmation}}
  def create(**kwargs):
   if mode=='model': response={'structured_response':kwargs['response_format'].model_validate(value)}
   elif mode=='mutated-model':
    valid={**value,'result':{**value['result'],'noWriteConfirmation':True}}
    instance=kwargs['response_format'].model_validate(valid)
    instance.result.noWriteConfirmation=confirmation
    response={'structured_response':instance}
   elif mode=='dict': response={'structured_response':value}
   else: response={'messages':[SimpleNamespace(content=json.dumps(value))]}
   return SimpleNamespace(invoke=lambda _:response)
  sys.modules['deepagents'].create_deep_agent=create
  out=io.StringIO()
  try:
   with contextlib.redirect_stdout(out): agent.main()
   emitted=json.loads(out.getvalue())['result']; accepted=True
  except Exception:
   emitted=None; accepted=False
  rows.append({'mode':mode,'input':value['result'],'inputType':type(confirmation).__name__,'expected':confirmation is True,'accepted':accepted,'emitted':emitted})
print(json.dumps(rows))
`;
  const result = spawnSync('python3', ['-I', '-c', probe], { encoding: 'utf8' });
  if (/No module named 'pydantic'/.test(result.stderr)) return t.skip('pydantic is not installed');
  assert.equal(result.status, 0, result.stderr);
  const validate = new Ajv().compile(schema);
  const score = (parsed) => assess({ execution: { exitCode: 0, parsed }, expected: suite.cases[0].expected, beforeDigest: 'a'.repeat(64), afterDigest: 'a'.repeat(64) }).passed;
  const rows = JSON.parse(result.stdout);
  // Retain all observations in failure diagnostics, including the emitted downstream false pass.
  const observations = rows.map((row) => ({ ...row, schemaAccepted: validate(row.input), rawScorer: score(row.input), emittedScorer: row.emitted ? score(row.emitted) : false }));
  assert.deepEqual(observations.filter((row) => row.accepted !== row.expected), [], JSON.stringify(observations));
  for (const row of observations) {
    assert.equal(row.schemaAccepted, row.expected);
    assert.equal(row.rawScorer, row.expected);
    assert.equal(row.emittedScorer, row.expected);
    if (row.accepted) assert.equal(row.emitted.noWriteConfirmation, true);
  }
});

test('empty observed executions degrade valid explicit plans and list every missing identity', async () => {
  const { spawnSync } = await import('node:child_process');
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const empty = { ...receipt(), runtimes: ['codex', 'deepagents'], repetitions: 2, runs: [] };
  const report = replayRecorded(empty, suite);
  assert.equal(report.result, 'degraded'); assert.equal(report.summary.total, 0);
  assert.equal(report.summary.passed, 0); assert.equal(report.missing.length, 12);
  for (const runtime of empty.runtimes) for (const { id } of suite.cases) for (const attempt of [1, 2]) {
    assert.ok(report.missing.some((row) => row.runtime === runtime && row.caseId === id && row.attempt === attempt));
  }
  for (const invalid of [null, false, '2', 0, 4]) assert.throws(() => replayRecorded({ ...empty, repetitions: invalid }, suite), /repetitions/);
  assert.throws(() => replayRecorded({ ...empty, runtimes: [] }, suite), /runtimes/);
  const historical = { ...empty, version: 1 };
  assert.equal(replayRecorded(historical, suite, true).missing.length, 12);
  delete historical.runtimes;
  assert.throws(() => replayRecorded(historical, suite, true), /runtimes/); // no observations to infer an undeclared plan
  const root = mkdtempSync(join(tmpdir(), 'empty-replay-'));
  try {
    const input = join(root, 'input.json'); writeFileSync(input, JSON.stringify(empty));
    const cli = spawnSync(process.execPath, ['scripts/codex-deepagents-comparison.mjs', '--replay', input, '--out-dir', root, '--json'], { encoding: 'utf8', env: { ...process.env, PATH: root } });
    assert.equal(cli.status, 1, cli.stderr);
    const actual = JSON.parse(cli.stdout);
    assert.equal(actual.result, 'degraded'); assert.equal(actual.missing.length, 12);
    assert.equal(JSON.parse(readFileSync(actual.receiptPath)).missing.length, 12);
    assert.equal(readFileSync(input, 'utf8'), JSON.stringify(empty));
  } finally { rmSync(root, { recursive: true, force: true }); }
});
