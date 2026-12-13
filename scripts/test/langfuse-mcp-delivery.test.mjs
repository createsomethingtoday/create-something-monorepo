import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
function probe(mode = 'pass', score = '1') {
  const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `
    import { Eval, waitForLangfuseEvals } from './evals/langfuse/harness.ts';
    const mode = ${JSON.stringify(mode)};
    const payloads = []; let span; let polls = 0; const scores = [];
    globalThis.setTimeout = callback => callback();
    globalThis.fetch = async (url, options) => {
      url = new URL(url);
      const body = options.body && JSON.parse(options.body);
      if (body) payloads.push(body);
      if (url.pathname.endsWith('/projects')) return Response.json({data:[{id: mode === 'project' ? 'wrong' : 'fixture-id',name:'fixture'}]});
      if (url.pathname.endsWith('/otel/v1/traces')) { span = body.resourceSpans[0].scopeSpans[0].spans[0]; return Response.json(mode === 'rejected' ? {partialSuccess:{rejectedSpans:1}} : {}); }
      if (url.pathname.endsWith('/scores') && body) { scores.push({...body,subject:{kind:'trace',id:body.traceId}}); return Response.json({}); }
      if (url.pathname.includes('/traces/')) {
        polls++;
        if (mode === 'retry' && polls < 3) return new Response('', {status:404});
        return Response.json({id:mode === 'trace-id'?'wrong':span.traceId,projectId:mode === 'trace-project'?'wrong':'fixture-id',
          name:mode==='trace-name'?'wrong':span.name,sessionId:mode==='session'?'wrong':span.attributes.find(a=>a.key==='session.id').value.stringValue});
      }
      if (url.pathname.endsWith('/observations')) return Response.json({data:[{id:mode==='observation-id'?'wrong':span.spanId,traceId:span.traceId,name:mode==='observation-name'?'wrong':span.name,projectId:mode==='observation-project'?'wrong':'fixture-id'}]});
      const rows = structuredClone(scores);
      for (const row of rows) {
        if (mode==='score-project') row.projectId='wrong';
        if (mode==='score-id') row.id='wrong'; if (mode==='score-name') row.name='wrong';
        if (mode==='score-value') row.value=0; if (mode==='score-subject') row.subject.id='wrong';
        if (mode==='score-kind') row.subject.kind='observation'; if (mode==='score-type') row.dataType='BOOLEAN';
      }
      if(mode==='duplicate-score') rows.push({...rows[0]});
      return Response.json({data:mode==='missing'?[]:rows});
    };
    Eval('fixture',{experimentName:'test',requiredScores:{quality:1},data:[{input:{routeToken:'private-marker'}}],
      task:x=>x,scores:[()=>({name:'quality',score:${score},metadata:{token:'private-marker'}})]});
    const [summary] = await waitForLangfuseEvals();
    console.log(JSON.stringify({summary,payloads,polls}));
  `], { encoding: 'utf8', env: { PATH:process.env.PATH, LANGFUSE_EVAL_MODE:'live',LANGFUSE_DELIVERY_MODE:'verified',
    LANGFUSE_PROJECT_ID:'fixture-id',LANGFUSE_PROJECT_NAME:'fixture',LANGFUSE_PUBLIC_KEY:'fake',LANGFUSE_SECRET_KEY:'fake',LANGFUSE_BASE_URL:'https://telemetry.invalid' } });
  assert.ok(result.stdout.trim(), result.stderr);
  assert.doesNotMatch(result.stdout + result.stderr, /private-marker/);
  return {status:result.status,...JSON.parse(result.stdout.trim().split('\n').at(-1))};
}
test('synthetic readback binds project, trace, observation and complete scores without payloads', () => {
  const run=probe(); assert.equal(run.status,0); assert.equal(run.summary.emittedToLangfuse,true); assert.equal(run.polls,1);
});
test('eventual consistency retries are bounded and can succeed', () => { const run=probe('retry');assert.equal(run.status,0);assert.equal(run.polls,3); });
for (const mode of ['project','trace-project','trace-id','trace-name','session','observation-id','observation-name','observation-project','score-id','score-name','score-value','score-subject','score-kind','score-type','score-project','duplicate-score','missing','rejected']) {
  test('readback fails closed: '+mode, () => {
    const run=probe(mode); assert.equal(run.status,1); assert.equal(run.summary.emittedToLangfuse,false); assert.ok(run.polls<=4);
    if(mode==='project') assert.equal(run.payloads.length,0);
  });
}
for (const score of ['null','0.01']) test('incomplete score fails: '+score,()=>{assert.equal(probe('pass',score).summary.failed,1);});
