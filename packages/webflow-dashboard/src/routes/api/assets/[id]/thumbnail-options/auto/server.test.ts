import { describe, expect, it, vi } from 'vitest';

vi.mock('$lib/server/airtable', () => ({
	getAirtableClient: () => ({
		getAssetForOwner: async () => ({ asset: { id: 'recOwn', type: 'Template', websiteUrl: 'https://example-template.webflow.io/' }, isOwner: true })
	})
}));

import { POST } from './+server';
import { GET } from '../+server';

const JOB = '00000000-0000-4000-8000-000000000001';
const jobs = () => ({ start: vi.fn(async () => ({ ok: true, job: { jobId: JOB, status: 'queued' } })), status: vi.fn(async () => ({ jobId: JOB, status: 'running' })), file: vi.fn() });
const sessions = () => {
	const map = new Map<string, string>();
	return { get: async (key: string) => map.get(key) ?? null, put: async (key: string, value: string) => void map.set(key, value) };
};
const event = (env: Record<string, unknown> | undefined, user: { email: string } | null = { email: 'creator@example.com' }) =>
	({
		params: { id: 'recOwn' },
		locals: { user },
		platform: env ? { env } : undefined,
		url: new URL('https://dashboard.example/api/assets/recOwn/thumbnail-options'),
		request: new Request('https://dashboard.example/api/assets/recOwn/thumbnail-options/auto', { method: 'POST' })
	}) as never;

describe('the automatic start route of the dashboard', () => {
	it('needs a signed-in creator', async () => {
		await expect(POST(event({ THUMBNAIL_AUTO_START: 'on', THUMBNAIL_MAKER: 'on', THUMBNAIL_JOBS: jobs() }, null))).rejects.toMatchObject({ status: 401 });
	});

	it('is off by default: with the maker on and no THUMBNAIL_AUTO_START it answers 404 and starts nothing', async () => {
		const service = jobs();
		const response = await POST(event({ THUMBNAIL_MAKER: 'on', THUMBNAIL_JOBS: service, SESSIONS: sessions() }));
		expect(response.status).toBe(404);
		expect(await response.json()).toMatchObject({ code: 'DISABLED' });
		expect(service.start).not.toHaveBeenCalled();
	});

	it('on: the first opening starts one run, the next opening gets that run and starts nothing', async () => {
		const service = jobs();
		const env = { THUMBNAIL_AUTO_START: 'on', THUMBNAIL_MAKER: 'on', THUMBNAIL_JOBS: service, SESSIONS: sessions() };
		const first = await POST(event(env));
		expect(first.status).toBe(202);
		expect(first.headers.get('Cache-Control')).toBe('no-store');
		const second = await POST(event(env));
		expect(second.status).toBe(200);
		expect(await second.json()).toMatchObject({ ok: true, reused: true, job: { jobId: JOB } });
		expect(service.start).toHaveBeenCalledTimes(1);
	});

	it('the settings answer says if the automatic start is on', async () => {
		const service = jobs();
		const read = async (env: Record<string, unknown>) => (await GET(event(env))).json();
		expect(await read({ THUMBNAIL_MAKER: 'on', THUMBNAIL_JOBS: service })).toEqual({ enabled: true, autoStart: false });
		expect(await read({ THUMBNAIL_AUTO_START: 'on', THUMBNAIL_MAKER: 'on', THUMBNAIL_JOBS: service })).toEqual({ enabled: true, autoStart: true });
		expect(await read({ THUMBNAIL_AUTO_START: 'on', THUMBNAIL_JOBS: service })).toEqual({ enabled: false, autoStart: false });
	});
});
