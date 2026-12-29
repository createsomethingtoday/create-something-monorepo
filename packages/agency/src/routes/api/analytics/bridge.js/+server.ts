import type { RequestHandler } from './$types';
import runtimeSource from '$lib/analytics/agency-bridge-runtime.js?raw';

const BOOT_SNIPPET = `
if (typeof window !== 'undefined' && !window.csPrivacy) {
  const bridge = createAgencyPrivacyBridge();
  window.csPrivacy = bridge;
  if (typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent('cs:privacy-ready', { detail: bridge.getState() }));
  }
}
`;

const BRIDGE_BODY = `${runtimeSource}\n${BOOT_SNIPPET}`;

function computeWeakEtag(source: string): string {
  let hash = 2166136261;
  for (let i = 0; i < source.length; i++) {
    hash ^= source.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `W/"bridge-v1-${(hash >>> 0).toString(16)}-${source.length}"`;
}

const ETAG = computeWeakEtag(BRIDGE_BODY);

const HEADERS = {
  'Content-Type': 'application/javascript; charset=utf-8',
  'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600',
  'X-Content-Type-Options': 'nosniff',
  ETag: ETAG
};

export const GET: RequestHandler = async ({ request }) => {
  if (request.headers.get('if-none-match') === ETAG) {
    return new Response(null, { status: 304, headers: HEADERS });
  }
  return new Response(BRIDGE_BODY, { status: 200, headers: HEADERS });
};
