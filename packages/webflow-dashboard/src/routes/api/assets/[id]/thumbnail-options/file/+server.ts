import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getThumbnailJobs, readThumbnailOptionFile } from '$lib/server/thumbnail-maker';

/**
 * One option file of the signed-in creator's own run.
 * GET /api/assets/:id/thumbnail-options/file?job=<id>&name=<file>.webp
 * A run of another creator answers 404.
 */
export const GET: RequestHandler = async ({ url, locals, platform }) => {
	if (!locals.user?.email) throw error(401, 'Unauthorized');
	const bytes = await readThumbnailOptionFile({
		jobId: url.searchParams.get('job') ?? '',
		name: url.searchParams.get('name') ?? '',
		email: locals.user.email,
		jobs: getThumbnailJobs(platform?.env)
	});
	if (!bytes) throw error(404, 'Not found');
	return new Response(bytes, {
		headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
	});
};
