import assert from 'node:assert/strict';
import test from 'node:test';
import { readSubmissionGateStatus } from '../src/submission-gate.js';
import { runPublishedSiteValidation } from '../src/validation.js';

const SITE = 'https://example-template.webflow.io/';
const SITE_ID = 'a'.repeat(24);
const OTHER_SITE_ID = 'b'.repeat(24);

function page(options: { published?: string; siteId?: string; bridgeSiteId?: string } = {}) {
  const published = options.published === undefined ? 'Tue Nov 24 2026 18:00:00 GMT+0000 (Coordinated Universal Time)' : options.published;
  const bridge = options.bridgeSiteId ? `<script>window.__WF_REVIEW_BRIDGE = { siteId: "${options.bridgeSiteId}", version: "0.3.0" };</script>` : '';
  return `<!DOCTYPE html>${published ? `<!-- Last Published: ${published} -->` : ''}<html data-wf-site="${options.siteId ?? SITE_ID}"><head>${bridge}</head><body></body></html>`;
}

function stored(overrides: Record<string, unknown> = {}) {
  return {
    status: 'available',
    passed: true,
    siteId: SITE_ID,
    submittedAt: '2026-11-24T18:05:00.000Z',
    workerVersion: '2.20.0',
    summary: { totalErrors: 0, failedCategories: 0, totalCategories: 6, score: 100, passed: true },
    scope: { selectedChecks: ['designer', 'assets', 'content'], pageScope: 'all', publishedChecks: 'full' },
    ...overrides
  };
}

function fetcher(html: string, latest: unknown, latestStatus = 200) {
  const requests: string[] = [];
  const fn = (async (input: unknown) => {
    const url = String(input);
    requests.push(url);
    if (url.includes('/app-validator/submission/latest')) {
      return new Response(JSON.stringify(latest), { status: latestStatus, headers: { 'content-type': 'application/json' } });
    }
    return new Response(html, { status: 200, headers: { 'content-type': 'text/html' } });
  }) as unknown as typeof fetch;
  return { fn, requests };
}

test('a pass run after the last publish is current, and the lookup uses the site id of the page', async () => {
  const { fn, requests } = fetcher(page(), stored());
  const report = await readSubmissionGateStatus(SITE, { fetcher: fn });
  assert.equal(report.status, 'current');
  assert.equal(report.lastPublishedAt, '2026-11-24T18:00:00.000Z');
  assert.equal(report.result?.rulesetVersion, '2.20.0');
  assert.equal(new URL(requests[1]).searchParams.get('siteId'), SITE_ID);
});

test('a site published after the run is stale, with the gap in hours', async () => {
  const { fn } = fetcher(page({ published: 'Thu Nov 26 2026 16:35:00 GMT+0000 (Coordinated Universal Time)' }), stored());
  const report = await readSubmissionGateStatus(SITE, { fetcher: fn });
  assert.equal(report.status, 'stale');
  assert.equal(report.hoursPublishedAfterRun, 46.5);
  assert.match(report.summary, /published 46\.5 hour\(s\) after the latest stored Validator run/);
});

test('a publish two minutes after the run is stale, as it is for the submission form', async () => {
  const { fn } = fetcher(page({ published: 'Tue Nov 24 2026 18:07:00 GMT+0000 (Coordinated Universal Time)' }), stored());
  const report = await readSubmissionGateStatus(SITE, { fetcher: fn });
  assert.equal(report.status, 'stale');
  assert.match(report.summary, /published a few minutes after/);
});

test('a site id in a later script is not read as the bridge site id', async () => {
  const html = page().replace('<head>', `<head><script>window.__WF_REVIEW_BRIDGE = { version: "0.3.0" };</script><script>var other = { siteId: "${OTHER_SITE_ID}" };</script>`);
  const report = await readSubmissionGateStatus(SITE, { fetcher: fetcher(html, stored()).fn });
  assert.equal(report.status, 'current');
});

test('a failed run and a partial run are named before the age of the run', async () => {
  const late = page({ published: 'Thu Nov 26 2026 16:35:00 GMT+0000 (Coordinated Universal Time)' });
  const failed = stored({ passed: false, summary: { totalErrors: 3, failedCategories: 1, totalCategories: 6, score: 83, passed: false } });
  assert.equal((await readSubmissionGateStatus(SITE, { fetcher: fetcher(late, failed).fn })).status, 'failed');
  const partial = stored({ scope: { selectedChecks: ['designer', 'assets', 'content'], pageScope: 'current', publishedChecks: 'full' } });
  assert.equal((await readSubmissionGateStatus(SITE, { fetcher: fetcher(late, partial).fn })).status, 'partial');
});

test('a Validator script that names another site is a site mismatch, and no result is read', async () => {
  const { fn, requests } = fetcher(page({ bridgeSiteId: OTHER_SITE_ID }), stored());
  const report = await readSubmissionGateStatus(SITE, { fetcher: fn });
  assert.equal(report.status, 'site_mismatch');
  assert.equal(requests.length, 1);
});

test('no stored result, an unreadable page and a page without a publish time each have a status', async () => {
  assert.equal((await readSubmissionGateStatus(SITE, { fetcher: fetcher(page(), { status: 'missing' }, 404).fn })).status, 'no_result');
  const down = (async () => new Response('', { status: 503 })) as unknown as typeof fetch;
  assert.equal((await readSubmissionGateStatus(SITE, { fetcher: down })).status, 'unavailable');
  const throws = (async () => {
    throw new Error('network');
  }) as unknown as typeof fetch;
  assert.equal((await readSubmissionGateStatus(SITE, { fetcher: throws })).status, 'unavailable');
  const noStamp = await readSubmissionGateStatus(SITE, { fetcher: fetcher(page({ published: '' }), stored()).fn });
  assert.equal(noStamp.status, 'current');
  assert.match(noStamp.summary, /no publish time/);
});

test('a page that sends headers and then stalls ends as unavailable, inside the timeout', async () => {
  const stalled = (async (_input: unknown, init?: { signal?: AbortSignal }) => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        init?.signal?.addEventListener('abort', () => controller.error(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      }
    });
    return new Response(body, { status: 200, headers: { 'content-type': 'text/html' } });
  }) as unknown as typeof fetch;
  const started = Date.now();
  const report = await readSubmissionGateStatus(SITE, { fetcher: stalled, timeoutMs: 50 });
  assert.equal(report.status, 'unavailable');
  assert.match(report.summary, /timed out/);
  assert.ok(Date.now() - started < 2_000);
});

test('fetch is called as a plain function, as the Workers runtime requires', async () => {
  const inner = fetcher(page(), stored()).fn;
  const strict = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    if (this !== undefined) throw new TypeError('Illegal invocation: function called with incorrect `this` reference.');
    return inner(input, init);
  } as unknown as typeof fetch;
  assert.equal((await readSubmissionGateStatus(SITE, { fetcher: strict })).status, 'current');
});

test('the published-site validation result carries the gate status', async () => {
  const { fn } = fetcher(page({ published: 'Thu Nov 26 2026 16:35:00 GMT+0000 (Coordinated Universal Time)' }), stored());
  const result = await runPublishedSiteValidation({ published_url: SITE, checks: ['gsap_custom_code'] }, { fetcher: fn });
  assert.equal(result.submissionGate?.status, 'stale');
});

test('the read key goes only to the latest-result lookup, never to the published site', async () => {
  const seen: Array<{ url: string; key: string | null }> = [];
  const fn = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    seen.push({ url, key: new Headers(init?.headers).get('X-Validator-Read-Key') });
    return url.includes('/app-validator/submission/latest')
      ? new Response(JSON.stringify(stored()), { status: 200, headers: { 'content-type': 'application/json' } })
      : new Response(page(), { status: 200, headers: { 'content-type': 'text/html' } });
  }) as unknown as typeof fetch;
  const report = await readSubmissionGateStatus(SITE, { fetcher: fn, validatorReadKey: 'read-key-for-test' });
  assert.equal(report.status, 'current');
  assert.equal(seen.find((call) => !call.url.includes('/app-validator/'))?.key, null);
  assert.equal(seen.find((call) => call.url.includes('/app-validator/submission/latest'))?.key, 'read-key-for-test');
  // No key configured: no header at all.
  seen.length = 0;
  await readSubmissionGateStatus(SITE, { fetcher: fn });
  assert.equal(seen.every((call) => call.key === null), true);
});

test('both entry points read the same validation settings, including the read key', async () => {
  const { validationConfigFromEnv } = await import('../src/validation.js');
  const env = {
    WEBFLOW_TEMPLATE_VALIDATION_WORKER_URL: 'https://w.example/validate',
    GSAP_VALIDATION_WORKER_URL: 'https://g.example/validateGsap',
    VALIDATOR_READ_KEY: 'read-key-for-test',
    TEMPLATE_REVIEW_VALIDATION_TIMEOUT_MS: '5000'
  };
  assert.deepEqual(validationConfigFromEnv(env), {
    webflowValidationWorkerUrl: 'https://w.example/validate',
    gsapValidationWorkerUrl: 'https://g.example/validateGsap',
    validatorReadKey: 'read-key-for-test',
    timeoutMs: 5000
  });
  assert.equal(validationConfigFromEnv({}).validatorReadKey, undefined);
  assert.equal(validationConfigFromEnv({}).timeoutMs, undefined);
  // Both entry points use the helper (a source check: the stdio entry cannot be imported without starting a server).
  const { readFileSync } = await import('node:fs');
  for (const file of ['../src/index.ts', '../worker/index.ts']) {
    assert.match(readFileSync(new URL(file, import.meta.url), 'utf8'), /validationConfigFromEnv\(/, file);
  }
});

function keyFetcher(status: number, body: unknown = stored()) {
  const headers: Array<Record<string, string> | undefined> = [];
  const fn = (async (input: unknown, init?: { headers?: Record<string, string> }) => {
    const url = String(input);
    if (url.includes('/app-validator/submission/latest')) {
      headers.push(init?.headers);
      return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    }
    return new Response(page(), { status: 200, headers: { 'content-type': 'text/html' } });
  }) as unknown as typeof fetch;
  return { fn, headers };
}

test('an unset read key still reads, sends no key header and adds a warning', async () => {
  for (const validatorReadKey of [undefined, '   ']) {
    const { fn, headers } = keyFetcher(200);
    const report = await readSubmissionGateStatus(SITE, { fetcher: fn, validatorReadKey });
    assert.equal(report.status, 'current');
    assert.equal(headers.length, 1);
    assert.equal(headers[0]?.['X-Validator-Read-Key'], undefined);
    assert.match(report.warnings?.[0] ?? '', /read key .*not configured/);
    assert.match(report.warnings?.[0] ?? '', /refuse this read once its access check is enforced/);
  }
});

test('a set read key is sent in the header and gives no warning', async () => {
  const { fn, headers } = keyFetcher(200);
  const report = await readSubmissionGateStatus(SITE, { fetcher: fn, validatorReadKey: 'test-key' });
  assert.equal(report.status, 'current');
  assert.equal(headers[0]?.['X-Validator-Read-Key'], 'test-key');
  assert.equal(report.warnings, undefined);
});

test('HTTP 401 and 403 give read_refused, not no_result', async () => {
  for (const status of [401, 403]) {
    const keyless = await readSubmissionGateStatus(SITE, { fetcher: keyFetcher(status, { error: 'unauthorized' }).fn });
    assert.equal(keyless.status, 'read_refused');
    assert.match(keyless.summary, new RegExp(`HTTP ${status}.*missing`));
    assert.ok(keyless.warnings?.length);
    const wrong = await readSubmissionGateStatus(SITE, { fetcher: keyFetcher(status, { error: 'unauthorized' }).fn, validatorReadKey: 'test-key' });
    assert.equal(wrong.status, 'read_refused');
    assert.match(wrong.summary, /wrong/);
    assert.equal(wrong.warnings, undefined);
  }
});
