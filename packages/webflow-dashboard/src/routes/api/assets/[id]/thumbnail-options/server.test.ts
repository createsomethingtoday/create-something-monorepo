import { describe, expect, it, vi } from 'vitest';

vi.mock('$lib/server/airtable', () => ({
	getAirtableClient: () => ({
		getAssetForOwner: async () => ({ asset: { id: 'recOwn', type: 'Template', websiteUrl: 'https://example-template.webflow.io/' }, isOwner: true })
	})
}));

import { POST } from './+server';
import { THUMBNAIL_START_MAX_BODY_BYTES, readThumbnailStartAttempt } from '$lib/server/thumbnail-maker';

const ATTEMPT = '0f8fad5b-d9cb-469f-a165-70867728950e';

/** A body that never ends by itself, with no declared length. It counts what was taken from it. */
function endlessBody(chunkBytes = 64) {
	const state = { pulled: 0, cancelled: false };
	const stream = new ReadableStream<Uint8Array>({
		pull(controller) {
			state.pulled += chunkBytes;
			controller.enqueue(new Uint8Array(chunkBytes).fill(0x78));
		},
		cancel() {
			state.cancelled = true;
		}
	});
	return { stream, state };
}

const post = (body?: BodyInit | null, headers: Record<string, string> = {}) =>
	new Request('https://dashboard.example/api/assets/recOwn/thumbnail-options', { method: 'POST', body, headers, ...(body instanceof ReadableStream ? { duplex: 'half' } : {}) } as RequestInit);

function event(request: Request, env: Record<string, unknown>) {
	return { params: { id: 'recOwn' }, locals: { user: { email: 'creator@example.com' } }, platform: { env }, request } as unknown as Parameters<typeof POST>[0];
}

const jobs = () => ({ start: vi.fn(async () => ({ ok: true, job: { jobId: 'j1', status: 'queued' } })), status: vi.fn(), file: vi.fn() });

describe('the body of a start request of the dashboard', () => {
	it('is read with a byte limit while it streams: a body with no declared length that never ends is stopped at the limit', async () => {
		const { stream, state } = endlessBody();
		// The old code read such a body to its end before it looked at the length: this call did not come back.
		const read = await readThumbnailStartAttempt(post(stream));
		expect(read).toEqual({ tooLarge: true });
		expect(state.cancelled).toBe(true);
		// Not more than the limit and the buffer of the stream was taken.
		expect(state.pulled).toBeLessThanOrEqual(THUMBNAIL_START_MAX_BODY_BYTES + 3 * 64);
	});

	it('gives the attempt of a small body, nothing for no body (an older page) and for a small body that is not JSON, and refuses a declared length over the limit without a read', async () => {
		expect(await readThumbnailStartAttempt(post(JSON.stringify({ attempt: ATTEMPT })))).toEqual({ tooLarge: false, attempt: ATTEMPT });
		expect(await readThumbnailStartAttempt(post())).toEqual({ tooLarge: false, attempt: undefined });
		expect(await readThumbnailStartAttempt(post(''))).toEqual({ tooLarge: false, attempt: undefined });
		expect(await readThumbnailStartAttempt(post('not json'))).toEqual({ tooLarge: false, attempt: undefined });
		expect(await readThumbnailStartAttempt(post('null'))).toEqual({ tooLarge: false, attempt: undefined });
		expect(await readThumbnailStartAttempt(post(JSON.stringify({ attempt: ATTEMPT, padding: 'x'.repeat(THUMBNAIL_START_MAX_BODY_BYTES) })))).toEqual({ tooLarge: true });
		const { stream, state } = endlessBody();
		expect(await readThumbnailStartAttempt(post(stream, { 'Content-Length': '100000' }))).toEqual({ tooLarge: true });
		expect(state.pulled).toBeLessThanOrEqual(2 * 64);
	});
});

describe('the start route of the dashboard', () => {
	it('checks the setting first: with the maker off it answers 404 and takes no byte of the body', async () => {
		const { stream, state } = endlessBody();
		const response = await POST(event(post(stream), { THUMBNAIL_MAKER: 'off', THUMBNAIL_JOBS: jobs() }));
		expect(response.status).toBe(404);
		expect(((await response.json()) as { code: string }).code).toBe('DISABLED');
		// A stream may fill its own small buffer before anyone reads. The route asked for nothing.
		expect(state.pulled).toBeLessThanOrEqual(2 * 64);
	});

	it('refuses a body over the limit with 413 and starts no run', async () => {
		const binding = jobs();
		const { stream } = endlessBody();
		const response = await POST(event(post(stream), { THUMBNAIL_MAKER: 'on', THUMBNAIL_JOBS: binding }));
		expect(response.status).toBe(413);
		expect(binding.start).not.toHaveBeenCalled();
	});

	it('starts a run with the id of the press, and with no id for an empty body', async () => {
		const binding = jobs();
		const env = { THUMBNAIL_MAKER: 'on', THUMBNAIL_JOBS: binding };
		expect((await POST(event(post(JSON.stringify({ attempt: ATTEMPT }), { 'Content-Type': 'application/json' }), env))).status).toBe(202);
		expect((await POST(event(post(), env))).status).toBe(202);
		expect(binding.start).toHaveBeenNthCalledWith(1, { source: 'dashboard', ownerKey: 'creator@example.com', publishedUrl: 'https://example-template.webflow.io/', attemptId: ATTEMPT });
		expect(binding.start).toHaveBeenNthCalledWith(2, { source: 'dashboard', ownerKey: 'creator@example.com', publishedUrl: 'https://example-template.webflow.io/' });
	});
});
