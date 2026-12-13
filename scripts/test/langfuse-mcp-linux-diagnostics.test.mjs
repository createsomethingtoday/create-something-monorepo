import { ipv4Header, devices, nullRoute } from './fixtures/langfuse-linux-proc.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { runLinuxEntry } from '../langfuse-linux-entry.mjs';

const status = 'Pid:\t1\nUid:\t1001\t1001\t1001\t1001\nGid:\t1001\t1001\t1001\t1001\nGroups:\t\nNoNewPrivs:\t1\n' + ['CapInh','CapPrm','CapEff','CapBnd','CapAmb'].map(k=>k+':\t0000000000000000').join('\n');
async function procFixture({ pid = 1, statusPid = pid, expectedExit = 0 } = {}) {
  const out=mkdtempSync(join(tmpdir(),'linux-self-alias-'));
  try{
    const file=join(out,'probe.mjs');
    await build({stdin:{contents:`import {assertLinuxIsolation} from './scripts/langfuse-linux-isolation.mjs';process.getuid=()=>1001;process.geteuid=()=>1001;process.getgid=()=>1001;process.getegid=()=>1001;try {assertLinuxIsolation({hostNamespace:'net:[101]',expectedUid:1001,requireHostSeparation:true});console.log('fixture_passed');}catch(error){console.log(JSON.stringify({stage:error.stage,kind:error.kind}));process.exitCode=1;}`,resolveDir:process.cwd(),sourcefile:'synthetic-self-alias.mjs'},outfile:file,bundle:true,format:'esm',platform:'node',define:{'process.platform':'"linux"','process.pid':String(pid)},logLevel:'silent',plugins:[{name:'synthetic-proc',setup(api){api.onResolve({filter:/^node:fs$/},()=>({path:'proc-fixture',namespace:'synthetic'}));api.onLoad({filter:/.*/,namespace:'synthetic'},()=>({contents:`export function readFileSync(path){if(path==='/proc/self/status'||path==='/proc/1/status')return ${JSON.stringify(status.replace('Pid:\t1', 'Pid:\t'+statusPid))};if(path.endsWith('/dev'))return ${JSON.stringify(devices)};if(path.endsWith('/route'))return ${JSON.stringify(ipv4Header.padEnd(127)+'\n')};if(path.endsWith('/ipv6_route'))return ${JSON.stringify(nullRoute)};throw Error('unexpected fixture path');}export function readlinkSync(path){if(path==='/proc/1/ns/net'){const e=Error('synthetic-denied-detail');e.code='EACCES';throw e;}if(path==='/proc/self/ns/net')return 'net:[202]';throw Error('unexpected fixture link');}`,loader:'js'}));}}]});
    const r=spawnSync(process.execPath,[file],{encoding:'utf8',env:{PATH:process.env.PATH}});
    assert.equal(r.status,expectedExit);if(expectedExit===0)assert.match(r.stdout,/fixture_passed/);else {assert.doesNotMatch(r.stdout,/fixture_passed/);const row=JSON.parse(r.stdout);assert.equal(row.stage,pid===1?'proc_view':'pid1_namespace_read');if(pid!==1)assert.equal(row.kind,'permission');assert.doesNotMatch(r.stderr,/synthetic-denied-detail/);}
  }finally{rmSync(out,{recursive:true,force:true});}
}
test('synthetic PID1 self proof does not require a redundant restricted proc alias',()=>procFixture());
test('descendants cannot bypass restricted PID1 namespace access',()=>procFixture({pid:2,expectedExit:1}));
test('PID1 self proof rejects a foreign proc view',()=>procFixture({pid:1,statusPid:2,expectedExit:1}));
test('receipt-directory errors return fixed diagnostics instead of throwing raw paths',async()=>{
  const out=mkdtempSync(join(tmpdir(),'linux-directory-'));
  try{
    const file=join(out,'synthetic-sensitive-path');writeFileSync(file,'fixture');
    const result=await runLinuxEntry(file,'not-executed',[],{prove:async()=>{throw Error('must not execute');}});
    assert.equal(result,LINUX_STAGE_CODES.receipt_directory);
  }finally{rmSync(out,{recursive:true,force:true});}
});

import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { LINUX_STAGE_CODES, LinuxIsolationFailure, linuxDiagnostic, decodeLinuxDiagnostic } from '../langfuse-linux-isolation.mjs';
import { checkSyntheticArtifacts } from '../langfuse-mcp-synthetic-safety.mjs';
const syntheticProof = () => ({uid:1001,gid:1001,namespace:'net:[202]',unprivileged:true,groupsCleared:true,capabilitiesDropped:true,noNewPrivileges:true,loopbackOnly:true,routesEmpty:true,hostSeparationChecked:true,privateProcessTree:true,kernelRouteDenied:true});
async function entryFixture(run) {
  const out=mkdtempSync(join(tmpdir(),'linux-stage-control-'));const before={uid:process.env.LANGFUSE_OFFLINE_HOST_UID,ns:process.env.LANGFUSE_OFFLINE_HOST_NETNS};
  process.env.LANGFUSE_OFFLINE_HOST_UID='1001';process.env.LANGFUSE_OFFLINE_HOST_NETNS='net:[101]';
  try { await run(out); } finally { for(const [key,value]of[['LANGFUSE_OFFLINE_HOST_UID',before.uid],['LANGFUSE_OFFLINE_HOST_NETNS',before.ns]]){if(value===undefined)delete process.env[key];else process.env[key]=value;}rmSync(out,{recursive:true,force:true}); }
}
test('diagnostics allow only fixed stage, kind and phase fields and are bounded',()=>{
  const foreign=Object.assign(Error('SYNTHETIC_PRIVATE_DIAGNOSTIC'),{stage:'SYNTHETIC_PRIVATE_DIAGNOSTIC',kind:'SYNTHETIC_PRIVATE_DIAGNOSTIC'});
  const row=linuxDiagnostic(foreign,'SYNTHETIC_PRIVATE_DIAGNOSTIC');
  assert.equal(row.stage,'unclassified_guard');assert.equal(row.phase,'entry');assert.equal(row.kind,'unavailable');
  assert.equal(JSON.stringify(row).includes('SYNTHETIC_PRIVATE_'),false);assert.ok(JSON.stringify(row).length<256);
  for(const stage of Object.keys(LINUX_STAGE_CODES))assert.ok(JSON.stringify(linuxDiagnostic(new LinuxIsolationFailure(stage))).length<256);
});
test('descendant permission diagnostics propagate without forwarding its raw stderr',async()=>entryFixture(async out=>{
  const row=linuxDiagnostic(new LinuxIsolationFailure('pid1_namespace_read','permission'),'probe');let targets=0;
  const code=await runLinuxEntry(out,'synthetic-target',[],{prove:async()=>syntheticProof(),spawn:(command,args)=>{
    if(args.includes('--probe'))return {status:row.stageCode,stderr:JSON.stringify(row)};targets++;return {status:0};
  }});
  assert.equal(code,LINUX_STAGE_CODES.pid1_namespace_read);assert.equal(targets,0);
  const saved=JSON.parse(readFileSync(join(out,'linux-isolation.json')));assert.equal(saved.phase,'descendant');assert.equal(saved.kind,'permission');assert.equal(saved.stage,'pid1_namespace_read');
}));
test('malformed descendant diagnostics and injected metadata never reach failure receipts',async()=>entryFixture(async out=>{
  const code=await runLinuxEntry(out,'synthetic-target',[],{prove:async()=>syntheticProof(),spawn:()=>({status:1,stderr:'SYNTHETIC_PRIVATE_DIAGNOSTIC'})});
  assert.equal(code,LINUX_STAGE_CODES.descendant_protocol);assert.equal(readFileSync(join(out,'linux-isolation.json'),'utf8').includes('SYNTHETIC_PRIVATE_'),false);
  const valid=linuxDiagnostic(new LinuxIsolationFailure('pid1_namespace_read','permission'),'probe');
  assert.equal(decodeLinuxDiagnostic(JSON.stringify({...valid,environment:'SYNTHETIC_PRIVATE_DIAGNOSTIC'}),valid.stageCode),null);
  assert.equal(decodeLinuxDiagnostic('x'.repeat(513),valid.stageCode),null);
  assert.equal(decodeLinuxDiagnostic(JSON.stringify(valid),valid.stageCode+1),null);
}));
for(const exit of [0,1,7,79,92,113,127])test('target exit preserves provenance with reserved stage collision: '+exit,async()=>entryFixture(async out=>{
  const code=await runLinuxEntry(out,'synthetic-target',[],{prove:async()=>syntheticProof(),spawn:(command,args)=>args.includes('--probe')?{status:0,stdout:JSON.stringify(syntheticProof())}:{status:exit}});
  assert.equal(code,Object.values(LINUX_STAGE_CODES).includes(exit)?79:exit);assert.equal(JSON.parse(readFileSync(join(out,'linux-command-status.json'))).commandExit,exit);
}));
test('fixed bootstrap numeric stage mapping exactly matches the committed allowlist',()=>{
  for(const file of ['.github/workflows/langfuse-mcp-synthetic.yml','.github/workflows/langfuse-mcp-evals.yml']){
    const d=parse(readFileSync(file,'utf8'));
    for(const job of Object.values(d.jobs))for(const step of job.steps??[]){
      if(!step.run?.includes('stage_code=0'))continue;
      const snippet=step.run.slice(step.run.indexOf('stage_code=0'),step.run.indexOf('esac')+4);
      const r=spawnSync('/bin/bash',['-c',`for ((status=0;status<256;status++)); do ${snippet}; printf '%s:%s\\n' "$status" "$stage_code"; done`],{encoding:'utf8'});
      assert.equal(r.status,0);for(const line of r.stdout.trim().split('\n')){const [exit,code]=line.split(':').map(Number);assert.equal(code,Object.values(LINUX_STAGE_CODES).includes(exit)?exit:0);}
    }
  }
});
test('fixed stage receipts remain accepted and arbitrary added fields are rejected',()=>{
  const out=mkdtempSync(join(tmpdir(),'linux-status-control-'));
  try{
    writeFileSync(join(out,'isolation-status.json'),JSON.stringify({isolationAndControlsExit:92,isolationStageCode:92}));assert.equal(checkSyntheticArtifacts(out).status,'sanitized_synthetic');
    for(const row of [{isolationAndControlsExit:1,isolationStageCode:92},{isolationAndControlsExit:1,isolationStageCode:500},{isolationAndControlsExit:1,rawError:'untrusted'}]){writeFileSync(join(out,'isolation-status.json'),JSON.stringify(row));assert.throws(()=>checkSyntheticArtifacts(out));}
  }finally{rmSync(out,{recursive:true,force:true});}
});
