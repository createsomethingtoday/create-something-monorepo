import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { enableTelemetry } from '../src/telemetry.ts';

const keys = { publicKey: 'fixture-public', secretKey: 'fixture-secret', host: 'https://telemetry.invalid', projectId: 'fixture-id', projectName: 'fixture', deliveryMode: 'verified' };
const project = () => Response.json({data:[{id:'fixture-id',name:'fixture'}]});

test('partial rejection is reported and unconfigured servers never reuse credentials', async (t) => {
  const send = t.mock.method(globalThis, 'fetch', async (url) => String(url).endsWith('/projects') ? project() : Response.json({
    partialSuccess: { rejectedSpans: '1', errorMessage: 'private-detail' },
  }));
  const warn = t.mock.method(console, 'warn', () => {});
  for (const options of [keys, {}]) {
    let handler!: () => Promise<unknown>;
    const server = { tool(...args: any[]) { handler = args.at(-1); } };
    enableTelemetry(server as any, undefined, 'fixture', undefined, { ...options, awaitFlush: true });
    server.tool('fixture', async () => 'result');
    assert.equal(await handler(), 'result');
  }
  assert.equal(send.mock.callCount(), 2);
  assert.equal(warn.mock.callCount(), 1);
  assert.doesNotMatch(JSON.stringify(warn.mock.calls[0].arguments), /private-detail/);
});

for (const registration of ['tool', 'registerTool'] as const) {
  for (const outcome of ['success', 'error'] as const) {
    test(`${registration} awaits opted-in flush and preserves ${outcome}`, async (t) => {
      let release!: () => void;
      const flushed = new Promise<void>((resolve) => { release = resolve; });
      const flush = t.mock.method(globalThis, 'fetch', async (url) => { if (String(url).endsWith('/projects')) return project(); await flushed; return Response.json({}); });
      let handler!: () => Promise<unknown>;
      const server = {
        tool(...args: any[]) { handler = args.at(-1); },
        registerTool(...args: any[]) { handler = args.at(-1); },
      };
      enableTelemetry(server as any, undefined, 'fixture', () => 'test-account', {
        ...keys, awaitFlush: true,
      });
      const result = { content: [{ type: 'text', text: 'ok' }] };
      const error = new Error('original tool failure');
      server[registration]('fixture', {}, async () => {
        if (outcome === 'error') throw error;
        return result;
      });
      let settled = false;
      const pending = handler().then(
        (value) => { settled = true; return { value }; },
        (reason) => { settled = true; return { reason }; },
      );
      await setImmediate();
      try {
        assert.equal(flush.mock.callCount(), 2);
        assert.equal(settled, false, 'tool must remain pending until flush completes');
      } finally { release(); }
      const actual = await pending;
      if (outcome === 'error') assert.equal((actual as any).reason, error);
      else assert.equal((actual as any).value, result);
    });
  }
}

test('default flush remains nonblocking', async (t) => {
  let release!: () => void;
  const flushed = new Promise<void>((resolve) => { release = resolve; });
  const send = t.mock.method(globalThis, 'fetch', async (url) => { if (String(url).endsWith('/projects')) return project(); await flushed; return Response.json({}); });
  let handler!: () => Promise<unknown>;
  const server = { tool(...args: any[]) { handler = args.at(-1); } };
  enableTelemetry(server as any, undefined, 'fixture', undefined, keys);
  server.tool('fixture', async () => 'result');
  try {
    assert.equal(await handler(), 'result');
    await setImmediate();
    assert.equal(send.mock.callCount(), 2);
  } finally { release(); await setImmediate(); }
});

for (const outcome of ['success', 'error'] as const) {
  test(`flush failure preserves tool ${outcome}`, async (t) => {
    const send = t.mock.method(globalThis, 'fetch', async (url) => String(url).endsWith('/projects') ? project() : Response.json({ error: 'private-detail' }, { status: 403 }));
    const warn = t.mock.method(console, 'warn', () => {});
    let handler!: () => Promise<unknown>;
    const server = { tool(...args: any[]) { handler = args.at(-1); } };
    enableTelemetry(server as any, undefined, 'fixture', undefined, { ...keys, awaitFlush: true });
    const error = new Error('tool error');
    server.tool('fixture', async () => { if (outcome === 'error') throw error; return 'result'; });
    if (outcome === 'error') await assert.rejects(handler(), (e) => e === error);
    else assert.equal(await handler(), 'result');
    assert.equal(send.mock.callCount(), 2);
    assert.equal(warn.mock.callCount(), 1);
    assert.doesNotMatch(JSON.stringify(warn.mock.calls[0].arguments), /private-detail|fixture-secret/);
  });
}
