import {
  getWebPDimensions,
  validateMimeType,
  validateWebP
} from '../../../../vendor/core/upload-validation';
import {
  isThumbnailCheckConfigured,
  requestThumbnailCheck,
  type ThumbnailCheckEnv
} from '@create-something/webflow-dashboard-core/thumbnail-image-check';
import { THUMBNAIL_UPLOAD_LIMITS } from '@create-something/webflow-dashboard-core/upload-validation';
import { getOptionalEnv } from '../../../../lib/server/env';
import { jsonNoStore } from '../../../../lib/server/responses';

/**
 * Thumbnail image check for the submission form.
 *
 * The form keeps the files in the browser until the submit, so the creator's
 * "upload" moment is the file selection. The form calls this route then and
 * shows the answer as a warning below the field. It never blocks: each
 * problem gives an empty list with status 200, and the submit does not wait
 * for it or read it.
 *
 * Off by default: with no THUMBNAIL_CHECK_URL / THUMBNAIL_CHECK_SECRET this
 * route makes no request. The policy (off, reviewer, creator) is one setting
 * of the check service.
 */

// The limits of the upload route. Only a file that the upload accepts is sent to the service.
const THUMBNAIL = THUMBNAIL_UPLOAD_LIMITS;
const ROLE_BY_KIND = { thumbnail: 'main', 'secondary-thumbnail': 'hover' } as const;

const NONE = { warnings: [] as { kind: string; message: string }[] };

async function readCheckEnv(): Promise<ThumbnailCheckEnv> {
  const env = ((await getOptionalEnv()) ?? {}) as ThumbnailCheckEnv;
  return {
    THUMBNAIL_CHECK_URL: env.THUMBNAIL_CHECK_URL || process.env.THUMBNAIL_CHECK_URL,
    THUMBNAIL_CHECK_SECRET: env.THUMBNAIL_CHECK_SECRET || process.env.THUMBNAIL_CHECK_SECRET
  };
}

export async function POST(request: Request) {
  try {
    const env = await readCheckEnv();
    if (!isThumbnailCheckConfigured(env)) return jsonNoStore(NONE);

    const formData = await request.formData();
    const file = formData.get('file');
    const kind = String(formData.get('kind') || '');
    if (!(file instanceof File) || !(kind in ROLE_BY_KIND)) return jsonNoStore(NONE);
    if (!validateMimeType(file.type) || file.size > THUMBNAIL.maxSize) return jsonNoStore(NONE);

    const bytes = await file.arrayBuffer();
    const dimensions = validateWebP(bytes) ? getWebPDimensions(bytes) : null;
    if (!dimensions || dimensions.width !== THUMBNAIL.width || dimensions.height !== THUMBNAIL.height) {
      return jsonNoStore(NONE);
    }

    const warnings = await requestThumbnailCheck(env, {
      bytes,
      role: ROLE_BY_KIND[kind as keyof typeof ROLE_BY_KIND],
      templateName: String(formData.get('name') || ''),
      category: String(formData.get('category') || ''),
      source: 'form'
    });
    return jsonNoStore({ warnings });
  } catch {
    return jsonNoStore(NONE);
  }
}
