import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAirtableClient } from '$lib/server/airtable';
import { getThumbnailJobs } from '$lib/server/thumbnail-maker';
import { autoStartThumbnailOptions, thumbnailAutoStartOn } from '$lib/server/thumbnail-auto-start';

/**
 * POST /api/assets/:id/thumbnail-options/auto
 *
 * The automatic run of a listing, asked for when the edit form opens: the run
 * that is going or ready for this listing, or a new one when there is none.
 * The request has no body and names no address. Off unless THUMBNAIL_AUTO_START
 * is "on". See $lib/server/thumbnail-auto-start.
 */
export const POST: RequestHandler = async ({ params, locals, platform }) => {
	if (!locals.user?.email) throw error(401, 'Unauthorized');
	if (!platform?.env) throw error(500, 'Platform environment not available');
	const headers = { 'Cache-Control': 'no-store' };
	const enabled = thumbnailAutoStartOn(platform.env);
	if (!enabled) return json({ ok: false, code: 'DISABLED', message: 'The automatic start is turned off.' }, { status: 404, headers });
	const result = await autoStartThumbnailOptions({
		assetId: params.id,
		email: locals.user.email,
		airtable: getAirtableClient(platform.env),
		jobs: getThumbnailJobs(platform.env),
		enabled,
		memory: platform.env.SESSIONS ?? null
	});
	return json(result.body, { status: result.status, headers });
};
