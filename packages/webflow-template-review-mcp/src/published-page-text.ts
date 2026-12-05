/**
 * Published page text.
 *
 * A reviewer checks copy, links, headings, meta tags and alt text on each page of a template. Without this
 * tool an agent fetches the page with a helper script and strips the HTML itself. This module does that read
 * in the server: it fetches one page of a published *.webflow.io site and returns the visible text with link
 * targets, the headings, the meta tags and each image with its alt text, plus an optional regex search over the
 * visible text and the alt text.
 *
 * It reads the HTML that the server sends. It runs no script, so text that a script adds is not there, and
 * text that CSS hides is there. It makes no Airtable write and no review decision.
 */

import { normalizePublishedWebflowUrl, PublishedSiteStylesheetError } from './published-site-stylesheet.js';

export const DEFAULT_PAGE_TEXT_TIMEOUT_MS = 20_000;
export const DEFAULT_PAGE_TEXT_MAX_CHARS = 40_000;
export const MAX_PAGE_TEXT_MAX_CHARS = 200_000;
export const MIN_PAGE_TEXT_MAX_CHARS = 500;
/** Hard ceiling on the HTML that is read from the network. */
export const MAX_PAGE_HTML_CHARS = 3_000_000;
export const MAX_PAGE_REDIRECTS = 5;
export const MAX_HEADINGS = 200;
export const MAX_IMAGES = 200;
export const MAX_META_TAGS = 60;
export const MAX_SEARCH_PATTERN_CHARS = 200;
export const MAX_SEARCH_CONTEXTS = 40;
export const SEARCH_CONTEXT_CHARS = 45;

export interface PublishedPageTextInput {
  published_url: string;
  /** A regular expression, matched on the visible text and on the alt text. Case-insensitive unless case_sensitive is true. */
  search?: string;
  case_sensitive?: boolean;
  /** Default: true without `search`, false with `search` (a search answer is the hits, not the page). */
  include_text?: boolean;
  max_chars?: number;
  offset?: number;
}

export interface PublishedPageTextConfig {
  fetcher?: typeof fetch;
  timeoutMs?: number;
}

export interface PageHeading {
  level: number;
  text: string;
}

export interface PageImage {
  /** The file name of the image source (the last path segment), or the source itself when it has no path. */
  file: string;
  /** null: the img tag has no alt attribute. An empty string is an alt attribute with no text. */
  alt: string | null;
}

export interface PageMetaTag {
  /** The name, property or http-equiv of the tag; `canonical` for the canonical link. */
  key: string;
  content: string;
}

export interface PageSearchResult {
  pattern: string;
  case_sensitive: boolean;
  text_hits: number;
  /** Each distinct hit with 45 characters before and after it, and how many times that context occurs. */
  text_contexts: Array<{ context: string; count: number }>;
  text_contexts_left_out: number;
  alt_hits: number;
  alt_matches: Array<{ file: string; alt: string }>;
}

export interface PublishedPageTextResult {
  published_url: string;
  final_url: string;
  status: number;
  content_type: string | null;
  title: string | null;
  lang: string | null;
  meta: PageMetaTag[];
  headings: PageHeading[];
  headings_total: number;
  images: PageImage[];
  images_total: number;
  images_without_alt_attribute: number;
  images_with_empty_alt: number;
  /** Visible text, one line for each block. A link is marked `[A:<href>]` before its text. Absent when include_text is false. */
  text?: string;
  text_total_chars: number;
  text_offset?: number;
  text_chars_returned?: number;
  text_truncated?: boolean;
  next_offset?: number | null;
  link_count: number;
  search: PageSearchResult | null;
  notes: string[];
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '©',
  reg: '®',
  trade: '™',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  bull: '•',
  middot: '·',
  laquo: '«',
  raquo: '»',
  euro: '€',
  pound: '£',
  yen: '¥',
  cent: '¢',
  deg: '°',
  times: '×',
  rarr: '→',
  larr: '←',
};

/** Decode the HTML character references that occur in page copy. An unknown name is left as written. */
export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return whole;
      // A no-break space reads as a space in copy checks.
      return code === 160 ? ' ' : String.fromCodePoint(code);
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
  });
}

function readAttribute(tag: string, name: string): string | null {
  const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i'));
  if (!match) return null;
  return decodeHtmlEntities(match[1] ?? match[2] ?? match[3] ?? '');
}

/** True when the tag carries the attribute, with or without a value (`<img alt>`). */
function hasAttribute(tag: string, name: string): boolean {
  return new RegExp(`\\s${name}(?:\\s*=|\\s|/?>)`, 'i').test(tag);
}

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Remove the parts of the HTML that never show as text: scripts, styles, inline SVG, noscript, templates, comments. */
function stripNonVisible(html: string): string {
  return html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|svg|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, ' ');
}

function bodyOf(html: string): string {
  const start = html.search(/<body\b/i);
  return start === -1 ? html.replace(/<head\b[\s\S]*?<\/head\s*>/i, ' ') : html.slice(start);
}

function plainText(fragment: string): string {
  return collapse(decodeHtmlEntities(fragment.replace(/<[^>]+>/g, ' ')));
}

export function extractPageTitle(html: string): string | null {
  const match = html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
  return match ? plainText(match[1]) || null : null;
}

export function extractMetaTags(html: string): { meta: PageMetaTag[]; total: number } {
  const head = html.match(/<head\b[\s\S]*?<\/head\s*>/i)?.[0] ?? html;
  const meta: PageMetaTag[] = [];
  for (const match of head.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0];
    const key = readAttribute(tag, 'name') ?? readAttribute(tag, 'property') ?? readAttribute(tag, 'http-equiv');
    const content = readAttribute(tag, 'content');
    if (!key || content === null) continue;
    meta.push({ key: key.trim(), content: collapse(content) });
  }
  for (const match of head.matchAll(/<link\b[^>]*>/gi)) {
    const rel = readAttribute(match[0], 'rel');
    const href = readAttribute(match[0], 'href');
    if (rel && /\bcanonical\b/i.test(rel) && href) meta.push({ key: 'canonical', content: href.trim() });
  }
  return { meta: meta.slice(0, MAX_META_TAGS), total: meta.length };
}

export function extractHeadings(html: string): PageHeading[] {
  const headings: PageHeading[] = [];
  for (const match of bodyOf(stripNonVisible(html)).matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi)) {
    headings.push({ level: Number(match[1]), text: plainText(match[2]) });
  }
  return headings;
}

function fileNameOf(source: string): string {
  const withoutQuery = source.split(/[?#]/)[0] ?? source;
  const last = withoutQuery.split('/').filter(Boolean).pop() ?? source;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

export function extractImages(html: string): PageImage[] {
  const images: PageImage[] = [];
  for (const match of bodyOf(stripNonVisible(html)).matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0];
    const source = readAttribute(tag, 'src') ?? readAttribute(tag, 'data-src') ?? '';
    images.push({ file: source ? fileNameOf(source) : '(no src)', alt: hasAttribute(tag, 'alt') ? (readAttribute(tag, 'alt') ?? '') : null });
  }
  return images;
}

/**
 * The visible text of the page body, one line for each block, with `[A:<href>]` before the text of each link.
 * The same output as the review helper script that this tool replaces.
 */
export function extractVisibleText(html: string): { text: string; linkCount: number } {
  let linkCount = 0;
  let body = bodyOf(stripNonVisible(html));
  body = body.replace(/<a\b[^>]*>/gi, (tag) => {
    const href = readAttribute(tag, 'href');
    if (href === null) return ' ';
    linkCount += 1;
    return ` [A:${href.trim()}] `;
  });
  body = body.replace(/<(?:br|hr)\b[^>]*>|<\/(?:p|div|h[1-6]|li|ul|ol|a|section|article|header|footer|nav|main|aside|form|label|button|option|tr|td|th|table|blockquote|figure|figcaption|address|dd|dt)\s*>/gi, '\n');
  const text = decodeHtmlEntities(body.replace(/<[^>]+>/g, ' '));
  const lines = text
    .split('\n')
    .map((line) => line.replace(/[ \t\r\f\v]+/g, ' ').trim())
    .filter((line) => line.length > 0);
  return { text: lines.join('\n'), linkCount };
}

/**
 * Compile the search pattern. A pattern with a quantifier on a group that already holds a quantifier
 * (`(a+)+`) can run for a very long time on page text, so it is refused before it runs.
 */
export function compileSearchPattern(pattern: string, caseSensitive: boolean): RegExp {
  const invalid = (message: string) => new PublishedSiteStylesheetError('INVALID_SEARCH_PATTERN', message, 400, { search: pattern });
  if (pattern.length === 0 || pattern.length > MAX_SEARCH_PATTERN_CHARS) {
    throw invalid(`search must be 1 to ${MAX_SEARCH_PATTERN_CHARS} characters.`);
  }
  if (/\([^()]*[+*][^()]*\)\s*(?:[+*]|\{\d+,\d*\})/.test(pattern)) {
    throw invalid('search has a quantifier on a group that already holds a quantifier. Write a simpler pattern.');
  }
  try {
    return new RegExp(pattern, caseSensitive ? 'g' : 'gi');
  } catch (error) {
    throw invalid(`search is not a valid regular expression: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function searchPage(regex: RegExp, text: string, images: readonly PageImage[], pattern: string, caseSensitive: boolean): PageSearchResult {
  const flat = text.replace(/\s+/g, ' ');
  const contexts = new Map<string, number>();
  let textHits = 0;
  for (const match of flat.matchAll(regex)) {
    if (match[0].length === 0) continue;
    textHits += 1;
    const at = match.index ?? 0;
    const context = flat.slice(Math.max(0, at - SEARCH_CONTEXT_CHARS), at + match[0].length + SEARCH_CONTEXT_CHARS).trim();
    contexts.set(context, (contexts.get(context) ?? 0) + 1);
  }
  const altMatches: Array<{ file: string; alt: string }> = [];
  let altHits = 0;
  for (const image of images) {
    if (!image.alt) continue;
    const hits = [...image.alt.matchAll(regex)].filter((match) => match[0].length > 0).length;
    if (hits === 0) continue;
    altHits += hits;
    if (altMatches.length < MAX_SEARCH_CONTEXTS) altMatches.push({ file: image.file, alt: image.alt });
  }
  const all = [...contexts.entries()].map(([context, count]) => ({ context, count }));
  return {
    pattern,
    case_sensitive: caseSensitive,
    text_hits: textHits,
    text_contexts: all.slice(0, MAX_SEARCH_CONTEXTS),
    text_contexts_left_out: Math.max(0, all.length - MAX_SEARCH_CONTEXTS),
    alt_hits: altHits,
    alt_matches: altMatches,
  };
}

function boundedInt(value: number | undefined, fallback: number, min: number, max: number, field: string): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new PublishedSiteStylesheetError('INVALID_ARGUMENT', `${field} must be an integer from ${min} to ${max}.`, 400, { [field]: value });
  }
  return value;
}

/**
 * Fetch the page. A redirect is followed by hand, and each hop must be a published *.webflow.io address, so a
 * redirect can never make the server read another host.
 */
async function fetchPublishedHtml(
  startUrl: URL,
  timeoutMs: number,
  fetcher: typeof fetch,
): Promise<{ status: number; ok: boolean; contentType: string | null; html: string; finalUrl: string; truncated: boolean }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let current = startUrl;
  try {
    for (let hop = 0; hop <= MAX_PAGE_REDIRECTS; hop += 1) {
      const response = await fetcher(current.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept: 'text/html,application/xhtml+xml',
          'User-Agent': 'Mozilla/5.0 (compatible; WebflowTemplateReview/1.0; +https://createsomething.agency)',
        },
        signal: controller.signal,
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new PublishedSiteStylesheetError('PUBLISHED_SITE_HTTP_ERROR', `Published site returned HTTP ${response.status} with no Location header.`, 502, { url: current.toString() });
        }
        let next: URL;
        try {
          next = normalizePublishedWebflowUrl(new URL(location, current).toString());
        } catch {
          throw new PublishedSiteStylesheetError(
            'REDIRECT_OFF_PUBLISHED_HOST',
            'The page redirects to an address that is not a published *.webflow.io site. The redirect was not followed.',
            400,
            { from: current.toString(), location },
          );
        }
        current = next;
        continue;
      }
      const contentType = response.headers.get('content-type');
      let html = await response.text();
      const truncated = html.length > MAX_PAGE_HTML_CHARS;
      if (truncated) html = html.slice(0, MAX_PAGE_HTML_CHARS);
      return { status: response.status, ok: response.ok, contentType, html, finalUrl: current.toString(), truncated };
    }
    throw new PublishedSiteStylesheetError('TOO_MANY_REDIRECTS', `The page redirected more than ${MAX_PAGE_REDIRECTS} times.`, 502, { published_url: startUrl.toString() });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new PublishedSiteStylesheetError('PUBLISHED_SITE_TIMEOUT', `Timed out after ${timeoutMs}ms fetching ${current.toString()}.`, 504, { url: current.toString() });
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchPublishedPageText(input: PublishedPageTextInput, config: PublishedPageTextConfig = {}): Promise<PublishedPageTextResult> {
  const fetcher = config.fetcher ?? fetch;
  const timeoutMs = config.timeoutMs ?? DEFAULT_PAGE_TEXT_TIMEOUT_MS;
  const pageUrl = normalizePublishedWebflowUrl(input.published_url);
  const maxChars = boundedInt(input.max_chars, DEFAULT_PAGE_TEXT_MAX_CHARS, MIN_PAGE_TEXT_MAX_CHARS, MAX_PAGE_TEXT_MAX_CHARS, 'max_chars');
  const offset = boundedInt(input.offset, 0, 0, MAX_PAGE_HTML_CHARS, 'offset');
  const caseSensitive = input.case_sensitive === true;
  // Compiled before the fetch, so a bad pattern costs no network call.
  const regex = input.search !== undefined ? compileSearchPattern(input.search, caseSensitive) : null;
  const includeText = input.include_text ?? regex === null;

  const page = await fetchPublishedHtml(pageUrl, timeoutMs, fetcher);
  if (!page.ok) {
    throw new PublishedSiteStylesheetError('PUBLISHED_SITE_HTTP_ERROR', `Published site returned HTTP ${page.status}.`, page.status, {
      published_url: pageUrl.toString(),
      final_url: page.finalUrl,
    });
  }

  const notes: string[] = [
    'Read from the HTML that the server sends, with no script run: text that a script adds is not here, and text that CSS hides is here. Use the screenshot or sandbox tool for the rendered page.',
  ];
  if (page.truncated) notes.push(`The HTML is longer than ${MAX_PAGE_HTML_CHARS} characters; only the first part was read.`);
  if (page.contentType && !/html/i.test(page.contentType)) notes.push(`The content type is ${page.contentType}, not HTML.`);
  if (page.finalUrl !== pageUrl.toString()) notes.push(`The address redirected to ${page.finalUrl}.`);

  const { meta, total: metaTotal } = extractMetaTags(page.html);
  if (metaTotal > meta.length) notes.push(`${metaTotal - meta.length} meta tag(s) are left out (limit ${MAX_META_TAGS}).`);
  const headings = extractHeadings(page.html);
  if (headings.length > MAX_HEADINGS) notes.push(`${headings.length - MAX_HEADINGS} heading(s) are left out (limit ${MAX_HEADINGS}).`);
  const images = extractImages(page.html);
  if (images.length > MAX_IMAGES) notes.push(`${images.length - MAX_IMAGES} image(s) are left out of the list (limit ${MAX_IMAGES}); the counts and the search cover all of them.`);
  const { text, linkCount } = extractVisibleText(page.html);

  const slice = text.slice(offset, offset + maxChars);
  const truncated = offset + slice.length < text.length;
  const lang = page.html.match(/<html\b[^>]*>/i)?.[0];

  return {
    published_url: pageUrl.toString(),
    final_url: page.finalUrl,
    status: page.status,
    content_type: page.contentType,
    title: extractPageTitle(page.html),
    lang: lang ? readAttribute(lang, 'lang') : null,
    meta,
    headings: headings.slice(0, MAX_HEADINGS),
    headings_total: headings.length,
    images: images.slice(0, MAX_IMAGES),
    images_total: images.length,
    images_without_alt_attribute: images.filter((image) => image.alt === null).length,
    images_with_empty_alt: images.filter((image) => image.alt !== null && image.alt.trim() === '').length,
    ...(includeText
      ? {
          text: slice,
          text_offset: offset,
          text_chars_returned: slice.length,
          text_truncated: truncated,
          next_offset: truncated ? offset + slice.length : null,
        }
      : {}),
    text_total_chars: text.length,
    link_count: linkCount,
    search: regex ? searchPage(regex, text, images, input.search as string, caseSensitive) : null,
    notes,
  };
}
