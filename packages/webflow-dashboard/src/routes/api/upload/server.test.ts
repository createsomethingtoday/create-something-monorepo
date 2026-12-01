import { beforeEach, describe, expect, it, vi } from 'vitest';
import { THUMBNAIL_UPLOAD_LIMITS } from '$lib/utils/upload-validation';

const uploadToR2 = vi.fn();

vi.mock('$lib/server/r2', () => ({ uploadToR2 }));

const { POST } = await import('./+server');

const ORIGIN = 'https://dashboard.example';

/** Smallest WebP container that carries a canvas size (VP8X), padded to `byteLength`. */
function createWebP(width: number, height: number, byteLength = 30): Uint8Array {
	const bytes = new Uint8Array(Math.max(byteLength, 30));
	const ascii = (offset: number, value: string) => {
		for (let i = 0; i < value.length; i++) bytes[offset + i] = value.charCodeAt(i);
	};
	ascii(0, 'RIFF');
	new DataView(bytes.buffer).setUint32(4, bytes.length - 8, true);
	ascii(8, 'WEBP');
	ascii(12, 'VP8X');
	bytes[16] = 10;
	const w = width - 1;
	const h = height - 1;
	bytes.set([w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff], 24);
	bytes.set([h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff], 27);
	return bytes;
}

function callUpload(file: File, type?: string) {
	const formData = new FormData();
	formData.append('file', file);
	if (type) formData.append('type', type);

	return POST({
		url: new URL(`${ORIGIN}/api/upload`),
		// A pre-parsed body keeps the File object (and its declared type) intact.
		request: { url: `${ORIGIN}/api/upload`, formData: async () => formData },
		locals: { user: { email: 'creator@example.com' } },
		platform: { env: { UPLOADS: {} } }
	} as unknown as Parameters<typeof POST>[0]);
}

function webpFile(bytes: Uint8Array, type = 'image/webp') {
	return new File([bytes as BlobPart], 'thumbnail.webp', { type });
}

const { width, height, maxSize } = THUMBNAIL_UPLOAD_LIMITS;

beforeEach(() => {
	vi.clearAllMocks();
	uploadToR2.mockResolvedValue({ url: `${ORIGIN}/api/uploads/k.webp`, key: 'k.webp', size: 30 });
});

describe('POST /api/upload thumbnail limits (match the submission form)', () => {
	it('uses the form numbers: 750x995, 300 KB', () => {
		expect({ width, height, maxSize }).toEqual({ width: 750, height: 995, maxSize: 300 * 1024 });
	});

	it('accepts a WebP thumbnail of exactly 750x995 at the weight limit', async () => {
		const response = await callUpload(webpFile(createWebP(750, 995, maxSize)), 'thumbnail');

		expect(response.status).toBe(200);
		expect(uploadToR2).toHaveBeenCalledTimes(1);
	});

	it('rejects a thumbnail that is not WebP', async () => {
		await expect(
			callUpload(webpFile(createWebP(750, 995), 'image/png'), 'thumbnail')
		).rejects.toMatchObject({
			status: 400,
			body: { message: 'Thumbnail must be a WebP file (image/webp).' }
		});
		expect(uploadToR2).not.toHaveBeenCalled();
	});

	it('rejects a file with a WebP type but no WebP data', async () => {
		await expect(
			callUpload(webpFile(new Uint8Array(64)), 'thumbnail')
		).rejects.toMatchObject({ status: 400, body: { message: 'Thumbnail is not a valid WebP file.' } });
		expect(uploadToR2).not.toHaveBeenCalled();
	});

	it('rejects a thumbnail one byte over 300 KB', async () => {
		await expect(
			callUpload(webpFile(createWebP(750, 995, maxSize + 1)), 'thumbnail')
		).rejects.toMatchObject({ status: 400, body: { message: 'Thumbnail exceeds 300KB (300KB).' } });
		expect(uploadToR2).not.toHaveBeenCalled();
	});

	it.each([
		[1500, 1990, 'same ratio, 2x'],
		[1440, 900, 'landscape screenshot'],
		[750, 996, 'one pixel off']
	])('rejects a %ix%i thumbnail (%s)', async (w, h) => {
		await expect(callUpload(webpFile(createWebP(w, h)), 'thumbnail')).rejects.toMatchObject({
			status: 400,
			body: { message: `Thumbnail must be exactly 750×995 (got ${w}×${h}).` }
		});
		expect(uploadToR2).not.toHaveBeenCalled();
	});
});

describe('POST /api/upload other upload kinds keep their limits', () => {
	it.each([['image'], ['carousel'], [undefined]])(
		'accepts a 1440x900 WebP over 300 KB for type %s',
		async (type) => {
			const response = await callUpload(webpFile(createWebP(1440, 900, maxSize + 1024)), type);

			expect(response.status).toBe(200);
			expect(uploadToR2).toHaveBeenCalledTimes(1);
		}
	);

	it('still rejects a non-WebP image with the earlier message', async () => {
		await expect(
			callUpload(webpFile(createWebP(1440, 900), 'image/png'), 'image')
		).rejects.toMatchObject({ status: 400, body: { message: 'Only WebP images are allowed' } });
	});

	it('still rejects an image over 10MB', async () => {
		await expect(
			callUpload(webpFile(createWebP(1440, 900, 10 * 1024 * 1024 + 1)), 'carousel')
		).rejects.toMatchObject({ status: 400, body: { message: 'File size must be less than 10MB' } });
	});
});
