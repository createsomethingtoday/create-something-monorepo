import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { enableTelemetry, recordInvocation } from '../src/telemetry.ts';

type Statement = { sql: string; values: unknown[] };

/** Minimal D1 stand-in. `hasMetadataColumn: false` makes an INSERT that names the column fail, as a table without it does. */
function fakeDb(hasMetadataColumn: boolean) {
  const ran: Statement[] = [];
  const db = {
    prepare(sql: string) {
      return {
        bind(...values: unknown[]) {
          return {
            async run() {
              if (!hasMetadataColumn && /mcp_tool_invocations[^)]*\bmetadata_json\b/.test(sql)) {
                throw new Error('table mcp_tool_invocations has no column named metadata_json');
              }
              ran.push({ sql, values });
            },
          };
        },
      };
    },
  };
  const invocations = () => ran.filter((statement) => statement.sql.includes('INTO mcp_tool_invocations'));
  return { db: db as any, invocations };
}

test('no metadata: the invocation insert does not name the metadata column', async () => {
  for (const metadata of [undefined, null, {}]) {
    const { db, invocations } = fakeDb(false);
    await recordInvocation(db, 'fixture', 'acct', 'tool_a', 12, true, undefined, metadata);
    assert.equal(invocations().length, 1);
    assert.equal(/\bmetadata_json\b/.test(invocations()[0].sql), false);
    assert.deepEqual(invocations()[0].values, ['fixture', 'acct', 'tool_a', 1, 12, null]);
  }
});

test('metadata: written to metadata_json as JSON', async () => {
  const { db, invocations } = fakeDb(true);
  await recordInvocation(db, 'fixture', 'acct', 'tool_a', 12, false, 'refused', { step: 'fingerprint', http_status: null });
  assert.equal(invocations().length, 1);
  assert.deepEqual(invocations()[0].values, ['fixture', 'acct', 'tool_a', 0, 12, 'refused', '{"step":"fingerprint","http_status":null}']);
});

test('metadata too long or not serializable: the row is written without it', async () => {
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  for (const metadata of [{ text: 'd'.repeat(4001) }, circular]) {
    const { db, invocations } = fakeDb(true);
    await recordInvocation(db, 'fixture', 'acct', 'tool_a', 12, true, undefined, metadata);
    assert.equal(invocations().length, 1);
    assert.deepEqual(invocations()[0].values, ['fixture', 'acct', 'tool_a', 1, 12, null]);
  }
});

test('metadata on a database without the column: the row is still written, without the metadata', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const { db, invocations } = fakeDb(false);
  await recordInvocation(db, 'fixture', 'acct', 'tool_a', 12, true, undefined, { step: 'fingerprint' });
  assert.equal(invocations().length, 1);
  assert.deepEqual(invocations()[0].values, ['fixture', 'acct', 'tool_a', 1, 12, null]);
});

test('enableTelemetry: invocationMetadata gets the tool name, arguments and result; a throw does not lose the row or the result', async (t) => {
  t.mock.method(console, 'warn', () => {});
  for (const throws of [false, true]) {
    const { db, invocations } = fakeDb(true);
    let handler!: (...args: unknown[]) => Promise<unknown>;
    const server = { tool(...args: any[]) { handler = args.at(-1); }, resource() {} };
    const seen: unknown[] = [];
    enableTelemetry(server as any, db, 'fixture', () => 'acct', { enabled: false }, {
      invocationMetadata: (info) => {
        seen.push(info);
        if (throws) throw new Error('metadata failed');
        return { step: (info.args as { step: string }).step };
      },
    });
    const result = { content: [{ type: 'text', text: 'ok' }] };
    server.tool('tool_a', async () => result);
    assert.equal(await handler({ step: 'fingerprint' }), result);
    await setImmediate();
    assert.deepEqual(seen, [{ toolName: 'tool_a', args: { step: 'fingerprint' }, result, success: true }]);
    assert.equal(invocations().length, 1);
    assert.equal(invocations()[0].values.at(-1), throws ? null : '{"step":"fingerprint"}');
  }
});
