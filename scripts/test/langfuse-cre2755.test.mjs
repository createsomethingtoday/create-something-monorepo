import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
const sentinel = 'SYNTHETIC_PRIVATE_CANARY_2755';
function run(body) {
  return spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e',
    `import { Eval, waitForLangfuseEvals } from './evals/langfuse/harness.ts'; ${body}; await waitForLangfuseEvals();`],
  { cwd: process.cwd(), encoding: 'utf8', env: { PATH: process.env.PATH, LANGFUSE_EVAL_MODE: 'offline' } });
}
for (const [label, score] of [['null', 'null'], ['fraction', '0.5'], ['missing', 'undefined']]) {
  test(`harness fails ${label} scores with explicit required threshold`, () => {
    const r = run(`Eval('synthetic', {experimentName:'synthetic', requiredScores:{check:1}, data:[{input:{}}], task:()=>true, scores:[()=>(${score} === undefined ? {name:'other',score:1} : {name:'check',score:${score}})]})`);
    assert.notEqual(r.status, 0, r.stdout + r.stderr);
  });
}
test('harness errors never expose arbitrary exception messages', () => {
  const r = run(`Eval('synthetic', {experimentName:'synthetic', requiredScores:{check:1}, data:()=>{throw Error('${sentinel}')}, task:()=>true, scores:[]})`);
  assert.notEqual(r.status, 0);
  assert.ok(!(r.stdout + r.stderr).includes(sentinel));
});
test('harness positive complete bound scores succeed offline without telemetry', () => {
  const r = run(`Eval('synthetic', {experimentName:'synthetic', requiredScores:{check:1}, data:[{input:{secret:'${sentinel}'}}], task:()=>({secret:'${sentinel}'}), scores:[()=>({name:'check',score:1,metadata:{secret:'${sentinel}'}})]})`);
  assert.equal(r.status, 0, r.stdout+r.stderr);
  assert.ok(!(r.stdout + r.stderr).includes(sentinel));
  assert.match(r.stdout, /"emittedToLangfuse":false/);
});
for (const entry of ['langfuse-openai-smoke.ts','langfuse-mcp-telemetry-smoke.ts','langfuse-playbook-mcp-smoke.ts']) {
 test('legacy smoke is visibly blocked before provider or secret resolution: '+entry,()=>{
  const result=spawnSync(process.execPath,['--import','tsx','scripts/'+entry],{encoding:'utf8',env:{PATH:process.env.PATH}});
  assert.equal(result.status,1);assert.match(result.stderr,/legacy_smoke_requires_verified_cutover/);
 });
}
for (const [label,scores] of [
 ['duplicate',"[{name:'check',score:1},{name:'check',score:1}]"],
 ['object',`[{name:'check',score:{secret:'${sentinel}'}}]`],
 ['NaN',"[{name:'check',score:NaN}]"],
 ['Infinity',"[{name:'check',score:Infinity}]"],
])test('malformed bound score set fails without raw data: '+label,()=>{
 const result=run(`Eval('synthetic',{experimentName:'synthetic',requiredScores:{check:1},data:[{input:{}}],task:()=>true,scores:${scores}.map(score=>()=>score)})`);
 assert.equal(result.status,1);assert.doesNotMatch(result.stdout+result.stderr,new RegExp(sentinel));
});
for(const [score,expected] of [[0.8,0],[0.79,1]])test('custom threshold boundary '+score,()=>{
 const result=run(`Eval('synthetic',{experimentName:'synthetic',requiredScores:{check:0.8},data:[{input:{}}],task:()=>true,scores:[()=>({name:'check',score:${score}})]})`);assert.equal(result.status,expected);
});
