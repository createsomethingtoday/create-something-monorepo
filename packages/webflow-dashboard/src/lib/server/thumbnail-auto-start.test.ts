import { describe, expect, it, vi } from 'vitest';
import type { Asset } from './airtable';
import type { ThumbnailJobView, ThumbnailJobsBinding } from './thumbnail-maker';
import { THUMBNAIL_AUTO_MEMORY_SECONDS, autoStartThumbnailOptions, thumbnailAutoAttemptId, thumbnailAutoMemoryKey, thumbnailAutoStartOn } from './thumbnail-auto-start';

const OWNER = 'creator@example.com';
const JOB = '00000000-0000-4000-8000-000000000001';
const NOW = 1_800_000_000_000;

const job = (over: Partial<ThumbnailJobView> = {}): ThumbnailJobView => ({ jobId: JOB, status: 'queued', createdAt: 1, finishedAt: null, expiresAt: null, error: null, result: null, ...over });

function jobs(over: Partial<ThumbnailJobsBinding> = {}) {
	return {
		start: vi.fn(async () => ({ ok: true as const, job: job() })),
		status: vi.fn(async () => job({ status: 'running' })),
		file: vi.fn(async () => new ArrayBuffer(8)),
		...over
	} as unknown as ThumbnailJobsBinding & { start: ReturnType<typeof vi.fn>; status: ReturnType<typeof vi.fn>; file: ReturnType<typeof vi.fn> };
}

const asset = (over: Partial<Asset> = {}): Asset => ({ id: 'recOwn', name: 'Example', type: 'Template', status: 'Published', websiteUrl: 'https://example-template.webflow.io/', ...over }) as Asset;
const airtable = {
	getAssetForOwner: vi.fn(async (assetId: string, email: string) => {
		const owners: Record<string, { asset: Asset; owner: string }> = {
			recOwn: { asset: asset(), owner: OWNER },
			recOther: { asset: asset({ id: 'recOther', websiteUrl: 'https://other-template.webflow.io/' }), owner: 'other@example.com' },
			recCustom: { asset: asset({ id: 'recCustom', websiteUrl: 'https://www.example.com/' }), owner: OWNER }
		};
		const found = owners[assetId];
		return found ? { asset: found.asset, isOwner: found.owner === email } : { asset: null, isOwner: false };
	})
};

/** A KV stand-in that keeps the time to live of each entry. */
function memory() {
	const map = new Map<string, { value: string; ttl: number }>();
	return {
		map,
		get: vi.fn(async (key: string) => map.get(key)?.value ?? null),
		put: vi.fn(async (key: string, value: string, options: { expirationTtl: number }) => void map.set(key, { value, ttl: options.expirationTtl }))
	};
}

const run = (over: Partial<Parameters<typeof autoStartThumbnailOptions>[0]> = {}) =>
	autoStartThumbnailOptions({ assetId: 'recOwn', email: OWNER, airtable, jobs: jobs(), enabled: true, memory: memory(), now: () => NOW, ...over });

describe('the setting of the automatic start', () => {
	it('is off unless THUMBNAIL_AUTO_START is "on" and the maker is on', () => {
		const binding = jobs();
		expect(thumbnailAutoStartOn(undefined)).toBe(false);
		expect(thumbnailAutoStartOn({ THUMBNAIL_MAKER: 'on', THUMBNAIL_JOBS: binding })).toBe(false);
		expect(thumbnailAutoStartOn({ THUMBNAIL_AUTO_START: 'true', THUMBNAIL_MAKER: 'on', THUMBNAIL_JOBS: binding })).toBe(false);
		expect(thumbnailAutoStartOn({ THUMBNAIL_AUTO_START: 'on', THUMBNAIL_JOBS: binding })).toBe(false);
		expect(thumbnailAutoStartOn({ THUMBNAIL_AUTO_START: 'on', THUMBNAIL_MAKER: 'on' })).toBe(false);
		expect(thumbnailAutoStartOn({ THUMBNAIL_AUTO_START: 'on', THUMBNAIL_MAKER: 'on', THUMBNAIL_JOBS: binding })).toBe(true);
	});

	it('off: no listing is read, no run starts, the memory is not touched', async () => {
		airtable.getAssetForOwner.mockClear();
		const service = jobs();
		const kv = memory();
		expect(await run({ enabled: false, jobs: service, memory: kv })).toMatchObject({ status: 404, body: { code: 'DISABLED' } });
		expect(await run({ jobs: null, memory: kv })).toMatchObject({ status: 404, body: { code: 'DISABLED' } });
		expect(airtable.getAssetForOwner).not.toHaveBeenCalled();
		expect(service.start).not.toHaveBeenCalled();
		expect(kv.get).not.toHaveBeenCalled();
	});
});

describe('the automatic start of the edit form', () => {
	it('is the same start as a press of the button: the address of the listing, the account as owner, the dashboard as source', async () => {
		const service = jobs();
		const kv = memory();
		const answer = await run({ jobs: service, memory: kv });
		expect(answer).toMatchObject({ status: 202, body: { ok: true, job: { jobId: JOB } } });
		expect(service.start).toHaveBeenCalledTimes(1);
		expect(service.start).toHaveBeenCalledWith({ source: 'dashboard', ownerKey: OWNER, publishedUrl: 'https://example-template.webflow.io/', attemptId: await thumbnailAutoAttemptId('recOwn', OWNER, NOW) });
		// The memory lives as long as a result in the job service, and its key shows no account and no listing.
		const [[key, entry]] = [...kv.map.entries()];
		expect(key).toBe(await thumbnailAutoMemoryKey('recOwn', OWNER));
		expect(key).not.toContain('creator');
		expect(key).not.toContain('recOwn');
		expect(entry).toEqual({ value: JOB, ttl: THUMBNAIL_AUTO_MEMORY_SECONDS });
	});

	it('checks the owner as before: a listing of another creator, an unknown listing and a custom domain start nothing and are not remembered', async () => {
		const service = jobs();
		const kv = memory();
		expect(await run({ assetId: 'recOther', jobs: service, memory: kv })).toMatchObject({ status: 403, body: { code: 'FORBIDDEN' } });
		expect(await run({ assetId: 'recNone', jobs: service, memory: kv })).toMatchObject({ status: 404, body: { code: 'NOT_FOUND' } });
		expect(await run({ assetId: 'recCustom', jobs: service, memory: kv })).toMatchObject({ body: { code: 'NO_PUBLISHED_ADDRESS' } });
		expect(service.start).not.toHaveBeenCalled();
		expect(kv.put).not.toHaveBeenCalled();
	});

	it('counts as today: a refusal of the job service for the limit comes back as it is, and nothing is remembered', async () => {
		const kv = memory();
		const limit = jobs({ start: vi.fn(async () => ({ ok: false as const, code: 'LIMIT_REACHED', message: 'Limit.', retryAfterSeconds: 1200 })) as never });
		expect(await run({ jobs: limit, memory: kv })).toMatchObject({ status: 429, body: { code: 'LIMIT_REACHED', retryAfterSeconds: 1200 } });
		const busy = jobs({ start: vi.fn(async () => ({ ok: false as const, code: 'RUN_IN_PROGRESS', message: 'Busy.' })) as never });
		expect(await run({ jobs: busy, memory: kv })).toMatchObject({ status: 429, body: { code: 'RUN_IN_PROGRESS' } });
		expect(kv.put).not.toHaveBeenCalled();
	});

	it('starts no second run while the remembered run is going, is ready, or has failed', async () => {
		for (const status of ['queued', 'running', 'done', 'failed'] as const) {
			const kv = memory();
			const first = jobs();
			await run({ jobs: first, memory: kv });
			const again = jobs({ status: vi.fn(async () => job({ status })) as never });
			const answer = await run({ jobs: again, memory: kv, now: () => NOW + 45 * 60 * 1000 });
			expect(answer).toMatchObject({ status: 200, body: { ok: true, reused: true, job: { jobId: JOB, status } } });
			expect(again.status).toHaveBeenCalledWith({ jobId: JOB, ownerKey: OWNER });
			expect(again.start).not.toHaveBeenCalled();
		}
	});

	it('two openings in the same 10 minutes send the same start id (one run for the job service); a later window sends a new one', async () => {
		const a = await thumbnailAutoAttemptId('recOwn', OWNER, NOW);
		expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
		expect(await thumbnailAutoAttemptId('recOwn', ' Creator@Example.com ', NOW)).toBe(a);
		expect(await thumbnailAutoAttemptId('recOwn', OWNER, NOW + 11 * 60 * 1000)).not.toBe(a);
		expect(await thumbnailAutoAttemptId('recOther', OWNER, NOW)).not.toBe(a);
		expect(await thumbnailAutoAttemptId('recOwn', 'other@example.com', NOW)).not.toBe(a);
		// Without a working memory both openings still send that one id.
		const service = jobs();
		const broken = { get: vi.fn(async () => { throw new Error('kv'); }), put: vi.fn(async () => { throw new Error('kv'); }) };
		await run({ jobs: service, memory: broken });
		await run({ jobs: service, memory: broken });
		expect(service.start.mock.calls.map(([input]) => input.attemptId)).toEqual([a, a]);
	});

	it('starts a new run when the remembered result is gone (expired in the job service)', async () => {
		const kv = memory();
		await run({ memory: kv });
		const later = jobs({ status: vi.fn(async () => null) as never, start: vi.fn(async () => ({ ok: true as const, job: job({ jobId: '00000000-0000-4000-8000-000000000002' }) })) as never });
		const answer = await run({ jobs: later, memory: kv, now: () => NOW + 61 * 60 * 1000 });
		expect(answer).toMatchObject({ status: 202, body: { job: { jobId: '00000000-0000-4000-8000-000000000002' } } });
		expect(later.start).toHaveBeenCalledTimes(1);
	});

	it('does not start a run when the job service does not answer for the remembered run', async () => {
		const kv = memory();
		await run({ memory: kv });
		const down = jobs({ status: vi.fn(async () => { throw new Error('down'); }) as never });
		expect(await run({ jobs: down, memory: kv })).toMatchObject({ status: 502, body: { code: 'UNAVAILABLE' } });
		expect(down.start).not.toHaveBeenCalled();
	});

	it('a run that nobody opens is left to the job service: the start reads no result and no file, and keeps nothing longer than the result lives', async () => {
		const service = jobs();
		const kv = memory();
		await run({ jobs: service, memory: kv });
		expect(service.status).not.toHaveBeenCalled();
		expect(service.file).not.toHaveBeenCalled();
		expect([...kv.map.values()].every((entry) => entry.ttl <= 60 * 60)).toBe(true);
	});
});
