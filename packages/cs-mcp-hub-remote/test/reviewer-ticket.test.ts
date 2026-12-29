import assert from 'node:assert/strict';
import test from 'node:test';
import { buildVisibleProxyRoutes, exactLookupPreferences } from '../index.ts';

const serverName = 'webflow-template-review-mcp';
const downstreamToolName = 'template_review_get_ticket_thread';
const proxyToolName = serverName + '__' + downstreamToolName;
const route = { serverName, downstreamToolName, proxyToolName };
const prefs = { mode: 'compact', activeServers: [serverName], maxProxyTools: 1 };
const env = { HUB_INSTANCE_ID: 'cs-hub-wf-template-review-micah' };
const accountContext = { accountId: 'acct_wf_micah', tenantId: 'tenant_webflow_marketplace',
  identitySource: 'session', boundHost: 'wf-template-review-micah', toolMode: 'read_only',
  allowedToolPrefixes: [proxyToolName, 'first'] };
const args = { version_id: 'reckjVma6Iid5A3jl', include_internal_notes: false, limit: 1 };
function lookup(change = {}, target = route) {
  const runtime = { proxies: { routes: new Map([['first', { ...route, proxyToolName: 'first' }], [proxyToolName, target]]),
    toolDefinitions: [{name: 'first'}, {name: proxyToolName}] } };
  const input = {runtime, env, proxyToolName, prefs, accountContext, entrypoint:'hub_execute_proxy_tool', ticketArgs:args, ...change};
  const selected = exactLookupPreferences(input as any);
  return buildVisibleProxyRoutes(runtime as any, selected, input.accountContext as any).routes.has(proxyToolName);
}
test('exact reviewer public read survives truncation without changing ordinary discovery', () => {
  assert.equal(lookup(), true);
  assert.equal(lookup({entrypoint:'hub_describe_proxy_tool', ticketArgs:undefined}), true);
  assert.equal(prefs.maxProxyTools, 1);
});
test('ticket lookup preserves session, route, discovery and argument boundaries', () => {
  for (const patch of [{accountId:'else'}, {tenantId:'else'}, {boundHost:'else'}, {identitySource:'fallback'},
    {toolMode:'write'}, {allowedToolPrefixes:['first',serverName+'__']}, {allowedToolPrefixes:null}]) {
    assert.equal(lookup({accountContext:{...accountContext,...patch}}), false);
  }
  for (const patch of [{entrypoint:'hub_run_intent'}, {proxyToolName:proxyToolName+'_more'}, {env:{}},
    {prefs:{...prefs,excludedProxyTools:[proxyToolName]}}, {prefs:{...prefs,activeServers:[]}}]) assert.equal(lookup(patch),false);
  for (const patch of [{serverName:'else'}, {downstreamToolName:'else'}, {proxyToolName:'else'}]) assert.equal(lookup({}, {...route,...patch}),false);
  for (const patch of [{version_id:'bad'}, {include_internal_notes:true}, {include_internal_notes:undefined}, {ticket_id:'123'},
    {limit:0}, {limit:101}, {limit:1.5}, {limit:'1'}]) assert.equal(lookup({ticketArgs:{...args,...patch}}),false);
});
