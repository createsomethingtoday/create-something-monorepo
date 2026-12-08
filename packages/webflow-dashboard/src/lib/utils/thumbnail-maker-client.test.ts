import { describe, expect, it, vi } from 'vitest';
import { THUMBNAIL_RUN_WAIT_MS, startThumbnailRun, thumbnailMakerEnabled, thumbnailOptionFileUrl, uploadThumbnailOption, waitForThumbnailRun } from './thumbnail-maker-client';
import { THUMBNAIL_MAKER_TEXT, thumbnailErrorText, thumbnailLimitText, thumbnailWarningText } from './thumbnail-maker-text';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const job = (status: string, extra: Record<string, unknown> = {}) => ({ jobId: 'j1', status, createdAt: 1, finishedAt: null, expiresAt: null, error: null, result: null, ...extra });
const file = { name: 'example-template-full-bleed-main.webp', option: 'full-bleed', kind: 'main' as const, check: { format: 'webp', width: 750, height: 995, bytes: 1000, ok: true, problems: [] }, warnings: [] };

describe('the setting on the page', () => {
	it('reads as off on any failure, so nothing shows', async () => {
		expect(await thumbnailMakerEnabled('rec1', (async () => json({ enabled: true })) as typeof fetch)).toBe(true);
		expect(await thumbnailMakerEnabled('rec1', (async () => json({ enabled: false })) as typeof fetch)).toBe(false);
		expect(await thumbnailMakerEnabled('rec1', (async () => json({}, 500)) as typeof fetch)).toBe(false);
		expect(
			await thumbnailMakerEnabled('rec1', (async () => {
				throw new Error('offline');
			}) as typeof fetch)
		).toBe(false);
	});
});

describe('a run', () => {
	it('starts with a POST that carries no address, only the id of this press', async () => {
		const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => json({ ok: true, job: job('queued') }, 202));
		expect(await startThumbnailRun('rec1', fetcher as unknown as typeof fetch)).toMatchObject({ job: { jobId: 'j1' } });
		const [url, init] = fetcher.mock.calls[0];
		expect(url).toBe('/api/assets/rec1/thumbnail-options');
		expect(init?.method).toBe('POST');
		const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
		expect(Object.keys(body)).toEqual(['attempt']);
		expect(body.attempt).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
		// Each press has its own id.
		await startThumbnailRun('rec1', fetcher as unknown as typeof fetch);
		expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body)).attempt).not.toBe(body.attempt);
	});

	it('repeats a start one time when its answer was lost, with the same id, so the service gives the same run', async () => {
		let calls = 0;
		const bodies: string[] = [];
		const fetcher = (async (_url: string, init?: RequestInit) => {
			bodies.push(String(init?.body));
			calls += 1;
			if (calls === 1) throw new Error('network');
			return json({ ok: true, job: job('queued') }, 202);
		}) as unknown as typeof fetch;
		expect(await startThumbnailRun('rec1', fetcher)).toMatchObject({ job: { jobId: 'j1' } });
		expect(bodies.length).toBe(2);
		expect(bodies[1]).toBe(bodies[0]);
		// Two lost answers: the page says that the service is not available. No third try.
		const down = vi.fn(async () => {
			throw new Error('network');
		});
		expect(await startThumbnailRun('rec1', down as unknown as typeof fetch)).toEqual({ code: 'UNAVAILABLE' });
		expect(down).toHaveBeenCalledTimes(2);
	});

	it('gives the code and the wait of a refused start', async () => {
		const fetcher = (async () => json({ ok: false, code: 'LIMIT_REACHED', retryAfterSeconds: 600 }, 429)) as typeof fetch;
		expect(await startThumbnailRun('rec1', fetcher)).toEqual({ code: 'LIMIT_REACHED', retryAfterSeconds: 600 });
	});

	it('waits until the run is done, and one lost request does not end the wait', async () => {
		const answers = [() => json({ ok: true, job: job('running') }), () => Promise.reject(new Error('offline')), () => json({ ok: true, job: job('done', { result: { files: [file] } }) })];
		const fetcher = vi.fn(async () => answers.shift()!());
		const result = await waitForThumbnailRun('rec1', 'j1', { fetcher: fetcher as unknown as typeof fetch, sleep: async () => undefined });
		expect(result).toMatchObject({ job: { status: 'done' } });
		expect(fetcher).toHaveBeenCalledTimes(3);
	});

	it('ends with the code of a failed run, and ends by itself when the run never finishes', async () => {
		const failed = (async () => json({ ok: true, job: job('failed', { error: { code: 'REDIRECT_NOT_ALLOWED', message: 'x' } }) })) as typeof fetch;
		expect(await waitForThumbnailRun('rec1', 'j1', { fetcher: failed, sleep: async () => undefined })).toEqual({ code: 'REDIRECT_NOT_ALLOWED' });
		let now = 0;
		const never = (async () => json({ ok: true, job: job('running') })) as typeof fetch;
		const result = await waitForThumbnailRun('rec1', 'j1', { fetcher: never, sleep: async (ms) => void (now += ms), now: () => now, timeoutMs: 10_000 });
		expect(result).toEqual({ code: 'CAPTURE_FAILED' });
		const gone = (async () => json({ ok: false, code: 'EXPIRED' }, 404)) as typeof fetch;
		expect(await waitForThumbnailRun('rec1', 'j1', { fetcher: gone, sleep: async () => undefined })).toMatchObject({ code: 'EXPIRED' });
	});
});

describe('the time limit of the wait', () => {
	it('still returns a run that ends after the longest wait and capture of the job service (221 s)', async () => {
		let now = 0;
		const late = (async () => json({ ok: true, job: job(now >= 221_000 ? 'done' : 'running') })) as typeof fetch;
		const result = await waitForThumbnailRun('rec1', 'j1', { fetcher: late, sleep: async (ms) => void (now += ms), now: () => now });
		expect(result).toMatchObject({ job: { status: 'done' } });
		expect(THUMBNAIL_RUN_WAIT_MS).toBeGreaterThanOrEqual(221_000 + 2 * 2_500);
	});
});

describe('the chosen file', () => {
	it('goes through the normal thumbnail upload with type=thumbnail', async () => {
		const calls: Array<{ url: string; init?: RequestInit }> = [];
		const fetcher = (async (url: string, init?: RequestInit) => {
			calls.push({ url, init });
			return url === '/api/upload' ? json({ url: 'https://dashboard.example/api/uploads/x.webp', key: 'x', size: 4 }) : new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 });
		}) as unknown as typeof fetch;
		expect(await uploadThumbnailOption('rec1', 'j1', file, fetcher)).toBe('https://dashboard.example/api/uploads/x.webp');
		expect(calls[0].url).toBe(thumbnailOptionFileUrl('rec1', 'j1', file.name));
		expect(calls[1].url).toBe('/api/upload');
		const form = calls[1].init?.body as FormData;
		expect(form.get('type')).toBe('thumbnail');
		const sent = form.get('file') as File;
		expect([sent.name, sent.type, sent.size]).toEqual([file.name, 'image/webp', 4]);
	});

	it('fails with the upload route\'s own message when the upload is refused, and uploads nothing when the file is gone', async () => {
		const refused = (async (url: string) => (url === '/api/upload' ? json({ message: 'Thumbnail must be 750x995' }, 400) : new Response(new Uint8Array([1]), { status: 200 }))) as unknown as typeof fetch;
		await expect(uploadThumbnailOption('rec1', 'j1', file, refused)).rejects.toThrow('Thumbnail must be 750x995');
		const gone = vi.fn(async () => new Response('', { status: 404 }));
		await expect(uploadThumbnailOption('rec1', 'j1', file, gone as unknown as typeof fetch)).rejects.toThrow();
		expect(gone).toHaveBeenCalledTimes(1);
	});
});

describe('creator text', () => {
	it('has a text for the pinned warning, the limit and each failure', () => {
		expect(thumbnailWarningText({ code: 'PINNED_ELEMENT_REPEATS', message: 'x' })).toBe(THUMBNAIL_MAKER_TEXT.pinnedWarning);
		expect(thumbnailWarningText({ code: 'PINNED_ELEMENT_POSSIBLE', message: 'x' })).toBe(THUMBNAIL_MAKER_TEXT.pinnedWarning);
		expect(thumbnailWarningText({ code: 'PAGE_SHORT', message: 'The page is shorter than the image.' })).toBe('The page is shorter than the image.');
		expect(thumbnailLimitText(1200)).toContain('about 20 minutes');
		expect(thumbnailLimitText(30)).toContain('about 1 minute.');
		expect(thumbnailErrorText('LIMIT_REACHED', 61)).toContain('about 2 minutes');
		expect(thumbnailErrorText('RUN_IN_PROGRESS')).toBe(THUMBNAIL_MAKER_TEXT.busy);
		expect(thumbnailErrorText('REDIRECT_NOT_ALLOWED')).toBe(THUMBNAIL_MAKER_TEXT.redirect);
		expect(thumbnailErrorText('CAPTURE_FAILED')).toBe(THUMBNAIL_MAKER_TEXT.failed);
		expect(thumbnailErrorText(undefined)).toBe(THUMBNAIL_MAKER_TEXT.failed);
		expect(thumbnailErrorText('NO_PUBLISHED_ADDRESS')).toBe(THUMBNAIL_MAKER_TEXT.noAddress);
	});

	it('does not tell a creator to upload an own image', () => {
		const texts = [...Object.values(THUMBNAIL_MAKER_TEXT), thumbnailLimitText(60), ...['LIMIT_REACHED', 'REDIRECT_NOT_ALLOWED', 'UNAVAILABLE', 'CAPTURE_FAILED'].map((code) => thumbnailErrorText(code))];
		for (const text of texts) expect(text).not.toMatch(/upload your own images/i);
		for (const text of [THUMBNAIL_MAKER_TEXT.failed, THUMBNAIL_MAKER_TEXT.redirect, THUMBNAIL_MAKER_TEXT.uploadFailed, THUMBNAIL_MAKER_TEXT.unavailable]) expect(text).toContain('open a support ticket');
	});
});

describe('the automatic start in the browser', () => {
	const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

	it('reads the two settings; the automatic start is off when the maker is off or the answer fails', async () => {
		const { thumbnailMakerSettings } = await import('./thumbnail-maker-client');
		expect(await thumbnailMakerSettings('recOwn', async () => answer({ enabled: true, autoStart: true }))).toEqual({ enabled: true, autoStart: true, known: true });
		expect(await thumbnailMakerSettings('recOwn', async () => answer({ enabled: true }))).toEqual({ enabled: true, autoStart: false, known: true });
		expect(await thumbnailMakerSettings('recOwn', async () => answer({ enabled: false, autoStart: true }))).toEqual({ enabled: false, autoStart: false, known: true });
		expect(await thumbnailMakerSettings('recOwn', async () => answer({}, 500))).toEqual({ enabled: false, autoStart: false, known: false });
		expect(await thumbnailMakerSettings('recOwn', async () => { throw new Error('offline'); })).toEqual({ enabled: false, autoStart: false, known: false });
	});

	it('asks one time, with no body and no address, and gives the run or the refusal', async () => {
		const { autoStartThumbnailRun } = await import('./thumbnail-maker-client');
		const calls: Array<[string, RequestInit | undefined]> = [];
		const started = await autoStartThumbnailRun('recOwn', async (input, init) => {
			calls.push([String(input), init]);
			return answer({ ok: true, job: { jobId: 'j1', status: 'running' } });
		});
		expect(started).toMatchObject({ job: { jobId: 'j1' } });
		expect(calls).toEqual([['/api/assets/recOwn/thumbnail-options/auto', { method: 'POST' }]]);
		expect(await autoStartThumbnailRun('recOwn', async () => answer({ ok: false, code: 'LIMIT_REACHED', retryAfterSeconds: 60 }, 429))).toMatchObject({ code: 'LIMIT_REACHED', retryAfterSeconds: 60 });
		let tries = 0;
		expect(await autoStartThumbnailRun('recOwn', async () => { tries += 1; throw new Error('offline'); })).toEqual({ code: 'UNAVAILABLE' });
		expect(tries).toBe(1);
	});

	it('asks for a run that may be done already at once (firstAt: 0)', async () => {
		const { waitForThumbnailRun } = await import('./thumbnail-maker-client');
		const waits: number[] = [];
		const finished = await waitForThumbnailRun('recOwn', 'j1', {
			fetcher: async () => answer({ ok: true, job: { jobId: 'j1', status: 'done', result: { options: [] } } }),
			sleep: async (ms) => void waits.push(ms),
			firstAt: 0
		});
		expect(finished).toMatchObject({ job: { status: 'done' } });
		expect(waits).toEqual([0]);
	});
});
