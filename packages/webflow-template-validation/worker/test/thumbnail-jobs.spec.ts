import { createExecutionContext, env, runDurableObjectAlarm, runInDurableObject, waitOnExecutionContext } from 'cloudflare:test';
import worker from '../src/index';
import { THUMBNAIL_FORM_ROUTE_KEY_HEADER, THUMBNAIL_FORM_ROUTE_PATH, thumbnailFormRouteKeys, thumbnailFormRouteTag } from '../src/thumbnail-form-route';
import { describe, expect, it } from 'vitest';
import {
	THUMBNAIL_JOB_SETTINGS,
	handleThumbnailObjectRequest,
	readThumbnailJob,
	readThumbnailJobFile,
	runThumbnailObjectAlarm,
	startThumbnailJob,
	takeThumbnailRunSlot,
	thumbnailJobsEnabled,
	thumbnailOwnerHash,
	type ThumbnailJobDeps,
	type ThumbnailJobStorage,
	thumbnailObjectCall,
	workerThumbnailDeps
} from '../src/thumbnail-jobs';
import { PublishedSiteScreenshotError } from '../../../webflow-template-review-mcp/src/published-site-screenshots';
import { checkThumbnailFile, type ThumbnailOptionsResult } from '../../../webflow-template-review-mcp/src/thumbnail-options';

const SITE = 'https://example-template.webflow.io/';
const OTHER_SITE = 'https://other-template.webflow.io/';
/** The owner key that the form sends: the validated site. */
const FORM_KEY = 'site:example-template.webflow.io';
const ON = { THUMBNAIL_JOBS: 'on' };

/** WebP header of a lossy 750 x 995 frame, padded: enough for the file check. */
function webp(totalBytes: number): Uint8Array {
	const bytes = new Uint8Array(totalBytes);
	bytes.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0);
	bytes.set([...'WEBP'].map((c) => c.charCodeAt(0)), 8);
	bytes.set([...'VP8 '].map((c) => c.charCodeAt(0)), 12);
	bytes.set([0x9d, 0x01, 0x2a], 23);
	bytes.set([750 & 0xff, 750 >> 8, 995 & 0xff, 995 >> 8], 26);
	for (let i = 30; i < totalBytes; i += 1) bytes[i] = i % 251;
	return bytes;
}

function captured(): ThumbnailOptionsResult {
	const files = (['main', 'hover'] as const).map((kind) => {
		const bytes = webp(kind === 'main' ? 250_000 : 40_000);
		let binary = '';
		for (const byte of bytes) binary += String.fromCharCode(byte);
		return {
			option: 'full-bleed' as const,
			kind,
			file_name: `example-template-full-bleed-${kind}.webp`,
			mime_type: 'image/webp' as const,
			data: btoa(binary),
			quality: 88,
			check: checkThumbnailFile(bytes),
			warnings: kind === 'hover' ? [{ code: 'PINNED_ELEMENT_REPEATS' as const, message: 'look' }] : []
		};
	});
	return {
		final_url: SITE,
		page_title: 'Example',
		capture: { method: 'joined', window: '1440x1050', load_state: 'networkidle', page_height_px: 9000, hover_start_y: 2000, duration_ms: 17_000, segments: { count: 4, png_bytes_total: 4, png_bytes_largest: 1 } },
		colours: { base: '#ffffff', accent: null },
		backgrounds: {},
		hidden_overlays: [],
		moved_elements: { main: [], hover: [] },
		files
	};
}

/** Objects in memory: the same handlers as the Durable Object, with alarms that the test runs by hand. */
function world(options: { capture?: ThumbnailJobDeps['capture'] } = {}) {
	let now = 1_000_000;
	let ids = 0;
	const stores = new Map<string, Map<string, unknown>>();
	const alarms = new Map<string, number>();
	const captures: string[] = [];
	const storageOf = (name: string): ThumbnailJobStorage => {
		if (!stores.has(name)) stores.set(name, new Map());
		const map = stores.get(name)!;
		return {
			get: async <T>(key: string) => map.get(key) as T | undefined,
			put: async (entries) => {
				for (const [key, value] of Object.entries(entries)) map.set(key, structuredClone(value));
			},
			deleteAll: async () => map.clear(),
			setAlarm: async (time) => {
				alarms.set(name, time);
			}
		};
	};
	const deps: ThumbnailJobDeps = {
		now: () => now,
		newJobId: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
		settings: THUMBNAIL_JOB_SETTINGS,
		capture:
			options.capture ??
			(async (request) => {
				captures.push(request.url);
				return captured();
			}),
		call: async (name, path, init) => {
			const response = await handleThumbnailObjectRequest(
				new Request(`https://internal${path}`, { method: init?.method ?? 'GET', ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) }) }),
				storageOf(name),
				deps
			);
			return response ?? new Response('{}', { status: 404 });
		}
	};
	return {
		deps,
		captures,
		stores,
		advance: (ms: number) => {
			now += ms;
		},
		/** Runs every alarm that is due, as the platform does. */
		runAlarms: async () => {
			for (const [name, time] of [...alarms]) {
				if (time > now) continue;
				alarms.delete(name);
				await runThumbnailObjectAlarm(storageOf(name), deps);
			}
		}
	};
}

const start = (w: ReturnType<typeof world>, ownerKey = 'creator@example.com', publishedUrl = SITE, environment: unknown = ON) =>
	startThumbnailJob(environment, { source: 'form', ownerKey, publishedUrl }, w.deps);

describe('the setting', () => {
	it('is off unless THUMBNAIL_JOBS is "on", and a start is then refused before any work', async () => {
		expect(thumbnailJobsEnabled({})).toBe(false);
		expect(thumbnailJobsEnabled({ THUMBNAIL_JOBS: 'true' })).toBe(false);
		expect(thumbnailJobsEnabled(ON)).toBe(true);
		const w = world();
		const result = await start(w, 'creator@example.com', SITE, {});
		expect(result).toMatchObject({ ok: false, code: 'DISABLED' });
		expect(w.stores.size).toBe(0);
	});
});

describe('the address rule', () => {
	it('refuses every address that is not a published https webflow.io site and counts no run for it', async () => {
		const w = world();
		for (const address of ['https://example.com/', 'http://example-template.webflow.io/', 'https://webflow.io/', 'https://example-template.webflow.io:8443/', 'https://preview.webflow.com/preview/x', '']) {
			expect(await start(w, 'creator@example.com', address), address).toMatchObject({ ok: false, code: 'ADDRESS_NOT_ALLOWED' });
		}
		expect(w.stores.size).toBe(0);
		expect(w.captures).toEqual([]);
	});
});

describe('job states', () => {
	it('goes queued, running, done; keeps the files; and deletes everything after the result time', async () => {
		const w = world();
		const started = await start(w);
		if (!started.ok) throw new Error('start failed');
		expect(started.job.status).toBe('queued');
		const key = { jobId: started.job.jobId, ownerKey: 'creator@example.com' };

		await w.runAlarms();
		const done = await readThumbnailJob(key, w.deps);
		expect(done?.status).toBe('done');
		expect(w.captures).toEqual([SITE]);
		expect(done?.result?.files.map((file) => [file.name, file.check.ok, file.warnings.length])).toEqual([
			['example-template-full-bleed-main.webp', true, 0],
			['example-template-full-bleed-hover.webp', true, 1]
		]);
		expect(done?.expiresAt).toBe(done!.finishedAt! + THUMBNAIL_JOB_SETTINGS.resultTtlMs);

		// A file larger than one storage chunk comes back whole.
		const main = await readThumbnailJobFile({ ...key, name: 'example-template-full-bleed-main.webp' }, w.deps);
		expect(main?.byteLength).toBe(250_000);
		expect(checkThumbnailFile(new Uint8Array(main!)).ok).toBe(true);
		expect(new Uint8Array(main!)[249_999]).toBe(249_999 % 251);
		// A name that the job did not make reads nothing.
		expect(await readThumbnailJobFile({ ...key, name: '../tj:state' }, w.deps)).toBeNull();

		w.advance(THUMBNAIL_JOB_SETTINGS.resultTtlMs + 1);
		await w.runAlarms();
		expect(await readThumbnailJob(key, w.deps)).toBeNull();
		expect(await readThumbnailJobFile({ ...key, name: 'example-template-full-bleed-main.webp' }, w.deps)).toBeNull();
	});

	it('reports a failed capture with its code, keeps no file, and frees the creator for the next run', async () => {
		const w = world({
			capture: async () => {
				throw new PublishedSiteScreenshotError('REDIRECT_NOT_ALLOWED', 'The page redirects to another host.', 400);
			}
		});
		const started = await start(w);
		if (!started.ok) throw new Error('start failed');
		await w.runAlarms();
		const failed = await readThumbnailJob({ jobId: started.job.jobId, ownerKey: 'creator@example.com' }, w.deps);
		expect(failed).toMatchObject({ status: 'failed', error: { code: 'REDIRECT_NOT_ALLOWED' }, result: null });
		expect((await start(w)).ok).toBe(true);
	});

	it('hides the cause of an unknown failure and never repeats a run that was cut off', async () => {
		let runs = 0;
		const w = world({
			capture: async () => {
				runs += 1;
				throw new Error('socket hang up at 10.0.0.1');
			}
		});
		const started = await start(w);
		if (!started.ok) throw new Error('start failed');
		await w.runAlarms();
		const failed = await readThumbnailJob({ jobId: started.job.jobId, ownerKey: 'creator@example.com' }, w.deps);
		expect(failed?.error).toEqual({ code: 'CAPTURE_FAILED', message: 'The page could not be captured.' });
		expect(runs).toBe(1);
	});

	it('reports a run that never came back as failed after the stale time', async () => {
		const w = world();
		const started = await start(w);
		if (!started.ok) throw new Error('start failed');
		const key = { jobId: started.job.jobId, ownerKey: 'creator@example.com' };
		expect((await readThumbnailJob(key, w.deps))?.status).toBe('queued');
		w.advance(THUMBNAIL_JOB_SETTINGS.staleRunMs + 1);
		expect(await readThumbnailJob(key, w.deps)).toMatchObject({ status: 'failed', error: { code: 'RUN_INTERRUPTED' } });
	});
});

describe('ownership of a job', () => {
	it('shows a job and its files only to the creator who started it', async () => {
		const w = world();
		const started = await start(w, 'Creator@Example.com');
		if (!started.ok) throw new Error('start failed');
		await w.runAlarms();
		const jobId = started.job.jobId;
		expect((await readThumbnailJob({ jobId, ownerKey: 'creator@example.com' }, w.deps))?.status).toBe('done');
		expect(await readThumbnailJob({ jobId, ownerKey: 'other@example.com' }, w.deps)).toBeNull();
		expect(await readThumbnailJobFile({ jobId, ownerKey: 'other@example.com', name: 'example-template-full-bleed-main.webp' }, w.deps)).toBeNull();
		expect(await readThumbnailJob({ jobId: 'not-a-job-id', ownerKey: 'creator@example.com' }, w.deps)).toBeNull();
		expect(await readThumbnailJob({ jobId, ownerKey: '' }, w.deps)).toBeNull();
	});

	it('stores a hash of the creator, not the email', async () => {
		const w = world();
		await start(w, 'creator@example.com');
		expect(JSON.stringify([...w.stores.entries()].map(([name, map]) => [name, [...map.entries()]]))).not.toContain('creator@example.com');
	});
});

describe('the limit for each creator', () => {
	it('allows one run at a time', async () => {
		const w = world();
		expect((await start(w)).ok).toBe(true);
		expect(await start(w)).toMatchObject({ ok: false, code: 'RUN_IN_PROGRESS' });
		// Another creator with another site is not held back.
		expect((await start(w, 'other@example.com', OTHER_SITE)).ok).toBe(true);
		await w.runAlarms();
		expect((await start(w)).ok).toBe(true);
	});

	it(`stops the run after ${THUMBNAIL_JOB_SETTINGS.runsPerCreator} in one window and allows it again when the window has passed`, async () => {
		const w = world();
		for (let run = 0; run < THUMBNAIL_JOB_SETTINGS.runsPerCreator; run += 1) {
			expect((await start(w)).ok, `run ${run + 1}`).toBe(true);
			await w.runAlarms();
			w.advance(60_000);
		}
		const refused = await start(w);
		expect(refused).toMatchObject({ ok: false, code: 'LIMIT_REACHED' });
		expect((refused as { retryAfterSeconds: number }).retryAfterSeconds).toBeGreaterThan(0);
		expect(w.captures.length).toBe(THUMBNAIL_JOB_SETTINGS.runsPerCreator);
		// The count belongs to the owner key, whatever the caller, and the key is not case-sensitive.
		expect(await startThumbnailJob(ON, { source: 'dashboard', ownerKey: 'CREATOR@example.com', publishedUrl: SITE }, w.deps)).toMatchObject({ ok: false, code: 'LIMIT_REACHED' });
		w.advance(THUMBNAIL_JOB_SETTINGS.limitWindowMs);
		expect((await start(w)).ok).toBe(true);
	});

	it('counts a site once over the form and the dashboard: 5 runs in total, then both places are refused', async () => {
		const w = world();
		const form = () => startThumbnailJob(ON, { source: 'form', ownerKey: FORM_KEY, publishedUrl: SITE }, w.deps);
		const dashboard = () => startThumbnailJob(ON, { source: 'dashboard', ownerKey: 'creator@example.com', publishedUrl: SITE }, w.deps);
		for (const run of [form, dashboard, form, dashboard, form]) {
			expect((await run()).ok).toBe(true);
			await w.runAlarms();
			w.advance(60_000);
		}
		expect(await dashboard()).toMatchObject({ ok: false, code: 'LIMIT_REACHED' });
		expect(await form()).toMatchObject({ ok: false, code: 'LIMIT_REACHED' });
		expect(w.captures.length).toBe(THUMBNAIL_JOB_SETTINGS.runsPerCreator);
	});

	it('gives the slots back before the job reads as ended, so a start right after "done" is not refused', async () => {
		const w = world();
		const started = await startThumbnailJob(ON, { source: 'dashboard', ownerKey: 'creator@example.com', publishedUrl: SITE }, w.deps);
		if (!started.ok) throw new Error('not started');
		const statusAtRelease: string[] = [];
		const call = w.deps.call;
		w.deps.call = async (name, path, init) => {
			if (path === '/thumbnail-limit/release') {
				const view = await readThumbnailJob({ jobId: started.job.jobId, ownerKey: 'creator@example.com' }, { ...w.deps, call });
				statusAtRelease.push(view!.status);
			}
			return call(name, path, init);
		};
		await w.runAlarms();
		// One release for the account and one for the site, both while the job still reads as running.
		expect(statusAtRelease).toEqual(['running', 'running']);
		expect((await readThumbnailJob({ jobId: started.job.jobId, ownerKey: 'creator@example.com' }, w.deps))!.status).toBe('done');
		expect((await startThumbnailJob(ON, { source: 'form', ownerKey: FORM_KEY, publishedUrl: SITE }, w.deps)).ok).toBe(true);
	});

	it('holds one run at a time for a site over both places', async () => {
		const w = world();
		expect((await startThumbnailJob(ON, { source: 'form', ownerKey: FORM_KEY, publishedUrl: SITE }, w.deps)).ok).toBe(true);
		expect(await startThumbnailJob(ON, { source: 'dashboard', ownerKey: 'creator@example.com', publishedUrl: SITE }, w.deps)).toMatchObject({ ok: false, code: 'RUN_IN_PROGRESS' });
	});

	it('counts the dashboard account over all its sites, and a refused start takes no run from the site', async () => {
		const w = world();
		const site = (index: number) => `https://template-${index}.webflow.io/`;
		const dashboard = (index: number) => startThumbnailJob(ON, { source: 'dashboard', ownerKey: 'creator@example.com', publishedUrl: site(index) }, w.deps);
		for (let run = 0; run < THUMBNAIL_JOB_SETTINGS.runsPerCreator; run += 1) {
			expect((await dashboard(run)).ok, `run ${run + 1}`).toBe(true);
			await w.runAlarms();
			w.advance(60_000);
		}
		// Refused two times for a new site: the account is at its limit.
		expect(await dashboard(9)).toMatchObject({ ok: false, code: 'LIMIT_REACHED' });
		expect(await dashboard(9)).toMatchObject({ ok: false, code: 'LIMIT_REACHED' });
		// The new site still has all its runs, and no slot of it is held.
		for (let run = 0; run < THUMBNAIL_JOB_SETTINGS.runsPerCreator; run += 1) {
			expect((await startThumbnailJob(ON, { source: 'form', ownerKey: 'site:template-9.webflow.io', publishedUrl: site(9) }, w.deps)).ok, `form run ${run + 1}`).toBe(true);
			await w.runAlarms();
			w.advance(1_000);
		}
		expect(await startThumbnailJob(ON, { source: 'form', ownerKey: 'site:template-9.webflow.io', publishedUrl: site(9) }, w.deps)).toMatchObject({ ok: false, code: 'LIMIT_REACHED' });
	});

	it('frees a slot that never reported back after the busy time', async () => {
		const w = world();
		const storage = (await import('../src/thumbnail-jobs')).takeThumbnailRunSlot;
		const map = new Map<string, unknown>();
		const memory: ThumbnailJobStorage = { get: async <T>(key: string) => map.get(key) as T | undefined, put: async (entries) => void Object.entries(entries).forEach(([k, v]) => map.set(k, v)), deleteAll: async () => map.clear(), setAlarm: async () => undefined };
		expect((await storage(memory, 'a', 0)).ok).toBe(true);
		expect(await takeThumbnailRunSlot(memory, 'b', 1_000)).toMatchObject({ ok: false, reason: 'busy' });
		expect((await takeThumbnailRunSlot(memory, 'b', THUMBNAIL_JOB_SETTINGS.busySlotMs + 1)).ok).toBe(true);
		expect(w.captures).toEqual([]);
	});
});

describe('inside the real Durable Object', () => {
	it('answers the thumbnail routes and leaves the existing routes as they were', async () => {
		const namespace = (env as unknown as { REVIEW_JOBS_DO: DurableObjectNamespace }).REVIEW_JOBS_DO;
		const limit = namespace.get(namespace.idFromName('thumbnail-limit:test-object'));
		const take = (jobId: string) => limit.fetch('https://internal/thumbnail-limit/take', { method: 'POST', body: JSON.stringify({ jobId }) }).then((r) => r.json());
		expect(await take('one')).toMatchObject({ ok: true });
		expect(await take('two')).toMatchObject({ ok: false, reason: 'busy' });
		await limit.fetch('https://internal/thumbnail-limit/release', { method: 'POST', body: JSON.stringify({ jobId: 'one' }) });
		expect(await take('two')).toMatchObject({ ok: true });

		const job = namespace.get(namespace.idFromName('thumbnail-job:missing'));
		expect((await job.fetch('https://internal/thumbnail-job/state')).status).toBe(404);
		// An existing route of the object still answers as before.
		expect((await job.fetch('https://internal/state')).status).toBe(404);
	});
});

describe('a whole job in the real Durable Object', () => {
	const namespace = () => (env as unknown as { REVIEW_JOBS_DO: DurableObjectNamespace }).REVIEW_JOBS_DO;
	const queuedJob = (jobId: string, ownerHash: string) => ({
		kind: 'thumbnail-job',
		jobId,
		ownerHash,
		source: 'dashboard',
		url: SITE,
		status: 'queued',
		createdAt: Date.now(),
		startedAt: null,
		finishedAt: null,
		expiresAt: null,
		error: null,
		result: null
	});

	it('keeps files larger than one storage value, serves them to the owner, and deletes all at the second alarm', async () => {
		const jobId = '11111111-1111-4111-8111-111111111111';
		const ownerKey = 'real-do@example.com';
		let now = Date.now();
		// The capture is stood in: the test runtime starts no browser. Storage, routes and alarms are the real ones.
		const deps: ThumbnailJobDeps = { ...workerThumbnailDeps(env), now: () => now, capture: async () => captured() };
		const stub = namespace().get(namespace().idFromName(`thumbnail-job:${jobId}`));
		await runInDurableObject(stub, async (_instance, state) => {
			await state.storage.put('tj:state', queuedJob(jobId, await thumbnailOwnerHash(ownerKey)));
			expect(await runThumbnailObjectAlarm(state.storage as unknown as ThumbnailJobStorage, deps)).toBe(true);
		});

		const done = await readThumbnailJob({ jobId, ownerKey }, deps);
		expect(done?.status).toBe('done');
		const main = await readThumbnailJobFile({ jobId, ownerKey, name: 'example-template-full-bleed-main.webp' }, deps);
		expect(main?.byteLength).toBe(250_000);
		expect(new Uint8Array(main!)[249_999]).toBe(249_999 % 251);
		expect(await readThumbnailJobFile({ jobId, ownerKey: 'someone-else@example.com', name: 'example-template-full-bleed-main.webp' }, deps)).toBeNull();

		// The object set its own alarm for the delete time. The real alarm handler of the class runs it.
		expect(await runInDurableObject(stub, (_instance, state) => state.storage.getAlarm())).toBe(done!.expiresAt);
		await runInDurableObject(stub, async (_instance, state) => {
			const stored = (await state.storage.get('tj:state')) as { expiresAt: number };
			await state.storage.put('tj:state', { ...stored, expiresAt: Date.now() - 1 });
		});
		expect(await runDurableObjectAlarm(stub)).toBe(true);
		expect(await runInDurableObject(stub, async (_instance, state) => (await state.storage.list()).size)).toBe(0);
		now = Date.now();
		expect(await readThumbnailJob({ jobId, ownerKey }, deps)).toBeNull();
	});

	it('leaves an object that is not a thumbnail job to the existing alarm work', async () => {
		const stub = namespace().get(namespace().idFromName('job:not-a-thumbnail-job'));
		await runInDurableObject(stub, async (_instance, state) => {
			expect(await runThumbnailObjectAlarm(state.storage as unknown as ThumbnailJobStorage, workerThumbnailDeps(env))).toBe(false);
			expect((await state.storage.list()).size).toBe(0);
		});
	});

	it('refuses a start through the real namespace when the Worker setting is off', async () => {
		const result = await startThumbnailJob(env, { source: 'form', ownerKey: 'site:off.webflow.io', publishedUrl: 'https://off.webflow.io/' }, { ...workerThumbnailDeps(env), call: thumbnailObjectCall(env) });
		expect(result).toMatchObject({ ok: false, code: 'DISABLED' });
	});
});

describe('the form route in the real Worker', () => {
	const SECRET_OF_ROUTE = 'route-secret-for-tests-with-32-bytes-or-more';
	const routeEnv = { ...env, THUMBNAIL_JOBS: 'on', THUMBNAIL_FORM_ROUTE: 'on', THUMBNAIL_FORM_ROUTE_KEY: SECRET_OF_ROUTE };
	const send = async (environment: unknown, path: string, headers: Record<string, string>, body: unknown) => {
		const ctx = createExecutionContext();
		const response = await (worker as unknown as { fetch(request: Request, env: unknown, ctx: unknown): Promise<Response> }).fetch(
			new Request(`https://worker.example${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }),
			environment,
			ctx
		);
		await waitOnExecutionContext(ctx);
		return { status: response.status, type: response.headers.get('Content-Type'), text: (await response.text()).replace(/"correlationId":"[^"]*"/, '"correlationId":"x"') };
	};

	it('answers a wrong key, no key and the route off exactly as a path that does not exist', async () => {
		const body = { action: 'start', url: SITE, receipt: 'a.b', tag: 'c' };
		const unknown = await send(routeEnv, '/thumbnail-jobs/no-such-route', {}, body);
		expect(await send(routeEnv, THUMBNAIL_FORM_ROUTE_PATH, { [THUMBNAIL_FORM_ROUTE_KEY_HEADER]: 'wrong' }, body)).toEqual(unknown);
		expect(await send(routeEnv, THUMBNAIL_FORM_ROUTE_PATH, {}, body)).toEqual(unknown);
		const { authKey } = await thumbnailFormRouteKeys(SECRET_OF_ROUTE);
		expect(await send({ ...routeEnv, THUMBNAIL_FORM_ROUTE: undefined }, THUMBNAIL_FORM_ROUTE_PATH, { [THUMBNAIL_FORM_ROUTE_KEY_HEADER]: authKey }, body)).toEqual(unknown);
		expect(await send({ ...routeEnv, THUMBNAIL_FORM_ROUTE_KEY: undefined }, THUMBNAIL_FORM_ROUTE_PATH, { [THUMBNAIL_FORM_ROUTE_KEY_HEADER]: authKey }, body)).toEqual(unknown);
	});

	it('answers a right key and a right receipt from the real Worker (job service off here, so nothing starts)', async () => {
		const now = Date.now();
		const claims = { version: 1, normalizedUrl: 'https://route-template.webflow.io/', issuedAt: now, expiresAt: now + 60 * 60_000, validatorPassed: true };
		const receipt = `${btoa(JSON.stringify(claims)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.form-signature`;
		const keys = await thumbnailFormRouteKeys(SECRET_OF_ROUTE);
		const answer = await send({ ...routeEnv, THUMBNAIL_JOBS: undefined }, THUMBNAIL_FORM_ROUTE_PATH, { [THUMBNAIL_FORM_ROUTE_KEY_HEADER]: keys.authKey }, { action: 'start', url: 'https://route-template.webflow.io/', receipt, tag: await thumbnailFormRouteTag(keys.receiptKey, receipt, []) });
		expect(answer.status).toBe(404);
		expect(JSON.parse(answer.text)).toMatchObject({ ok: false, code: 'DISABLED' });
	});
});
