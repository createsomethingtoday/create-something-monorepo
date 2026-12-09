/**
 * Stored Validator runs of one published site, read-only.
 *
 * Reads the validation worker route `GET /app-validator/submission/runs`, which lists the stored runs (one R2
 * object per run since 2026-05-27, plus the latest-result state) and gives the detail of one. This module starts
 * no Validator run and writes nothing: no Airtable, no worker state, no R2. The route needs the Validator admin
 * token because the answer holds every stored finding of a site.
 */

import { AirtableClientError } from './airtable.js';
import { readPublishedSiteId } from './submission-gate.js';
import { normalizePublicHttpsUrl } from './validation.js';

export const DEFAULT_VALIDATOR_RUNS_URL = 'https://validation-worker.createsomething.workers.dev/app-validator/submission/runs';

export interface StoredRunsConfig {
  runsUrl?: string;
  /** The Validator admin token (secret). Without it the tool refuses; it never calls the route unauthenticated. */
  adminToken?: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
}

export interface StoredRunsInput {
  site_id?: string;
  published_url?: string;
  at_or_before?: string;
  run_id?: string;
  limit?: number;
}

type Json = Record<string, unknown>;

function fail(code: string, message: string, status: number, details?: Record<string, unknown>): never {
  throw new AirtableClientError(code, message, status, details);
}

async function getJson(url: URL, config: StoredRunsConfig, fetcher: typeof fetch, accept: string): Promise<{ status: number; body: Json; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? 20_000);
  try {
    const headers: Record<string, string> = { Accept: accept, Authorization: `Bearer ${config.adminToken}` };
    const response = await fetcher(url.href, { method: 'GET', headers, signal: controller.signal });
    const text = await response.text();
    let body: Json = {};
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed as Json;
    } catch {
      // not JSON: the caller reads `text`
    }
    return { status: response.status, body, text };
  } catch (error) {
    fail('STORED_RUNS_UNAVAILABLE', error instanceof Error && error.name === 'AbortError' ? 'The stored runs read timed out.' : 'The stored runs read failed.', 502);
  } finally {
    clearTimeout(timer);
  }
}

/** The site id: given, or read from `data-wf-site` on the published home page. Never throws for a page that cannot be read. */
async function resolveSite(input: StoredRunsInput, config: StoredRunsConfig, fetcher: typeof fetch): Promise<{ siteId?: string; publishedUrl?: string }> {
  if (input.site_id) return { siteId: input.site_id.toLowerCase() };
  // The same public https rule as the validation tool, before every request and on every redirect hop.
  const published = normalizePublicHttpsUrl(input.published_url as string);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? 20_000);
    try {
      let target = new URL('/', published).href;
      for (let hop = 0; hop <= 3; hop += 1) {
        const page = await fetcher(target, { headers: { Accept: 'text/html' }, signal: controller.signal, redirect: 'manual' });
        if (page.status >= 300 && page.status < 400) {
          const location = page.headers.get('location');
          if (!location) break;
          target = normalizePublicHttpsUrl(new URL(location, target).href);
          continue;
        }
        if (page.ok) {
          const siteId = readPublishedSiteId(await page.text());
          if (siteId) return { siteId };
        }
        break;
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // an unusable page or redirect: fall through to the worker's own published-host mapping
  }
  return { publishedUrl: published };
}

export async function readStoredValidatorRuns(input: StoredRunsInput, config: StoredRunsConfig = {}) {
  if (Boolean(input.site_id) === Boolean(input.published_url)) {
    fail('INVALID_INPUT', 'Pass exactly one of site_id or published_url.', 400);
  }
  if (input.at_or_before && !Number.isFinite(Date.parse(input.at_or_before))) {
    fail('INVALID_INPUT', 'at_or_before must be a date-time such as 2026-06-01T12:00:00Z.', 400, { at_or_before: input.at_or_before });
  }
  if (!config.adminToken) {
    fail('STORED_RUNS_NOT_CONFIGURED', 'This deployment has no Validator admin token (VALIDATOR_ADMIN_TOKEN), so stored runs cannot be read. Nothing was read.', 503);
  }
  const fetcher = config.fetcher ?? fetch;
  const base = config.runsUrl ?? DEFAULT_VALIDATOR_RUNS_URL;
  const site = await resolveSite(input, config, fetcher);

  const build = (extra: Record<string, string>) => {
    const url = new URL(base);
    if (site.siteId) url.searchParams.set('siteId', site.siteId);
    if (site.publishedUrl) url.searchParams.set('publishedUrl', site.publishedUrl);
    for (const [key, value] of Object.entries(extra)) url.searchParams.set(key, value);
    return url;
  };
  const listExtra: Record<string, string> = { ...(input.at_or_before ? { atOrBefore: input.at_or_before } : {}), ...(input.limit ? { limit: String(input.limit) } : {}) };

  const refuse = (response: { status: number; body: Json }) => {
    if (response.status === 401 || response.status === 403 || response.status === 503) {
      fail('STORED_RUNS_NOT_AUTHORIZED', `The validation worker refused the stored runs read (HTTP ${response.status}): ${String(response.body.error ?? 'no message')}`, 502);
    }
    if (response.status === 502 && response.body.reason === 'run_unreadable') {
      fail('STORED_RUN_UNREADABLE', `The run ${String(response.body.runId ?? '')} exists in the stored list but its object could not be read now, so it is unavailable, not missing. Try again.`, 502);
    }
    if (response.status !== 200 && response.status !== 404) {
      fail('STORED_RUNS_UNAVAILABLE', `The validation worker answered HTTP ${response.status} for the stored runs read: ${String(response.body.error ?? 'no message')}`, 502);
    }
  };

  const [list, detail] = await Promise.all([
    getJson(build(listExtra), config, fetcher, 'application/json'),
    input.run_id ? getJson(build({ runId: input.run_id }), config, fetcher, 'application/json') : Promise.resolve(null),
  ]);
  if (detail) refuse(detail);
  // A run read by id that succeeded stays: a list that failed on the worker (502, for example an unreadable newest object) is reported, not fatal.
  const listFailedAlone = detail?.status === 200 && list.status === 502;
  if (!listFailedAlone) refuse(list);

  const siteId = (list.body.siteId ?? detail?.body.siteId ?? site.siteId) as string | undefined;
  const runs = Array.isArray(list.body.runs) ? (list.body.runs as Json[]) : [];
  const chosen = (detail ? (detail.status === 200 ? detail.body.run : null) : list.body.run) ?? null;
  const notes: string[] = [];
  if (listFailedAlone) notes.push(`The runs list is unavailable (the worker answered HTTP 502: ${String(list.body.error ?? 'no message')}). run is the run you asked for; runs is empty.`);
  if (list.status === 404 && runs.length === 0) notes.push(String(list.body.message ?? 'No stored Validator run was found for this site.'));
  if (detail && detail.status === 404) notes.push('No stored run has this run_id for this site. run is null.');
  if (typeof list.body.unreadable === 'number' && list.body.unreadable > 0) notes.push(`${list.body.unreadable} stored object(s) could not be read and are not in the list.`);
  if (runs.some((run) => run.workerVersion === null)) notes.push('workerVersion is null for a run whose stored object does not record it. It is known only for the run that is also the latest-result state.');
  if (input.at_or_before && !input.run_id) notes.push(`run is the latest run at or before ${input.at_or_before}.`);

  return {
    read_only: true,
    site_id: siteId ?? null,
    stored_run_count: typeof list.body.storedRunCount === 'number' ? list.body.storedRunCount : runs.length,
    runs,
    run: chosen,
    notes,
  };
}
