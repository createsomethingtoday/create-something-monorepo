/**
 * One page with every thumbnail option of a run.
 *
 * Same pattern as the screenshot gallery: a small manifest in KV (about 1 hour)
 * and one HMAC-signed link. The page shows each option (main and hover), the
 * three file checks and the warnings, so a reviewer sees which file needs a look.
 */

import { buildScreenshotViewUrl, SCREENSHOT_VIEW_TTL_SECONDS, signCapabilityClaims, verifyCapabilitySignature } from './screenshot-view.js';
import type { ThumbnailGalleryManifest } from './thumbnail-options.js';

export const THUMBNAIL_OPTIONS_GALLERY_PATH = '/thumbnail-options-gallery';

function galleryPayload(id: string, exp: number): string {
  return `thumbnail-options-gallery:${id}:${exp}`;
}

export async function buildThumbnailOptionsGalleryUrl(options: {
  origin: string;
  secret: string;
  id: string;
  ttlSeconds?: number;
}): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + (options.ttlSeconds ?? SCREENSHOT_VIEW_TTL_SECONDS);
  const signature = await signCapabilityClaims(options.secret, galleryPayload(options.id, exp));
  const url = new URL(THUMBNAIL_OPTIONS_GALLERY_PATH, options.origin);
  url.searchParams.set('id', options.id);
  url.searchParams.set('exp', String(exp));
  url.searchParams.set('sig', signature);
  return url.toString();
}

export interface ThumbnailOptionsGalleryDeps {
  secret?: string;
  origin: string;
  getManifest: (id: string) => Promise<ThumbnailGalleryManifest | null>;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function htmlError(status: number, title: string, message: string): Response {
  const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title></head><body style="font-family:system-ui,sans-serif;background:#111;color:#eee;display:grid;place-items:center;min-height:100vh;margin:0"><main style="text-align:center;padding:2rem"><h1 style="font-size:1.25rem">${escapeHtml(title)}</h1><p style="color:#aaa">${escapeHtml(message)}</p></main></body></html>`;
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff' },
  });
}

const STYLES = `
  :root { color-scheme: dark; }
  body { margin: 0; background: #111; color: #eee; font-family: system-ui, -apple-system, sans-serif; }
  header { padding: 1.5rem 2rem; border-bottom: 1px solid #2a2a2a; }
  header h1 { margin: 0 0 0.25rem; font-size: 1.15rem; font-weight: 600; }
  header p { margin: 0.25rem 0 0; color: #999; font-size: 0.85rem; max-width: 60rem; }
  header a { color: #8ab4f8; }
  main { padding: 1.5rem 2rem 3rem; display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 1.5rem; }
  figure { margin: 0; }
  figcaption { font-size: 0.8rem; margin-top: 0.4rem; color: #bbb; }
  figcaption strong { color: #eee; }
  img { width: 100%; height: auto; display: block; border: 1px solid #2e2e2e; border-radius: 4px; background: #222; }
  .ok { color: #7ee787; } .fail { color: #ff7b72; } .warn { color: #f0c36b; display: block; margin-top: 0.2rem; }
`;

export async function handleThumbnailOptionsGalleryRequest(url: URL, deps: ThumbnailOptionsGalleryDeps): Promise<Response> {
  if (!deps.secret) return htmlError(503, 'Gallery unavailable', 'The signing secret is not configured.');
  const secret = deps.secret;
  const id = url.searchParams.get('id') ?? '';
  const exp = Number.parseInt(url.searchParams.get('exp') ?? '', 10);
  const signature = url.searchParams.get('sig') ?? '';
  if (!id || !Number.isFinite(exp) || !signature) return htmlError(400, 'Bad request', 'Missing id, exp, or sig.');
  if (!(await verifyCapabilitySignature(secret, galleryPayload(id, exp), signature))) {
    return htmlError(403, 'Invalid link', 'Signature verification failed.');
  }
  if (exp < Math.floor(Date.now() / 1000)) {
    return htmlError(410, 'Link expired', 'This gallery link has expired. Run the tool again for a new one.');
  }
  const manifest = await deps.getManifest(id);
  if (!manifest) return htmlError(410, 'Gallery expired', 'These files are no longer stored. Run the tool again for a new gallery.');

  const figures = await Promise.all(
    manifest.files.map(async (file) => {
      const src = await buildScreenshotViewUrl({ origin: deps.origin, secret, id: file.id });
      const check = file.check.ok
        ? `<span class="ok">${escapeHtml(`${file.check.format}, ${file.check.width} x ${file.check.height}, ${file.check.bytes} bytes: pass`)}</span>`
        : `<span class="fail">${escapeHtml(`fail: ${file.check.problems.join('; ')}`)}</span>`;
      const warnings = file.warnings.map((warning) => `<span class="warn">${escapeHtml(`Warning: ${warning.message}`)}</span>`).join('');
      return `<figure><a href="${escapeHtml(src)}"><img src="${escapeHtml(src)}" alt="${escapeHtml(`${file.option}, ${file.kind}`)}" width="750" height="995" loading="lazy"></a><figcaption><strong>${escapeHtml(`${file.option}, ${file.kind}`)}</strong> · ${escapeHtml(file.file_name)}<br>${check}${warnings}</figcaption></figure>`;
    }),
  );
  const title = manifest.page_title?.trim() || manifest.final_url;
  const siteLink = /^https:\/\//i.test(manifest.final_url)
    ? `<a href="${escapeHtml(manifest.final_url)}" rel="noopener noreferrer">${escapeHtml(manifest.final_url)}</a>`
    : escapeHtml(manifest.final_url);
  const body = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(`Thumbnail options: ${title}`)}</title>
<style>${STYLES}</style>
</head>
<body>
<header>
<h1>${escapeHtml(`Thumbnail options: ${title}`)}</h1>
<p>${siteLink} · made ${escapeHtml(manifest.captured_at)} · this page and its images expire about 1 hour after the run</p>
<p>Each file is WebP, 750 x 995, at most 300 KB. Nothing is added to the screenshot. These are suggestions: the tool changed no listing and no review state.</p>
</header>
<main>${figures.join('')}</main>
</body>
</html>`;
  return new Response(body, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
