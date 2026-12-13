import * as requireFs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { validateEvidence } from '../langfuse-mcp-evidence.mjs';

for (const mode of ['fail', 'pass']) test(`CI entrypoint retains ${mode} control and propagates exit`, () => {
  const out = mkdtempSync(join(tmpdir(), 'mcp-control-'));
  try {
    const result = spawnSync('bash', ['scripts/langfuse-mcp-ci.sh', mode, out], { encoding: 'utf8', env: { ...process.env, LANGFUSE_PUBLIC_KEY: 'synthetic-must-not-emit', LANGFUSE_SECRET_KEY: 'synthetic-must-not-emit' } });
    assert.equal(result.status, mode === 'fail' ? 1 : 0, result.stdout + result.stderr);
    const status = JSON.parse(readFileSync(join(out, 'status.json')));
    assert.equal(status.runnerExit, mode === 'fail' ? 1 : 0);
    assert.equal(status.teeExit, 0);
    assert.equal(status.validationExit, mode === 'fail' ? 1 : 0);
    const evidence = JSON.parse(readFileSync(join(out, 'evidence.json')));
    assert.equal(evidence.suites[0].failed, mode === 'fail' ? 1 : 0);
    assert.equal(evidence.suites[0].emittedToLangfuse, false);
    assert.match(readFileSync(join(out, 'runner.log'), 'utf8'), /offline-(fail|pass)-control/);
    if (mode === 'pass') validateEvidence(evidence, { target: `scripts/test/fixtures/langfuse-mcp/${mode}.eval.ts` });
    else assert.throws(() => validateEvidence(evidence, { target: `scripts/test/fixtures/langfuse-mcp/${mode}.eval.ts` }), /actual evaluator failure/);
  } finally { rmSync(out, { recursive: true, force: true }); }
});

test('offline rejects unapproved live-only target before importing or resolving secrets', () => {
  const result = spawnSync('pnpm', ['exec', 'tsx', 'scripts/langfuse-eval-runner.ts', 'evals/langfuse/mcp/webflow-template-review-hubs-airtable.eval.ts', '--offline'], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /live_disabled/);
  assert.doesNotMatch(result.stdout, /langfuseEvalSummary/);
});

test('offline blocks both fetch and raw sockets before any connection', () => {
  const result = spawnSync('pnpm', ['exec', 'tsx', 'scripts/langfuse-eval-runner.ts', 'scripts/test/fixtures/langfuse-mcp/network.eval.ts', '--offline'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /"both-network-paths-blocked","score":true/);
});

test('MCP local targets default to offline without opting in to live', () => {
  const result = spawnSync('pnpm', ['exec', 'tsx', 'scripts/langfuse-eval-runner.ts', 'evals/langfuse/mcp/webflow-template-review-hubs-airtable.eval.ts'], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /live_disabled/);
  assert.doesNotMatch(result.stdout, /langfuseEvalSummary/);
});

test('OS and native permission isolation covers secret files, secret lookup, subprocesses and workers', () => {
  const path = 'scripts/test/fixtures/langfuse-mcp/.env.cre2755-synthetic';
  // Synthetic fixture only. The evaluator must get a permission error, not ENOENT.
  const fs = requireFs;
  fs.writeFileSync(path, 'SYNTHETIC_SECRET_CANARY=private-fixture');
  try {
    const result=spawnSync(process.execPath,['--import','tsx','scripts/langfuse-eval-runner.ts','scripts/test/fixtures/langfuse-mcp/isolation.eval.ts','--offline'],{encoding:'utf8',env:{PATH:process.env.PATH,SYNTHETIC_SECRET_CANARY:'private-fixture'}});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(result.stdout,/"all-capabilities-denied","score":true/);
    assert.doesNotMatch(result.stdout+result.stderr,/private-fixture/);
  } finally { fs.unlinkSync(path); }
});

test('import failures retain a sanitized failure receipt',()=>{
 const out=mkdtempSync(join(tmpdir(),'mcp-import-failure-'));
 try {
  const path=join(out,'evidence.json');
  const result=spawnSync(process.execPath,['--import','tsx','scripts/langfuse-eval-runner.ts','scripts/test/fixtures/langfuse-mcp/import-fail.eval.ts','--offline','--evidence',path],{encoding:'utf8',env:{PATH:process.env.PATH}});
  assert.equal(result.status,1);assert.doesNotMatch(result.stdout+result.stderr,/SYNTHETIC_PRIVATE_IMPORT_CANARY/);
  assert.equal(JSON.parse(readFileSync(path)).reason,'runner_setup_or_import_failed');
 } finally {rmSync(out,{recursive:true,force:true});}
});
test('tee failures cannot hide behind successful evaluation and validation',()=>{
 const out=mkdtempSync(join(tmpdir(),'mcp-tee-failure-'));
 try{
  const bin=join(out,'bin');requireFs.mkdirSync(bin);
  const tee=join(bin,'tee');requireFs.writeFileSync(tee,'#!/bin/bash\n/usr/bin/tee "$@"\nexit 23\n',{mode:0o700});
  const evidence=join(out,'run');
  const result=spawnSync('bash',['scripts/langfuse-mcp-ci.sh','pass',evidence],{encoding:'utf8',env:{PATH:bin+':'+process.env.PATH}});
  assert.equal(result.status,23,result.stdout+result.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(evidence,'status.json'))),{runnerExit:0,teeExit:23,validationExit:0});
  assert.ok(readFileSync(join(evidence,'runner.log')).length>0);
 }finally{rmSync(out,{recursive:true,force:true});}
});

test('missing live binding fails before imports and retains sanitized evidence',()=>{
 const out=mkdtempSync(join(tmpdir(),'mcp-live-missing-'));
 try {
  const path=join(out,'evidence.json');
  const result=spawnSync(process.execPath,['--import','tsx','scripts/langfuse-eval-runner.ts','evals/langfuse/mcp','--live','--evidence',path],{encoding:'utf8',env:{PATH:process.env.PATH}});
  assert.equal(result.status,1);assert.doesNotMatch(result.stdout,/langfuseEvalFiles/);
  assert.equal(JSON.parse(readFileSync(path)).failed,true);
 }finally{rmSync(out,{recursive:true,force:true});}
});
test('direct runner refuses to replace retained evidence',()=>{
 const out=mkdtempSync(join(tmpdir(),'mcp-existing-evidence-'));
 try {
  const path=join(out,'evidence.json');requireFs.writeFileSync(path,'synthetic-existing-receipt');
  const result=spawnSync(process.execPath,['--import','tsx','scripts/langfuse-eval-runner.ts','scripts/test/fixtures/langfuse-mcp/pass.eval.ts','--offline','--evidence',path],{encoding:'utf8',env:{PATH:process.env.PATH}});
  assert.equal(result.status,1);assert.equal(readFileSync(path,'utf8'),'synthetic-existing-receipt');
 }finally{rmSync(out,{recursive:true,force:true});}
});
