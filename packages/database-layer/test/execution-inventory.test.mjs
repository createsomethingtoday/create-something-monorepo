import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcile, declarations, actionSchedules } from '../scripts/execution-inventory.mjs';

const job = { kind: 'queue-consumer', script: 'worker', resource: 'tasks' };
const source = {
  ...job,
  account: 'A',
  configPath: 'packages/test/wrangler.toml',
  environment: null
};
test('account, role, script and target must agree, without inferring ownership by name', () => {
  for (const change of [
    { account: 'B' },
    { kind: 'queue-producer' },
    { script: 'other' },
    { resource: 'other' }
  ]) {
    const rows = reconcile([source], [{ ...job, account: 'A', ...change }]);
    assert.deepEqual(rows.map((x) => x.match).sort(), ['declared-only', 'observed-only']);
  }
  assert.equal(reconcile([source], [{ ...job, account: 'A' }])[0].match, 'matched');
  assert.equal(
    reconcile([{ ...source, account: null }], [{ ...job, account: 'A' }])[0].match,
    'account-unverified'
  );
});
test('colliding declarations and cross-account matches retain all candidates', () => {
  const observed = [{ ...job, account: 'A' }];
  const rows = reconcile([source, { ...source, environment: 'preview' }], observed);
  assert.equal(rows[0].match, 'ambiguous');
  assert.equal(rows[0].candidates.length, 2);
  const other = reconcile([{ ...source, account: null }], [...observed, { ...job, account: 'B' }]);
  assert.deepEqual(
    other.map((x) => x.match),
    ['ambiguous', 'ambiguous']
  );
});
test('queue roles, dead letters, actors and services stay distinct', () => {
  const rows = declarations([
    {
      configPath: 'packages/test/wrangler.toml',
      name: 'worker',
      bindings: [
        { kind: 'queue', role: 'consumer', target: 'tasks', deadLetterQueue: 'failed' },
        { kind: 'queue', role: 'producer', target: 'tasks' },
        { kind: 'service', name: 'API', target: 'upstream' },
        { kind: 'durable_object', name: 'STATE', target: 'State', scriptName: 'upstream' },
        { kind: 'workflow', name: 'FLOW', target: 'myflow' }
      ],
      triggers: [{ schedule: '* * * * *' }]
    }
  ]);
  assert.deepEqual(rows.map((r) => r.kind).sort(), [
    'cron',
    'dead-letter',
    'durable_object',
    'queue-consumer',
    'queue-producer',
    'service',
    'worker',
    'workflow'
  ]);
  assert.equal(rows.find((r) => r.kind === 'dead-letter').resource, 'failed');
});
test('only scheduled Actions are inventoried, without job or secret content', () => {
  const rows = actionSchedules(
    '.github/workflows/sample.yml',
    "name: Scheduled\non:\n  schedule:\n    - cron: '15 4 * * *'\njobs: { secret: private-value }"
  );
  assert.equal(rows[0].resource, '15 4 * * *');
  assert.ok(!JSON.stringify(rows).includes('private-value'));
  assert.equal(actionSchedules('.github/workflows/sample.yml', 'on: push').length, 0);
});

test('invalid, partial or unscoped snapshots fail closed and private fields are dropped', async () => {
  const { readSnapshot } = await import('../scripts/execution-inventory.mjs');
  const snapshot = {
    observedAt: '2026-12-18T15:00:00Z',
    accounts: { CS: 'a'.repeat(32) },
    rows: [{ ...job, account: 'CS', extraSecret: 'do-not-copy' }]
  };
  assert.throws(() => readSnapshot({ ...snapshot, observedAt: null }));
  assert.throws(() => readSnapshot({ ...snapshot, rows: [{ ...job, account: 'other' }] }));
  assert.throws(() => readSnapshot({ ...snapshot, rows: null }));
  assert.ok(!JSON.stringify(readSnapshot(snapshot).rows).includes('do-not-copy'));
});

test('private account matching cannot leak an account id into runtime coverage', async () => {
  const { parseRuntimeConfigs } = await import('../scripts/runtime-binding-parser.mjs');
  const id = 'a'.repeat(32);
  const config = JSON.stringify({
    name: 'demo',
    account_id: id,
    env: { preview: { name: 'preview' } }
  });
  const records = parseRuntimeConfigs(config, 'json', { CS: id });
  assert.equal(records[0].account, 'CS');
  assert.equal(records[1].account, undefined);
  assert.ok(!JSON.stringify(records).includes(id));
  assert.equal(parseRuntimeConfigs(config, 'json')[0].account, undefined);
  assert.equal(parseRuntimeConfigs(config, 'json', { HD: 'b'.repeat(32) })[0].account, 'unmapped');
});

test('distinct service environments and entrypoints cannot collapse into a verified match', () => {
  const edge = {
    kind: 'service',
    account: 'A',
    script: 'worker',
    resource: 'api',
    binding: 'SVC',
    targetEnvironment: 'dev',
    entrypoint: 'reader'
  };
  for (const edit of [{ targetEnvironment: 'production' }, { entrypoint: 'writer' }]) {
    assert.equal(reconcile([edge], [{ ...edge, ...edit }])[0].match, 'observed-only');
  }
});
