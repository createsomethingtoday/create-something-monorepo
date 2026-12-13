import assert from 'node:assert/strict';
import test from 'node:test';
import { beginToolTrace, endToolTraceSuccess, endToolTraceError } from './mcp-tracing.js';
test('Webflow telemetry never uses bearer identity or exposes payload and exception text',async t=>{
 const log=t.mock.method(console,'error',()=>{});t.mock.method(console,'warn',()=>{});
 const marker='SYNTHETIC_PRIVATE_WEBFLOW_2755';
 const context=beginToolTrace('synthetic_lookup',{query:marker},{requestInfo:{headers:{authorization:'Bearer '+marker}}});
 assert.equal(context.accountId,'operator');
 await endToolTraceSuccess(context,{secret:marker});
 await endToolTraceError(context,new Error(marker));
 assert.doesNotMatch(JSON.stringify(log.mock.calls),new RegExp(marker));
 assert.match(JSON.stringify(log.mock.calls),/tool_exception/);
});
