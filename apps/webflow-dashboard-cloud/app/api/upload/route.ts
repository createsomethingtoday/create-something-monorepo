import {
  getThumbnailFileError,
  getThumbnailImageError,
  validateFileSize,
  validateMimeType,
  validateWebP
} from '@create-something/webflow-dashboard-core/upload-validation';
import { uploadToR2 } from '@create-something/webflow-dashboard-core/r2';
import { jsonNoStore } from '../../../lib/server/responses';
import { getEnvOrThrow } from '../../../lib/server/env';
import { getUserFromRequest } from '../../../lib/server/session';

const MAX_FILE_SIZE = 10 * 1024 * 1024;

export async function POST(request: Request) {
  const user = await getUserFromRequest(request);
  if (!user) {
    return jsonNoStore({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const env = await getEnvOrThrow();
    if (!env.UPLOADS) {
      return jsonNoStore({ error: 'Storage not configured' }, { status: 500 });
    }

    const formData = await request.formData();
    const file = formData.get('file');
    const uploadType = formData.get('type')?.toString() || 'image';

    if (!file || !(file instanceof File)) {
      return jsonNoStore({ error: 'No file uploaded' }, { status: 400 });
    }

    // A template thumbnail (main and hover) has the submission form's limits:
    // WebP only, exactly 750x995, max 300 KB. Only this route checks them, so a
    // stored thumbnail is never re-checked.
    const isThumbnail = uploadType === 'thumbnail';
    if (isThumbnail) {
      const fileError = getThumbnailFileError(file);
      if (fileError) {
        return jsonNoStore({ error: fileError }, { status: 400 });
      }
    }

    if (!validateMimeType(file.type)) {
      return jsonNoStore({ error: 'Only WebP images are allowed' }, { status: 400 });
    }

    if (!validateFileSize(file.size, MAX_FILE_SIZE)) {
      return jsonNoStore({ error: 'File size must be less than 10MB' }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    if (isThumbnail) {
      const imageError = getThumbnailImageError(arrayBuffer);
      if (imageError) {
        return jsonNoStore({ error: imageError }, { status: 400 });
      }
    } else if (!validateWebP(arrayBuffer)) {
      return jsonNoStore({ error: 'Invalid WebP file format' }, { status: 400 });
    }

    const origin = new URL(request.url).origin;
    const result = await uploadToR2(env.UPLOADS, arrayBuffer, {
      filename: file.name || 'upload.webp',
      userEmail: user.email,
      contentType: 'image/webp',
      origin,
      metadata: {
        uploadType
      }
    });

    return jsonNoStore(result);
  } catch (error) {
    console.error('[Upload] Error:', error);
    return jsonNoStore({ error: 'Failed to upload file' }, { status: 500 });
  }
}
