import assert from 'node:assert/strict';
import test from 'node:test';

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import type { AirtableClient } from '../src/airtable.js';
import { readStoredValidatorRuns } from '../src/stored-validator-runs.js';
import { registerTools } from '../src/tools.js';

const SITE_ID = 'a'.repeat(24);
const RUNS = [
  { runId: '2026-06-02T10-00-00-000Z_hash2', submittedAt: '2026-06-02T10:00:00.000Z', passed: true, score: 100, totalErrors: 0, workerVersion: '2.28.0' },
  { runId: '2026-06-01T09-00-00-000Z_hash1', submittedAt: '2026-06-01T09:00:00.000Z', passed: false, score: 75, totalErrors: 2, workerVersion: null },
];
const DETAIL = {
  runId: RUNS[1].runId,
  submittedAt: RUNS[1].submittedAt,
  failedCategoryDetails: [{ category: 'Assets', passed: false, issues: [{ severity: 'error', message: 'Image has no alt text' }] }],
  warningCategoryDetails: [],
  issues: [{ category: 'Assets', severity: 'error', message: 'Image has no alt text' }],
};

/** A fetcher that stands in for the page and the worker route, and records every request. */
function mockFetch(options: { html?: string; routeStatus?: number; routeBody?: unknown } = {}) {
  const requests: Array<{ url: string; method: string; headers: Record<string, string> }> = [];
  const fetcher = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, method: init?.method ?? 'GET', headers: (init?.headers ?? {}) as Record<string, string> });
    if (url.includes('/app-validator/submission/runs')) {
      const params = new URL(url).searchParams;
      const body = options.routeBody ?? (params.get('runId') ? { status: 'available', siteId: SITE_ID, run: DETAIL } : { status: 'available', siteId: SITE_ID, storedRunCount: 2, runs: RUNS, run: { ...DETAIL, runId: RUNS[0].runId } });
      return new Response(JSON.stringify(body), { status: options.routeStatus ?? 200 });
    }
    return new Response(options.html ?? `<html data-wf-site="${SITE_ID}"></html>`, { status: 200 });
  }) as unknown as typeof fetch;
  return { fetcher, requests };
}

const config = (fetcher: typeof fetch, adminToken: string | null = 'test-token') => ({ adminToken: adminToken ?? undefined, fetcher, runsUrl: 'https://worker.example/app-validator/submission/runs' });

test('a site id reads the runs route with the token, only GET, and returns the list and the chosen run', async () => {
  const { fetcher, requests } = mockFetch();
  const answer = await readStoredValidatorRuns({ site_id: SITE_ID.toUpperCase() }, config(fetcher));
  assert.equal(answer.read_only, true);
  assert.equal(answer.site_id, SITE_ID);
  assert.deepEqual(answer.runs.map((r) => r.runId), RUNS.map((r) => r.runId));
  assert.equal((answer.run as { runId: string }).runId, RUNS[0].runId);
  assert.equal(requests.length, 1);
  assert.ok(requests.every((r) => r.method === 'GET'));
  assert.equal(requests[0].headers.Authorization, 'Bearer test-token');
  assert.equal(new URL(requests[0].url).searchParams.get('siteId'), SITE_ID);
});

test('a published URL reads the site id from the page, and passes at_or_before and limit', async () => {
  const { fetcher, requests } = mockFetch();
  await readStoredValidatorRuns({ published_url: 'https://example-template.webflow.io', at_or_before: '2026-06-01T12:00:00Z', limit: 5 }, config(fetcher));
  assert.equal(requests[0].url, 'https://example-template.webflow.io/');
  const route = new URL(requests[1].url);
  assert.equal(route.searchParams.get('siteId'), SITE_ID);
  assert.equal(route.searchParams.get('atOrBefore'), '2026-06-01T12:00:00Z');
  assert.equal(route.searchParams.get('limit'), '5');
});

test('a page without a site id falls back to the worker mapping by published URL', async () => {
  const { fetcher, requests } = mockFetch({ html: '<html></html>' });
  await readStoredValidatorRuns({ published_url: 'https://example-template.webflow.io' }, config(fetcher));
  assert.equal(new URL(requests[1].url).searchParams.get('publishedUrl'), 'https://example-template.webflow.io/');
});

test('a run_id returns the detail of that run and keeps the list', async () => {
  const { fetcher, requests } = mockFetch();
  const answer = await readStoredValidatorRuns({ site_id: SITE_ID, run_id: RUNS[1].runId }, config(fetcher));
  assert.equal((answer.run as { runId: string }).runId, RUNS[1].runId);
  assert.equal(answer.runs.length, 2);
  assert.equal(requests.length, 2);
  assert.ok(requests.some((r) => new URL(r.url).searchParams.get('runId') === RUNS[1].runId));
});

test('a run_id that matches nothing gives run null and a note', async () => {
  const { fetcher } = mockFetch({ routeStatus: 404, routeBody: { status: 'missing', message: 'No stored run has this runId for this site.' } });
  const answer = await readStoredValidatorRuns({ site_id: SITE_ID, run_id: 'x_y' }, config(fetcher));
  assert.equal(answer.run, null);
  assert.ok(answer.notes.some((note) => /No stored run has this run_id/.test(note)));
});

test('a run_id read that succeeds is kept when the list fails with 502, and the note says so', async () => {
  const fetcher = (async (input: unknown) => {
    const params = new URL(String(input)).searchParams;
    if (params.get('runId')) return new Response(JSON.stringify({ status: 'available', siteId: SITE_ID, run: DETAIL }), { status: 200 });
    return new Response(JSON.stringify({ error: 'The newest stored run for this request could not be read.', reason: 'latest_run_unreadable' }), { status: 502 });
  }) as unknown as typeof fetch;
  const answer = await readStoredValidatorRuns({ site_id: SITE_ID, run_id: RUNS[1].runId }, config(fetcher));
  assert.equal((answer.run as { runId: string }).runId, RUNS[1].runId);
  assert.deepEqual(answer.runs, []);
  assert.ok(answer.notes.some((note) => /runs list is unavailable/.test(note)));
  // Without a run_id the same 502 is an error.
  await assert.rejects(readStoredValidatorRuns({ site_id: SITE_ID }, config(fetcher)), /HTTP 502/);
});

test('a listed run whose object cannot be read is reported as unavailable, never as missing', async () => {
  const fetcher = (async (input: unknown) => {
    const params = new URL(String(input)).searchParams;
    if (params.get('runId')) return new Response(JSON.stringify({ status: 'unavailable', reason: 'run_unreadable', runId: RUNS[1].runId, error: 'listed but unreadable' }), { status: 502 });
    return new Response(JSON.stringify({ status: 'available', siteId: SITE_ID, storedRunCount: 2, runs: RUNS, run: DETAIL }), { status: 200 });
  }) as unknown as typeof fetch;
  await assert.rejects(readStoredValidatorRuns({ site_id: SITE_ID, run_id: RUNS[1].runId }, config(fetcher)), /unavailable, not missing/);
});

test('a published URL that is not public https is refused before any request', async () => {
  const { fetcher, requests } = mockFetch();
  for (const url of ['http://127.0.0.1:8080/', 'https://localhost/', 'http://example-template.webflow.io/', 'https://10.0.0.5/']) {
    await assert.rejects(readStoredValidatorRuns({ published_url: url }, config(fetcher)), /INVALID_PUBLISHED_URL|public https|valid published URL|https URL/);
  }
  assert.equal(requests.length, 0);
});

test('a redirect to a non-public address is not followed', async () => {
  const requests: string[] = [];
  const fetcher = (async (input: unknown) => {
    const url = String(input);
    requests.push(url);
    if (url.includes('/app-validator/submission/runs')) return new Response(JSON.stringify({ status: 'missing' }), { status: 404 });
    return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:9000/internal' } });
  }) as unknown as typeof fetch;
  await readStoredValidatorRuns({ published_url: 'https://example-template.webflow.io' }, config(fetcher));
  assert.ok(requests.every((url) => !url.includes('127.0.0.1')));
  assert.equal(new URL(requests[requests.length - 1]).searchParams.get('publishedUrl'), 'https://example-template.webflow.io/');
});

test('a public redirect is followed to read the site id', async () => {
  const requests: string[] = [];
  const fetcher = (async (input: unknown) => {
    const url = String(input);
    requests.push(url);
    if (url.includes('/app-validator/submission/runs')) return new Response(JSON.stringify({ status: 'available', siteId: SITE_ID, storedRunCount: 0, runs: [], run: null }), { status: 200 });
    if (url === 'https://example-template.webflow.io/') return new Response(null, { status: 301, headers: { location: 'https://www.example-template.webflow.io/' } });
    return new Response(`<html data-wf-site="${SITE_ID}"></html>`, { status: 200 });
  }) as unknown as typeof fetch;
  await readStoredValidatorRuns({ published_url: 'https://example-template.webflow.io' }, config(fetcher));
  assert.equal(new URL(requests[requests.length - 1]).searchParams.get('siteId'), SITE_ID);
});

test('a null workerVersion is explained', async () => {
  const { fetcher } = mockFetch();
  const answer = await readStoredValidatorRuns({ site_id: SITE_ID }, config(fetcher));
  assert.ok(answer.notes.some((note) => /workerVersion is null/.test(note)));
});

test('no token: refuses before any request', async () => {
  const { fetcher, requests } = mockFetch();
  await assert.rejects(readStoredValidatorRuns({ site_id: SITE_ID }, config(fetcher, null)), /VALIDATOR_ADMIN_TOKEN/);
  assert.equal(requests.length, 0);
});

test('both or neither of site_id and published_url, and a bad time, are refused', async () => {
  const { fetcher } = mockFetch();
  await assert.rejects(readStoredValidatorRuns({}, config(fetcher)), /exactly one/);
  await assert.rejects(readStoredValidatorRuns({ site_id: SITE_ID, published_url: 'https://a.webflow.io' }, config(fetcher)), /exactly one/);
  await assert.rejects(readStoredValidatorRuns({ site_id: SITE_ID, at_or_before: 'yesterday-ish' }, config(fetcher)), /at_or_before/);
});

test('a worker refusal names the status', async () => {
  const { fetcher } = mockFetch({ routeStatus: 403, routeBody: { error: 'Invalid bridge usage admin token.' } });
  await assert.rejects(readStoredValidatorRuns({ site_id: SITE_ID }, config(fetcher)), /HTTP 403/);
});

test('the tool description names every parameter and every result field', () => {
  const descriptions = new Map<string, string>();
  const schemas = new Map<string, Record<string, unknown>>();
  const server = {
    tool(name: string, ...args: unknown[]) {
      if (typeof args[0] === 'string') descriptions.set(name, args[0]);
      const shape = args.find((arg) => arg && typeof arg === 'object' && !Array.isArray(arg)) as Record<string, unknown> | undefined;
      if (shape) schemas.set(name, shape);
    },
    registerTool() {},
  } as unknown as McpServer;
  registerTools(server, () => ({}) as AirtableClient, () => null as never, {});
  const name = 'template_review_get_stored_validator_runs';
  const description = descriptions.get(name) ?? '';
  assert.ok(description.length > 0, 'tool is registered');
  for (const parameter of Object.keys(schemas.get(name)!)) assert.ok(description.includes(parameter), `description names ${parameter}`);
  for (const field of ['site_id', 'stored_run_count', 'runs', 'runId', 'submittedAt', 'passed', 'score', 'totalErrors', 'workerVersion', 'run', 'failedCategoryDetails', 'warningCategoryDetails', 'issues', 'notes']) {
    assert.ok(description.includes(field), `description names ${field}`);
  }
  assert.match(description, /Starts NO validation run/);
});
