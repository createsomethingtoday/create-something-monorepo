import { describe, expect, it } from 'vitest';
import {
	THUMBNAIL_FORM_ROUTE_KEY_HEADER,
	THUMBNAIL_FORM_ROUTE_PATH,
	THUMBNAIL_FORM_ROUTE_SETTINGS,
	THUMBNAIL_JOB_SETTINGS,
	constantTimeEqual,
	handleThumbnailFormRoute,
	handleThumbnailObjectRequest,
	readThumbnailJob,
	readThumbnailJobFile,
	runThumbnailObjectAlarm,
	siteOfReceipt,
	startThumbnailJob,
	thumbnailFormRouteKeys,
	thumbnailFormRouteTag,
	type ThumbnailFormRouteDeps,
	type ThumbnailJobDeps,
	type ThumbnailJobStorage
} from '../src/thumbnail-jobs';
import type { ThumbnailOptionsResult } from '../../../webflow-template-review-mcp/src/thumbnail-options';

const SECRET = 'route-secret-for-tests-with-32-bytes-or-more';
const ON = { THUMBNAIL_JOBS: 'on', THUMBNAIL_FORM_ROUTE: 'on', THUMBNAIL_FORM_ROUTE_KEY: SECRET };
const SITE = 'https://example-template.webflow.io/';
const URL_OF_ROUTE = `https://worker.example${THUMBNAIL_FORM_ROUTE_PATH}`;

/** A receipt as the form makes it: base64url claims, a dot, the form's own signature (not read by the Worker). */
function receiptFor(normalizedUrl: string, nowMs: number, over: Record<string, unknown> = {}): string {
	const claims = { version: 1, normalizedUrl, issuedAt: nowMs, expiresAt: nowMs + 60 * 60_000, gsapDetected: false, validatorPassed: true, ...over };
	const encoded = btoa(JSON.stringify(claims)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
	return `${encoded}.form-signature`;
}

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
		capture: async () => captured(),
		call: async (name, path, init) =>
			(await handleThumbnailObjectRequest(new Request(`https://internal${path}`, { method: init?.method ?? 'GET', ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) }) }), storageOf(name), jobDeps)) ?? new Response('{}', { status: 404 })
	};
	const starts: Array<{ ownerKey: string; publishedUrl: string; alsoCountFor: string[] }> = [];
	const deps = (env: unknown): ThumbnailFormRouteDeps => ({
		now: jobDeps.now,
		call: jobDeps.call,
		log: (line) => void logs.push(line),
		start: (input) => {
			starts.push(input);
			return startThumbnailJob(env, input, jobDeps);
		},
		status: (input) => readThumbnailJob(input, jobDeps),
		file: (input) => readThumbnailJobFile(input, jobDeps)
	});
	return {
		logs,
		starts,
		jobDeps,
		now: () => now,
		advance: (ms: number) => void (now += ms),
		runAlarms: async () => {
			for (const [name, time] of [...alarms]) {
				if (time > now) continue;
				alarms.delete(name);
				await runThumbnailObjectAlarm(storageOf(name), jobDeps);
			}
		},
		/** A call as the form's server makes it. `over` replaces parts to make a wrong call. */
		call: async (
			body: Record<string, unknown>,
			over: { env?: unknown; key?: string | null; method?: string; path?: string; tag?: string; secretOfCaller?: string } = {}
		) => {
			const env = over.env ?? ON;
			const keys = await thumbnailFormRouteKeys(over.secretOfCaller ?? SECRET);
			const owners = Array.isArray(body.ownerAccounts) ? [...(body.ownerAccounts as string[])].map((e) => e.trim().toLowerCase()).sort() : [];
			const tag = over.tag ?? (typeof body.receipt === 'string' ? await thumbnailFormRouteTag(keys.receiptKey, body.receipt, owners) : '');
			const headers: Record<string, string> = { 'Content-Type': 'application/json' };
			const key = over.key === undefined ? keys.authKey : over.key;
			if (key !== null) headers[THUMBNAIL_FORM_ROUTE_KEY_HEADER] = key;
			const method = over.method ?? 'POST';
			return handleThumbnailFormRoute(
				new Request(over.path ? `https://worker.example${over.path}` : URL_OF_ROUTE, { method, headers, ...(method === 'POST' ? { body: JSON.stringify({ ...body, tag }) } : {}) }),
				env,
				deps(env)
			);
		}
	};
}

const startBody = (w: ReturnType<typeof world>, site = SITE, more: Record<string, unknown> = {}) => ({ action: 'start', url: site, receipt: receiptFor(site, w.now()), ...more });

describe('who gets an answer from the form route', () => {
	it('answers a right key, and returns null (the Worker then answers as for an unknown path) for a wrong key, no key, another method and another path', async () => {
		const w = world();
		expect((await w.call(startBody(w)))!.status).toBe(202);
		expect(await w.call(startBody(w), { key: 'wrong' })).toBeNull();
		expect(await w.call(startBody(w), { key: null })).toBeNull();
		expect(await w.call(startBody(w), { key: '' })).toBeNull();
		// The secret itself is not the key: the header carries a value made from it.
		expect(await w.call(startBody(w), { key: SECRET })).toBeNull();
		expect(await w.call(startBody(w), { method: 'GET' })).toBeNull();
		expect(await w.call(startBody(w), { path: '/thumbnail-jobs/dashboard' })).toBeNull();
		expect(w.starts.length).toBe(1);
	});

	it('is off unless its setting is "on" and the secret has 32 bytes: a right key then also gets null', async () => {
		const w = world();
		for (const env of [
			{ ...ON, THUMBNAIL_FORM_ROUTE: undefined },
			{ ...ON, THUMBNAIL_FORM_ROUTE: 'off' },
			{ ...ON, THUMBNAIL_FORM_ROUTE_KEY: undefined },
			{ ...ON, THUMBNAIL_FORM_ROUTE_KEY: 'short' }
		]) {
			expect(await w.call(startBody(w), { env }), JSON.stringify(Object.keys(env))).toBeNull();
		}
		expect(w.starts.length).toBe(0);
		// The route on and the job service off: the key holder is told, and nothing starts.
		const off = await w.call(startBody(w), { env: { ...ON, THUMBNAIL_JOBS: undefined } });
		expect(off!.status).toBe(404);
		expect(await off!.json()).toMatchObject({ ok: false, code: 'DISABLED' });
	});

	it('logs only that the key was right or wrong, and never a key, a receipt or a tag', async () => {
		const w = world();
		const body = startBody(w);
		await w.call(body);
		await w.call(body, { key: 'a-wrong-key-value' });
		await w.call(body, { key: null });
		expect(w.logs).toEqual(['thumbnail form route: key right', 'thumbnail form route: key wrong', 'thumbnail form route: key wrong']);
		const keys = await thumbnailFormRouteKeys(SECRET);
		for (const secretValue of [SECRET, keys.authKey, keys.receiptKey, body.receipt, 'a-wrong-key-value']) expect(w.logs.join('\n')).not.toContain(secretValue);
	});

	it('compares in constant time: equal only for the same text, for any length', async () => {
		expect(await constantTimeEqual('abc', 'abc')).toBe(true);
		expect(await constantTimeEqual('abc', 'abd')).toBe(false);
		expect(await constantTimeEqual('', 'abc')).toBe(false);
		expect(await constantTimeEqual('abc', 'abcabc')).toBe(false);
	});
});

describe('what a caller with the key can start', () => {
	it('starts only the site of the receipt: the home page, with the site as owner key', async () => {
		const w = world();
		const site = 'https://example-template.webflow.io/pricing';
		const response = await w.call({ action: 'start', url: site, receipt: receiptFor(site, w.now()) });
		expect(response!.status).toBe(202);
		expect(w.starts).toEqual([{ source: 'form', ownerKey: 'site:example-template.webflow.io', publishedUrl: 'https://example-template.webflow.io/', alsoCountFor: [] }]);
	});

	it('refuses a receipt for another site, an old receipt, a failed Validator check, a longer life, another host, and a wrong or missing tag', async () => {
		const w = world();
		const cases: Array<[string, Record<string, unknown>, { tag?: string; secretOfCaller?: string }?]> = [
			['the request names another site than the receipt', { action: 'start', url: 'https://other-template.webflow.io/', receipt: receiptFor(SITE, w.now()) }],
			['no site named', { action: 'start', receipt: receiptFor(SITE, w.now()) }],
			['receipt out of date', { action: 'start', url: SITE, receipt: receiptFor(SITE, w.now() - 61 * 60_000) }],
			['receipt from the future', { action: 'start', url: SITE, receipt: receiptFor(SITE, w.now() + 10 * 60_000) }],
			['Validator check not passed', { action: 'start', url: SITE, receipt: receiptFor(SITE, w.now(), { validatorPassed: false }) }],
			['life longer than the form gives', { action: 'start', url: SITE, receipt: receiptFor(SITE, w.now(), { expiresAt: w.now() + 24 * 60 * 60_000 }) }],
			['not a webflow.io site', { action: 'start', url: 'https://example.com/', receipt: receiptFor('https://example.com/', w.now()) }],
			['http', { action: 'start', url: 'http://example-template.webflow.io/', receipt: receiptFor('http://example-template.webflow.io/', w.now()) }],
			['no receipt', { action: 'start', url: SITE }],
			['not a receipt', { action: 'start', url: SITE, receipt: 'abc' }],
			['wrong tag', startBody(w), { tag: '00' }],
			['no tag', startBody(w), { tag: '' }],
			['tag made with another secret', startBody(w), { key: undefined, secretOfCaller: undefined, tag: await thumbnailFormRouteTag((await thumbnailFormRouteKeys('another-secret-with-32-bytes-or-more-xx')).receiptKey, receiptFor(SITE, w.now()), []) }],
			['owner accounts that the tag does not cover', { ...startBody(w), ownerAccounts: ['creator@example.com'] }, { tag: await thumbnailFormRouteTag((await thumbnailFormRouteKeys(SECRET)).receiptKey, receiptFor(SITE, w.now()), []) }],
			['an owner account that is a site key', { ...startBody(w), ownerAccounts: ['site:other-template.webflow.io'] }],
			['too many owner accounts', { ...startBody(w), ownerAccounts: ['a@example.com', 'b@example.com', 'c@example.com', 'd@example.com'] }]
		];
		for (const [label, body, over] of cases) {
			const response = await w.call(body, over ?? {});
			expect(response!.status, label).toBe(409);
			expect(await response!.json(), label).toMatchObject({ ok: false, code: 'VALIDATION_STALE' });
		}
		expect(w.starts.length).toBe(0);
		expect(siteOfReceipt(receiptFor(SITE, 5_000), 5_000)).toBe('example-template.webflow.io');
	});

	it('takes only start, status and file, and a small JSON body', async () => {
		const w = world();
		expect((await w.call({ ...startBody(w), action: 'delete' }))!.status).toBe(400);
		expect((await w.call({ ...startBody(w), padding: 'x'.repeat(THUMBNAIL_FORM_ROUTE_SETTINGS.maxBodyBytes) }))!.status).toBe(400);
		expect(w.starts.length).toBe(0);
	});

	it('runs a job to the end and reads its state and files with a receipt for that site only', async () => {
		const w = world();
		const started = (await (await w.call(startBody(w)))!.json()) as { job: { jobId: string } };
		await w.runAlarms();
		const receipt = receiptFor(SITE, w.now());
		const status = await w.call({ action: 'status', url: SITE, receipt, jobId: started.job.jobId });
		expect(await status!.json()).toMatchObject({ ok: true, job: { status: 'done' } });
		const file = await w.call({ action: 'file', url: SITE, receipt, jobId: started.job.jobId, name: 'example-template-full-bleed-main.webp' });
		expect(file!.headers.get('Content-Type')).toBe('image/webp');
		expect((await file!.arrayBuffer()).byteLength).toBe(64);
		// A receipt for another site reads nothing of this run.
		const other = 'https://other-template.webflow.io/';
		const otherReceipt = receiptFor(other, w.now());
		expect((await w.call({ action: 'status', url: other, receipt: otherReceipt, jobId: started.job.jobId }))!.status).toBe(404);
		expect((await w.call({ action: 'file', url: other, receipt: otherReceipt, jobId: started.job.jobId, name: 'example-template-full-bleed-main.webp' }))!.status).toBe(404);
		expect((await w.call({ action: 'file', url: SITE, receipt, jobId: started.job.jobId, name: '../tj:state' }))!.status).toBe(404);
	});
});

describe('the start limit of the route', () => {
	it(`stops start ${THUMBNAIL_FORM_ROUTE_SETTINGS.startsPerWindow + 1} in one window for all sites together, counts bad receipts, leaves status alone, and opens again after the window`, async () => {
		const w = world();
		for (let index = 0; index < THUMBNAIL_FORM_ROUTE_SETTINGS.startsPerWindow; index += 1) {
			// Most starts carry a bad receipt: they count for the route and start nothing.
			const response = await w.call(index === 0 ? startBody(w) : { action: 'start', url: SITE, receipt: 'bad' });
			expect(response!.status, `start ${index + 1}`).toBe(index === 0 ? 202 : 409);
		}
		const refused = await w.call(startBody(w, 'https://other-template.webflow.io/'));
		expect(refused!.status).toBe(429);
		expect(await refused!.json()).toMatchObject({ ok: false, code: 'ROUTE_LIMIT_REACHED' });
		expect(w.starts.length).toBe(1);
		// A wrong key takes nothing from the count and still looks like no route.
		expect(await w.call(startBody(w), { key: 'wrong' })).toBeNull();
		expect((await w.call({ action: 'status', url: SITE, receipt: receiptFor(SITE, w.now()), jobId: '00000000-0000-4000-8000-000000000001' }))!.status).toBe(200);
		w.advance(THUMBNAIL_FORM_ROUTE_SETTINGS.windowMs);
		expect((await w.call(startBody(w, 'https://other-template.webflow.io/')))!.status).toBe(202);
	});
});

describe('the owner count', () => {
	const dashboard = (w: ReturnType<typeof world>, site: string) => startThumbnailJob(ON, { source: 'dashboard', ownerKey: 'Creator@Example.com', publishedUrl: site }, w.jobDeps);
	const site = (index: number) => `https://template-${index}.webflow.io/`;

	it('counts a form run for the owner account of the listing, in the counter that the dashboard uses', async () => {
		const w = world();
		// 3 form runs and 2 dashboard runs of one creator, each on another site: 5 in total.
		for (let run = 0; run < 5; run += 1) {
			if (run % 2 === 0) expect((await w.call(startBody(w, site(run), { ownerAccounts: ['creator@example.com'] })))!.status, `run ${run + 1}`).toBe(202);
			else expect((await dashboard(w, site(run))).ok, `run ${run + 1}`).toBe(true);
			await w.runAlarms();
			w.advance(60_000);
		}
		expect(await dashboard(w, site(7))).toMatchObject({ ok: false, code: 'LIMIT_REACHED' });
		const refused = await w.call(startBody(w, site(8), { ownerAccounts: [' Creator@Example.com '] }));
		expect(refused!.status).toBe(429);
		expect(await refused!.json()).toMatchObject({ ok: false, code: 'LIMIT_REACHED' });
	});

	it('counts for the site only when the site has no listing: the account of another run is not touched', async () => {
		const w = world();
		for (let run = 0; run < 5; run += 1) {
			expect((await w.call(startBody(w, site(run))))!.status).toBe(202);
			await w.runAlarms();
			w.advance(60_000);
		}
		expect((await dashboard(w, site(9))).ok).toBe(true);
	});
});
