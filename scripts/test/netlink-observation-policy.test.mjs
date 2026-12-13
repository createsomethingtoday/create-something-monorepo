import test from 'node:test';
import assert from 'node:assert/strict';
import { parentObservationProof, sanitizeObservation } from '../netlink-parent-observation-policy.mjs';
import { LinuxIsolationFailure } from '../langfuse-linux-isolation.mjs';
import { runSyntheticParent } from '../langfuse-synthetic-linux-entry.mjs';
const good={scope:'parent_shadow',ok:true,reason:'complete_empty_both',cleanupOk:true};
for(const mode of ['success','failure','throw','raw'])test('ipv4_empty always wins '+mode,async()=>{
 const original=new LinuxIsolationFailure('routes','ipv4_empty');const logged=[];
 const check=parentObservationProof(async()=>{throw original;},async()=>{if(mode==='throw')throw Error('SYNTHETIC_PRIVATE_');return mode==='success'?good:mode==='raw'?{raw:'SYNTHETIC_PRIVATE_'}:{...good,ok:false,reason:'route_present'};},r=>logged.push(r));
 await assert.rejects(check({}),e=>e===original&&e.exitCode===102);assert.equal(logged.length,1);assert.equal(JSON.stringify(logged).includes('SYNTHETIC_PRIVATE_'),false);
});
test('identity and other route failures never start observation',async()=>{
 for(const stage of ['self_identity','pid1_namespace_read','interfaces','routes']){let calls=0;const e=new LinuxIsolationFailure(stage);await assert.rejects(parentObservationProof(async()=>{throw e;},async()=>{calls++;},()=>{})({}),x=>x===e);assert.equal(calls,0);}
});
test('positive proc proof still cannot start after observation failure',async()=>{
 await assert.rejects(parentObservationProof(async()=>({}),async()=>({...good,ok:false,reason:'timeout'}),()=>{})({}),e=>e.exitCode===113);
 const proof={synthetic:true};assert.equal(await parentObservationProof(async()=>proof,async()=>good,()=>{})({}),proof);
});
test('raw or inconsistent observation is never accepted',()=>{
 for(const row of [{...good,cleanupOk:false},{...good,raw:'SYNTHETIC_PRIVATE_'},{...good,reason:'SYNTHETIC_PRIVATE_'},{...good,ok:false}])assert.equal(sanitizeObservation(row).ok,false);
});
for(const role of ['controls','scanner'])test('fixed role preserves original refusal and starts no target '+role,async()=>{
 let targets=0;const e=new LinuxIsolationFailure('routes','ipv4_empty');
 const status=await runSyntheticParent(role,role==='controls'?'langfuse-synthetic-artifacts':'/tmp/cre2755-scanner.1234567890',{
  prove:async()=>{throw e;},observe:async()=>good,emit:()=>{},run:async(out,cmd,args,options)=>{try{await options.prove({});targets++;return 0;}catch(error){return error.exitCode;}},
 });assert.equal(status,102);assert.equal(targets,0);
});
test('unknown role/output cannot reach prove or observer',async()=>{
 assert.equal(await runSyntheticParent('replay','/tmp/anything',{run:()=>assert.fail()}),1);
 assert.equal(await runSyntheticParent('scanner','langfuse-synthetic-artifacts',{run:()=>assert.fail()}),1);
});

import { mkdtempSync, mkdirSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
for(const role of ['controls','scanner'])test('actual entry source keeps 102 and receipt after positive observer '+role,async()=>{
 const scratch=mkdtempSync(join(tmpdir(),'synthetic-entry-'));const cwd=process.cwd();const before={uid:process.env.LANGFUSE_OFFLINE_HOST_UID,ns:process.env.LANGFUSE_OFFLINE_HOST_NETNS};
 const out=role==='controls'?'langfuse-synthetic-artifacts':'/tmp/cre2755-scanner.'+randomBytes(5).toString('hex');
 try{
  process.chdir(scratch);if(role==='scanner')mkdirSync(out,{mode:0o700});process.env.LANGFUSE_OFFLINE_HOST_UID='1001';process.env.LANGFUSE_OFFLINE_HOST_NETNS='net:[101]';
  const status=await runSyntheticParent(role,out,{prove:async()=>{throw new LinuxIsolationFailure('routes','ipv4_empty');},observe:async()=>good,emit:()=>{}});
  assert.equal(status,102);const row=JSON.parse(readFileSync(join(out,'linux-isolation.json'),'utf8'));assert.equal(row.kind,'ipv4_empty');assert.equal(row.stageCode,102);assert.equal(existsSync(join(out,'linux-command-status.json')),false);
 }finally{process.chdir(cwd);for(const[key,value]of[['LANGFUSE_OFFLINE_HOST_UID',before.uid],['LANGFUSE_OFFLINE_HOST_NETNS',before.ns]]){if(value===undefined)delete process.env[key];else process.env[key]=value;}if(role==='scanner')rmSync(out,{recursive:true,force:true});rmSync(scratch,{recursive:true,force:true});}
});
test('logging failure cannot replace original empty refusal',async()=>{
 const e=new LinuxIsolationFailure('routes','ipv4_empty');await assert.rejects(parentObservationProof(async()=>{throw e;},async()=>good,()=>{throw Error('SYNTHETIC_PRIVATE_');})({}),x=>x===e&&x.exitCode===102);
});
