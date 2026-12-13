import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
const canary = 'SYNTHETIC_PRIVATE_REMOTE_ERROR';
async function probe(contents) {
  const directory = mkdtempSync(join(tmpdir(), 'langfuse-review-control-'));
  try {
    const file = join(directory, 'control.mjs');
    await build({ stdin: { contents, resolveDir: process.cwd(), sourcefile: 'synthetic-review-control.ts', loader: 'ts' },
      outfile: file, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
      banner: { js: "import {createRequire} from 'node:module';var require=createRequire(import.meta.url);" },
      plugins: [{ name: 'current-source', setup(api) {
        api.onResolve({ filter: /^@create-something\/observability\/langfuse$/ }, () => ({ path: resolve('packages/observability/src/langfuse.ts') }));
        api.onResolve({ filter: /^@create-something\/mcp-core\/langfuse-binding$/ }, () => ({ path: resolve('packages/mcp-core/src/langfuse-binding.ts') }));
      } }],
    });
    const command = process.platform === 'darwin' ? '/usr/bin/sandbox-exec' : process.execPath;
    const args = process.platform === 'darwin' ? ['-p', '(version 1) (allow default) (deny network*)', process.execPath, file] : [file];
    return spawnSync(command, args, { encoding: 'utf8', env: { PATH: process.env.PATH }, timeout: 20000 });
  } finally { rmSync(directory, { recursive: true, force: true }); }
}
const binding = `{host:'https://telemetry.invalid',projectId:'fixture-id',projectName:'fixture',publicKey:'synthetic-public',secretKey:'synthetic-secret',deliveryMode:'verified'}`;
const sdkResponse = `let ingestions=0;globalThis.fetch=async url=>{if(String(url).endsWith('/projects'))return Response.json({data:[{id:'fixture-id',name:'fixture'}]});ingestions++;return Response.json({message:'${canary}'},{status:400});};`;
function sanitizedResult(result) {
  // Child diagnostics remain captured, including on a failing regression. Never
  // copy a private response probe to the public CI stream or its artifact log.
  assert.equal(result.status, 0, 'Synthetic SDK control did not complete');
  assert.equal((result.stdout + result.stderr).includes(canary), false, 'SDK response body reached diagnostics');
  const summary = JSON.parse(result.stdout.trim().split('\n').at(-1));
  assert.ok(summary.ingestions > 0, 'Actual SDK transport was not exercised');
}
test('shared exporter contains actual SDK HTTP response diagnostics', async () => {
  const result = await probe(`import {initLangfuse,shutdownLangfuse} from './packages/observability/src/langfuse.ts';
    ${sdkResponse}const client=await initLangfuse({...${binding},flushAt:100,flushInterval:100000});
    client.trace({name:'synthetic'});await client.flushAsync();await shutdownLangfuse();console.log(JSON.stringify({ingestions}));`);
  sanitizedResult(result);
});
test('Hub exporter contains actual SDK HTTP response diagnostics', async () => {
  const result = await probe(`import {executeProxyRoute} from './packages/cs-mcp-hub-remote/index.ts';
    ${sdkResponse}const pending=[];const route={proxyToolName:'synthetic__lookup',serverName:'synthetic',downstreamToolName:'lookup',call:async()=>{throw Error('must not execute')}};
    const result=await executeProxyRoute({env:{LANGFUSE_BASE_URL:'https://telemetry.invalid',LANGFUSE_PROJECT_ID:'fixture-id',LANGFUSE_PROJECT_NAME:'fixture',LANGFUSE_PUBLIC_KEY:'synthetic-public',LANGFUSE_SECRET_KEY:'synthetic-secret',LANGFUSE_DELIVERY_MODE:'verified'},executionCtx:{waitUntil:task=>pending.push(task)},route,executionArgs:{},trace:{requestId:'synthetic',correlationId:'synthetic'},accountContext:{allowedToolPrefixes:[],authMode:'session',identitySource:'session'},accountId:'synthetic',toolName:'hub_execute_proxy_tool',startedAt:Date.now(),rateLimitPolicy:{enabled:false,exemptServers:new Set()},quotaPolicy:{enabled:false,exemptServers:new Set()},entrypoint:'hub_execute_proxy_tool',entryProxyToolName:route.proxyToolName});
    if(result.isError!==true)throw Error('expected session refusal');await Promise.all(pending);console.log(JSON.stringify({ingestions}));`);
  sanitizedResult(result);
});
const webflowImports = `import assert from 'node:assert/strict';import {initMcpTracing,shutdownMcpTracing,beginToolTrace,endToolTraceSuccess} from './packages/webflow-site-analyzer-mcp/src/mcp-tracing.ts';import {getLangfuseClient,isLangfuseEnabled} from './packages/observability/src/langfuse.ts';
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  const valid=()=>Object.assign(process.env,{LANGFUSE_BASE_URL:'https://telemetry.invalid',LANGFUSE_PROJECT_ID:'fixture-id',LANGFUSE_PROJECT_NAME:'fixture',LANGFUSE_PUBLIC_KEY:'synthetic-public',LANGFUSE_SECRET_KEY:'synthetic-secret',LANGFUSE_DELIVERY_MODE:'verified',LANGFUSE_ENABLED:'true'});
  let ingestions=0;globalThis.fetch=async url=>{if(String(url).endsWith('/projects'))return Response.json({data:[{id:'fixture-id',name:'fixture'}]});ingestions++;return Response.json({successes:[],errors:[]});};`;
for (const mode of ['missing', 'disabled']) test('Webflow revokes old state and recovers after ' + mode, async () => {
  const result = await probe(`${webflowImports}valid();await initMcpTracing();await tick();assert.equal(isLangfuseEnabled(),true);
    const oldClient=getLangfuseClient();const stale=beginToolTrace('synthetic_lookup',{},{});
    ${mode === 'missing' ? 'delete process.env.LANGFUSE_SECRET_KEY;' : "process.env.LANGFUSE_ENABLED='false';"}
    await initMcpTracing();await tick();assert.equal(isLangfuseEnabled(),false);const before=ingestions;
    oldClient.trace({name:'synthetic_stale'}).update({output:'synthetic'});await endToolTraceSuccess(stale,{ok:true});await tick();assert.equal(ingestions,before);
    valid();await initMcpTracing();await tick();assert.equal(isLangfuseEnabled(),true);await endToolTraceSuccess(stale,{ok:true});assert.equal(ingestions,before);
    await endToolTraceSuccess(beginToolTrace('synthetic_lookup',{},{}),{ok:true});assert.ok(ingestions>before);await shutdownMcpTracing();assert.equal(isLangfuseEnabled(),false);console.log('control_complete');`);
  assert.equal(result.status, 0, 'Webflow stale state or recovery control failed');
});
test('Webflow invalid reinitialization cancels a pending verification generation', async () => {
  const result = await probe(`${webflowImports}valid();let release;globalThis.fetch=async url=>{if(String(url).endsWith('/projects'))return new Promise(resolve=>{release=()=>resolve(Response.json({data:[{id:'fixture-id',name:'fixture'}]}));});ingestions++;return Response.json({successes:[],errors:[]});};
    const pending=initMcpTracing();await tick();delete process.env.LANGFUSE_SECRET_KEY;await initMcpTracing();release();await pending;await tick();assert.equal(isLangfuseEnabled(),false);
    await endToolTraceSuccess(beginToolTrace('synthetic_lookup',{},{}),{ok:true});assert.equal(ingestions,0);await shutdownMcpTracing();console.log('control_complete');`);
  assert.equal(result.status, 0, 'Pending Webflow verification became active after revocation');
});
for (const [name, response] of [
  ['partial rejection', `Response.json({errors:[{message:'${canary}'}]},{status:207})`],
  ['non-JSON HTTP error', `new Response('${canary}',{status:400})`],
  ['transport exception', `Promise.reject(new Error('${canary}'))`],
  ['invalid success JSON', `new Response('${canary}',{status:200})`],
]) test('SDK transport diagnostic containment: ' + name, async () => {
  const result = await probe(`import {Langfuse} from 'langfuse';import {containLangfuseTransport} from './packages/mcp-core/src/langfuse-binding.ts';
    let ingestions=0;globalThis.fetch=async()=>{ingestions++;return ${response}};
    const client=containLangfuseTransport(new Langfuse({publicKey:'synthetic-public',secretKey:'synthetic-secret',baseUrl:'https://telemetry.invalid',flushAt:100,flushInterval:100000,fetchRetryCount:0}));
    client.trace({name:'synthetic'});await client.flushAsync();await client.shutdownAsync();console.log(JSON.stringify({ingestions}));`);
  sanitizedResult(result);
});
test('revoked SDK transport never sends already queued events', async () => {
  const result = await probe(`import assert from 'node:assert/strict';import {Langfuse} from 'langfuse';import {containLangfuseTransport} from './packages/mcp-core/src/langfuse-binding.ts';
    let active=true;let ingestions=0;globalThis.fetch=async()=>{ingestions++;return Response.json({successes:[],errors:[]})};
    const client=containLangfuseTransport(new Langfuse({publicKey:'synthetic-public',secretKey:'synthetic-secret',baseUrl:'https://telemetry.invalid',flushAt:100,flushInterval:100000,fetchRetryCount:0}),()=>active);
    client.trace({name:'synthetic'});await new Promise(resolve=>setImmediate(resolve));active=false;
    await client.flushAsync();await client.shutdownAsync();assert.equal(ingestions,0);console.log('control_complete');`);
  assert.equal(result.status, 0, 'Revoked exporter dispatched a queued event');
});
test('Webflow shutdown revokes pending verification and local state', async () => {
  const result = await probe(`${webflowImports}valid();let release;globalThis.fetch=async url=>{if(String(url).endsWith('/projects'))return new Promise(resolve=>{release=()=>resolve(Response.json({data:[{id:'fixture-id',name:'fixture'}]}));});ingestions++;return Response.json({successes:[],errors:[]});};
    const pending=initMcpTracing();await tick();await shutdownMcpTracing();release();await pending;await tick();assert.equal(isLangfuseEnabled(),false);
    await endToolTraceSuccess(beginToolTrace('synthetic_lookup',{},{}),{ok:true});assert.equal(ingestions,0);console.log('control_complete');`);
  assert.equal(result.status, 0, 'Pending Webflow verification became active after shutdown');
});
