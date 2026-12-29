import assert from 'node:assert/strict';
import { POST } from '../src/routes/api/arcs/mcp/+server';

// Exercise the real HTTP handler and seeding implementation against an isolated D1-shaped fixture.
function fixture() {
  let documentJson: string | null = null;
  const writes: string[] = [];
  const db = {
    prepare(sql: string) {
      let values: unknown[] = [];
      return {
        bind(...args: unknown[]) { values = args; return this; },
        async first() { return documentJson ? { document_json: documentJson } : null; },
        sql,
        execute() { writes.push(sql); if (sql.includes('INSERT OR IGNORE INTO arcs (')) documentJson = values[6] as string; }
      };
    },
    async batch(statements: Array<{execute(): void}>) { statements.forEach(statement => statement.execute()); return []; }
  };
  return { db, writes };
}
async function call(method: string, params: unknown = {}, db = fixture().db, admin: unknown = { email: 'fixture@example.test' }) {
  return POST({ locals: { admin }, platform: { env: { DB: db } }, url: new URL('https://fixture.test/api/arcs/mcp'), request: new Request('https://fixture.test/api/arcs/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({jsonrpc: '2.0', id: 1, method, params}) }) } as never);
}
const response = await call('tools/list');
const { result: { tools } } = await response.json();
for (const name of ['arc_get', 'arc_preflight', 'arc_export']) {
  const tool = tools.find((entry: {name: string}) => entry.name === name);
  assert.equal(tool.annotations.readOnlyHint, false, `${name} may initialize persisted state`);
  assert.equal(tool.annotations.destructiveHint, false, `${name} initialization is additive`);
  assert.equal(tool.annotations.idempotentHint, false, `${name} initialization has no replay guarantee`);
  const {db, writes} = fixture();
  const first = await call('tools/call', {name}, db);
  assert.equal(first.status, 200);
  assert.equal((await first.json()).result.isError, undefined);
  assert.equal(writes.length, 3, `${name} first-use writes document, version, receipt`);
  await call('tools/call', {name}, db);
  assert.equal(writes.length, 3, `${name} existing-document path adds no seed`);
}
for (const name of ['arc_propose_scene_patch', 'arc_apply_scene_command', 'arc_request_review', 'arc_review_decision', 'arc_publish', 'arc_recover']) {
  const tool = tools.find((entry: {name: string}) => entry.name === name);
  assert.equal(tool.annotations.idempotentHint, false, `${name} permits omitted idempotency key`);
  assert.ok(!tool.inputSchema.required?.includes('idempotencyKey'));
}
for (const name of ['arc_review_decision', 'arc_publish']) {
  assert.equal(tools.find((entry: {name: string}) => entry.name === name).annotations.destructiveHint, true, name);
  const {db, writes} = fixture();
  const response = await call('tools/call', {name}, db);
  assert.equal((await response.json()).result.isError, true, 'Human confirmation remains required');
  assert.equal(writes.length, 3, 'Only initial seed, no unconfirmed lifecycle command');
}
const {db, writes} = fixture();
assert.equal((await call('tools/list', {}, db, null)).status, 401);
assert.equal(writes.length, 0);
console.log('Arc: actual tools/list contracts, first-use seed and existing-state branches, auth and human confirmation passed (synthetic D1).');
