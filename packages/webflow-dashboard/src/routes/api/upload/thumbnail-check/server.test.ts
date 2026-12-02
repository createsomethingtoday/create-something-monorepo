import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './+server';
import { POST as UPLOAD } from '../+server';

vi.mock('$lib/server/r2', () => ({
	uploadToR2: vi.fn(async () => ({ url: 'https://uploads.test/a.webp', key: 'a.webp', size: 64 }))
}));

/** A WebP header with a VP8X chunk of the given size, enough for the route's checks. */
function webpFile(width = 750, height = 995): File {
	const bytes = new Uint8Array(64);
	bytes.set([0x52, 0x49, 0x46, 0x46, 56, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0]);
	const w = width - 1;
	const h = height - 1;
	bytes.set([w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff, h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff], 24);
	return new File([bytes], 'thumb.webp', { type: 'image/webp' });
}

function event(
	env: Record<string, unknown>,
	fields: Record<string, string> = {},
	file: File = webpFile(),
	user: { email: string } | null = { email: 'creator@example.com' }
) {
	const formData = new FormData();
	formData.append('file', file);
	for (const [key, value] of Object.entries(fields)) formData.append(key, value);
	return {
		request: new Request('https://dashboard.test/api/upload/thumbnail-check', { method: 'POST', body: formData }),
		locals: { user },
		platform: { env: { UPLOADS: {}, ...env } }
	} as never;
}

const configured = { THUMBNAIL_CHECK_URL: 'https://check.test', THUMBNAIL_CHECK_SECRET: 'secret' };

describe('thumbnail image check after a dashboard upload', () => {
	const fetchMock = vi.fn();

	beforeEach(() => {
		fetchMock.mockReset();
		vi.stubGlobal('fetch', fetchMock);
		vi.spyOn(console, 'warn').mockImplementation(() => {});
	});

	it('needs a signed-in creator', async () => {
		await expect(POST(event(configured, {}, webpFile(), null))).rejects.toMatchObject({ status: 401 });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('makes no request when the check is not configured (the default)', async () => {
		const response = await POST(event({}));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ warnings: [] });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('returns the warnings and sends the role and the source', async () => {
		fetchMock.mockResolvedValue(
			Response.json({ policy: 'creator', warnings: [{ kind: 'added_label', message: 'Text was added.' }] })
		);
		const response = await POST(event(configured, { thumbnailRole: 'hover' }));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ warnings: [{ kind: 'added_label', message: 'Text was added.' }] });
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('https://check.test/check');
		expect(init.headers['x-thumbnail-role']).toBe('hover');
		expect(init.headers['x-upload-source']).toBe('dashboard');
	});

	it('gives status 200 and an empty list when the check fails', async () => {
		fetchMock.mockRejectedValue(new Error('service down'));
		const response = await POST(event(configured));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ warnings: [] });
	});

	it('does not send a file that the upload would reject as a thumbnail', async () => {
		await POST(event(configured, {}, webpFile(1440, 900)));
		await POST(event(configured, {}, new File([new Uint8Array(64)], 'x.png', { type: 'image/png' })));
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('the upload route itself never calls the check, so the check cannot delay an upload', async () => {
		const formData = new FormData();
		formData.append('file', webpFile());
		formData.append('type', 'thumbnail');
		const response = await UPLOAD({
			request: new Request('https://dashboard.test/api/upload', { method: 'POST', body: formData }),
			locals: { user: { email: 'creator@example.com' } },
			platform: { env: { UPLOADS: {}, ...configured } }
		} as never);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ url: 'https://uploads.test/a.webp', key: 'a.webp', size: 64 });
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
