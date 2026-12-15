// Every URL in a template payload ultimately originates in the Marketplace
// index. The Worker is the primary gate; these browser checks are the second
// one, so a poisoned row cannot put an arbitrary origin into an iframe, link,
// or image on webflow.com.

/** Published template sites. The only origins allowed inside preview frames. */
const PREVIEW_HOST_SUFFIXES = ['.webflow.io'];

/** Marketplace destinations: template detail pages, checkout, creator profiles. */
const MARKETPLACE_HOST_SUFFIXES = ['webflow.com', '.webflow.com'];

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/**
 * Creator-authored previews run with an opaque origin and cannot navigate the
 * Marketplace page. Popups may escape only after an explicit visitor action.
 */
export const PREVIEW_IFRAME_SANDBOX =
  'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox';

function isLoopbackOrigin(origin: string | null): boolean {
  if (!origin) return false;
  try {
    return LOOPBACK_HOSTS.has(new URL(origin).hostname);
  } catch {
    return false;
  }
}

function currentOrigin(): string | null {
  return typeof window === 'undefined' ? null : window.location?.origin ?? null;
}

function parseHttpsUrl(
  value: string | null | undefined,
  base = 'https://webflow.com',
  allowLoopbackHttp = false,
): URL | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return null;
  }
  if (url.protocol === 'https:') return url;
  return allowLoopbackHttp && url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname)
    ? url
    : null;
}

function hostMatches(host: string, suffixes: readonly string[]): boolean {
  const lower = host.toLowerCase();
  return suffixes.some((suffix) =>
    suffix.startsWith('.') ? lower.endsWith(suffix) : lower === suffix,
  );
}

/** Returns the URL when it is a published template site safe to frame. */
export function safePreviewUrl(
  value: string | null | undefined,
  pageOrigin: string | null = currentOrigin(),
): string | null {
  const devOrigin = isLoopbackOrigin(pageOrigin);
  const url = parseHttpsUrl(
    value,
    devOrigin && pageOrigin ? pageOrigin : undefined,
    devOrigin,
  );
  if (!url) return null;
  if (hostMatches(url.hostname, PREVIEW_HOST_SUFFIXES)) return url.toString();
  if (devOrigin && LOOPBACK_HOSTS.has(url.hostname)) return url.toString();
  return null;
}

/** Returns the URL when it points at a Webflow Marketplace destination. */
export function safeMarketplaceUrl(value: string | null | undefined): string | null {
  const url = parseHttpsUrl(value);
  if (!url || !hostMatches(url.hostname, MARKETPLACE_HOST_SUFFIXES)) return null;
  return url.toString();
}

/** Returns an HTTPS image URL without constraining its CDN host. */
export function safeImageUrl(value: string | null | undefined): string | null {
  const url = parseHttpsUrl(value);
  return url ? url.toString() : null;
}

/**
 * Returns one page of a published template site. The page must stay on the
 * site's own origin, so a page list cannot point the preview frame at another
 * host. `previewUrl` is a value `safePreviewUrl` returned.
 */
export function safePreviewPageUrl(
  previewUrl: string | null | undefined,
  path: string | null | undefined,
): string | null {
  if (!previewUrl || typeof path !== 'string') return null;
  const trimmed = path.trim();
  // One leading slash only: a browser reads "//host" and "/\host" as another origin.
  if (!/^\/(?![/\\])/.test(trimmed)) return null;
  try {
    const base = new URL(previewUrl);
    const url = new URL(trimmed, base);
    return url.origin === base.origin ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Returns a creator's own link (storefront portfolio or support link). The
 * rule is absolute HTTPS with no embedded credentials or, for support, a
 * mailto with one plain address and no headers.
 */
export function safeCreatorUrl(
  value: string | null | undefined,
  options: { allowMailto?: boolean } = {},
): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol === 'https:') return url.username || url.password ? null : url.toString();
  if (!options.allowMailto || url.protocol !== 'mailto:' || url.search) return null;
  let address: string;
  try {
    address = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  const at = address.lastIndexOf('@');
  const local = address.slice(0, at);
  const domain = address.slice(at + 1);
  // The domain is a host name, so it cannot hold "?" headers. The local part
  // is escaped again, so a decoded "?", "&" or "#" stays part of the address.
  if (at < 1 || /[\s@,;<>]/.test(local) || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(domain)) return null;
  return `mailto:${encodeURIComponent(local)}@${domain}`;
}
