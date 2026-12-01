import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAirtableClient } from '$lib/server/airtable';
import { getThumbnailJobs, readThumbnailOptions, startThumbnailOptions } from '$lib/server/thumbnail-maker';

/**
 * Thumbnail options for one listing ("make options from my published site").
 *
 * GET  /api/assets/:id/thumbnail-options           -> { enabled } (the setting)
 * GET  /api/assets/:id/thumbnail-options?job=<id>  -> the state of a run
 * POST /api/assets/:id/thumbnail-options           -> start a run
 *
 * The request carries no address: the server reads the listing's published
 * address and checks that the signed-in creator owns the listing.
 */
export const GET: RequestHandler = async ({ url, locals, platform }) => {
	if (!locals.user?.email) throw error(401, 'Unauthorized');
	const jobs = getThumbnailJobs(platform?.env);
	const jobId = url.searchParams.get('job');
	if (!jobId) return json({ enabled: Boolean(jobs) });
	const result = await readThumbnailOptions({ jobId, email: locals.user.email, jobs });
	return json(result.body, { status: result.status, headers: { 'Cache-Control': 'no-store' } });
};

export const POST: RequestHandler = async ({ params, locals, platform }) => {
	if (!locals.user?.email) throw error(401, 'Unauthorized');
	if (!platform?.env) throw error(500, 'Platform environment not available');
	const result = await startThumbnailOptions({
		assetId: params.id,
		email: locals.user.email,
		airtable: getAirtableClient(platform.env),
		jobs: getThumbnailJobs(platform.env)
	});
	return json(result.body, { status: result.status, headers: { 'Cache-Control': 'no-store' } });
};
