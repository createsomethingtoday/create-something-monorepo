import { describe, expect, it } from 'vitest';
import {
	THUMBNAIL_DASHBOARD_ROUTE_KEY_HEADER,
	THUMBNAIL_DASHBOARD_ROUTE_PATH,
	THUMBNAIL_DASHBOARD_ROUTE_SETTINGS,
	THUMBNAIL_JOB_SETTINGS,
	findThumbnailJobByAttempt,
	handleThumbnailDashboardRoute,
	handleThumbnailObjectRequest,
	isThumbnailDashboardRouteRequest,
	readThumbnailJob,
	readThumbnailJobFile,
	runThumbnailObjectAlarm,
	startThumbnailJob,
	thumbnailDashboardRouteKeys,
	thumbnailDashboardRouteTag,
	thumbnailFormRouteKeys,
	type ThumbnailDashboardRouteDeps,
	type ThumbnailJobDeps,
	type ThumbnailJobStorage
} from '../src/thumbnail-jobs';
import type { ThumbnailOptionsResult } from '../../../webflow-template-review-mcp/src/thumbnail-options';

const SECRET = 'dashboard-route-secret-for-tests-with-32-bytes';
const ON = { THUMBNAIL_JOBS: 'on', THUMBNAIL_DASHBOARD_ROUTE: 'on', THUMBNAIL_DASHBOARD_ROUTE_KEY: SECRET };
const HASH_KEY = 'test-hash-key';
const OWNER = 'creator@example.com';
const OTHER_OWNER = 'other@example.com';
const SITE = 'https://example-template.webflow.io/';
const URL_OF_ROUTE = `https://worker.example${THUMBNAIL_DASHBOARD_ROUTE_PATH}`;
let attempts = 0;
/** A new attempt id: a new press of the start button. */
const press = (): string => `0f8fad5b-d9cb-469f-a165-${String(++attempts).padStart(12, '0')}`;

function captured(): ThumbnailOptionsResult {
	const bytes = new Uint8Array(64);
	return {
		final_url: SITE,
		page_title: 'Example',
		capture: { method: 'joined', window: '1440x1050', load_state: 'networkidle', page_height_px: 9000, hover_start_y: 2000, duration_ms: 17_000, segments: { count: 4, png_bytes_total: 4, png_bytes_largest: 1 } },
		colours: { base: '#ffffff', accent: null },
		backgrounds: {},
		hidden_overlays: [],
		moved_elements: { main: [], hover: [] },
		files: [{ option: 'full-bleed', kind: 'main', file_name: 'example-template-full-bleed-main.webp', mime_type: 'image/webp', data: btoa(String.fromCharCode(...bytes)), quality: 88, check: { format: 'webp', width: 750, height: 995, bytes: 64, ok: true, problems: [] }, warnings: [] }]
	} as ThumbnailOptionsResult;
}

function world() {
	let now = 1_000_000_000;
	let ids = 0;
	const stores = new Map<string, Map<string, unknown>>();
	const alarms = new Map<string, number>();
	const logs: string[] = [];
	const storageOf = (name: string): ThumbnailJobStorage => {
		if (!stores.has(name)) stores.set(name, new Map());
		const map = stores.get(name)!;
		return {
			get: async <T>(key: string) => map.get(key) as T | undefined,
			put: async (entries) => void Object.entries(entries).forEach(([key, value]) => map.set(key, structuredClone(value))),
			deleteAll: async () => map.clear(),
			setAlarm: async (time) => void alarms.set(name, time)
		};
	};
	const jobDeps: ThumbnailJobDeps = {
		now: () => now,
		newJobId: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
		settings: THUMBNAIL_JOB_SETTINGS,
		hashKey: HASH_KEY,
		capture: async () => captured(),
		call: async (name, path, init) =>
			(await handleThumbnailObjectRequest(new Request(`https://internal${path}`, { method: init?.method ?? 'GET', ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) }) }), storageOf(name), jobDeps)) ?? new Response('{}', { status: 404 })
	};
	const starts: Array<{ source: string; ownerKey: string; publishedUrl: string; attemptId?: string }> = [];
	const deps = (env: unknown): ThumbnailDashboardRouteDeps => ({
		now: jobDeps.now,
		call: jobDeps.call,
		log: (line) => void logs.push(line),
		start: (input) => {
			starts.push(input);
			return startThumbnailJob(env, input, jobDeps);
		},
		replay: (input) => findThumbnailJobByAttempt(env, input, jobDeps),
		status: (input) => readThumbnailJob(input, jobDeps),
		file: (input) => readThumbnailJobFile(input, jobDeps)
	});
	return {
		logs,
		starts,
		stores,
		now: () => now,
		advance: (ms: number) => void (now += ms),
		runAlarms: async () => {
			for (const [name, time] of [...alarms]) {
				if (time > now) continue;
				alarms.delete(name);
				await runThumbnailObjectAlarm(storageOf(name), jobDeps);
			}
		},
		/**
		 * A call as the dashboard's server makes it: the envelope is signed over the request. `over`
		 * replaces parts after the signing (a changed request), or the key, to make a wrong call.
		 */
		call: async (
			body: Record<string, unknown>,
			over: { env?: unknown; key?: string | null; method?: string; tag?: string; secretOfCaller?: string; contentType?: string | null; change?: Record<string, unknown>; raw?: string; issuedAt?: number; ttlMs?: number } = {}
		) => {
			const env = over.env ?? ON;
			const keys = await thumbnailDashboardRouteKeys(over.secretOfCaller ?? SECRET);
			const issuedAt = over.issuedAt ?? now;
			const expiresAt = issuedAt + (over.ttlMs ?? 60_000);
			const text = (field: string) => (typeof body[field] === 'string' ? (body[field] as string) : '');
			const envelope = { action: body.action as 'start' | 'status' | 'file', ownerKey: text('ownerKey'), publishedUrl: text('publishedUrl'), jobId: text('jobId'), name: text('name'), attempt: text('attempt'), issuedAt, expiresAt };
			const tag = over.tag ?? (await thumbnailDashboardRouteTag(keys.signKey, envelope));
			const headers: Record<string, string> = {};
			if (over.contentType !== null) headers['Content-Type'] = over.contentType ?? 'application/json';
			const key = over.key === undefined ? keys.authKey : over.key;
			if (key !== null) headers[THUMBNAIL_DASHBOARD_ROUTE_KEY_HEADER] = key;
			const method = over.method ?? 'POST';
			const sent = over.raw ?? JSON.stringify({ ...body, tag, issuedAt, expiresAt, ...(over.change ?? {}) });
			return handleThumbnailDashboardRoute(new Request(URL_OF_ROUTE, { method, headers, ...(method === 'POST' ? { body: sent } : {}) }), env, deps(env));
		}
	};
}

const startBody = (more: Record<string, unknown> = {}) => ({ action: 'start', ownerKey: OWNER, publishedUrl: SITE, attempt: press(), ...more });
const codeOf = async (response: Response | null) => [response?.status, ((await response?.json()) as { code?: string })?.code];
const allowance = (w: ReturnType<typeof world>) => ((w.stores.get('thumbnail-dashboard-route-limit')?.get('tj:route') as unknown[]) ?? []).length;
const jobOf = async (response: Response | null) => ((await response!.json()) as { job: { jobId: string; status: string } }).job;

describe('who gets an answer from the dashboard route', () => {
	it('answers a right key, and returns null for a wrong key, no key, the secret itself, the key of the form route and another method', async () => {
		const w = world();
		expect((await w.call(startBody()))!.status).toBe(202);
		expect(await w.call(startBody(), { key: 'wrong' })).toBeNull();
		expect(await w.call(startBody(), { key: null })).toBeNull();
		expect(await w.call(startBody(), { key: SECRET })).toBeNull();
		// The same secret gives another key on the form route: one route's key does not open the other.
		expect(await w.call(startBody(), { key: (await thumbnailFormRouteKeys(SECRET)).authKey })).toBeNull();
		expect(await w.call(startBody(), { method: 'GET' })).toBeNull();
		expect(w.starts.length).toBe(1);
	});

	it('is off unless its setting is "on" and the secret has 32 bytes', async () => {
		const w = world();
		for (const env of [
			{ ...ON, THUMBNAIL_DASHBOARD_ROUTE: undefined },
			{ ...ON, THUMBNAIL_DASHBOARD_ROUTE: 'off' },
			{ ...ON, THUMBNAIL_DASHBOARD_ROUTE_KEY: undefined },
			{ ...ON, THUMBNAIL_DASHBOARD_ROUTE_KEY: 'short' }
		]) {
			expect(await w.call(startBody(), { env }), JSON.stringify(Object.keys(env))).toBeNull();
			expect(isThumbnailDashboardRouteRequest(new Request(URL_OF_ROUTE, { method: 'POST' }), env)).toBe(false);
		}
		expect(w.starts.length).toBe(0);
		// The route on and the job service off: the key holder is told, and nothing starts.
		expect(await codeOf(await w.call(startBody(), { env: { ...ON, THUMBNAIL_JOBS: undefined } }))).toEqual([404, 'DISABLED']);
		expect(allowance(w)).toBe(0);
	});

	it('logs only that the key was right or wrong, and never a key, a tag, an account or an address', async () => {
		const w = world();
		await w.call(startBody());
		await w.call(startBody(), { key: 'a-wrong-key-value' });
		await w.call(startBody(), { tag: '00' });
		expect(w.logs).toEqual(['thumbnail dashboard route: key right', 'thumbnail dashboard route: key wrong', 'thumbnail dashboard route: key right', 'thumbnail dashboard route: bad proof']);
		const keys = await thumbnailDashboardRouteKeys(SECRET);
		for (const value of [SECRET, keys.authKey, keys.signKey, OWNER, SITE]) expect(w.logs.join('\n')).not.toContain(value);
	});
});

describe('the body of a request', () => {
	it('is read with a byte limit, must be JSON, and takes only the fields of the route', async () => {
		const w = world();
		expect((await w.call(startBody(), { raw: '{}'.padEnd(5000, ' ') }))!.status).toBe(413);
		expect((await w.call(startBody(), { contentType: 'text/plain' }))!.status).toBe(415);
		for (const raw of ['null', '[]', '7', '"start"', '{not json']) expect(await codeOf(await w.call(startBody(), { raw })), raw).toEqual([400, 'BAD_REQUEST']);
		expect(await codeOf(await w.call({ ...startBody(), action: 'delete' }))).toEqual([400, 'BAD_REQUEST']);
		expect(await codeOf(await w.call(startBody(), { change: { limitKeys: ['x'] } }))).toEqual([400, 'BAD_REQUEST']);
		expect(await codeOf(await w.call(startBody(), { change: { source: 'form' } }))).toEqual([400, 'BAD_REQUEST']);
		expect(await codeOf(await w.call(startBody(), { change: { ownerKey: 7 } }))).toEqual([400, 'BAD_REQUEST']);
		expect(w.starts.length).toBe(0);
		expect(allowance(w)).toBe(0);
	});
});

describe('what a caller with the key can do', () => {
	it('starts a run as the dashboard, for the account and the address of the request', async () => {
		const w = world();
		const body = startBody();
		expect((await w.call(body))!.status).toBe(202);
		expect(w.starts).toEqual([{ source: 'dashboard', ownerKey: OWNER, publishedUrl: SITE, attemptId: body.attempt }]);
		// A start with no attempt id is taken, as the service binding takes it.
		expect((await w.call({ action: 'start', ownerKey: OTHER_OWNER, publishedUrl: 'https://other-template.webflow.io/' }))!.status).toBe(202);
		expect(w.starts[1]).toEqual({ source: 'dashboard', ownerKey: OTHER_OWNER, publishedUrl: 'https://other-template.webflow.io/' });
	});

	it('refuses a wrong tag, a tag of another secret, and a request that was changed after it was signed', async () => {
		const w = world();
		const cases: Array<[string, Record<string, unknown>, Parameters<ReturnType<typeof world>['call']>[1]?]> = [
			['wrong tag', startBody(), { tag: '00' }],
			['no tag', startBody(), { change: { tag: undefined } }],
			['tag made with another secret', startBody(), { secretOfCaller: 'another-secret-with-at-least-32-bytes-in-it', key: (await thumbnailDashboardRouteKeys(SECRET)).authKey }],
			['another account after the signing', startBody(), { change: { ownerKey: OTHER_OWNER } }],
			['another address after the signing', startBody(), { change: { publishedUrl: 'https://other-template.webflow.io/' } }],
			['another attempt after the signing', startBody(), { change: { attempt: press() } }],
			['another action after the signing', startBody(), { change: { action: 'status' } }],
			['a later end after the signing', startBody(), { change: { expiresAt: w.now() + 10 * 60_000 } }],
			['tag out of date', startBody(), { issuedAt: w.now() - 5 * 60_000 }],
			['tag from the future', startBody(), { issuedAt: w.now() + 5 * 60_000 }],
			['a life longer than 60 seconds', startBody(), { ttlMs: 10 * 60_000 }]
		];
		for (const [label, body, over] of cases) expect(await codeOf(await w.call(body, over)), label).toEqual([403, 'FORBIDDEN']);
		expect(w.starts.length).toBe(0);
		expect(allowance(w)).toBe(0);
	});

	it('refuses an owner key that is not an account, and fields that do not belong to the action', async () => {
		const w = world();
		const cases: Array<[string, Record<string, unknown>]> = [
			['the owner key of the form', startBody({ ownerKey: 'site:example-template.webflow.io' })],
			['the owner key of the form with an @', startBody({ ownerKey: 'site:a@example-template.webflow.io' })],
			['no owner key', startBody({ ownerKey: '' })],
			['an owner key that is not an email', startBody({ ownerKey: 'creator' })],
			['a very long owner key', startBody({ ownerKey: `${'a'.repeat(400)}@example.com` })],
			['a start with no address', startBody({ publishedUrl: '' })],
			['a start that names a run', startBody({ jobId: '00000000-0000-4000-8000-000000000001' })],
			['a start that names a file', startBody({ name: 'a.webp' })],
			['a start with a bad attempt id', startBody({ attempt: 'not-a-uuid' })],
			['a status with no run', { action: 'status', ownerKey: OWNER }],
			['a status that names an address', { action: 'status', ownerKey: OWNER, jobId: '00000000-0000-4000-8000-000000000001', publishedUrl: SITE }],
			['a status that names a file', { action: 'status', ownerKey: OWNER, jobId: '00000000-0000-4000-8000-000000000001', name: 'a.webp' }],
			['a file with a bad name', { action: 'file', ownerKey: OWNER, jobId: '00000000-0000-4000-8000-000000000001', name: '../secret.webp' }],
			['a file with no name', { action: 'file', ownerKey: OWNER, jobId: '00000000-0000-4000-8000-000000000001' }]
		];
		for (const [label, body] of cases) expect(await codeOf(await w.call(body)), label).toEqual([403, 'FORBIDDEN']);
		expect(w.starts.length).toBe(0);
	});

	it('passes the answer of the job service for an address that is not allowed, and holds no place for it', async () => {
		const w = world();
		expect(await codeOf(await w.call(startBody({ publishedUrl: 'https://example.com/' })))).toEqual([400, 'ADDRESS_NOT_ALLOWED']);
		expect(allowance(w)).toBe(0);
	});

	it('gives the same run for a repeat of a start, with one place of the allowance', async () => {
		const w = world();
		const body = startBody();
		const first = await jobOf(await w.call(body));
		const second = await jobOf(await w.call(body));
		expect(second.jobId).toBe(first.jobId);
		expect(allowance(w)).toBe(1);
		// The job service is asked one time: the repeat is answered from the earlier start.
		expect(w.starts.length).toBe(1);
	});

	it('gives the run of an earlier start also when the allowance is full, and for no other account', async () => {
		const w = world();
		const body = startBody();
		const first = await jobOf(await w.call(body));
		const store = w.stores.get('thumbnail-dashboard-route-limit')!;
		const places = store.get('tj:route') as Array<Record<string, unknown>>;
		store.set('tj:route', Array.from({ length: THUMBNAIL_DASHBOARD_ROUTE_SETTINGS.startsPerWindow }, (_, index) => ({ ...places[0], id: `place-${index}` })));
		const repeat = await w.call(body);
		expect(repeat!.status).toBe(202);
		expect((await jobOf(repeat)).jobId).toBe(first.jobId);
		// The same attempt id from another account is a new start: it has no earlier run, and the allowance is full.
		expect(await codeOf(await w.call({ ...body, ownerKey: OTHER_OWNER }))).toEqual([429, 'UNAVAILABLE']);
		// A new press of the same account is a new start also.
		expect(await codeOf(await w.call(startBody()))).toEqual([429, 'UNAVAILABLE']);
		expect(w.starts.length).toBe(1);
	});

	it('reads a run and its files for the account that started it, and for no other account', async () => {
		const w = world();
		const job = await jobOf(await w.call(startBody()));
		await w.runAlarms();
		const status = await w.call({ action: 'status', ownerKey: OWNER, jobId: job.jobId });
		expect(status!.status).toBe(200);
		const done = await jobOf(status);
		expect(done.status).toBe('done');
		const file = await w.call({ action: 'file', ownerKey: OWNER, jobId: job.jobId, name: 'example-template-full-bleed-main.webp' });
		expect(file!.status).toBe(200);
		expect(file!.headers.get('Content-Type')).toBe('image/webp');
		expect((await file!.arrayBuffer()).byteLength).toBe(64);
		expect(await codeOf(await w.call({ action: 'status', ownerKey: OTHER_OWNER, jobId: job.jobId }))).toEqual([404, 'EXPIRED']);
		expect(await codeOf(await w.call({ action: 'file', ownerKey: OTHER_OWNER, jobId: job.jobId, name: 'example-template-full-bleed-main.webp' }))).toEqual([404, 'EXPIRED']);
		expect(await codeOf(await w.call({ action: 'file', ownerKey: OWNER, jobId: job.jobId, name: 'no-such-file.webp' }))).toEqual([404, 'EXPIRED']);
	});

	it('stops at the allowance of the route, and a refused start gives its place back', async () => {
		const w = world();
		const limitStore = () => w.stores.get('thumbnail-dashboard-route-limit');
		// Fill the allowance without 120 captures: the count is a list of places in the limit object.
		expect((await w.call(startBody()))!.status).toBe(202);
		const places = limitStore()!.get('tj:route') as Array<Record<string, unknown>>;
		const filled = Array.from({ length: THUMBNAIL_DASHBOARD_ROUTE_SETTINGS.startsPerWindow }, (_, index) => ({ ...places[0], id: `place-${index}` }));
		limitStore()!.set('tj:route', filled);
		const refused = await w.call(startBody({ ownerKey: OTHER_OWNER, publishedUrl: 'https://other-template.webflow.io/' }));
		expect(refused!.status).toBe(429);
		expect(((await refused!.json()) as { code: string }).code).toBe('UNAVAILABLE');
		expect(w.starts.length).toBe(1);
		// The window moves on: the places are free again.
		w.advance(THUMBNAIL_DASHBOARD_ROUTE_SETTINGS.windowMs + 1000);
		expect((await w.call(startBody({ ownerKey: OTHER_OWNER, publishedUrl: 'https://other-template.webflow.io/' })))!.status).toBe(202);
	});
});
