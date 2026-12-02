import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { POST } from './route';

/** A WebP header with a VP8X chunk of the given size, enough for the route's checks. */
function webpFile(width = 750, height = 995): File {
  const bytes = new Uint8Array(64);
  bytes.set([0x52, 0x49, 0x46, 0x46, 56, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0]);
  const w = width - 1;
  const h = height - 1;
  bytes.set([w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff, h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff], 24);
  return new File([bytes], 'thumb.webp', { type: 'image/webp' });
}

function request(file: File, kind = 'thumbnail'): Request {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('kind', kind);
  formData.append('name', 'Orbit');
  formData.append('category', 'Agency');
  return new Request('https://form.test/api/intake/thumbnail-check', { method: 'POST', body: formData });
}

const realFetch = globalThis.fetch;
const realWarn = console.warn;
let calls: { url: string; headers: Record<string, string> }[] = [];

function mockFetch(handler: () => Response | Promise<Response>) {
  globalThis.fetch = (async (url: any, init: any) => {
    calls.push({ url: String(url), headers: init.headers });
    return handler();
  }) as typeof fetch;
}

beforeEach(() => {
  calls = [];
  console.warn = () => {};
  delete process.env.THUMBNAIL_CHECK_URL;
  delete process.env.THUMBNAIL_CHECK_SECRET;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  console.warn = realWarn;
  delete process.env.THUMBNAIL_CHECK_URL;
  delete process.env.THUMBNAIL_CHECK_SECRET;
});

function configure() {
  process.env.THUMBNAIL_CHECK_URL = 'https://check.test';
  process.env.THUMBNAIL_CHECK_SECRET = 'secret';
}

test('not configured (the default): no request, empty list', async () => {
  mockFetch(() => Response.json({ warnings: [{ kind: 'added_label', message: 'x' }] }));
  const response = await POST(request(webpFile()));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { warnings: [] });
  assert.equal(calls.length, 0);
});

test('configured: returns the warnings; the hover field is sent as role hover', async () => {
  configure();
  mockFetch(() => Response.json({ policy: 'creator', warnings: [{ kind: 'multi_page', message: 'More than one page.' }] }));
  const response = await POST(request(webpFile(), 'secondary-thumbnail'));
  assert.deepEqual(await response.json(), { warnings: [{ kind: 'multi_page', message: 'More than one page.' }] });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://check.test/check');
  assert.equal(calls[0].headers['x-thumbnail-role'], 'hover');
  assert.equal(calls[0].headers['x-upload-source'], 'form');
});

test('a failed check gives status 200 and an empty list', async () => {
  configure();
  mockFetch(() => {
    throw new Error('service down');
  });
  const response = await POST(request(webpFile()));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { warnings: [] });
});

test('a file that the upload would reject is not sent', async () => {
  configure();
  mockFetch(() => Response.json({ warnings: [] }));
  await POST(request(webpFile(1440, 900)));
  await POST(request(new File([new Uint8Array(64)], 'x.png', { type: 'image/png' })));
  await POST(request(webpFile(), 'gallery'));
  assert.equal(calls.length, 0);
});
