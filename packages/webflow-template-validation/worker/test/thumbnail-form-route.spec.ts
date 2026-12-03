import { describe, expect, it } from 'vitest';
import {
	THUMBNAIL_FORM_ROUTE_FIELDS,
	THUMBNAIL_FORM_ROUTE_KEY_HEADER,
	THUMBNAIL_FORM_ROUTE_PATH,
	THUMBNAIL_FORM_ROUTE_SETTINGS,
	THUMBNAIL_JOB_SETTINGS,
	constantTimeEqual,
	findThumbnailJobByAttempt,
	handleThumbnailFormRoute,
	handleThumbnailObjectRequest,
	isThumbnailFormRouteRequest,
	readThumbnailJob,
	readThumbnailJobFile,
	runThumbnailObjectAlarm,
	siteOfReceipt,
	startThumbnailJob,
	thumbnailFormRouteEnvelopeText,
	thumbnailFormRouteKeys,
	thumbnailOwnerHash,
	thumbnailFormRouteTag,
	type ThumbnailFormRouteDeps,
	type ThumbnailJobDeps,
	type ThumbnailJobStorage
} from '../src/thumbnail-jobs';
import type { ThumbnailOptionsResult } from '../../../webflow-template-review-mcp/src/thumbnail-options';

const SECRET = 'route-secret-for-tests-with-32-bytes-or-more';
const ON = { THUMBNAIL_JOBS: 'on', THUMBNAIL_FORM_ROUTE: 'on', THUMBNAIL_FORM_ROUTE_KEY: SECRET };
const HASH_KEY = 'test-hash-key';
const ATTEMPT = '0f8fad5b-d9cb-469f-a165-70867728950e';
let attempts = 0;
/** A new attempt id: a new press of the start button. */
const press = (): string => `0f8fad5b-d9cb-469f-a165-${String(++attempts).padStart(12, '0')}`;
const SITE = 'https://example-template.webflow.io/';
const OTHER = 'https://other-template.webflow.io/';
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
		hashKey: HASH_KEY,
		capture: async () => captured(),
		call: async (name, path, init) =>
			(await handleThumbnailObjectRequest(new Request(`https://internal${path}`, { method: init?.method ?? 'GET', ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) }) }), storageOf(name), jobDeps)) ?? new Response('{}', { status: 404 })
	};
	const starts: Array<{ ownerKey: string; publishedUrl: string; attemptId: string }> = [];
	const deps = (env: unknown): ThumbnailFormRouteDeps => ({
		now: jobDeps.now,
		call: jobDeps.call,
		log: (line) => void logs.push(line),
		siteHash: async (host) => `hash-of-${host}`,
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
		stores,
		/**
		 * A call as the form's server makes it: the envelope is signed over the request. `over` replaces
		 * parts after the signing (a changed request), or the key, to make a wrong call.
		 */
		call: async (
			body: Record<string, unknown>,
			over: { env?: unknown; key?: string | null; method?: string; path?: string; tag?: string; secretOfCaller?: string; contentType?: string | null; change?: Record<string, unknown>; raw?: string; issuedAt?: number; ttlMs?: number } = {}
		) => {
			const env = over.env ?? ON;
			const keys = await thumbnailFormRouteKeys(over.secretOfCaller ?? SECRET);
			const issuedAt = over.issuedAt ?? now;
			const expiresAt = issuedAt + (over.ttlMs ?? 60_000);
			const action = body.action as 'start' | 'status' | 'file';
			const envelope = { action, receipt: String(body.receipt ?? ''), jobId: String(body.jobId ?? ''), name: String(body.name ?? ''), attempt: String(body.attempt ?? ''), issuedAt, expiresAt };
			const tag = over.tag ?? (await thumbnailFormRouteTag(keys.receiptKey, envelope));
			const headers: Record<string, string> = {};
			if (over.contentType !== null) headers['Content-Type'] = over.contentType ?? 'application/json';
			const key = over.key === undefined ? keys.authKey : over.key;
			if (key !== null) headers[THUMBNAIL_FORM_ROUTE_KEY_HEADER] = key;
			const method = over.method ?? 'POST';
			const sent = over.raw ?? JSON.stringify({ ...body, tag, issuedAt, expiresAt, ...(over.change ?? {}) });
			return handleThumbnailFormRoute(
				new Request(over.path ? `https://worker.example${over.path}` : URL_OF_ROUTE, { method, headers, ...(method === 'POST' ? { body: sent } : {}) }),
				env,
				deps(env)
			);
		}
	};
}

const startBody = (w: ReturnType<typeof world>, site = SITE, more: Record<string, unknown> = {}) => ({ action: 'start', url: site, receipt: receiptFor(site, w.now()), attempt: press(), ...more });
const codeOf = async (response: Response | null) => [response?.status, ((await response?.json()) as { code?: string })?.code];
const allowance = (w: ReturnType<typeof world>) => ((w.stores.get('thumbnail-form-route-limit')?.get('tj:route') as unknown[]) ?? []).length;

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
			expect(isThumbnailFormRouteRequest(new Request(URL_OF_ROUTE, { method: 'POST' }), env)).toBe(false);
		}
		expect(w.starts.length).toBe(0);
		// The route on and the job service off: the key holder is told, and nothing starts.
		expect(await codeOf(await w.call(startBody(w), { env: { ...ON, THUMBNAIL_JOBS: undefined } }))).toEqual([404, 'DISABLED']);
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

describe('the body of a request', () => {
	it('is not read at all for a wrong key, and is read with a byte limit for a right one', async () => {
		const w = world();
		let pulled = 0;
		const endless = () =>
			new ReadableStream<Uint8Array>({
				pull(controller) {
					pulled += 1;
					controller.enqueue(new Uint8Array(4096).fill(120));
				}
			});
		const keys = await thumbnailFormRouteKeys(SECRET);
		const send = (key: string) =>
			handleThumbnailFormRoute(
				new Request(URL_OF_ROUTE, { method: 'POST', headers: { 'Content-Type': 'application/json', [THUMBNAIL_FORM_ROUTE_KEY_HEADER]: key }, body: endless(), duplex: 'half' } as RequestInit),
				ON,
				{ now: w.now, call: w.jobDeps.call, log: () => undefined, siteHash: async (host) => host, start: async () => ({ ok: false, code: 'UNAVAILABLE', message: '' }), replay: async () => null, status: async () => null, file: async () => null }
			);
		expect(await send('wrong')).toBeNull();
		expect(pulled).toBeLessThanOrEqual(1);
		pulled = 0;
		const tooLarge = await send(keys.authKey);
		expect(tooLarge!.status).toBe(413);
		// 16 KiB in pieces of 4 KiB: the read stops right after the limit, the stream is not read to its end.
		expect(pulled).toBeLessThanOrEqual(THUMBNAIL_FORM_ROUTE_SETTINGS.maxBodyBytes / 4096 + 3);
		// A declared length over the limit is refused with no read.
		expect((await w.call(startBody(w), { raw: '{}'.padEnd(20_000, ' ') }))!.status).toBe(413);
	});

	it('must be JSON by its media type, and a JSON object by its value', async () => {
		const w = world();
		expect((await w.call(startBody(w), { contentType: 'text/plain' }))!.status).toBe(415);
		expect((await w.call(startBody(w), { contentType: null }))!.status).toBe(415);
		for (const raw of ['null', '[]', '[{"action":"start"}]', '7', '"start"', 'true']) expect(await codeOf(await w.call(startBody(w), { raw })), raw).toEqual([400, 'BAD_REQUEST']);
		expect((await w.call(startBody(w), { raw: '{not json' }))!.status).toBe(400);
		expect((await w.call({ ...startBody(w), action: 'delete' }))!.status).toBe(400);
		expect(w.starts.length).toBe(0);
		expect(allowance(w)).toBe(0);
	});
});

describe('what a caller with the key can start', () => {
	it('starts only the site of the receipt: the home page, with the site as owner key', async () => {
		const w = world();
		const site = 'https://example-template.webflow.io/pricing';
		const response = await w.call({ action: 'start', url: site, receipt: receiptFor(site, w.now()), attempt: ATTEMPT });
		expect(response!.status).toBe(202);
		expect(w.starts).toEqual([{ source: 'form', ownerKey: 'site:example-template.webflow.io', publishedUrl: 'https://example-template.webflow.io/', attemptId: ATTEMPT }]);
	});

	it('refuses a receipt for another site, an old receipt, a failed Validator check, a longer life, another host, and a wrong or missing tag', async () => {
		const w = world();
		const good = () => startBody(w);
		const cases: Array<[string, Record<string, unknown>, Parameters<ReturnType<typeof world>['call']>[1]?]> = [
			['the request names another site than the receipt', { ...good(), url: 'https://other-template.webflow.io/' }],
			['no site named', { ...good(), url: undefined }],
			['receipt out of date', { ...good(), receipt: receiptFor(SITE, w.now() - 61 * 60_000) }],
			['receipt from the future', { ...good(), receipt: receiptFor(SITE, w.now() + 10 * 60_000) }],
			['Validator check not passed', { ...good(), receipt: receiptFor(SITE, w.now(), { validatorPassed: false }) }],
			['life longer than the form gives', { ...good(), receipt: receiptFor(SITE, w.now(), { expiresAt: w.now() + 24 * 60 * 60_000 }) }],
			['not a webflow.io site', { ...good(), url: 'https://example.com/', receipt: receiptFor('https://example.com/', w.now()) }],
			['http', { ...good(), url: 'http://example-template.webflow.io/', receipt: receiptFor('http://example-template.webflow.io/', w.now()) }],
			['no receipt', { ...good(), receipt: undefined }],
			['not a receipt', { ...good(), receipt: 'abc' }],
			['wrong tag', good(), { tag: '00' }],
			['no tag', good(), { tag: '' }],
			['tag made with another secret', good(), { change: {}, tag: 'f'.repeat(64) }],
			['a start with no attempt id', { ...good(), attempt: undefined }],
			['a start with an attempt id that is not an id', { ...good(), attempt: '../x' }]
		];
		for (const [label, body, over] of cases) expect(await codeOf(await w.call(body, over ?? {})), label).toEqual([409, 'VALIDATION_STALE']);
		expect(w.starts.length).toBe(0);
		// None of these took a place of the start allowance.
		expect(allowance(w)).toBe(0);
		expect(siteOfReceipt(receiptFor(SITE, 5_000), 5_000)).toBe('example-template.webflow.io');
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
		expect((await w.call({ action: 'file', url: SITE, receipt, jobId: started.job.jobId, name: '../tj:state' }))!.status).toBe(409);
	});
});

describe('one signed request is good for one thing', () => {
	it('refuses a request that was changed after it was signed: the action, the run, the file, the attempt, the times', async () => {
		const w = world();
		const started = (await (await w.call(startBody(w)))!.json()) as { job: { jobId: string } };
		await w.runAlarms();
		const receipt = receiptFor(SITE, w.now());
		const read = { action: 'status', url: SITE, receipt, jobId: started.job.jobId };
		const otherJob = '22222222-2222-4222-8222-222222222222';
		const cases: Array<[string, Record<string, unknown>, Record<string, unknown>]> = [
			['a read used as a start', read, { action: 'start', jobId: undefined, attempt: ATTEMPT }],
			['a read used as a start, with the run left in', read, { action: 'start' }],
			['a read of one run used for another run', read, { jobId: otherJob }],
			['a read of the state used for a file', read, { action: 'file', name: 'example-template-full-bleed-main.webp' }],
			['a file read used for another file', { ...read, action: 'file', name: 'example-template-full-bleed-main.webp' }, { name: 'example-template-full-bleed-hover.webp' }],
			['a start with another attempt id', startBody(w, OTHER), { attempt: '33333333-3333-4333-8333-333333333333' }],
			['a start used as a read', startBody(w, OTHER), { action: 'status', jobId: started.job.jobId, attempt: undefined }],
			['a longer life than was signed', read, { expiresAt: w.now() + 3_600_000 }],
			['another receipt than was signed', read, { receipt: receiptFor(SITE, w.now() - 1_000) }]
		];
		for (const [label, body, change] of cases) expect(await codeOf(await w.call(body, { change })), label).toEqual([409, 'VALIDATION_STALE']);
		expect(w.starts.length).toBe(1);
	});

	it('refuses a tag after its 60 seconds, a tag with a longer life, and a tag from the future', async () => {
		const w = world();
		const body = startBody(w);
		expect(await codeOf(await w.call(body, { issuedAt: w.now() - 61_000 }))).toEqual([409, 'VALIDATION_STALE']);
		expect(await codeOf(await w.call(body, { ttlMs: THUMBNAIL_FORM_ROUTE_SETTINGS.tagTtlMs + 1 }))).toEqual([409, 'VALIDATION_STALE']);
		expect(await codeOf(await w.call(body, { issuedAt: w.now() + THUMBNAIL_FORM_ROUTE_SETTINGS.tagSkewMs + 1_000 }))).toEqual([409, 'VALIDATION_STALE']);
		expect((await w.call(body, { issuedAt: w.now() - 30_000 }))!.status).toBe(202);
	});

	it('gives the same run for a copy of a whole start request: no second run, no second count, no second place', async () => {
		const w = world();
		const body = startBody(w);
		const first = (await (await w.call(body))!.json()) as { job: { jobId: string } };
		const copy = await w.call(body);
		expect(copy!.status).toBe(202);
		expect(((await copy!.json()) as { job: { jobId: string } }).job.jobId).toBe(first.job.jobId);
		await w.runAlarms();
		const later = (await (await w.call(body))!.json()) as { job: { jobId: string; status: string } };
		expect([later.job.jobId, later.job.status]).toEqual([first.job.jobId, 'done']);
		expect(allowance(w)).toBe(1);
		// The site still has 4 of its 5 runs.
		for (let run = 0; run < THUMBNAIL_JOB_SETTINGS.runsPerCreator - 1; run += 1) {
			w.advance(1_000);
			expect((await w.call(startBody(w)))!.status, `run ${run + 2}`).toBe(202);
			await w.runAlarms();
		}
	});
});

describe('the counts of the route', () => {
	it('takes a place of the shared allowance only for a start that is admitted', async () => {
		const w = world();
		// One site that is refused again and again: a run in progress, then its limit. No place is used up.
		expect((await w.call(startBody(w)))!.status).toBe(202);
		expect(allowance(w)).toBe(1);
		for (let index = 0; index < 5; index += 1) expect(await codeOf(await w.call(startBody(w)))).toEqual([429, 'RUN_IN_PROGRESS']);
		expect(allowance(w)).toBe(1);
		// Another site starts as usual while the first one is being refused.
		expect((await w.call(startBody(w, OTHER)))!.status).toBe(202);
		expect(allowance(w)).toBe(2);
	});

	it(`answers a site at once after ${THUMBNAIL_FORM_ROUTE_SETTINGS.refusedPerSite} refused starts, with no further work, and does not hold other sites back`, async () => {
		const w = world();
		expect((await w.call(startBody(w)))!.status).toBe(202);
		for (let index = 0; index < THUMBNAIL_FORM_ROUTE_SETTINGS.refusedPerSite; index += 1) await w.call(startBody(w));
		const before = w.starts.length;
		const held = await w.call(startBody(w));
		expect(await codeOf(held)).toEqual([429, 'RUN_IN_PROGRESS']);
		// The service was not asked again for that site.
		expect(w.starts.length).toBe(before);
		expect((await w.call(startBody(w, OTHER)))!.status).toBe(202);
		// The count has a window: after it, the site can start again.
		await w.runAlarms();
		w.advance(THUMBNAIL_FORM_ROUTE_SETTINGS.windowMs + 1);
		expect((await w.call(startBody(w)))!.status).toBe(202);
	});

	it(`stops admitted start ${THUMBNAIL_FORM_ROUTE_SETTINGS.startsPerWindow + 1} in one window for all sites together, leaves reads alone, and opens again after the window`, async () => {
		const w = world();
		for (let index = 0; index < THUMBNAIL_FORM_ROUTE_SETTINGS.startsPerWindow; index += 1) {
			expect((await w.call(startBody(w, `https://site-${index}.webflow.io/`)))!.status, `start ${index + 1}`).toBe(202);
			await w.runAlarms();
			w.advance(1_000);
		}
		// Bad proofs and refused starts in between took nothing: exactly 60 places are held.
		for (let index = 0; index < 30; index += 1) await w.call(startBody(w), { tag: '00' });
		expect(allowance(w)).toBe(THUMBNAIL_FORM_ROUTE_SETTINGS.startsPerWindow);
		expect(await codeOf(await w.call(startBody(w, 'https://one-more.webflow.io/')))).toEqual([429, 'ROUTE_LIMIT_REACHED']);
		expect(await w.call(startBody(w), { key: 'wrong' })).toBeNull();
		expect((await w.call({ action: 'status', url: SITE, receipt: receiptFor(SITE, w.now()), jobId: '00000000-0000-4000-8000-000000000001' }))!.status).toBe(404);
		w.advance(THUMBNAIL_FORM_ROUTE_SETTINGS.windowMs);
		expect((await w.call(startBody(w, 'https://one-more.webflow.io/')))!.status).toBe(202);
	});

	it('counts requests with a bad proof apart, in a fixed number of time buckets: one log line at the threshold, a count that stops, and a stored value that does not grow', async () => {
		const w = world();
		const S = THUMBNAIL_FORM_ROUTE_SETTINGS;
		const stored = () => w.stores.get('thumbnail-form-route-bad-proof');
		const size = () => JSON.stringify([...(stored()?.entries() ?? [])]).length;
		const bad = async (count: number) => {
			for (let index = 0; index < count; index += 1) await w.call(startBody(w), { tag: '00' });
		};
		await bad(S.badProofAlarm + 5);
		expect(w.logs.filter((line) => line.includes('bad proof')).length).toBe(1);
		expect(allowance(w)).toBe(0);
		// No list with one entry for each request (the old code kept one, with a new id each time).
		expect(stored()?.get('tj:route')).toBeUndefined();
		const sizeAtThreshold = size();
		// Many more, spread over the hour. The value keeps its size: a few buckets, each a number.
		for (let step = 0; step < 10; step += 1) {
			await bad(120);
			w.advance(S.badProofBucketMs);
		}
		const tally = stored()!.get('tj:tally') as { counts: Record<string, number> };
		expect(Object.keys(tally.counts).length).toBeLessThanOrEqual(S.badProofBuckets);
		expect(Object.values(tally.counts).reduce((sum, value) => sum + value, 0)).toBe(S.badProofCap);
		expect(size()).toBeLessThan(sizeAtThreshold + 200);
		// At the cap nothing is written any more, and the answer is the same refusal.
		const before = JSON.stringify(tally);
		expect(await codeOf(await w.call(startBody(w), { tag: '00' }))).toEqual([409, 'VALIDATION_STALE']);
		expect(JSON.stringify(stored()!.get('tj:tally'))).toBe(before);
		// Still one log line for this window, and no place of the start allowance was taken.
		expect(w.logs.filter((line) => line.includes('bad proof')).length).toBe(1);
		expect(allowance(w)).toBe(0);
		// A good start is not held back by all of this.
		expect((await w.call(startBody(w)))!.status).toBe(202);
		// After the window the count is empty again (the object deletes itself), and a new window can report again.
		w.advance(S.badProofBucketMs * S.badProofBuckets + 2_000);
		await w.runAlarms();
		expect(stored()?.get('tj:tally')).toBeUndefined();
		await bad(S.badProofAlarm);
		expect(w.logs.filter((line) => line.includes('bad proof')).length).toBe(2);
	});

	it('gives a repeat of an earlier start its run also when the gates of the route are full', async () => {
		const w = world();
		const first = startBody(w);
		const made = (await (await w.call(first))!.json()) as { job: { jobId: string } };
		// The site gate: 20 refused starts of this site while its run is in progress.
		for (let index = 0; index < THUMBNAIL_FORM_ROUTE_SETTINGS.refusedPerSite; index += 1) await w.call(startBody(w));
		expect(await codeOf(await w.call(startBody(w)))).toEqual([429, 'RUN_IN_PROGRESS']);
		// The repeat of the first press (the same attempt id, a new receipt and tag) is not a new start: it gets its run.
		const repeat = await w.call({ ...first, receipt: receiptFor(SITE, w.now()) });
		expect(repeat!.status).toBe(202);
		expect(((await repeat!.json()) as { job: { jobId: string } }).job.jobId).toBe(made.job.jobId);
		// The global gate: the allowance of the route is full.
		await w.runAlarms();
		for (let index = 0; allowance(w) < THUMBNAIL_FORM_ROUTE_SETTINGS.startsPerWindow; index += 1) {
			expect((await w.call(startBody(w, `https://fill-${index}.webflow.io/`)))!.status).toBe(202);
			await w.runAlarms();
		}
		expect(await codeOf(await w.call(startBody(w, 'https://one-more.webflow.io/')))).toEqual([429, 'ROUTE_LIMIT_REACHED']);
		const startsBefore = w.starts.length;
		const later = await w.call({ ...first, receipt: receiptFor(SITE, w.now()) });
		expect(later!.status).toBe(202);
		expect(((await later!.json()) as { job: { jobId: string; status: string } }).job).toMatchObject({ jobId: made.job.jobId, status: 'done' });
		// The repeat asked the service for no start and took no place.
		expect(w.starts.length).toBe(startsBefore);
		expect(allowance(w)).toBe(THUMBNAIL_FORM_ROUTE_SETTINGS.startsPerWindow);
	});

	it('refuses a field of the route that has a wrong type: it is not read as empty', async () => {
		const w = world();
		const cases: Array<[string, Record<string, unknown>]> = [
			['a run id that is a number, in a start', { ...startBody(w), jobId: 7 }],
			['a file name that is a list, in a start', { ...startBody(w), name: ['a.webp'] }],
			['an attempt that is an object', { ...startBody(w), attempt: { id: ATTEMPT } }],
			['a receipt that is a number', { ...startBody(w), receipt: 1 }],
			['a site that is a list', { ...startBody(w), url: [SITE] }],
			['an attempt that is null, in a read', { action: 'status', url: SITE, receipt: receiptFor(SITE, w.now()), jobId: '22222222-2222-4222-8222-222222222222', attempt: null }]
		];
		for (const [label, body] of cases) expect(await codeOf(await w.call(body)), label).toEqual([400, 'BAD_REQUEST']);
		expect(await codeOf(await w.call(startBody(w), { change: { tag: 5 } }))).toEqual([400, 'BAD_REQUEST']);
		expect(await codeOf(await w.call(startBody(w), { change: { issuedAt: '5' } }))).toEqual([400, 'BAD_REQUEST']);
		expect(w.starts.length).toBe(0);
		expect((await w.call(startBody(w)))!.status).toBe(202);
	});
});

describe('a form run counts for the site only', () => {
	const ACCOUNT = 'creator@example.com';
	const dashboard = (w: ReturnType<typeof world>, site: string) => startThumbnailJob(ON, { source: 'dashboard', ownerKey: ACCOUNT, publishedUrl: site }, w.jobDeps);
	const site = (index: number) => `https://template-${index}.webflow.io/`;
	/** The names of the run counters that hold a start now. */
	const countersWithARun = (w: ReturnType<typeof world>) =>
		[...w.stores.entries()].filter(([name, store]) => name.startsWith('thumbnail-limit:') && ((store.get('tj:limit') as { starts?: unknown[] } | undefined)?.starts ?? []).length > 0).map(([name]) => name).sort();
	const counterOf = async (key: string) => `thumbnail-limit:${await thumbnailOwnerHash(key, HASH_KEY)}`;

	it('changes no account count: 5 form runs on 5 sites leave the dashboard account with all its runs', async () => {
		const w = world();
		// A start as an earlier form sent it, with the account of the listing: whatever the answer, the account's counter holds nothing.
		await w.call(startBody(w, site(30), { ownerAccounts: [ACCOUNT] }));
		await w.runAlarms();
		expect(countersWithARun(w)).not.toContain(await counterOf(ACCOUNT));
		for (let run = 0; run < THUMBNAIL_JOB_SETTINGS.runsPerCreator; run += 1) {
			expect((await w.call(startBody(w, site(run))))!.status, `form run ${run + 1}`).toBe(202);
			await w.runAlarms();
			w.advance(60_000);
		}
		// Each form run is in the counter of its own site and in no other counter.
		expect(countersWithARun(w)).toEqual((await Promise.all([0, 1, 2, 3, 4].map((index) => counterOf(`site:template-${index}.webflow.io`)))).sort());
		expect(countersWithARun(w)).not.toContain(await counterOf(ACCOUNT));
		// The account still has its 5 runs, on sites that the form did not use.
		for (let run = 0; run < THUMBNAIL_JOB_SETTINGS.runsPerCreator; run += 1) {
			expect((await dashboard(w, site(10 + run))).ok, `dashboard run ${run + 1}`).toBe(true);
			await w.runAlarms();
			w.advance(1_000);
		}
		expect(await dashboard(w, site(20))).toMatchObject({ ok: false, code: 'LIMIT_REACHED' });
	});

	it('refuses a start that names accounts, with a right key and a right tag, and starts and counts nothing', async () => {
		const w = world();
		const lists: Array<[string, Record<string, unknown>]> = [
			['an account list', { ownerAccounts: ['creator@example.com'] }],
			['an empty account list', { ownerAccounts: [] }],
			['a null account list', { ownerAccounts: null }],
			['the engine\'s own name for more keys', { alsoCountFor: ['creator@example.com'] }],
			['an owner key', { ownerKey: 'creator@example.com' }],
			['a source', { source: 'dashboard' }]
		];
		// The tag is right for the request in each case: the list is added by the signer, not after the signing.
		for (const [label, more] of lists) expect(await codeOf(await w.call(startBody(w, SITE, more))), label).toEqual([400, 'BAD_REQUEST']);
		// The same for a read, and for a list that is added after the signing.
		expect(await codeOf(await w.call({ action: 'status', url: SITE, receipt: receiptFor(SITE, w.now()), jobId: '22222222-2222-4222-8222-222222222222', ownerAccounts: ['creator@example.com'] }))).toEqual([400, 'BAD_REQUEST']);
		expect(await codeOf(await w.call(startBody(w), { change: { ownerAccounts: ['creator@example.com'] } }))).toEqual([400, 'BAD_REQUEST']);
		expect(w.starts.length).toBe(0);
		expect(allowance(w)).toBe(0);
		expect(countersWithARun(w)).toEqual([]);
		// The same request with no list starts.
		expect((await w.call(startBody(w)))!.status).toBe(202);
	});

	it('takes only the fields of the route, and the signed text has no account in it', async () => {
		expect([...THUMBNAIL_FORM_ROUTE_FIELDS].sort()).toEqual(['action', 'attempt', 'expiresAt', 'issuedAt', 'jobId', 'name', 'receipt', 'tag', 'url']);
		const text = await thumbnailFormRouteEnvelopeText({ action: 'start', receipt: 'r', jobId: '', name: '', attempt: ATTEMPT, issuedAt: 1, expiresAt: 2 });
		expect(JSON.parse(text)).toEqual(['thumbnail-form-route:v3', 'POST', '/thumbnail-jobs/form', 'start', expect.stringMatching(/^[0-9a-f]{64}$/), '', '', ATTEMPT, 1, 2]);
	});

	it('shares the count of one site with the dashboard: 5 runs in total over both places, then both are refused', async () => {
		const w = world();
		// 3 form runs and 2 dashboard runs of one site.
		for (let run = 0; run < THUMBNAIL_JOB_SETTINGS.runsPerCreator; run += 1) {
			if (run % 2 === 0) expect((await w.call(startBody(w)))!.status, `run ${run + 1}`).toBe(202);
			else expect((await dashboard(w, SITE)).ok, `run ${run + 1}`).toBe(true);
			await w.runAlarms();
			w.advance(60_000);
		}
		expect(await dashboard(w, SITE)).toMatchObject({ ok: false, code: 'LIMIT_REACHED' });
		expect(await codeOf(await w.call(startBody(w)))).toEqual([429, 'LIMIT_REACHED']);
		// The account was counted for its 2 dashboard runs only: it can still start 3 runs on other sites.
		for (let run = 0; run < 3; run += 1) {
			expect((await dashboard(w, site(run))).ok, `other site ${run + 1}`).toBe(true);
			await w.runAlarms();
			w.advance(1_000);
		}
		expect(await dashboard(w, site(9))).toMatchObject({ ok: false, code: 'LIMIT_REACHED' });
	});
});
