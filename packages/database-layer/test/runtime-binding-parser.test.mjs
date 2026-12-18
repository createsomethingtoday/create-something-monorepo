import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRuntimeConfigs, isRuntimeConfigPath } from '../scripts/runtime-binding-parser.mjs';

test('named configs are included and unrelated files excluded', () => {
  assert.equal(isRuntimeConfigPath('apps/a/wrangler.monitor.test.jsonc'), true);
  assert.equal(isRuntimeConfigPath('apps/a/wrangler.toml.bak'), false);
});
test('TOML parses inline tables, explicit environments and execution declarations without values', () => {
  const records = parseRuntimeConfigs(
    `name = "base"
vars = { TOKEN = "secret", lower = "https://example.com//path" }
routes = ["example.com/*"]
triggers = { crons = ["*/5 * * * *"] }
queues = { producers = [{ binding = "OUT", queue = "jobs" }], consumers = [{ queue = "jobs", dead_letter_queue = "dead" }] }
workflows = [{ binding = "FLOW", name = "flow", class_name = "Flow" }]
services = [{ binding = "API", service = "api" }]
durable_objects = { bindings = [{ name = "DO", class_name = "State", script_name = "state" }] }
[env.preview]
name = "preview"
[env.preview.vars]
PREVIEW = "hidden"
`,
    'toml'
  );
  assert.equal(records.length, 2);
  assert.equal(records[1].environment, 'preview');
  assert.equal(
    records[1].bindings.some((b) => b.name === 'TOKEN'),
    false
  );
  assert.equal(records[0].bindings.filter((b) => b.kind === 'queue').length, 2);
  assert.equal(records[0].bindings.find((b) => b.role === 'consumer').deadLetterQueue, 'dead');
  assert.equal(records[0].triggers[0].schedule, '*/5 * * * *');
  assert.equal(records[0].serviceDependencies[0].service, 'api');
  assert.equal(records[0].bindings.find((b) => b.kind === 'durable_object').scriptName, 'state');
  assert.equal(JSON.stringify(records).includes('secret'), false);
});
test('JSONC preserves strings containing comment syntax and trailing commas', () => {
  const [record] = parseRuntimeConfigs(
    `{"name":"test", /* comment */ "routes":["https://example.com/a//b",], "vars":{"url":"secret"}, "queues":{"consumers":[{"queue":"q"}]},}`,
    'jsonc'
  );
  assert.deepEqual(record.routes, ['https://example.com/a//b']);
  assert.equal(record.bindings.find((b) => b.kind === 'queue').role, 'consumer');
});
test('invalid config fails visibly', () => {
  assert.throws(() => parseRuntimeConfigs('{broken', 'jsonc'));
  assert.throws(() => parseRuntimeConfigs('name = [', 'toml'));
});
test('bindings preserve public names and targets while omitting account and variable values', () => {
  const [record] = parseRuntimeConfigs(
    JSON.stringify({
      account_id: 'private-account',
      name: 'worker',
      main: 'src/index.ts',
      compatibility_date: '2026-01-01',
      d1_databases: [{ binding: 'DB', database_name: 'db' }],
      kv_namespaces: [{ binding: 'KV', id: 'opaque-kv' }],
      r2_buckets: [{ binding: 'BUCKET', bucket_name: 'bucket' }],
      vectorize: [{ binding: 'INDEX', index_name: 'index' }],
      assets: { binding: 'ASSETS', directory: './public' },
      vars: { token: 'private-value' },
      workflows: [{ binding: 'FLOW', name: 'flow-name', class_name: 'FlowClass' }],
      services: [
        { binding: 'API', service: 'api-worker', environment: 'production', entrypoint: 'Api' }
      ]
    }),
    'json'
  );
  assert.equal(record.bindings.find((b) => b.kind === 'd1').target, 'db');
  assert.equal(record.bindings.find((b) => b.kind === 'kv').target, 'opaque-kv');
  assert.equal(record.bindings.find((b) => b.kind === 'r2').target, 'bucket');
  assert.equal(record.bindings.find((b) => b.kind === 'vectorize').target, 'index');
  assert.equal(record.bindings.find((b) => b.kind === 'assets').target, './public');
  assert.equal(record.bindings.find((b) => b.kind === 'workflow').workflowClassName, 'FlowClass');
  assert.deepEqual(record.serviceDependencies, [
    { binding: 'API', service: 'api-worker', environment: 'production', entrypoint: 'Api' }
  ]);
  assert.equal(JSON.stringify(record).includes('private-'), false);
});
