import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAirtableClient } from '$lib/server/airtable';
import { thumbnailAutoStartOn } from '$lib/server/thumbnail-auto-start';
import { getThumbnailJobs, readThumbnailOptions, readThumbnailStartAttempt, startThumbnailOptions } from '$lib/server/thumbnail-maker';

/**
 * Thumbnail options for one listing ("make options from my published site").
 *
 * GET  /api/assets/:id/thumbnail-options           -> { enabled, autoStart } (the two settings)
 * GET  /api/assets/:id/thumbnail-options?job=<id>  -> the state of a run
 * POST /api/assets/:id/thumbnail-options           -> start a run; body { attempt } (the id of this press)
 *
 * The request carries no address: the server reads the listing's published
 * address and checks that the signed-in creator owns the listing.
 */
export const GET: RequestHandler = async ({ url, locals, platform }) => {
	if (!locals.user?.email) throw error(401, 'Unauthorized');
	const jobs = getThumbnailJobs(platform?.env);
	const jobId = url.searchParams.get('job');
	if (!jobId) return json({ enabled: Boolean(jobs), autoStart: thumbnailAutoStartOn(platform?.env) });
	const result = await readThumbnailOptions({ jobId, email: locals.user.email, jobs });
	return json(result.body, { status: result.status, headers: { 'Cache-Control': 'no-store' } });
};

export const POST: RequestHandler = async ({ params, locals, platform, request }) => {
	if (!locals.user?.email) throw error(401, 'Unauthorized');
	if (!platform?.env) throw error(500, 'Platform environment not available');
	// The setting first: with the maker off, no byte of the body is read.
	const jobs = getThumbnailJobs(platform.env);
	if (!jobs) return json({ ok: false, code: 'DISABLED', message: 'Thumbnail options are turned off.' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
	// The body is optional and small: { attempt }. It is read with a byte limit while it streams. A body over the
	// limit is refused and no run starts; no body (an older page) starts a run with no id.
	const body = await readThumbnailStartAttempt(request);
	if (body.tooLarge) return json({ ok: false, code: 'BAD_REQUEST', message: 'The request is too large.' }, { status: 413, headers: { 'Cache-Control': 'no-store' } });
	const attempt = body.attempt;
	const result = await startThumbnailOptions({
		attempt,
		assetId: params.id,
		email: locals.user.email,
		airtable: getAirtableClient(platform.env),
		jobs
	});
	return json(result.body, { status: result.status, headers: { 'Cache-Control': 'no-store' } });
};
