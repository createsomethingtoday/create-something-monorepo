import { describe, expect, it, vi } from 'vitest';
import { startThumbnailRun, thumbnailMakerEnabled, thumbnailOptionFileUrl, uploadThumbnailOption, waitForThumbnailRun } from './thumbnail-maker-client';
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
	it('starts with a POST that carries no address', async () => {
		const fetcher = vi.fn(async () => json({ ok: true, job: job('queued') }, 202));
		expect(await startThumbnailRun('rec1', fetcher as unknown as typeof fetch)).toMatchObject({ job: { jobId: 'j1' } });
		expect(fetcher).toHaveBeenCalledWith('/api/assets/rec1/thumbnail-options', { method: 'POST' });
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
});
