import { describe, expect, it, vi } from 'vitest';
import { load } from '../src/routes/experiments/[slug]/+page.server';

function request(slug: string) {
	const prepare = vi.fn(() => { throw new Error('no such table: papers'); });
	const event = { params: { slug }, platform: { env: { DB: { prepare } } } };
	return { result: load(event as unknown as Parameters<typeof load>[0]), prepare };
}

describe('legacy experiment loader', () => {
	it.each(['missing-journal-entry', 'zoom-transcript-automation-experiment', 'constructor'])(
		'returns 404 without consulting retired storage for %s',
		async (slug) => {
			const { result, prepare } = request(slug);
			await expect(result).rejects.toMatchObject({ status: 404 });
			expect(prepare).not.toHaveBeenCalled();
		}
	);

	it('serves a file-backed experiment without a database', async () => {
		const { result, prepare } = request('meeting-capture');
		await expect(result).resolves.toMatchObject({ paper: { slug: 'meeting-capture' }, relatedPapers: [] });
		expect(prepare).not.toHaveBeenCalled();
	});

	it.each(['minimal-capture', 'motion-ontology'])('keeps the %s redirect', async (slug) => {
		await expect(request(slug).result).rejects.toMatchObject({
			status: 301,
			location: 'https://createsomething.space/experiments/' + slug
		});
	});
});
