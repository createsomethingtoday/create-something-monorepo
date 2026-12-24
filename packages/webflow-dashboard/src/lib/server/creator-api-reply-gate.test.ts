import { beforeEach, describe, expect, it, vi } from 'vitest';

const getAssetsByCreatorIds = vi.fn();
const getAsset = vi.fn();
const getReviewRounds = vi.fn();
const updateAssetWithImages = vi.fn();
const createAssetVersionFromAsset = vi.fn();

vi.mock('./airtable', () => ({
	getAirtableClient: () => ({
		getAssetsByCreatorIds,
		getAsset,
		getReviewRounds,
		updateAssetWithImages,
		createAssetVersionFromAsset,
		checkAssetNameUniqueness: vi.fn().mockResolvedValue({ unique: true })
	})
}));

const { updateCreatorListing } = await import('./creator-api');

const ID = 'recTestAssetA0001';
const NEW_URL = 'https://new-site.webflow.io';
const ENV = {
	DB: { prepare: () => ({ bind: () => ({ run: async () => ({}), first: async () => null, all: async () => ({ results: [] }) }) }) },
	REPLY_GATE_URL: 'https://validation.example',
	REPLY_GATE_TOKEN: 'gate-secret',
	REPLY_GATE_POLICY: 'enforce'
};
const CONTEXT = { key: { keyId: 'recKey', creatorIds: ['recCreator'] }, requestId: 'req-1' };
const gateFetch = vi.fn();
const answer = (body: Record<string, unknown>) => new Response(JSON.stringify(body), { status: 200 });
const run = (env: Record<string, unknown> = ENV, update = { websiteUrl: NEW_URL }) =>
	updateCreatorListing(env as never, CONTEXT as never, ID, update);

beforeEach(() => {
	vi.clearAllMocks();
	vi.stubGlobal('fetch', gateFetch);
	gateFetch.mockReset();
	vi.spyOn(console, 'log').mockImplementation(() => {});
	getAssetsByCreatorIds.mockResolvedValue([{ id: ID }]);
	getAsset.mockResolvedValue({ id: ID, name: 'Alpha', type: 'Template', status: 'Published', websiteUrl: 'https://old-site.webflow.io' });
	getReviewRounds.mockResolvedValue([
		{ id: 'recVer1', versionNumber: 1, rawStatus: '📤Changes Requested', requestedCategories: ['links'], firstSubmittedSiteId: 'site_abc' }
	]);
	updateAssetWithImages.mockResolvedValue({ id: ID, name: 'Alpha', websiteUrl: NEW_URL });
	createAssetVersionFromAsset.mockResolvedValue({ id: 'ver1' });
});

describe('updateCreatorListing reply gate on a changed websiteUrl', () => {
	it('enforce: holds a failing URL with the gate message and writes nothing', async () => {
		gateFetch.mockResolvedValue(answer({ status: 'stale', decision: 'hold', blocking: [] }));
		const result = await run();
		expect(result).toMatchObject({ outcome: 'reply_gate_hold', hold: { status: 'stale' } });
		expect((result as { hold: { message: string } }).hold.message).toBe(
			'Your change was not saved. That site was published after its last Validator run. Run the Validator again on the published site, then send your change again.'
		);
		expect(updateAssetWithImages).not.toHaveBeenCalled();
		expect(createAssetVersionFromAsset).not.toHaveBeenCalled();
		const [url] = gateFetch.mock.calls[0] as [URL];
		expect(url.searchParams.get('publishedUrl')).toBe(NEW_URL);
		expect(url.searchParams.get('expectedSiteId')).toBe('site_abc');
	});

	it('enforce: holds when the gate is down, and saves when it passes', async () => {
		gateFetch.mockRejectedValue(new Error('network'));
		expect((await run()).outcome).toBe('reply_gate_hold');
		gateFetch.mockResolvedValue(answer({ status: 'pass', decision: 'allow', blocking: [] }));
		expect((await run()).outcome).toBe('updated');
		expect(updateAssetWithImages).toHaveBeenCalledTimes(1);
	});

	it('off: no gate call, no review read, the change is saved even if the gate is down', async () => {
		gateFetch.mockRejectedValue(new Error('network'));
		expect((await run({ ...ENV, REPLY_GATE_POLICY: undefined })).outcome).toBe('updated');
		expect(gateFetch).not.toHaveBeenCalled();
		expect(getReviewRounds).not.toHaveBeenCalled();
	});

	it('shadow: the change is saved even when the gate would hold it', async () => {
		gateFetch.mockResolvedValue(answer({ status: 'fail', decision: 'hold', blocking: [] }));
		expect((await run({ ...ENV, REPLY_GATE_POLICY: 'shadow' })).outcome).toBe('updated');
		expect(updateAssetWithImages).toHaveBeenCalledTimes(1);
		gateFetch.mockRejectedValue(new Error('network'));
		expect((await run({ ...ENV, REPLY_GATE_POLICY: 'shadow' })).outcome).toBe('updated');
	});

	it('REPLY_GATE_ENFORCE_ASSETS: holds a listed asset under shadow, and saves an unlisted one', async () => {
		gateFetch.mockResolvedValue(answer({ status: 'fail', decision: 'allow', blocking: [] }));
		const shadow = { ...ENV, REPLY_GATE_POLICY: 'shadow' };
		expect((await run({ ...shadow, REPLY_GATE_ENFORCE_ASSETS: ID })).outcome).toBe('reply_gate_hold');
		expect(updateAssetWithImages).not.toHaveBeenCalled();
		expect((await run({ ...shadow, REPLY_GATE_ENFORCE_ASSETS: 'recOther' })).outcome).toBe('updated');
	});

	it('does not gate a listing change without a URL change, or a version that is not in review', async () => {
		gateFetch.mockResolvedValue(answer({ status: 'fail', decision: 'hold', blocking: [] }));
		expect((await run(ENV, { name: 'Alpha Two' } as never)).outcome).toBe('updated');
		expect((await run(ENV, { websiteUrl: 'https://old-site.webflow.io/', name: 'Alpha Two' } as never)).outcome).toBe('updated');
		getReviewRounds.mockResolvedValue([{ id: 'recVer1', versionNumber: 1, rawStatus: '✅Approved' }]);
		expect((await run()).outcome).toBe('updated');
		expect(gateFetch).not.toHaveBeenCalled();
	});
});
