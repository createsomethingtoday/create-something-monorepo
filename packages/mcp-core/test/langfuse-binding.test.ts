import assert from 'node:assert/strict';
import test from 'node:test';
import { langfuseBindingFromEnv, resolveLangfuseBinding, verifyLangfuseBinding, metadataOnlyClient } from '../src/langfuse-binding.js';
const config = { host:'https://telemetry.invalid', publicKey:'synthetic-pk', secretKey:'synthetic-sk', projectId:'synthetic-id',projectName:'CREATE SOMETHING',deliveryMode:'verified' };
test('binding requires every identity field and explicit verified switch; rollback disables without fallback',()=>{
  assert.ok(resolveLangfuseBinding(config));
  for(const key of Object.keys(config)) assert.equal(resolveLangfuseBinding({...config,[key]:undefined}),null);
  for(const deliveryMode of ['off','legacy','disabled','']) assert.equal(resolveLangfuseBinding({...config,deliveryMode}),null);
  for(const host of ['http://telemetry.invalid','https://telemetry.invalid/path','https://user:pass@telemetry.invalid','https://telemetry.invalid/?x=1']) assert.equal(resolveLangfuseBinding({...config,host}),null);
});
test('host aliases and project aliases cannot disagree or derive from MCP endpoint',()=>{
 const env={LANGFUSE_BASE_URL:config.host,LANGFUSE_PUBLIC_KEY:config.publicKey,LANGFUSE_SECRET_KEY:config.secretKey,LANGFUSE_PROJECT_ID:config.projectId,LANGFUSE_PROJECT_NAME:config.projectName,LANGFUSE_DELIVERY_MODE:'verified'};
 assert.ok(langfuseBindingFromEnv(env));
 assert.equal(langfuseBindingFromEnv({...env,LANGFUSE_HOST:'https://other.invalid'}),null);
 assert.equal(langfuseBindingFromEnv({...env,LANGFUSE_PROJECT:'other'}),null);
 assert.equal(langfuseBindingFromEnv({...env,LANGFUSE_BASE_URL:undefined,LANGFUSE_MCP_ENDPOINT:config.host+'/mcp'}),null);
});
test('provider project readback must match both ID and name; errors sanitized',async t=>{
 let body:any={data:[{id:config.projectId,name:config.projectName}]};
 t.mock.method(globalThis,'fetch',async()=>Response.json(body));
 await verifyLangfuseBinding(resolveLangfuseBinding(config)!);
 for(const invalid of [{data:[]},{data:[{id:'wrong',name:config.projectName}]},{data:[{id:config.projectId,name:'wrong'}]},{error:'private-canary'}]){
  body=invalid;await assert.rejects(verifyLangfuseBinding(resolveLangfuseBinding(config)!),/^Error: Langfuse project binding verification failed$/);
 }
});
test('metadata-only SDK handles strip payloads, identities, arbitrary metadata and errors through nested updates',()=>{
 const sent:any[]=[];const handle:any={};
 for(const method of ['trace','span','generation','event','update','end','score'])handle[method]=(options:any)=>{sent.push(options);return handle;};
 const safe=metadataOnlyClient(handle);
 for(const method of ['trace','span','generation','event','update','end','score'])safe[method]({name:'synthetic',input:{secret:'private-canary'},output:'private-canary',metadata:{secret:'private-canary'},statusMessage:'private-canary',comment:'private-canary',userId:'private-canary',sessionId:'private-canary',value:1});
 assert.doesNotMatch(JSON.stringify(sent),/private-canary/);
 assert.deepEqual(sent[0],{name:'synthetic',value:1});
 safe.trace({name:{secret:'private-canary'},id:{secret:'private-canary'},value:Infinity});
 assert.deepEqual(sent.at(-1),{});
});
test('rollback invalidates previously exposed SDK handles before any later update',()=>{
 let active=true;let calls=0;const handle:any={trace(){calls++;return handle;},update(){calls++;return handle;},span(){calls++;return handle;},end(){calls++;return handle;}};
 const safe=metadataOnlyClient(handle,()=>active);const trace=safe.trace({name:'synthetic'});assert.equal(calls,1);
 active=false;trace.update({name:'after-rollback'});trace.span({name:'after-rollback'}).end();assert.equal(calls,1);
});
