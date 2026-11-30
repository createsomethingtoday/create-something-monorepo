import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { uploadToR2 } from '$lib/server/r2';
import { requestThumbnailCheck } from '@create-something/webflow-dashboard-core/thumbnail-image-check';
import {
	validateWebP,
	validateFileSize,
	validateMimeType,
	getThumbnailFileError,
	getThumbnailImageError
} from '$lib/utils/upload-validation';

/** Maximum file size: 10MB */
const MAX_FILE_SIZE = 10 * 1024 * 1024;

/**
 * Upload a file to R2 storage.
 *
 * POST /api/upload
 *
 * Form data:
 * - file: The file to upload (required, must be WebP)
 * - type: Upload type - 'thumbnail' | 'image' | 'carousel' (optional, default: 'image')
 * When type=thumbnail (template main and hover thumbnail), the file gets the
 * submission form's limits: WebP, exactly 750x995, max 300 KB, read from the
 * image bytes. Other types keep the 10MB limit.
 */
export const POST: RequestHandler = async ({ request, locals, platform }) => {
	// Require authentication
	if (!locals.user?.email) {
		throw error(401, 'Unauthorized');
	}

	const uploads = platform?.env.UPLOADS;
	if (!uploads) {
		throw error(500, 'Storage not configured');
	}

	try {
		const formData = await request.formData();
		const file = formData.get('file');
		const uploadType = formData.get('type')?.toString() || 'image';

		if (!file || !(file instanceof File)) {
			throw error(400, 'No file uploaded');
		}

		// A template thumbnail (main and hover) has the submission form's limits.
		// Only this route checks them, so a stored thumbnail is never re-checked.
		const isThumbnail = uploadType === 'thumbnail';
		if (isThumbnail) {
			const fileError = getThumbnailFileError(file);
			if (fileError) {
				throw error(400, fileError);
			}
		}

		// Validate MIME type
		if (!validateMimeType(file.type)) {
			throw error(400, 'Only WebP images are allowed');
		}

		// Validate file size
		if (!validateFileSize(file.size, MAX_FILE_SIZE)) {
			throw error(400, 'File size must be less than 10MB');
		}

		// Read file and validate from the actual image bytes (not client-provided metadata).
		const arrayBuffer = await file.arrayBuffer();
		if (isThumbnail) {
			const imageError = getThumbnailImageError(arrayBuffer);
			if (imageError) {
				throw error(400, imageError);
			}
		} else if (!validateWebP(arrayBuffer)) {
			throw error(400, 'Invalid WebP file format');
		}

		// Extract origin for absolute URL construction (required for Airtable)
		const origin = new URL(request.url).origin;

		// Thumbnail image check (added label, multi-page view). It runs beside the
		// upload and never blocks it: every failure gives an empty list. With no
		// THUMBNAIL_CHECK_URL / THUMBNAIL_CHECK_SECRET (the default) no request is made.
		const thumbnailCheck =
			uploadType === 'thumbnail'
				? requestThumbnailCheck(platform?.env, {
						bytes: arrayBuffer,
						role: formData.get('thumbnailRole')?.toString() === 'hover' ? 'hover' : 'main',
						source: 'dashboard'
					})
				: null;
		// Upload to R2 using the utility function
		const result = await uploadToR2(uploads, arrayBuffer, {
			filename: file.name || 'upload.webp',
			userEmail: locals.user.email,
			contentType: 'image/webp',
			origin,
			metadata: {
				uploadType
			}
		});

		const warnings = thumbnailCheck ? await thumbnailCheck : [];

		return json({
			url: result.url,
			key: result.key,
			size: result.size,
			...(warnings.length > 0 ? { warnings } : {})
		});
	} catch (err) {
		if (err && typeof err === 'object' && 'status' in err) {
			throw err; // Re-throw SvelteKit errors
		}
		console.error('Upload error:', err);
		throw error(500, 'Failed to upload file');
	}
};
