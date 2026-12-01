import { createExecutionContext, env, runDurableObjectAlarm, runInDurableObject, waitOnExecutionContext } from 'cloudflare:test';
import worker from '../src/index';
import { THUMBNAIL_FORM_ROUTE_KEY_HEADER, THUMBNAIL_FORM_ROUTE_PATH, thumbnailFormRouteKeys, thumbnailFormRouteTag } from '../src/thumbnail-form-route';
import { describe, expect, it } from 'vitest';
import {
	THUMBNAIL_CAPACITY_OBJECT,
	THUMBNAIL_JOB_SETTINGS,
	handleThumbnailObjectRequest,
	readThumbnailJob,
	findThumbnailJobByAttempt,
	readThumbnailJobFile,
	releaseThumbnailRunSlot,
	renewThumbnailRunSlot,
	runThumbnailObjectAlarm,
	startThumbnailJob,
	takeThumbnailRunSlot,
	thumbnailHashKey,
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
const HASH_SECRET = 'hash-secret-for-tests-with-32-bytes-or-more';
const ON = { THUMBNAIL_JOBS: 'on', THUMBNAIL_HASH_KEY: HASH_SECRET };
/** The hash key that the Worker makes from the secret; the tests use a fixed one. */
const HASH_KEY = 'test-hash-key';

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
		hashKey: HASH_KEY,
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
		/** Starts every alarm that is due at the same time, as the platform does for different objects. */
		startAlarms: (): Promise<unknown> =>
			Promise.all(
				[...alarms]
					.filter(([, time]) => time <= now)
					.map(([name]) => {
						alarms.delete(name);
						return runThumbnailObjectAlarm(storageOf(name), deps);
					})
			),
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
	// An account key is a dashboard key. A form start with an account key is refused (a form run counts for its site only).
	startThumbnailJob(environment, { source: 'dashboard', ownerKey, publishedUrl }, w.deps);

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
		// A run that waits for a browser has its waiting time, then the time of a run.
		w.advance(THUMBNAIL_JOB_SETTINGS.waitBudgetMs + THUMBNAIL_JOB_SETTINGS.staleRunMs + 1);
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

	it('refuses a form start whose owner key is not the captured site: a form run can count for no account', async () => {
		const w = world();
		for (const ownerKey of ['creator@example.com', 'site:other-template.webflow.io']) {
			expect(await startThumbnailJob(ON, { source: 'form', ownerKey, publishedUrl: SITE }, w.deps), ownerKey).toMatchObject({ ok: false, code: 'UNAVAILABLE' });
		}
		// A key that a caller adds by another name is not read.
		expect((await startThumbnailJob(ON, { source: 'form', ownerKey: FORM_KEY, publishedUrl: SITE, alsoCountFor: ['creator@example.com'] } as never, w.deps)).ok).toBe(true);
		await w.runAlarms();
		expect(w.captures.length).toBe(1);
		// The account has all its runs.
		for (let run = 0; run < THUMBNAIL_JOB_SETTINGS.runsPerCreator; run += 1) {
			expect((await startThumbnailJob(ON, { source: 'dashboard', ownerKey: 'creator@example.com', publishedUrl: `https://template-${run}.webflow.io/` }, w.deps)).ok, `run ${run + 1}`).toBe(true);
			await w.runAlarms();
			w.advance(1_000);
		}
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
		const deps: ThumbnailJobDeps = { ...workerThumbnailDeps(env, HASH_KEY), now: () => now, capture: async () => captured() };
		const stub = namespace().get(namespace().idFromName(`thumbnail-job:${jobId}`));
		// The run holds a place in the shared capacity, as a started run does.
		await deps.call(THUMBNAIL_CAPACITY_OBJECT, '/thumbnail-capacity/enter', { method: 'POST', body: { jobId } });
		// And the lease of its owner key, as a started run does: a job that holds no lease does not run.
		await deps.call(`thumbnail-limit:${await thumbnailOwnerHash(ownerKey, HASH_KEY)}`, '/thumbnail-limit/take', { method: 'POST', body: { jobId } });
		await runInDurableObject(stub, async (_instance, state) => {
			await state.storage.put('tj:state', queuedJob(jobId, await thumbnailOwnerHash(ownerKey, HASH_KEY)));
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
		const attempt = '0f8fad5b-d9cb-469f-a165-70867728950e';
		const tag = await thumbnailFormRouteTag(keys.receiptKey, { action: 'start', receipt, jobId: '', name: '', attempt, issuedAt: now, expiresAt: now + 60_000 });
		const answer = await send({ ...routeEnv, THUMBNAIL_JOBS: undefined }, THUMBNAIL_FORM_ROUTE_PATH, { [THUMBNAIL_FORM_ROUTE_KEY_HEADER]: keys.authKey }, { action: 'start', url: 'https://route-template.webflow.io/', receipt, tag, attempt, issuedAt: now, expiresAt: now + 60_000 });
		expect(answer.status).toBe(404);
		expect(JSON.parse(answer.text)).toMatchObject({ ok: false, code: 'DISABLED' });
	});

	it('answers a body that is JSON null, a list or too large with a refusal, not with a server error', async () => {
		const { authKey } = await thumbnailFormRouteKeys(SECRET_OF_ROUTE);
		const headers = { [THUMBNAIL_FORM_ROUTE_KEY_HEADER]: authKey };
		expect((await send(routeEnv, THUMBNAIL_FORM_ROUTE_PATH, headers, null)).status).toBe(400);
		expect((await send(routeEnv, THUMBNAIL_FORM_ROUTE_PATH, headers, [{ action: 'start' }])).status).toBe(400);
		expect((await send(routeEnv, THUMBNAIL_FORM_ROUTE_PATH, headers, { action: 'start', padding: 'x'.repeat(20_000) })).status).toBe(413);
	});
	});

describe('the shared browser capacity', () => {
	const many = (count: number) => Array.from({ length: count }, (_, index) => `https://capacity-${index}.webflow.io/`);

	it(`runs at most ${THUMBNAIL_JOB_SETTINGS.maxConcurrentRuns} captures at one time over the form and the dashboard, lets ${THUMBNAIL_JOB_SETTINGS.maxWaitingRuns} wait, and refuses the next one with no count`, async () => {
		let running = 0;
		let most = 0;
		let begun = 0;
		const release: Array<() => void> = [];
		const base = world({
			capture: async () => {
				begun += 1;
				running += 1;
				most = Math.max(most, running);
				await new Promise<void>((resolve) => release.push(resolve));
				running -= 1;
				return captured();
			}
		});
		const w = { ...base, captureCount: () => begun };
		const total = THUMBNAIL_JOB_SETTINGS.maxConcurrentRuns + THUMBNAIL_JOB_SETTINGS.maxWaitingRuns;
		const sites = many(total + 1);
		const starts = [];
		for (let index = 0; index < total; index += 1) {
			// Every run is another site and another account, half through each caller: only the capacity can hold them.
			starts.push(await startThumbnailJob(ON, { source: index % 2 ? 'dashboard' : 'form', ownerKey: index % 2 ? `owner-${index}@example.com` : `site:${new URL(sites[index]).hostname}`, publishedUrl: sites[index] }, w.deps));
		}
		expect(starts.every((started) => started.ok)).toBe(true);
		const refused = await startThumbnailJob(ON, { source: 'dashboard', ownerKey: 'one-more@example.com', publishedUrl: sites[total] }, w.deps);
		expect(refused).toMatchObject({ ok: false, code: 'UNAVAILABLE' });
		// The refused start took no run from its account or its site (it starts at the end of this test).
		const pause = () => new Promise((resolve) => setTimeout(resolve, 5));
		void w.startAlarms();
		await pause();
		expect(running).toBe(THUMBNAIL_JOB_SETTINGS.maxConcurrentRuns);
		// Each run that ends lets the next one in the line start. Never more than the limit at one time.
		for (let round = 0; round < 40 && w.captureCount() < total; round += 1) {
			release.splice(0).forEach((done) => done());
			await pause();
			w.advance(THUMBNAIL_JOB_SETTINGS.waitRetryMs);
			void w.startAlarms();
			await pause();
		}
		release.splice(0).forEach((done) => done());
		await pause();
		expect(most).toBe(THUMBNAIL_JOB_SETTINGS.maxConcurrentRuns);
		const ended = await Promise.all(starts.map((started, index) => (started.ok ? readThumbnailJob({ jobId: started.job.jobId, ownerKey: index % 2 ? `owner-${index}@example.com` : `site:${new URL(sites[index]).hostname}` }, w.deps) : null)));
		expect(ended.map((job) => job?.status)).toEqual(new Array(total).fill('done'));
		expect((await startThumbnailJob(ON, { source: 'dashboard', ownerKey: 'one-more@example.com', publishedUrl: sites[total] }, w.deps)).ok).toBe(true);
	});

	it('fails a run that waited longer than the waiting time, and gives its place and its slots back', async () => {
		const w = world({ capture: () => new Promise(() => undefined) });
		const sites = many(THUMBNAIL_JOB_SETTINGS.maxConcurrentRuns + 1);
		const starts = [];
		for (let index = 0; index < sites.length; index += 1) starts.push(await startThumbnailJob(ON, { source: 'form', ownerKey: `site:capacity-${index}.webflow.io`, publishedUrl: sites[index] }, w.deps));
		void w.startAlarms();
		await new Promise((resolve) => setTimeout(resolve, 10));
		const last = starts[sites.length - 1];
		if (!last.ok) throw new Error('not started');
		const key = { jobId: last.job.jobId, ownerKey: `site:capacity-${sites.length - 1}.webflow.io` };
		expect((await readThumbnailJob(key, w.deps))?.status).toBe('queued');
		w.advance(THUMBNAIL_JOB_SETTINGS.waitBudgetMs + 1);
		void w.startAlarms();
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(await readThumbnailJob(key, w.deps)).toMatchObject({ status: 'failed', error: { code: 'CAPACITY_TIMEOUT' } });
	});
});

describe('the same press of the button', () => {
	it('gives the same run for the same attempt id: no second run, no second count', async () => {
		const w = world();
		const input = { source: 'dashboard' as const, ownerKey: 'creator@example.com', publishedUrl: SITE, attemptId: '0f8fad5b-d9cb-469f-a165-70867728950e' };
		const first = await startThumbnailJob(ON, input, w.deps);
		const again = await startThumbnailJob(ON, input, w.deps);
		if (!first.ok || !again.ok) throw new Error('not started');
		expect(again.job.jobId).toBe(first.job.jobId);
		expect(again.replayed).toBe(true);
		await w.runAlarms();
		// After the run ended, the same id still gives that run and takes no new count.
		const later = await startThumbnailJob(ON, input, w.deps);
		expect(later).toMatchObject({ ok: true, replayed: true, job: { jobId: first.job.jobId, status: 'done' } });
		expect(w.captures.length).toBe(1);
		// Four more presses (new ids) still fit in the limit of 5: the repeats counted for nothing.
		for (let run = 0; run < THUMBNAIL_JOB_SETTINGS.runsPerCreator - 1; run += 1) {
			w.advance(1_000);
			expect((await startThumbnailJob(ON, { ...input, attemptId: `0f8fad5b-d9cb-469f-a165-7086772895${String(run).padStart(2, '0')}` }, w.deps)).ok, `press ${run + 2}`).toBe(true);
			await w.runAlarms();
		}
		// The same id from another owner is another press: it is not given the first owner's run.
		const other = await startThumbnailJob(ON, { ...input, ownerKey: 'other@example.com', publishedUrl: OTHER_SITE }, w.deps);
		expect(other).toMatchObject({ ok: true });
		expect(other.ok && other.job.jobId).not.toBe(first.job.jobId);
	});

	it('forgets the id of a start that was refused, so the same press can start later', async () => {
		const w = world();
		const input = { source: 'dashboard' as const, ownerKey: 'creator@example.com', publishedUrl: SITE };
		expect((await startThumbnailJob(ON, input, w.deps)).ok).toBe(true);
		const press = { ...input, attemptId: '11111111-1111-4111-8111-111111111111' };
		expect(await startThumbnailJob(ON, press, w.deps)).toMatchObject({ ok: false, code: 'RUN_IN_PROGRESS' });
		await w.runAlarms();
		expect(await startThumbnailJob(ON, press, w.deps)).toMatchObject({ ok: true });
	});
});

describe('how long things stay', () => {
	it('does not read a job or a file after its time, also when the delete alarm has not run', async () => {
		const w = world();
		const started = await start(w);
		if (!started.ok) throw new Error('not started');
		await w.runAlarms();
		const key = { jobId: started.job.jobId, ownerKey: 'creator@example.com' };
		expect((await readThumbnailJob(key, w.deps))?.status).toBe('done');
		w.advance(THUMBNAIL_JOB_SETTINGS.resultTtlMs - 1);
		expect(await readThumbnailJobFile({ ...key, name: 'example-template-full-bleed-main.webp' }, w.deps)).not.toBeNull();
		// One millisecond later the time has passed. No alarm ran: the data is still in storage and is not served.
		w.advance(1);
		expect(w.stores.get(`thumbnail-job:${started.job.jobId}`)?.size).toBeGreaterThan(0);
		expect(await readThumbnailJob(key, w.deps)).toBeNull();
		expect(await readThumbnailJobFile({ ...key, name: 'example-template-full-bleed-main.webp' }, w.deps)).toBeNull();
	});

	it('deletes a run counter, the capacity table and an attempt record when they hold nothing in their window', async () => {
		const w = world();
		expect((await startThumbnailJob(ON, { source: 'dashboard', ownerKey: 'creator@example.com', publishedUrl: SITE, attemptId: '0f8fad5b-d9cb-469f-a165-70867728950e' }, w.deps)).ok).toBe(true);
		await w.runAlarms();
		const kept = () => [...w.stores.entries()].filter(([, map]) => map.size > 0).map(([name]) => name.replace(/:.*/, '')).sort();
		expect(kept()).toEqual(['thumbnail-capacity', 'thumbnail-idem', 'thumbnail-job', 'thumbnail-limit', 'thumbnail-limit']);
		// Past every window: each object's own alarm deletes its storage. Nothing waits for new traffic.
		w.advance(THUMBNAIL_JOB_SETTINGS.limitWindowMs + THUMBNAIL_JOB_SETTINGS.busySlotMs + THUMBNAIL_JOB_SETTINGS.waitBudgetMs + 5_000);
		await w.runAlarms();
		await w.runAlarms();
		expect(kept()).toEqual([]);
	});

	it('hashes an owner key with the key of the Worker: the same email gives another hash under another key, and no plain hash is stored', async () => {
		const plain = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('creator@example.com'))), (byte) => byte.toString(16).padStart(2, '0')).join('');
		const keyed = await thumbnailOwnerHash('Creator@Example.com ', HASH_KEY);
		expect(keyed).toBe(await thumbnailOwnerHash('creator@example.com', HASH_KEY));
		expect(keyed).not.toBe(plain);
		expect(keyed).not.toBe(await thumbnailOwnerHash('creator@example.com', 'another-key'));
		const w = world();
		await start(w);
		expect([...w.stores.keys()].join(' ')).not.toContain(plain);
		expect(JSON.stringify([...w.stores.values()].map((map) => [...map.values()]))).not.toContain(plain);
		// Without a secret for the hash key the jobs are off.
		expect(await thumbnailHashKey({})).toBeNull();
		expect(await thumbnailHashKey({ THUMBNAIL_HASH_KEY: 'short' })).toBeNull();
		expect(await thumbnailHashKey({ THUMBNAIL_HASH_KEY: HASH_SECRET })).toMatch(/^[0-9a-f]{64}$/);
		expect(await thumbnailHashKey({ THUMBNAIL_FORM_ROUTE_KEY: HASH_SECRET })).toBe(await thumbnailHashKey({ THUMBNAIL_HASH_KEY: HASH_SECRET }));
		expect(await startThumbnailJob(ON, { source: 'dashboard', ownerKey: 'creator@example.com', publishedUrl: SITE }, { ...w.deps, hashKey: null })).toMatchObject({ ok: false, code: 'DISABLED' });
	});
});

describe('byte limits of stored files', () => {
	it('does not store or serve a file that failed its check or is over the limit, and keeps what the check said', async () => {
		const result = captured();
		const tooLarge = webp(THUMBNAIL_JOB_SETTINGS.maxFileBytes + 5_000);
		let binary = '';
		for (const byte of tooLarge) binary += String.fromCharCode(byte);
		result.files.push({ ...result.files[0], file_name: 'example-template-framed-tone-main.webp', option: 'framed-tone', data: btoa(binary), check: checkThumbnailFile(tooLarge) });
		// A file whose data is larger than its own check says: the bytes decide, not the label.
		result.files.push({ ...result.files[0], file_name: 'example-template-framed-accent-main.webp', option: 'framed-accent', data: btoa(binary) });
		const w = world({ capture: async () => result });
		const started = await start(w);
		if (!started.ok) throw new Error('not started');
		await w.runAlarms();
		const key = { jobId: started.job.jobId, ownerKey: 'creator@example.com' };
		const done = await readThumbnailJob(key, w.deps);
		expect(done?.result?.files.map((file) => [file.name, file.stored, file.check.ok])).toEqual([
			['example-template-full-bleed-main.webp', true, true],
			['example-template-full-bleed-hover.webp', true, true],
			['example-template-framed-tone-main.webp', false, false],
			['example-template-framed-accent-main.webp', false, true]
		]);
		expect(await readThumbnailJobFile({ ...key, name: 'example-template-full-bleed-main.webp' }, w.deps)).not.toBeNull();
		expect(await readThumbnailJobFile({ ...key, name: 'example-template-framed-tone-main.webp' }, w.deps)).toBeNull();
		expect(await readThumbnailJobFile({ ...key, name: 'example-template-framed-accent-main.webp' }, w.deps)).toBeNull();
		const stored = [...(w.stores.get(`thumbnail-job:${started.job.jobId}`)?.keys() ?? [])].filter((name) => name.startsWith('tj:file:')).join(' ');
		expect(stored).not.toContain('framed-tone');
		expect(stored).not.toContain('framed-accent');
	});
});

// ---------- the second review: leases, the end of a browser session, the start claim ----------

const S = THUMBNAIL_JOB_SETTINGS;
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
const siteOf = (index: number) => `https://lease-${index}.webflow.io/`;
const formStart = (w: ReturnType<typeof world>, url: string, attemptId?: string) => startThumbnailJob(ON, { source: 'form', ownerKey: `site:${new URL(url).hostname}`, publishedUrl: url, ...(attemptId ? { attemptId } : {}) }, w.deps);
const capacityOf = (w: ReturnType<typeof world>) => (w.stores.get(THUMBNAIL_CAPACITY_OBJECT)?.get('tj:capacity') as { active: Array<{ jobId: string; held?: boolean }>; waiting: unknown[] }) ?? { active: [], waiting: [] };

describe('a browser session whose end is not confirmed', () => {
	it('keeps its place in the capacity after the run ended, by no job, until the safe time; the site and the account are free at once', async () => {
		const w = world({
			capture: async (_request, session) => {
				if (session) session.end = 'unconfirmed';
				return captured();
			}
		});
		// Three runs end, each with a browser session that nobody could confirm as closed.
		for (let index = 0; index < S.maxConcurrentRuns; index += 1) expect((await formStart(w, siteOf(index))).ok).toBe(true);
		await w.runAlarms();
		expect(capacityOf(w).active.map((entry) => entry.held)).toEqual([true, true, true]);
		// The runs read as done, and their sites can start again: the lease of a site ends with its job.
		const fourth = await formStart(w, siteOf(0));
		if (!fourth.ok) throw new Error('not started');
		// But no browser starts: the three places are still counted.
		await w.runAlarms();
		expect(w.captures.length).toBe(0);
		expect((await readThumbnailJob({ jobId: fourth.job.jobId, ownerKey: 'site:lease-0.webflow.io' }, w.deps))!.status).toBe('queued');
		w.advance(S.uncertainSessionHoldMs - 2_000);
		await w.runAlarms();
		expect((await readThumbnailJob({ jobId: fourth.job.jobId, ownerKey: 'site:lease-0.webflow.io' }, w.deps))!.status).toBe('queued');
		// After the safe time the places are free and the waiting run gets its browser.
		w.advance(2_001 + S.waitRetryMs);
		await w.runAlarms();
		expect((await readThumbnailJob({ jobId: fourth.job.jobId, ownerKey: 'site:lease-0.webflow.io' }, w.deps))!.status).toBe('done');
	});

	it('gives the place back at once when the end of the session is confirmed (the capture says nothing, or says confirmed)', async () => {
		const w = world();
		for (let index = 0; index < S.maxConcurrentRuns; index += 1) expect((await formStart(w, siteOf(index))).ok).toBe(true);
		await w.runAlarms();
		expect(capacityOf(w).active).toEqual([]);
	});

	it('keeps the place of a run that was cut off: nobody closed its browser', async () => {
		const w = world({ capture: () => new Promise(() => undefined) });
		const started = await formStart(w, siteOf(0));
		if (!started.ok) throw new Error('not started');
		void w.startAlarms();
		await tick();
		// The platform runs the alarm again after it was cut off.
		await runThumbnailObjectAlarm(storageOfJob(w, started.job.jobId), w.deps);
		expect((await readThumbnailJob({ jobId: started.job.jobId, ownerKey: 'site:lease-0.webflow.io' }, w.deps))!.status).toBe('failed');
		expect(capacityOf(w).active.map((entry) => [entry.jobId, entry.held])).toEqual([[`held:${started.job.jobId}`, true]]);
	});

	it(`counts a run that never reported back for ${S.capacityLeaseMs / 1000} s: the run, the cleanup, and the idle time of the browser service`, async () => {
		const w = world({ capture: () => new Promise(() => undefined) });
		for (let index = 0; index < S.maxConcurrentRuns; index += 1) expect((await formStart(w, siteOf(index))).ok).toBe(true);
		void w.startAlarms();
		await tick();
		// The old lease was 150 s. At 160 s a hanging browser can still be alive, so its place must still be counted.
		w.advance(160_000);
		const waiting = await formStart(w, siteOf(7));
		if (!waiting.ok) throw new Error('not started');
		expect(capacityOf(w).active.length).toBe(S.maxConcurrentRuns);
		expect(capacityOf(w).waiting.length).toBe(1);
		expect(S.capacityLeaseMs).toBeGreaterThanOrEqual(110_000 + S.cleanupBoundMs + 60_000);
		w.advance(S.capacityLeaseMs - 160_000 + 1);
		expect((await formStart(w, siteOf(8))).ok).toBe(true);
		expect(capacityOf(w).active.filter((entry) => !entry.jobId.includes('lease')).length).toBeLessThanOrEqual(S.maxConcurrentRuns);
	});
});

/** The storage of one job object, as the alarm gets it. */
function storageOfJob(w: ReturnType<typeof world>, jobId: string): ThumbnailJobStorage {
	const map = w.stores.get(`thumbnail-job:${jobId}`)!;
	return {
		get: async <T>(key: string) => map.get(key) as T | undefined,
		put: async (entries) => void Object.entries(entries).forEach(([key, value]) => map.set(key, structuredClone(value))),
		deleteAll: async () => map.clear(),
		setAlarm: async () => undefined
	};
}

describe('the lease of a site and of an account', () => {
	it('covers the wait and the run: a second start of the site is refused while its first job waits, and while it then runs', async () => {
		const release: Array<() => void> = [];
		const w = world({ capture: () => new Promise((resolve) => release.push(() => resolve(captured()))) });
		// Three other runs hold the browsers. The run of our site waits in the line.
		for (let index = 0; index < S.maxConcurrentRuns; index += 1) expect((await formStart(w, siteOf(index))).ok).toBe(true);
		void w.startAlarms();
		await tick();
		const ours = await startThumbnailJob(ON, { source: 'dashboard', ownerKey: 'creator@example.com', publishedUrl: SITE }, w.deps);
		if (!ours.ok) throw new Error('not started');
		// It waits 80 s, then a browser is free and it runs.
		w.advance(80_000);
		release.splice(0, 1).forEach((done) => done());
		await tick();
		void w.startAlarms();
		await tick();
		expect((await readThumbnailJob({ jobId: ours.job.jobId, ownerKey: 'creator@example.com' }, w.deps))!.status).toBe('running');
		// 100 s into its run: 180 s after its start. The old lease ended at 150 s, so a second run of the same site and account was admitted here.
		w.advance(100_000);
		expect(await formStart(w, SITE)).toMatchObject({ ok: false, code: 'RUN_IN_PROGRESS' });
		expect(await startThumbnailJob(ON, { source: 'dashboard', ownerKey: 'creator@example.com', publishedUrl: OTHER_SITE }, w.deps)).toMatchObject({ ok: false, code: 'RUN_IN_PROGRESS' });
		// The run ends: the next start is admitted at once.
		release.splice(0).forEach((done) => done());
		await tick();
		expect((await readThumbnailJob({ jobId: ours.job.jobId, ownerKey: 'creator@example.com' }, w.deps))!.status).toBe('done');
		expect((await formStart(w, SITE)).ok).toBe(true);
	});

	it('is renewed and ended only by the job that holds it', async () => {
		const w = world();
		const map = new Map<string, unknown>();
		const storage: ThumbnailJobStorage = { get: async <T>(key: string) => map.get(key) as T | undefined, put: async (entries) => void Object.entries(entries).forEach(([key, value]) => map.set(key, structuredClone(value))), deleteAll: async () => map.clear(), setAlarm: async () => undefined };
		expect((await takeThumbnailRunSlot(storage, 'job-a', 1_000)).ok).toBe(true);
		// Another job cannot renew or end the lease of job a.
		expect(await renewThumbnailRunSlot(storage, 'job-b', 2_000)).toEqual({ ok: false });
		await releaseThumbnailRunSlot(storage, 'job-b');
		expect(await takeThumbnailRunSlot(storage, 'job-b', 3_000)).toMatchObject({ ok: false, reason: 'busy' });
		// While it waits, the lease lasts for the whole wait. Then the holder renews it for the run.
		expect(await takeThumbnailRunSlot(storage, 'job-b', 1_000 + S.waitLeaseMs - 1)).toMatchObject({ ok: false, reason: 'busy' });
		expect(await renewThumbnailRunSlot(storage, 'job-a', 1_000 + S.waitLeaseMs - 1)).toEqual({ ok: true });
		expect(await takeThumbnailRunSlot(storage, 'job-b', 1_000 + S.waitLeaseMs + S.busySlotMs - 2)).toMatchObject({ ok: false, reason: 'busy' });
		// A job that did not report back loses the lease after the run time. The next job takes it, and the old job cannot renew it or end it.
		expect((await takeThumbnailRunSlot(storage, 'job-b', 1_000 + S.waitLeaseMs + S.busySlotMs)).ok).toBe(true);
		expect(await renewThumbnailRunSlot(storage, 'job-a', 1_000 + S.waitLeaseMs + S.busySlotMs + 1)).toEqual({ ok: false });
		await releaseThumbnailRunSlot(storage, 'job-a');
		expect(await takeThumbnailRunSlot(storage, 'job-c', 1_000 + S.waitLeaseMs + S.busySlotMs + 2)).toMatchObject({ ok: false, reason: 'busy' });
		expect(S.waitLeaseMs).toBeGreaterThan(S.waitBudgetMs + S.waitRetryMs);
		void w;
	});

	it('does not start a job after its waiting time, and a job that lost its lease starts no browser and leaves the lease of the new holder alone', async () => {
		const w = world({ capture: () => new Promise(() => undefined) });
		for (let index = 0; index < S.maxConcurrentRuns; index += 1) expect((await formStart(w, siteOf(index))).ok).toBe(true);
		void w.startAlarms();
		await tick();
		const first = await formStart(w, SITE);
		if (!first.ok) throw new Error('not started');
		// Nothing wakes the first job for longer than its lease. A second job of the site is then admitted and waits.
		w.advance(S.waitLeaseMs + 1);
		const second = await formStart(w, SITE);
		if (!second.ok) throw new Error('not started');
		// The first job wakes late: it fails, and its end does not free the lease that the second job holds.
		await runThumbnailObjectAlarm(storageOfJob(w, first.job.jobId), w.deps);
		expect((await readThumbnailJob({ jobId: first.job.jobId, ownerKey: FORM_KEY }, w.deps))!.error?.code).toBe('CAPACITY_TIMEOUT');
		expect(await formStart(w, SITE)).toMatchObject({ ok: false, code: 'RUN_IN_PROGRESS' });
	});
});

describe('one attempt id has one state and one job id', () => {
	const ATTEMPT_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
	const press = { source: 'dashboard' as const, ownerKey: 'creator@example.com', publishedUrl: SITE, attemptId: ATTEMPT_ID };

	/** A world in which the first start stops between its claim and the making of its job, until the test lets it go on. */
	function slowFirstStart() {
		const w = world();
		let hold: (() => void) | null = null;
		let held = false;
		const call = w.deps.call;
		w.deps.call = async (name, path, init) => {
			if (path === '/thumbnail-limit/take' && !held) {
				held = true;
				await new Promise<void>((resolve) => (hold = resolve));
			}
			return call(name, path, init);
		};
		return { w, letGo: () => hold?.() };
	}

	it('answers a repeat with "pending" under the same job id while the first start has not made the job, and with the job after that; one run, one count', async () => {
		const { w, letGo } = slowFirstStart();
		const first = startThumbnailJob(ON, press, w.deps);
		await tick();
		// The repeat arrives in the gap. The old code gave it a new job id and let it start a second job.
		const repeat = await startThumbnailJob(ON, press, w.deps);
		expect(repeat).toMatchObject({ ok: true, replayed: true, job: { status: 'queued', result: null } });
		const asked = await findThumbnailJobByAttempt(ON, { ownerKey: press.ownerKey, attemptId: ATTEMPT_ID }, w.deps);
		letGo();
		const made = await first;
		if (!made.ok || !repeat.ok) throw new Error('not started');
		expect(made.replayed).toBeUndefined();
		expect(repeat.job.jobId).toBe(made.job.jobId);
		expect(asked?.jobId).toBe(made.job.jobId);
		await w.runAlarms();
		expect(await startThumbnailJob(ON, press, w.deps)).toMatchObject({ ok: true, replayed: true, job: { jobId: made.job.jobId, status: 'done' } });
		expect((await findThumbnailJobByAttempt(ON, { ownerKey: press.ownerKey, attemptId: ATTEMPT_ID }, w.deps))?.status).toBe('done');
		expect(w.captures.length).toBe(1);
		// One count: four more presses fit in the limit of 5.
		for (let run = 0; run < S.runsPerCreator - 1; run += 1) {
			w.advance(1_000);
			expect((await startThumbnailJob(ON, { ...press, attemptId: `0f8fad5b-d9cb-469f-a165-7086772895${String(run).padStart(2, '0')}` }, w.deps)).ok, `press ${run + 2}`).toBe(true);
			await w.runAlarms();
		}
	});

	it('lets only the holder of the pending record clear it: a repeat that got "pending" changes nothing', async () => {
		const w = world();
		const name = [...(await claimNames(w, press))][0];
		const claim = (token: string, jobId: string) => w.deps.call(name, '/thumbnail-idem/claim', { method: 'POST', body: { jobId, token } }).then((response) => response.json());
		const state = () => w.deps.call(name, '/thumbnail-idem/state').then((response) => (response.ok ? response.json() : null));
		expect(await claim('holder', 'job-1')).toMatchObject({ fresh: true, jobId: 'job-1' });
		expect(await claim('other', 'job-2')).toMatchObject({ fresh: false, jobId: 'job-1', state: 'pending' });
		await w.deps.call(name, '/thumbnail-idem/clear', { method: 'POST', body: { token: 'other' } });
		await w.deps.call(name, '/thumbnail-idem/commit', { method: 'POST', body: { token: 'other' } });
		expect(await state()).toMatchObject({ jobId: 'job-1', state: 'pending' });
		await w.deps.call(name, '/thumbnail-idem/commit', { method: 'POST', body: { token: 'holder' } });
		expect(await state()).toMatchObject({ jobId: 'job-1', state: 'committed' });
		// A committed record is not cleared by anyone: the job's own state is the state of the id.
		await w.deps.call(name, '/thumbnail-idem/clear', { method: 'POST', body: { token: 'holder' } });
		expect(await state()).toMatchObject({ jobId: 'job-1', state: 'committed' });
	});

	it('takes over a pending record whose start did not end, under the same job id, and a refused holder clears its own record', async () => {
		const w = world();
		const name = [...(await claimNames(w, press))][0];
		// A start wrote its record and then stopped (the Worker was cut off).
		await w.deps.call(name, '/thumbnail-idem/claim', { method: 'POST', body: { jobId: '00000000-0000-4000-8000-00000000dead', token: 'gone' } });
		expect(await startThumbnailJob(ON, press, w.deps)).toMatchObject({ ok: true, replayed: true, job: { jobId: '00000000-0000-4000-8000-00000000dead', status: 'queued' } });
		w.advance(S.pendingClaimMs + 1);
		const taken = await startThumbnailJob(ON, press, w.deps);
		expect(taken).toMatchObject({ ok: true, job: { jobId: '00000000-0000-4000-8000-00000000dead' } });
		expect(taken.ok && taken.replayed).toBeUndefined();
		await w.runAlarms();
		expect(w.captures.length).toBe(1);

		// A start that is refused clears its own record, so the same press can start later.
		const other = { ...press, attemptId: '11111111-1111-4111-8111-111111111111' };
		w.advance(1_000);
		expect((await start(w)).ok).toBe(true);
		expect(await startThumbnailJob(ON, other, w.deps)).toMatchObject({ ok: false, code: 'RUN_IN_PROGRESS' });
		expect(await findThumbnailJobByAttempt(ON, { ownerKey: other.ownerKey, attemptId: other.attemptId }, w.deps)).toBeNull();
	});

	it('answers nothing about an attempt of another owner, an id that is not an id, or with the service off', async () => {
		const w = world();
		const made = await startThumbnailJob(ON, press, w.deps);
		expect(made.ok).toBe(true);
		expect(await findThumbnailJobByAttempt(ON, { ownerKey: 'other@example.com', attemptId: ATTEMPT_ID }, w.deps)).toBeNull();
		expect(await findThumbnailJobByAttempt(ON, { ownerKey: press.ownerKey, attemptId: '../x' }, w.deps)).toBeNull();
		expect(await findThumbnailJobByAttempt({}, { ownerKey: press.ownerKey, attemptId: ATTEMPT_ID }, w.deps)).toBeNull();
	});
});

/** The names of the attempt records in a world after one claim of this press. */
async function claimNames(w: ReturnType<typeof world>, press: { ownerKey: string; attemptId: string }): Promise<Set<string>> {
	return new Set([`thumbnail-idem:${await thumbnailOwnerHash(`${press.ownerKey}\n${press.attemptId}`, HASH_KEY)}`]);
}
