import type { Env } from './types.js';

/** True when `origin` matches ALLOWED_ORIGINS (exact or `*.domain`). An empty list allows every origin. */
export function isOriginAllowed(origin: string, env: Env): boolean {
  const allowedOrigins = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  if (allowedOrigins.length === 0) return true;

  for (const pattern of allowedOrigins) {
    if (pattern === origin) return true;
    // Wildcard subdomain: *.webflow.com matches template-marketplace.design.webflow.com etc.
    if (pattern.startsWith('*.')) {
      const suffix = pattern.slice(1); // e.g. ".webflow.com"
      try {
        const url = new URL(origin);
        if (url.hostname === suffix.slice(1) || url.hostname.endsWith(suffix)) return true;
      } catch {
        // not a valid URL, skip
      }
    }
  }

  return false;
}

function getAllowedOrigin(request: Request, env: Env): string {
  const origin = request.headers.get('Origin');
  if (!origin) return '*';
  return isOriginAllowed(origin, env) ? origin : '*';
}

export function withCorsHeaders(request: Request, env: Env, headers: HeadersInit = {}): Headers {
  const base = new Headers(headers);
  base.set('Access-Control-Allow-Origin', getAllowedOrigin(request, env));
  base.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  base.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key, Accept');
  base.set('Access-Control-Max-Age', '86400');
  // ACAO echoes the request Origin while responses are publicly cacheable;
  // without Vary a shared cache can serve one origin's CORS headers to another.
  base.append('Vary', 'Origin');
  return base;
}

export function corsPreflight(request: Request, env: Env): Response {
  return new Response(null, { status: 204, headers: withCorsHeaders(request, env) });
}

export function jsonResponse(
  request: Request,
  env: Env,
  data: unknown,
  status = 200,
  headers: HeadersInit = {},
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: withCorsHeaders(request, env, {
      'Content-Type': 'application/json; charset=utf-8',
      ...headers,
    }),
  });
}

export function textResponse(
  request: Request,
  env: Env,
  body: string,
  contentType: string,
  status = 200,
  headers: HeadersInit = {},
): Response {
  return new Response(body, {
    status,
    headers: withCorsHeaders(request, env, {
      'Content-Type': contentType,
      ...headers,
    }),
  });
}
