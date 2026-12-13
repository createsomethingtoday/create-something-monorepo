import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { expectedManifest } from '../langfuse-mcp-manifest.mjs';
import { validateEvidence } from '../langfuse-mcp-evidence.mjs';
const target='evals/langfuse/mcp/hub-intent-routing-quality.eval.ts';
const binding={host:'https://telemetry.invalid',projectId:'synthetic-id',projectName:'fixture'};
function valid() {
 const {selected}=expectedManifest(target,{live:true});const entry=selected[0];
 const cases=Array.from({length:entry.total},(_,i)=>({eval:entry.experimentName,case:i+1,ok:true,scores:entry.scores.map(name=>({name,score:1}))}));
 return {version:1,mode:'live',files:[target],excluded:[],coverage:{prerequisiteUnavailable:0,actualFailures:0},
  suites:[{projectName:'fixture',experimentName:entry.experimentName,total:entry.total,failed:0,skipped:0,emittedToLangfuse:true}],cases,
  deliveryProofs:cases.map(row=>{const traceId=String(row.case).padStart(32,'0');return {...binding,eval:entry.experimentName,case:row.case,traceId,observationId:String(row.case).padStart(16,'0'),name:'fixture:'+entry.experimentName,sessionId:'synthetic-run',scores:row.scores.map(score=>({id:randomUUID(),traceId,name:score.name,value:1,dataType:'NUMERIC'}))};})};
}
const check=(value,expected=binding)=>validateEvidence(value,{target,live:true,binding:expected});
test('complete synthetic proofs pass schema validation, never provider acceptance',()=>assert.equal(check(valid()).cases,7));
for(const [label,mutate] of Object.entries({
 missingBinding:e=>{},missingProof:e=>e.deliveryProofs.pop(),foreignProof:e=>e.deliveryProofs.push({...e.deliveryProofs[0]}),
 host:e=>e.deliveryProofs[0].host='https://wrong.invalid',project:e=>e.deliveryProofs[0].projectId='wrong',projectName:e=>e.deliveryProofs[0].projectName='wrong',
 trace:e=>e.deliveryProofs[0].traceId='wrong',observation:e=>e.deliveryProofs[0].observationId='',case:e=>e.deliveryProofs[0].case=2,
 name:e=>e.deliveryProofs[0].name='wrong',session:e=>e.deliveryProofs[0].sessionId='',
 scoreSubject:e=>e.deliveryProofs[0].scores[0].traceId='wrong',scoreValue:e=>e.deliveryProofs[0].scores[0].value=0,
 scoreId:e=>e.deliveryProofs[0].scores[0].id='',scoreName:e=>e.deliveryProofs[0].scores[0].name='wrong',
 scoreType:e=>e.deliveryProofs[0].scores[0].dataType='BOOLEAN',missingScore:e=>e.deliveryProofs[0].scores.pop(),
 reusedTrace:e=>e.deliveryProofs[1].traceId=e.deliveryProofs[0].traceId,
 reusedScore:e=>e.deliveryProofs[1].scores[0].id=e.deliveryProofs[0].scores[0].id,
 }))test('proof counterexample rejects: '+label,()=>{const e=valid();mutate(e);assert.throws(()=>check(e,label==='missingBinding'?{}:binding));});
