import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAirtableClient } from '$lib/server/airtable';
import { getThumbnailJobs, readThumbnailOptions, startThumbnailOptions } from '$lib/server/thumbnail-maker';

/**
 * Thumbnail options for one listing ("make options from my published site").
 *
 * GET  /api/assets/:id/thumbnail-options           -> { enabled } (the setting)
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
	if (!jobId) return json({ enabled: Boolean(jobs) });
	const result = await readThumbnailOptions({ jobId, email: locals.user.email, jobs });
	return json(result.body, { status: result.status, headers: { 'Cache-Control': 'no-store' } });
};

export const POST: RequestHandler = async ({ params, locals, platform, request }) => {
	if (!locals.user?.email) throw error(401, 'Unauthorized');
	if (!platform?.env) throw error(500, 'Platform environment not available');
	// The body is optional and small: { attempt }. A body that is too large or not JSON is read as no body.
	const text = Number(request.headers.get('Content-Length') ?? '0') <= 256 ? (await request.text().catch(() => '')).slice(0, 256) : '';
	let attempt: unknown;
	try {
		attempt = text ? (JSON.parse(text) as { attempt?: unknown } | null)?.attempt : undefined;
	} catch {
		attempt = undefined;
	}
	const result = await startThumbnailOptions({
		attempt,
		assetId: params.id,
		email: locals.user.email,
		airtable: getAirtableClient(platform.env),
		jobs: getThumbnailJobs(platform.env)
	});
	return json(result.body, { status: result.status, headers: { 'Cache-Control': 'no-store' } });
};
