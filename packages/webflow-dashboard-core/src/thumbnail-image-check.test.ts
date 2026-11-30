import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requestThumbnailCheck } from './thumbnail-image-check';

const input = { bytes: new Uint8Array(16).buffer, role: 'main' as const, source: 'form' as const, templateName: 'Orbit' };
const env = { THUMBNAIL_CHECK_URL: 'https://check.test/', THUMBNAIL_CHECK_SECRET: 's3cret' };
const quiet = { log: () => {} };

function mock(handler: (url: string, init: RequestInit) => Promise<Response> | Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: any, init: any) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

test('not configured: no request is made', async () => {
  const m = mock(() => new Response('{}'));
  assert.deepEqual(await requestThumbnailCheck({}, input, { fetchImpl: m.fetchImpl }), []);
  assert.deepEqual(await requestThumbnailCheck({ THUMBNAIL_CHECK_URL: 'https://check.test' }, input, { fetchImpl: m.fetchImpl }), []);
  assert.deepEqual(await requestThumbnailCheck(null, input, { fetchImpl: m.fetchImpl }), []);
  assert.equal(m.calls.length, 0);
});

test('returns the creator warnings and sends the image with the secret header', async () => {
  const m = mock(() =>
    Response.json({ policy: 'creator', outcome: 'checked', warnings: [{ kind: 'added_label', message: 'Text was added.' }, { kind: 'badge', message: 'low trust kind' }] })
  );
  const warnings = await requestThumbnailCheck(env, input, { fetchImpl: m.fetchImpl });
  assert.deepEqual(warnings, [{ kind: 'added_label', message: 'Text was added.' }]);
  assert.equal(m.calls[0].url, 'https://check.test/check');
  const headers = m.calls[0].init.headers as Record<string, string>;
  assert.equal(headers['x-thumbnail-check-secret'], 's3cret');
  assert.equal(headers['x-thumbnail-role'], 'main');
  assert.equal(headers['x-template-name'], 'Orbit');
});

test('fails open: http error, network error, bad body, timeout', async () => {
  const logs: any[] = [];
  const deps = { log: (e: any) => logs.push(e) };
  assert.deepEqual(await requestThumbnailCheck(env, input, { ...deps, fetchImpl: mock(() => new Response('no', { status: 500 })).fetchImpl }), []);
  assert.deepEqual(await requestThumbnailCheck(env, input, { ...deps, fetchImpl: mock(() => { throw new Error('down'); }).fetchImpl }), []);
  assert.deepEqual(await requestThumbnailCheck(env, input, { ...quiet, fetchImpl: mock(() => new Response('not json')).fetchImpl }), []);
  const slow = mock((_, init) => new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted')))));
  assert.deepEqual(await requestThumbnailCheck(env, input, { ...deps, timeoutMs: 20, fetchImpl: slow.fetchImpl }), []);
  assert.deepEqual(logs.map((l) => l.outcome), ['http_error', 'fetch_failed', 'timeout']);
  assert.ok(!JSON.stringify(logs).includes('s3cret'));
});
