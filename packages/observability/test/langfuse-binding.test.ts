import test from 'node:test';
import assert from 'node:assert/strict';
import { initLangfuse, getLangfuseClient, isLangfuseEnabled, shutdownLangfuse } from '../src/langfuse.js';
import { initObservability, getClient } from '../src/index.js';
const binding={host:'https://telemetry.invalid',publicKey:'synthetic-pk',secretKey:'synthetic-sk',projectId:'synthetic-id',projectName:'fixture',deliveryMode:'verified'};
test('shared entrypoints use one verified binding; missing or mismatched reinitialization invalidates prior handles',async t=>{
 let name='fixture';const calls=t.mock.method(globalThis,'fetch',async()=>Response.json({data:[{id:'synthetic-id',name}]}));
 t.mock.method(console,'warn',()=>{});
 const client=await initObservability(binding);assert.ok(client);assert.equal(getClient(),getLangfuseClient());assert.equal(isLangfuseEnabled(),true);
 await initLangfuse({...binding,deliveryMode:'off'});assert.equal(isLangfuseEnabled(),false);assert.equal(getClient(),null);
 client!.trace({name:'synthetic_after_rollback',input:'SYNTHETIC_PRIVATE_2755'}).update({output:'SYNTHETIC_PRIVATE_2755'});
 assert.equal(calls.mock.callCount(),1);
 name='wrong';assert.equal(await initLangfuse(binding),null);assert.equal(getClient(),null);
 await shutdownLangfuse();
});
