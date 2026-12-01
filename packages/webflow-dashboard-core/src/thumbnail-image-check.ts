/**
 * Client of the thumbnail image check service (packages/webflow-thumbnail-check).
 * Used by the submission form and the creator dashboard at a thumbnail upload.
 *
 * The check never blocks an upload: this function never throws, and each
 * failure gives an empty list. With no URL or no secret configured it makes
 * no request at all.
 */

export interface ThumbnailCheckEnv {
  THUMBNAIL_CHECK_URL?: string;
  THUMBNAIL_CHECK_SECRET?: string;
}

export interface ThumbnailWarning {
  kind: string;
  message: string;
}

export interface ThumbnailCheckInput {
  bytes: ArrayBuffer;
  role: 'main' | 'hover';
  templateName?: string | null;
  category?: string | null;
  source: 'form' | 'dashboard';
}

export interface ThumbnailCheckDeps {
  fetchImpl?: typeof fetch;
  /** Total wait of the caller. The service has its own, shorter model budget. */
  timeoutMs?: number;
  log?: (event: Record<string, unknown>) => void;
}

/** Kinds a creator can see. The service decides by policy; this list is a second guard. */
const CREATOR_KINDS = new Set(['added_label', 'multi_page']);
// The service's model budget (10 s) plus 2 s for the rest of the request.
const DEFAULT_TIMEOUT_MS = 12000;

export function isThumbnailCheckConfigured(env: ThumbnailCheckEnv | null | undefined): boolean {
  return Boolean(env?.THUMBNAIL_CHECK_URL?.trim() && env?.THUMBNAIL_CHECK_SECRET?.trim());
}

function readWarnings(body: unknown): ThumbnailWarning[] {
  const list = (body as { warnings?: unknown } | null)?.warnings;
  if (!Array.isArray(list)) return [];
  const warnings: ThumbnailWarning[] = [];
  for (const item of list) {
    const kind = (item as { kind?: unknown } | null)?.kind;
    const message = (item as { message?: unknown } | null)?.message;
    if (typeof kind === 'string' && typeof message === 'string' && CREATOR_KINDS.has(kind) && message.trim()) {
      warnings.push({ kind, message: message.trim().slice(0, 500) });
    }
  }
  return warnings.slice(0, CREATOR_KINDS.size);
}

export async function requestThumbnailCheck(
  env: ThumbnailCheckEnv | null | undefined,
  input: ThumbnailCheckInput,
  deps: ThumbnailCheckDeps = {}
): Promise<ThumbnailWarning[]> {
  if (!isThumbnailCheckConfigured(env)) return [];
  const log = deps.log ?? ((event) => console.warn(JSON.stringify(event)));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = {
      'content-type': 'image/webp',
      'x-thumbnail-check-secret': env!.THUMBNAIL_CHECK_SECRET!.trim(),
      'x-thumbnail-role': input.role,
      'x-upload-source': input.source
    };
    if (input.templateName) headers['x-template-name'] = encodeURIComponent(input.templateName.slice(0, 80));
    if (input.category) headers['x-template-category'] = encodeURIComponent(input.category.slice(0, 120));

    const response = await (deps.fetchImpl ?? fetch)(
      `${env!.THUMBNAIL_CHECK_URL!.trim().replace(/\/+$/, '')}/check`,
      { method: 'POST', headers, body: input.bytes, signal: controller.signal }
    );
    if (!response.ok) {
      log({ event: 'thumbnail_check_client', outcome: 'http_error', status: response.status, source: input.source });
      return [];
    }
    return readWarnings(await response.json().catch(() => null));
  } catch {
    log({
      event: 'thumbnail_check_client',
      outcome: controller.signal.aborted ? 'timeout' : 'fetch_failed',
      source: input.source
    });
    return [];
  } finally {
    clearTimeout(timer);
  }
}
