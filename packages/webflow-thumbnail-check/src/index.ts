import { checkThumbnail, latestKey, type CheckEnv } from './check';
import { readPolicy } from './policy';
import { PROMPT_VERSION, type ThumbnailRole } from './prompt';

export interface Env extends CheckEnv {
  /** Shared secret of the callers (submission form, creator dashboard, review tool). */
  THUMBNAIL_CHECK_SECRET?: string;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
  });
}

function sameSecret(given: string | null, expected: string | undefined): boolean {
  if (!given || !expected || given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < given.length; i += 1) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

function headerText(request: Request, name: string): string | null {
  const value = request.headers.get(name);
  if (!value) return null;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/health') {
      return json({
        ok: true,
        policy: readPolicy(env.THUMBNAIL_CHECK_POLICY),
        promptVersion: PROMPT_VERSION,
        hasKey: Boolean(env.OPENROUTER_API_KEY),
        hasStore: Boolean(env.THUMBNAIL_CHECKS)
      });
    }

    if (!sameSecret(request.headers.get('x-thumbnail-check-secret'), env.THUMBNAIL_CHECK_SECRET)) {
      return json({ error: 'Unauthorized' }, 401);
    }

    // POST /check: body = the image bytes. The answer has the creator warnings only.
    if (request.method === 'POST' && url.pathname === '/check') {
      const role: ThumbnailRole = request.headers.get('x-thumbnail-role') === 'hover' ? 'hover' : 'main';
      const result = await checkThumbnail(env, {
        bytes: await request.arrayBuffer(),
        role,
        templateName: headerText(request, 'x-template-name'),
        category: headerText(request, 'x-template-category'),
        source: request.headers.get('x-upload-source')
      });
      return json({
        policy: result.policy,
        outcome: result.outcome,
        sha256: result.sha256,
        warnings: result.warnings
      });
    }

    // GET /result?sha256=...: the stored result with all kinds, for the reviewer.
    if (request.method === 'GET' && url.pathname === '/result') {
      const sha256 = (url.searchParams.get('sha256') || '').toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(sha256)) return json({ error: 'sha256 is required' }, 400);
      const text = env.THUMBNAIL_CHECKS ? await env.THUMBNAIL_CHECKS.get(latestKey(sha256)) : null;
      return text ? json({ found: true, result: JSON.parse(text) }) : json({ found: false }, 404);
    }

    return json({ error: 'Not found' }, 404);
  }
};
