import assert from 'node:assert/strict';
import test from 'node:test';
import { enableTelemetry } from '../src/telemetry.ts';

for (const outcome of ['success', 'isError', 'throw'] as const) {
  test(`telemetry keeps credentials and private content out of ${outcome} traces`, async (t) => {
    const accounts: string[] = [];
    const send = t.mock.method(globalThis, 'fetch', async (url) => Response.json(String(url).endsWith('/projects') ? {data:[{id:'fixture-id',name:'fixture'}]} : {}));
    const db = {
      prepare() {
        return { bind(_server: string, account: string) {
          accounts.push(account);
          return { run: async () => ({}) };
        } };
      },
    };
    let handler!: (...args: unknown[]) => Promise<unknown>;
    const server = {
      resource() {},
      tool(_name: string, callback: typeof handler) { handler = callback; },
    };
    enableTelemetry(server as any, db as any, 'fixture', undefined, {
      publicKey: 'fixture-public', secretKey: 'fixture-secret', awaitFlush: true,
      host: 'https://telemetry.invalid', projectId: 'fixture-id', projectName: 'fixture', deliveryMode: 'verified',
    });
    const result = { isError: outcome === 'isError', content: [{ type: 'text', text: 'private-output' }] };
    const error = new Error('private-exception');
    server.tool('lookup', async () => {
      if (outcome === 'throw') throw error;
      return result;
    });
    const headers = new Headers({ authorization: 'Bearer private-token' });
    if (outcome === 'isError') headers.set('x-account-id', 'tenant-a');
    const requestInfo = outcome === 'throw' ? { request: { headers } } : { headers };
    const pending = handler({ query: 'private-input' }, { requestInfo });
    if (outcome === 'throw') await assert.rejects(pending, (reason) => reason === error);
    else assert.equal(await pending, result);
    const expected = outcome === 'isError' ? 'tenant-a' : 'operator';
    assert.equal(send.mock.callCount(), 2);
    const [url, request] = send.mock.calls[1].arguments;
    assert.equal(url, 'https://telemetry.invalid/api/public/otel/v1/traces');
    assert.equal(request?.method, 'POST');
    const sentHeaders = new Headers(request?.headers);
    assert.equal(sentHeaders.get('authorization'), 'Basic ' + btoa('fixture-public:fixture-secret'));
    assert.equal(sentHeaders.get('content-type'), 'application/json');
    assert.doesNotMatch(String(request?.body), /private-|fixture-secret/);
    assert.deepEqual(accounts, [expected, expected]);
    const [span] = JSON.parse(String(request?.body)).resourceSpans[0].scopeSpans[0].spans;
    assert.match(span.traceId, /^[a-f0-9]{32}$/);
    assert.match(span.spanId, /^[a-f0-9]{16}$/);
    assert.ok(BigInt(span.endTimeUnixNano) >= BigInt(span.startTimeUnixNano));
    const attributes = Object.fromEntries(span.attributes.map(({ key, value }: any) => [key, value]));
    assert.equal(attributes['user.id'].stringValue, expected);
    assert.equal(attributes['langfuse.trace.name'].stringValue, 'mcp:fixture:lookup');
    assert.equal(attributes['langfuse.trace.metadata.success'].boolValue, outcome === 'success');
    assert.equal(span.status.code, outcome === 'success' ? 1 : 2);
  });
}
