import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/config';
import worker from '../src/index';

// Ids are built at run time. The repo is public and holds no Airtable id, real or sample.
const id = (prefix: string, char: string) => prefix + char.repeat(14);
const BASE = id('app', 'B');
const EXPERT_TABLE = id('tbl', 'E');
const PROJECT_TABLE = id('tbl', 'P');
const MATCH_TABLE = id('tbl', 'M');
const VIEW = id('viw', 'V');
const ALLOWED = id('fld', 'A');
const HIDDEN = id('fld', 'H');
const RECORD = id('rec', 'R');
const ORIGIN = 'https://experts.webflow.com';
const KEY = 'k'.repeat(32);
const SUBMISSION = '6400000000000000001';

const schema = {
	baseId: BASE,
	expert: { tableId: EXPERT_TABLE, fields: [ALLOWED] },
	project: { tableId: PROJECT_TABLE, uidField: 'Submission UID', fields: [ALLOWED] },
	matches: { tableId: MATCH_TABLE, viewId: VIEW, uidField: 'SubmissionUID', fields: [ALLOWED] }
};
const intake = {
	submissionIdField: 'Jotform ID',
	fieldMap: {
		Email: 'q1_email',
		Industry: 'q2_industry',
		Details: 'q3_details',
		Referrer: 'q4_referrer'
	},
	emptyToNull: ['q2_industry'],
	spam: [
		{ key: 'q1_email', contains: ['blocked.example'] },
		{ key: 'q3_details', contains: ['Spam Phrase'] }
	]
};

const env = (overrides: Partial<Env> = {}): Env => ({
	AIRTABLE_TOKEN: 'test-token',
	EXPERTS_SCHEMA: JSON.stringify(schema),
	EXPERTS_INTAKE: JSON.stringify(intake),
	JOTFORM_WEBHOOK_KEY: KEY,
	ALLOWED_ORIGINS: `${ORIGIN},https://webflow.com`,
	INTAKE_MODE: 'live',
	...overrides
});

const waitUntil = vi.fn();
const ctx = { waitUntil, passThroughOnException: vi.fn() } as unknown as ExecutionContext;
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();

/** Retry waits run at once, so a retry test does not wait for real time. */
const skipDelays = () =>
	vi.spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void) => {
		run();
		return 0;
	}) as never);

const reply = (status: number, body: unknown) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const call = (path: string, init: RequestInit = {}, environment = env()) =>
	worker.fetch(
		new Request(`https://worker.example${path}`, init) as never,
		environment,
		ctx
	) as Promise<Response>;

const get = (path: string, environment?: Env, origin = ORIGIN) =>
	call(path, { headers: { origin } }, environment);

const submit = (answers: Record<string, unknown>, environment?: Env, key = KEY) => {
	const body = new FormData();
	body.set('formID', '123456789');
	body.set('submissionID', SUBMISSION);
	body.set('rawRequest', JSON.stringify(answers));
	return call(`/intake/${key}`, { method: 'POST', body }, environment);
};

const requests = () =>
	fetchMock.mock.calls.map(([url, init]) => ({
		url: new URL(url),
		method: init?.method ?? 'GET',
		body: init?.body ? JSON.parse(String(init.body)) : undefined,
		headers: init?.headers as Record<string, string>
	}));

beforeEach(() => {
	vi.stubGlobal('fetch', fetchMock);
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	fetchMock.mockReset();
	waitUntil.mockReset();
});

describe('read routes', () => {
	it('returns the project with the allowed fields only', async () => {
		fetchMock.mockResolvedValue(
			reply(200, { records: [{ id: RECORD, fields: { [ALLOWED]: 'shown', [HIDDEN]: 'secret' } }] })
		);

		const response = await get('/project?uid=1234567890123456');

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ records: [{ id: RECORD, fields: { [ALLOWED]: 'shown' } }] });
		expect(response.headers.get('access-control-allow-origin')).toBe(ORIGIN);
		expect(response.headers.get('cache-control')).toBe('no-store');

		const [request] = requests();
		expect(request.url.pathname).toBe(`/v0/${BASE}/${PROJECT_TABLE}`);
		expect(request.url.searchParams.get('filterByFormula')).toBe('{Submission UID}="1234567890123456"');
		expect(request.url.searchParams.get('returnFieldsByFieldId')).toBe('true');
		expect(request.headers.authorization).toBe('Bearer test-token');
	});

	it('reads matches through the configured view', async () => {
		fetchMock.mockResolvedValue(reply(200, { records: [] }));

		const response = await get('/matches?uid=1234567890123456');

		expect(await response.json()).toEqual({ records: [] });
		expect(requests()[0].url.pathname).toBe(`/v0/${BASE}/${MATCH_TABLE}`);
		expect(requests()[0].url.searchParams.get('view')).toBe(VIEW);
	});

	it('returns one expert with the allowed fields only', async () => {
		fetchMock.mockResolvedValue(reply(200, { id: RECORD, fields: { [ALLOWED]: 'shown', [HIDDEN]: 'secret' } }));

		const response = await get(`/expert?expertId=${RECORD}`);

		expect(await response.json()).toEqual({ id: RECORD, fields: { [ALLOWED]: 'shown' } });
		expect(requests()[0].url.pathname).toBe(`/v0/${BASE}/${EXPERT_TABLE}/${RECORD}`);
	});

	it('answers 404 for an expert that Airtable does not have', async () => {
		fetchMock.mockResolvedValue(reply(404, { error: 'NOT_FOUND' }));

		expect((await get(`/expert?expertId=${RECORD}`)).status).toBe(404);
	});

	it.each([
		['/project?uid=1" , TRUE(), "', 'invalid_uid'],
		['/project', 'invalid_uid'],
		['/matches?uid=' + 'a'.repeat(65), 'invalid_uid'],
		['/expert?expertId=not-a-record', 'invalid_expert_id']
	])('refuses %s before any Airtable call', async (path, error) => {
		const response = await get(path);

		expect(response.status).toBe(400);
		expect(await response.json()).toEqual({ error });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it.each(['https://experts.webflow.com.attacker.example', ''])(
		'refuses the origin "%s"',
		async (origin) => {
			const response = await get('/project?uid=1234567890123456', env(), origin);

			expect(response.status).toBe(403);
			expect(response.headers.get('access-control-allow-origin')).toBeNull();
			expect(fetchMock).not.toHaveBeenCalled();
		}
	);

	it('answers a preflight for an allowed origin', async () => {
		const response = await call('/project', { method: 'OPTIONS', headers: { origin: ORIGIN } });

		expect(response.status).toBe(204);
		expect(response.headers.get('access-control-allow-origin')).toBe(ORIGIN);
	});

	it('answers 429 when the rate limit is reached', async () => {
		const limit = vi.fn().mockResolvedValue({ success: false });
		const response = await get(
			'/project?uid=1234567890123456',
			env({ RATE_LIMITER: { limit } as unknown as RateLimit })
		);

		expect(response.status).toBe(429);
		expect(limit).toHaveBeenCalledWith({ key: '/project:unknown' });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('tries again one time after an Airtable server error', async () => {
		skipDelays();
		fetchMock.mockResolvedValueOnce(reply(503, {})).mockResolvedValueOnce(reply(200, { records: [] }));

		expect((await get('/project?uid=1234567890123456')).status).toBe(200);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it('hides the Airtable error from the caller', async () => {
		fetchMock.mockResolvedValue(reply(422, { error: { type: 'INVALID_FILTER', message: 'detail' } }));

		const response = await get('/project?uid=1234567890123456');

		expect(response.status).toBe(502);
		expect(await response.json()).toEqual({ error: 'upstream_error' });
	});

	it.each([
		['no schema', { EXPERTS_SCHEMA: undefined }],
		['a partial schema', { EXPERTS_SCHEMA: JSON.stringify({ ...schema, project: { tableId: PROJECT_TABLE } }) }],
		['no Airtable token', { AIRTABLE_TOKEN: undefined }]
	])('fails closed with %s', async (_label, overrides) => {
		const response = await get('/project?uid=1234567890123456', env(overrides));

		expect(response.status).toBe(503);
		expect(await response.json()).toEqual({ error: 'not_configured' });
		expect(fetchMock).not.toHaveBeenCalled();
	});
});

describe('intake', () => {
	const answers = { q1_email: 'client@example.com', q2_industry: '', q3_details: 'A new site' };
	const noRecord = () => reply(200, { records: [] });
	const written = (created = true) =>
		reply(200, {
			records: [{ id: RECORD }],
			createdRecords: created ? [RECORD] : [],
			updatedRecords: created ? [] : [RECORD]
		});

	it('creates one record from the mapped answers', async () => {
		fetchMock.mockResolvedValueOnce(noRecord()).mockResolvedValueOnce(written());

		const response = await submit(answers);

		expect(await response.json()).toEqual({ status: 'created' });
		const [lookup, write] = requests();
		expect(lookup.url.searchParams.get('filterByFormula')).toBe(`{Jotform ID}="${SUBMISSION}"`);
		expect(write.method).toBe('PATCH');
		expect(write.url.pathname).toBe(`/v0/${BASE}/${PROJECT_TABLE}`);
		expect(write.body).toEqual({
			performUpsert: { fieldsToMergeOn: ['Jotform ID'] },
			typecast: false,
			records: [
				{
					fields: {
						Email: 'client@example.com',
						Industry: null,
						Details: 'A new site',
						'Jotform ID': SUBMISSION
					}
				}
			]
		});
		// The write stays alive if Jotform closes the connection.
		expect(waitUntil).toHaveBeenCalledTimes(1);
	});

	it('does not create a second record for the same submission', async () => {
		fetchMock.mockResolvedValueOnce(reply(200, { records: [{ id: RECORD }] }));

		expect(await (await submit(answers)).json()).toEqual({ status: 'duplicate' });
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('makes no second record when another delivery wrote first', async () => {
		// The two deliveries found no record. Airtable matched this write to the record of the other one.
		fetchMock.mockResolvedValueOnce(noRecord()).mockResolvedValueOnce(written(false));

		expect(await (await submit(answers)).json()).toEqual({ status: 'duplicate' });
		expect(requests().filter((request) => request.method === 'POST')).toHaveLength(0);
	});

	it.each([
		['a blocked email', { ...answers, q1_email: 'Person@Blocked.Example' }],
		['a blocked phrase', { ...answers, q3_details: 'we sell spam phrase packages' }]
	])('skips a submission with %s', async (_label, spam) => {
		expect(await (await submit(spam)).json()).toEqual({ status: 'skipped' });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('writes nothing unless the mode is live', async () => {
		const response = await submit(answers, env({ INTAKE_MODE: undefined }));

		expect(await response.json()).toEqual({ status: 'dry_run' });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('recovers when the create fails one time', async () => {
		skipDelays();
		fetchMock
			.mockResolvedValueOnce(noRecord())
			.mockRejectedValueOnce(new Error('network'))
			.mockResolvedValueOnce(noRecord())
			.mockResolvedValueOnce(written());

		expect(await (await submit(answers)).json()).toEqual({ status: 'created' });
		expect(fetchMock).toHaveBeenCalledTimes(4);
	});

	it('waits for the Airtable cooldown after a 429', async () => {
		const timers = skipDelays();
		fetchMock
			.mockResolvedValueOnce(reply(429, { errors: 'Rate limit exceeded' }))
			.mockResolvedValueOnce(noRecord())
			.mockResolvedValueOnce(written());

		expect(await (await submit(answers)).json()).toEqual({ status: 'created' });
		const waits = timers.mock.calls.map(([, ms]) => ms);
		expect(waits).toContain(30_000);
		expect(waits).not.toContain(1000);
	});

	it('stops after a second 429', async () => {
		const timers = skipDelays();
		fetchMock
			.mockResolvedValueOnce(noRecord())
			.mockResolvedValueOnce(reply(429, {}))
			.mockResolvedValueOnce(reply(429, {}));

		expect((await submit(answers)).status).toBe(502);
		expect(fetchMock).toHaveBeenCalledTimes(3);
		expect(timers.mock.calls.filter(([, ms]) => ms === 30_000)).toHaveLength(1);
	});

	it('does not create again when the first create got through behind a timeout', async () => {
		skipDelays();
		fetchMock
			.mockResolvedValueOnce(noRecord())
			.mockRejectedValueOnce(new Error('timeout'))
			.mockResolvedValueOnce(reply(200, { records: [{ id: RECORD }] }));

		expect(await (await submit(answers)).json()).toEqual({ status: 'created' });
		expect(requests().filter((request) => request.method === 'PATCH')).toHaveLength(1);
	});

	it('reports a refused record and sends one alert without client data', async () => {
		fetchMock
			.mockResolvedValueOnce(noRecord())
			.mockResolvedValueOnce(reply(422, { error: { type: 'INVALID_VALUE_FOR_COLUMN', message: 'detail' } }))
			.mockResolvedValueOnce(reply(200, {}));

		const response = await submit(answers, env({ ALERT_WEBHOOK_URL: 'https://alerts.example/hook' }));
		await Promise.all(waitUntil.mock.calls.map(([promise]) => promise));

		expect(response.status).toBe(502);
		const alertRequest = requests()[2];
		expect(alertRequest.url.href).toBe('https://alerts.example/hook');
		expect(alertRequest.body.text).toContain(SUBMISSION);
		expect(alertRequest.body.text).toContain('INVALID_VALUE_FOR_COLUMN');
		expect(alertRequest.body.text).not.toContain('client@example.com');
	});

	it('answers a wrong key like an unknown path', async () => {
		const response = await submit(answers, env(), 'x'.repeat(32));

		expect(response.status).toBe(404);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('fails closed when the webhook key is short', async () => {
		const response = await submit(answers, env({ JOTFORM_WEBHOOK_KEY: 'short' }), 'short');

		expect(response.status).toBe(503);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('refuses a webhook from a different form', async () => {
		const response = await submit(
			answers,
			env({ EXPERTS_INTAKE: JSON.stringify({ ...intake, formId: '999' }) })
		);

		expect(response.status).toBe(403);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('refuses a body that is not a Jotform webhook', async () => {
		const response = await call(`/intake/${KEY}`, { method: 'POST', body: 'not a form' });

		expect(response.status).toBe(400);
	});
});

describe('health', () => {
	it('is ready with a full configuration', async () => {
		const response = await call('/health');

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ready: true, intakeMode: 'live', problems: [] });
	});

	it('names each missing secret and no value', async () => {
		const response = await call('/health', {}, {});

		expect(response.status).toBe(503);
		const body = (await response.json()) as { ready: boolean; problems: string[] };
		expect(body.ready).toBe(false);
		expect(body.problems).toHaveLength(5);
	});
});
