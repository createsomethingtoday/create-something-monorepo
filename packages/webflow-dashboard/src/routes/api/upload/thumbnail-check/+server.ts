import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requestThumbnailCheck } from '@create-something/webflow-dashboard-core/thumbnail-image-check';
import { getThumbnailFileError, getThumbnailImageError } from '$lib/utils/upload-validation';

/**
 * Thumbnail image check for the creator dashboard (added label, multi-page view).
 *
 * POST /api/upload/thumbnail-check
 * Form data: file (the thumbnail that was just uploaded), thumbnailRole ('main' | 'hover').
 *
 * The uploader calls this after a thumbnail upload is done, so the check never
 * delays the upload. It never blocks: each problem gives an empty list with
 * status 200. With no THUMBNAIL_CHECK_URL / THUMBNAIL_CHECK_SECRET (the default)
 * no request is made. The file is not stored here.
 */
export const POST: RequestHandler = async ({ request, locals, platform }) => {
	if (!locals.user?.email) {
		throw error(401, 'Unauthorized');
	}

	try {
		const formData = await request.formData();
		const file = formData.get('file');
		// Only a file that the upload route accepts as a thumbnail is sent to the service.
		if (!(file instanceof File) || getThumbnailFileError(file)) {
			return json({ warnings: [] });
		}
		const bytes = await file.arrayBuffer();
		if (getThumbnailImageError(bytes)) {
			return json({ warnings: [] });
		}

		const warnings = await requestThumbnailCheck(platform?.env, {
			bytes,
			role: formData.get('thumbnailRole')?.toString() === 'hover' ? 'hover' : 'main',
			source: 'dashboard'
		});
		return json({ warnings });
	} catch {
		return json({ warnings: [] });
	}
};
