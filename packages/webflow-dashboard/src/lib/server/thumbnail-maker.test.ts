import { describe, expect, it, vi } from 'vitest';
import type { Asset } from './airtable';
import {
	getThumbnailJobs,
	publishedAddressOfAsset,
	readThumbnailOptionFile,
	readThumbnailOptions,
	startThumbnailOptions,
	type ThumbnailJobView,
	type ThumbnailJobsBinding
} from './thumbnail-maker';

const OWNER = 'creator@example.com';
const template = (over: Partial<Asset> = {}): Asset =>
	({ id: 'recOwn', name: 'Example', type: 'Template', status: 'Published', websiteUrl: 'https://example-template.webflow.io/', ...over }) as Asset;

const job = (over: Partial<ThumbnailJobView> = {}): ThumbnailJobView => ({
	jobId: '00000000-0000-4000-8000-000000000001',
	status: 'queued',
	createdAt: 1,
	finishedAt: null,
	expiresAt: null,
	error: null,
	result: null,
	...over
});

function jobs(over: Partial<ThumbnailJobsBinding> = {}): ThumbnailJobsBinding & { start: ReturnType<typeof vi.fn> } {
	return {
		start: vi.fn(async () => ({ ok: true as const, job: job() })),
		status: vi.fn(async () => job({ status: 'done' })),
		file: vi.fn(async () => new ArrayBuffer(8)),
		...over
	} as ThumbnailJobsBinding & { start: ReturnType<typeof vi.fn> };
}

/** Two creators, one listing each. */
const airtable = {
	getAssetForOwner: vi.fn(async (assetId: string, email: string) => {
		const owners: Record<string, { asset: Asset; owner: string }> = {
			recOwn: { asset: template(), owner: OWNER },
			recOther: { asset: template({ id: 'recOther', websiteUrl: 'https://other-template.webflow.io/' }), owner: 'other@example.com' },
			recApp: { asset: template({ id: 'recApp', type: 'App' }), owner: OWNER },
			recCustom: { asset: template({ id: 'recCustom', websiteUrl: 'https://www.example.com/' }), owner: OWNER }
		};
		const found = owners[assetId];
		return found ? { asset: found.asset, isOwner: found.owner === email } : { asset: null, isOwner: false };
	})
};

describe('the setting', () => {
	it('is off unless THUMBNAIL_MAKER is "on" and the binding exists', () => {
		const binding = jobs();
		expect(getThumbnailJobs(undefined)).toBeNull();
		expect(getThumbnailJobs({ THUMBNAIL_JOBS: binding })).toBeNull();
		expect(getThumbnailJobs({ THUMBNAIL_MAKER: 'true', THUMBNAIL_JOBS: binding })).toBeNull();
		expect(getThumbnailJobs({ THUMBNAIL_MAKER: 'on' })).toBeNull();
		expect(getThumbnailJobs({ THUMBNAIL_MAKER: 'on', THUMBNAIL_JOBS: binding })).toBe(binding);
	});

	it('refuses a start, a read and a file when it is off, and reads no listing', async () => {
		airtable.getAssetForOwner.mockClear();
		expect(await startThumbnailOptions({ assetId: 'recOwn', email: OWNER, airtable, jobs: null })).toMatchObject({ status: 404, body: { code: 'DISABLED' } });
		expect(await readThumbnailOptions({ jobId: 'x', email: OWNER, jobs: null })).toMatchObject({ status: 404, body: { code: 'DISABLED' } });
		expect(await readThumbnailOptionFile({ jobId: 'x', name: 'a.webp', email: OWNER, jobs: null })).toBeNull();
		expect(airtable.getAssetForOwner).not.toHaveBeenCalled();
	});
});

describe('the address of a listing', () => {
	it('is the home page of a published webflow.io template site, and nothing else', () => {
		expect(publishedAddressOfAsset(template())).toBe('https://example-template.webflow.io/');
		expect(publishedAddressOfAsset(template({ websiteUrl: ' https://Example-Template.webflow.io/pricing?x=1 ' }))).toBe('https://example-template.webflow.io/');
		for (const websiteUrl of [undefined, '', 'not a url', 'http://example-template.webflow.io/', 'https://www.example.com/', 'https://webflow.io/', 'https://example-template.webflow.io.evil.example/', 'https://user:pw@example-template.webflow.io/', 'https://example-template.webflow.io:8443/', 'https://preview.webflow.com/preview/x']) {
			expect(publishedAddressOfAsset(template({ websiteUrl })), String(websiteUrl)).toBeNull();
		}
		expect(publishedAddressOfAsset(template({ type: 'App' }))).toBeNull();
		expect(publishedAddressOfAsset(template({ type: 'Library' }))).toBeNull();
	});
});

describe('ownership', () => {
	it("starts a run for the creator's own listing, with the address that the server read", async () => {
		const binding = jobs();
		const result = await startThumbnailOptions({ assetId: 'recOwn', email: OWNER, airtable, jobs: binding });
		expect(result.status).toBe(202);
		expect(binding.start).toHaveBeenCalledWith({ source: 'dashboard', ownerKey: OWNER, publishedUrl: 'https://example-template.webflow.io/' });
	});

	it('passes the id of the press on, so a repeat of the same press gives the same run; a value that is not an id is not passed', async () => {
		const binding = jobs();
		const attempt = '0f8fad5b-d9cb-469f-a165-70867728950e';
		await startThumbnailOptions({ assetId: 'recOwn', email: OWNER, airtable, jobs: binding, attempt });
		await startThumbnailOptions({ assetId: 'recOwn', email: OWNER, airtable, jobs: binding, attempt });
		expect(binding.start).toHaveBeenNthCalledWith(1, { source: 'dashboard', ownerKey: OWNER, publishedUrl: 'https://example-template.webflow.io/', attemptId: attempt });
		expect(binding.start).toHaveBeenNthCalledWith(2, { source: 'dashboard', ownerKey: OWNER, publishedUrl: 'https://example-template.webflow.io/', attemptId: attempt });
		for (const wrong of [undefined, '', 'abc', 7, { id: attempt }, `${attempt}x`, '../x']) {
			const other = jobs();
			await startThumbnailOptions({ assetId: 'recOwn', email: OWNER, airtable, jobs: other, attempt: wrong });
			expect(other.start, String(wrong)).toHaveBeenCalledWith({ source: 'dashboard', ownerKey: OWNER, publishedUrl: 'https://example-template.webflow.io/' });
		}
	});

	it("refuses another creator's listing and a listing that does not exist, and starts nothing", async () => {
		const binding = jobs();
		expect(await startThumbnailOptions({ assetId: 'recOther', email: OWNER, airtable, jobs: binding })).toMatchObject({ status: 403, body: { code: 'FORBIDDEN' } });
		expect(await startThumbnailOptions({ assetId: 'recMissing', email: OWNER, airtable, jobs: binding })).toMatchObject({ status: 404, body: { code: 'NOT_FOUND' } });
		expect(binding.start).not.toHaveBeenCalled();
	});

	it('refuses an app and a listing with no webflow.io address, and starts nothing', async () => {
		const binding = jobs();
		expect(await startThumbnailOptions({ assetId: 'recApp', email: OWNER, airtable, jobs: binding })).toMatchObject({ status: 400, body: { code: 'NO_PUBLISHED_ADDRESS' } });
		expect(await startThumbnailOptions({ assetId: 'recCustom', email: OWNER, airtable, jobs: binding })).toMatchObject({ status: 400, body: { code: 'NO_PUBLISHED_ADDRESS' } });
		expect(binding.start).not.toHaveBeenCalled();
	});

	it('reads a run and a file with the session email, so the service can refuse another creator', async () => {
		const binding = jobs({ status: vi.fn(async ({ ownerKey }) => (ownerKey === OWNER ? job({ status: 'done' }) : null)) as ThumbnailJobsBinding['status'] });
		expect(await readThumbnailOptions({ jobId: 'j', email: OWNER, jobs: binding })).toMatchObject({ status: 200, body: { ok: true } });
		expect(await readThumbnailOptions({ jobId: 'j', email: 'other@example.com', jobs: binding })).toMatchObject({ status: 404, body: { code: 'EXPIRED' } });
		await readThumbnailOptionFile({ jobId: 'j', name: 'example-template-full-bleed-main.webp', email: OWNER, jobs: binding });
		expect(binding.file).toHaveBeenCalledWith({ jobId: 'j', ownerKey: OWNER, name: 'example-template-full-bleed-main.webp' });
	});

	it('asks the service only for a plain .webp file name', async () => {
		const binding = jobs();
		for (const name of ['', '../state', 'a.png', 'A.webp', 'a/b.webp', 'a.webp?x=1']) {
			expect(await readThumbnailOptionFile({ jobId: 'j', name, email: OWNER, jobs: binding }), name).toBeNull();
		}
		expect(binding.file).not.toHaveBeenCalled();
	});
});

describe('limit and failure', () => {
	it('passes the limit and the busy answer on as 429 with the wait', async () => {
		const limited = jobs({ start: vi.fn(async () => ({ ok: false as const, code: 'LIMIT_REACHED', message: 'limit', retryAfterSeconds: 1200 })) });
		expect(await startThumbnailOptions({ assetId: 'recOwn', email: OWNER, airtable, jobs: limited })).toEqual({
			status: 429,
			body: { ok: false, code: 'LIMIT_REACHED', message: 'limit', retryAfterSeconds: 1200 }
		});
		const busy = jobs({ start: vi.fn(async () => ({ ok: false as const, code: 'RUN_IN_PROGRESS', message: 'busy', retryAfterSeconds: 90 })) });
		expect((await startThumbnailOptions({ assetId: 'recOwn', email: OWNER, airtable, jobs: busy })).status).toBe(429);
	});

	it('answers with a refusal, not an exception, when the service does not answer', async () => {
		const down = jobs({
			start: vi.fn(async () => {
				throw new Error('binding failed');
			}),
			status: vi.fn(async () => {
				throw new Error('binding failed');
			}) as ThumbnailJobsBinding['status'],
			file: vi.fn(async () => {
				throw new Error('binding failed');
			}) as ThumbnailJobsBinding['file']
		});
		expect(await startThumbnailOptions({ assetId: 'recOwn', email: OWNER, airtable, jobs: down })).toMatchObject({ status: 502, body: { code: 'UNAVAILABLE' } });
		expect(await readThumbnailOptions({ jobId: 'j', email: OWNER, jobs: down })).toMatchObject({ status: 502, body: { code: 'UNAVAILABLE' } });
		expect(await readThumbnailOptionFile({ jobId: 'j', name: 'a.webp', email: OWNER, jobs: down })).toBeNull();
	});

	it('turns the service setting "off" into the same refusal as the dashboard setting', async () => {
		const off = jobs({ start: vi.fn(async () => ({ ok: false as const, code: 'DISABLED', message: 'off' })) });
		expect((await startThumbnailOptions({ assetId: 'recOwn', email: OWNER, airtable, jobs: off })).status).toBe(404);
	});
});
