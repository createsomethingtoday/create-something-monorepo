import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$lib/server/r2', () => ({
	uploadToR2: vi.fn(async () => ({ url: 'https://uploads.test/a.webp', key: 'a.webp', size: 64 }))
}));

import { POST } from './+server';

/** A WebP header with a VP8X chunk of 750x995, enough for the route's checks. */
function webpFile(): File {
	const bytes = new Uint8Array(64);
	bytes.set([0x52, 0x49, 0x46, 0x46, 56, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0]);
	const w = 750 - 1;
	const h = 995 - 1;
	bytes.set([w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff, h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff], 24);
	return new File([bytes], 'thumb.webp', { type: 'image/webp' });
}

function event(env: Record<string, unknown>, fields: Record<string, string> = { type: 'thumbnail' }) {
	const formData = new FormData();
	formData.append('file', webpFile());
	for (const [key, value] of Object.entries(fields)) formData.append(key, value);
	return {
		request: new Request('https://dashboard.test/api/upload', { method: 'POST', body: formData }),
		locals: { user: { email: 'creator@example.com' } },
		platform: { env: { UPLOADS: {}, ...env } }
	} as never;
}

const configured = { THUMBNAIL_CHECK_URL: 'https://check.test', THUMBNAIL_CHECK_SECRET: 'secret' };

describe('thumbnail image check at upload', () => {
	const fetchMock = vi.fn();

	beforeEach(() => {
		fetchMock.mockReset();
		vi.stubGlobal('fetch', fetchMock);
		vi.spyOn(console, 'warn').mockImplementation(() => {});
	});

	it('makes no request when the check is not configured (the default)', async () => {
		const response = await POST(event({}));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ url: 'https://uploads.test/a.webp', key: 'a.webp', size: 64 });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('adds the warnings to the answer and the upload succeeds', async () => {
		fetchMock.mockResolvedValue(
			Response.json({ policy: 'creator', warnings: [{ kind: 'added_label', message: 'Text was added.' }] })
		);
		const response = await POST(event(configured, { type: 'thumbnail', thumbnailRole: 'hover' }));
		expect(response.status).toBe(200);
		const body = (await response.json()) as { url: string; warnings?: unknown };
		expect(body.url).toBe('https://uploads.test/a.webp');
		expect(body.warnings).toEqual([{ kind: 'added_label', message: 'Text was added.' }]);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('https://check.test/check');
		expect(init.headers['x-thumbnail-role']).toBe('hover');
		expect(init.headers['x-upload-source']).toBe('dashboard');
	});

	it('continues the upload when the check fails', async () => {
		fetchMock.mockRejectedValue(new Error('service down'));
		const response = await POST(event(configured));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ url: 'https://uploads.test/a.webp', key: 'a.webp', size: 64 });
	});

	it('does not check other upload types', async () => {
		const response = await POST(event(configured, { type: 'image' }));
		expect(response.status).toBe(200);
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
