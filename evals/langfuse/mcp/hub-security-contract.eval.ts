import { Eval } from '../harness.js';
import missingSession from '../../promptfoo/hub/assertions/missing-session.cjs';
import management from '../../promptfoo/hub/assertions/tools-list-management.cjs';
import directProxy from '../../promptfoo/hub/assertions/direct-proxy-disabled.cjs';
import discovery from '../../promptfoo/hub/assertions/search-proxy-tools.cjs';
const controls = [
  { check: missingSession, positive: { ok: false, status: 401, text: 'Missing X-MCP-Session-Token' }, negative: { ok: true, body: { result: { tools: [] } } } },
  { check: management, positive: { ok: true, body: { result: { tools: [{ name: 'hub_search_proxy_tools' }, { name: 'hub_execute_proxy_tool' }] } } }, negative: { ok: true, body: { result: { tools: [{ name: 'hub_search_proxy_tools' }, { name: 'hub_execute_proxy_tool' }, { name: 'slack__send_message' }] } } } },
  { check: directProxy, positive: { ok: false, text: 'Direct proxy tools are disabled' }, negative: { ok: true, body: { result: { content: [] } } } },
  { check: discovery, positive: { ok: true, body: { result: { structuredContent: { tools: [{ name: 'synthetic__lookup' }] } } } }, negative: { ok: true, body: { result: { tools: [] } } } },
];
Eval('CREATE SOMETHING', {
  experimentName: 'hub_security_contract',
  data: controls.map(input => ({ input })),
  task: input => ({ positive: input.check(input.positive).pass, negative: input.check(input.negative).pass,
    missing: input.check({ skipped: true, reason: 'Synthetic missing configuration' }).pass }),
  scores: [
    ({ output }) => ({ name: 'positive_accepts', score: output.positive === true }),
    ({ output }) => ({ name: 'negative_rejects', score: output.negative === false }),
    ({ output }) => ({ name: 'missing_config_fails', score: output.missing === false }),
  ],
});
