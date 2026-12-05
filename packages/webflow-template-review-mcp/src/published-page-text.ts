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
 * text that CSS hides is there. It reads the Webflow stylesheets of the page for one fact only: which classes
 * show an inline element as a block, so the words on each side of that element do not join.
 * It makes no Airtable write and no review decision.
 */

import { normalizePublishedWebflowUrl, PublishedSiteStylesheetError, WEBFLOW_ASSET_HOSTS } from './published-site-stylesheet.js';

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
/** Limits for a search pattern that has a quantifier. They keep the search time small on any text. */
export const MAX_SEARCH_QUANTIFIERS = 4;
export const MAX_SEARCH_QUANTIFIERS_PER_BRANCH = 1;
export const MAX_SEARCH_REPEAT = 100;
export const BOUNDED_SEARCH_PIECE_CHARS = 300;
export const MAX_BOUNDED_SEARCH_CHARS = 200_000;
/** The longest alt text that `search.alt_matches` shows in full. */
export const MAX_ALT_MATCH_CHARS = 300;
/** The most Webflow stylesheets that are read for the block classes. */
export const MAX_BLOCK_CLASS_STYLESHEETS = 4;
/** The most characters that are read from one stylesheet, and from all the CSS of one page (style elements and stylesheets). */
export const MAX_BLOCK_CLASS_STYLESHEET_CHARS = 1_500_000;
export const MAX_BLOCK_CLASS_CSS_CHARS = 3_000_000;
/** The most compound selectors that are kept for one first class (`.base.v1`, `.base.v2`, ...). */
export const MAX_BLOCK_CLASS_VARIANTS = 8;
/** A compound selector with more classes than this is left out. */
export const MAX_BLOCK_CLASS_COMPOUND = 6;
/** The most first classes, and the most rules with declarations, that are read from the CSS of one page. */
export const MAX_BLOCK_CLASS_NAMES = 20_000;
export const MAX_BLOCK_CLASS_RULES = 100_000;
/** The most link tags that are checked for a stylesheet, and the most style elements that are read. */
export const MAX_STYLESHEET_LINK_TAGS = 200;
export const MAX_STYLE_ELEMENTS = 50;
/**
 * The time for one call: the page fetch and the stylesheet read. The page fetch also has `timeoutMs`. When the
 * budget is over, the stylesheet read stops, the answer has what was read, and a note says so.
 */
export const DEFAULT_PAGE_TEXT_BUDGET_MS = 30_000;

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
  /** Default: DEFAULT_PAGE_TEXT_BUDGET_MS. */
  budgetMs?: number;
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
  /** The number of hits with a context that is not in `text_contexts` (the list holds the first 40 distinct contexts). */
  text_contexts_left_out: number;
  alt_hits: number;
  alt_matches: Array<{ file: string; alt: string }>;
  /** Limits that applied to this search. Empty when the pattern ran on the full text. */
  notes: string[];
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

/**
 * The attributes of one tag, with names in lower case. A value is null when the attribute has no `=` (`<img alt>`).
 * The tag is read one attribute at a time, so text inside a quoted value is never read as an attribute
 * (`data-caption="no alt='x' here"`). The first of two attributes with one name is kept, as in a browser.
 */
function parseAttributes(tag: string): Map<string, string | null> {
  const attributes = new Map<string, string | null>();
  let at = tag.search(/[\s/>]/);
  if (at === -1) return attributes;
  const isSpace = (char: string | undefined) => char !== undefined && /\s/.test(char);
  while (at < tag.length) {
    while (isSpace(tag[at]) || tag[at] === '/') at += 1;
    if (at >= tag.length || tag[at] === '>') break;
    const nameStart = at;
    at += 1; // a `=` in the first place is part of the name
    while (at < tag.length && !isSpace(tag[at]) && !'=>/'.includes(tag[at]!)) at += 1;
    const name = tag.slice(nameStart, at).toLowerCase();
    while (isSpace(tag[at])) at += 1;
    let value: string | null = null;
    if (tag[at] === '=') {
      at += 1;
      while (isSpace(tag[at])) at += 1;
      const quote = tag[at];
      if (quote === '"' || quote === "'") {
        const close = tag.indexOf(quote, at + 1);
        const end = close === -1 ? tag.length : close;
        value = tag.slice(at + 1, end);
        at = end + 1;
      } else {
        const valueStart = at;
        while (at < tag.length && !isSpace(tag[at]) && tag[at] !== '>') at += 1;
        value = tag.slice(valueStart, at);
      }
    }
    if (!attributes.has(name)) attributes.set(name, value);
  }
  return attributes;
}

function readAttribute(tag: string, name: string): string | null {
  const value = parseAttributes(tag).get(name);
  return value === undefined || value === null ? null : decodeHtmlEntities(value);
}

/** True when the tag carries the attribute, with or without a value (`<img alt>`). */
function hasAttribute(tag: string, name: string): boolean {
  return parseAttributes(tag).has(name);
}

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * The scans below read the HTML one time from start to end. A pattern such as `<script\b[\s\S]*?</script>` reads
 * the rest of the document again for each start tag that has no end tag, which is very slow on a page that has
 * many of them. Here each start tag goes to its end tag, and a start tag with no end tag ends the scan.
 */

/** The index after the end tag `</name>` at or after `from`, and the index where that end tag starts; null when there is none. */
function findEndTag(html: string, name: string, from: number): { start: number; after: number } | null {
  const endTag = new RegExp(`</${name}\\s*>`, 'gi');
  endTag.lastIndex = from;
  const match = endTag.exec(html);
  return match ? { start: match.index, after: endTag.lastIndex } : null;
}

/** The start of a tag: `<name`, `</name` or `<!`. */
const TAG_HEAD = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*|!)/;
const NON_VISIBLE_ELEMENTS = new Set(['script', 'style', 'svg', 'noscript', 'template']);

/** The index of the `>` that ends the tag, at or after `from`. A `>` inside a quoted attribute value does not end it. -1 when the tag has no end. */
function tagEndIndex(html: string, from: number): number {
  let quote = '';
  for (let at = from; at < html.length; at += 1) {
    const char = html[at]!;
    if (quote) {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") quote = char;
    else if (char === '>') return at;
  }
  return -1;
}

/**
 * Remove the parts of the HTML that never show as text: scripts, styles, inline SVG, noscript, templates, comments.
 * A part with no end is removed with all the text after it, as a browser does for a script or a comment.
 */
function stripNonVisible(html: string): string {
  let out = '';
  let textStart = 0;
  let at = html.indexOf('<');
  while (at !== -1) {
    if (html.startsWith('<!--', at)) {
      out += `${html.slice(textStart, at)} `;
      const end = html.indexOf('-->', at + 4);
      if (end === -1) return out;
      textStart = end + 3;
      at = html.indexOf('<', textStart);
      continue;
    }
    const head = TAG_HEAD.exec(html.slice(at, at + 40));
    if (!head) {
      at = html.indexOf('<', at + 1);
      continue;
    }
    // The full tag is read first, so `<script>` inside a quoted attribute value is not an element.
    const end = tagEndIndex(html, at + head[0].length);
    if (end === -1) return out + html.slice(textStart, at);
    const name = head[2]!.toLowerCase();
    if (head[1] === '' && NON_VISIBLE_ELEMENTS.has(name)) {
      out += `${html.slice(textStart, at)} `;
      const close = findEndTag(html, name, end + 1);
      if (!close) return out;
      textStart = close.after;
      at = html.indexOf('<', textStart);
    } else {
      at = html.indexOf('<', end + 1);
    }
  }
  return out + html.slice(textStart);
}

/** The first `<name ...>...</name>` of the HTML: where it starts, its inner HTML, and where it ends. */
function firstElement(html: string, name: string): { start: number; inner: string; after: number } | null {
  const start = html.search(new RegExp(`<${name}(?=[\\s/>])`, 'i'));
  if (start === -1) return null;
  const open = html.indexOf('>', start);
  if (open === -1) return null;
  const end = findEndTag(html, name, open + 1);
  return end ? { start, inner: html.slice(open + 1, end.start), after: end.after } : null;
}

function bodyOf(html: string): string {
  const start = html.search(/<body(?=[\s/>])/i);
  if (start !== -1) return html.slice(start);
  const head = firstElement(html, 'head');
  return head ? `${html.slice(0, head.start)} ${html.slice(head.after)}` : html;
}

/**
 * Replace each tag of the HTML with the text that `onTag` returns. One pass, and a `>` inside a quoted attribute
 * value does not end the tag (`<img alt="a > b">`). A tag that has no end is dropped with the text after it,
 * as a browser does.
 */
function mapTags(html: string, onTag: (tag: string, name: string, closing: boolean) => string): string {
  let out = '';
  let textStart = 0;
  let at = html.indexOf('<');
  while (at !== -1) {
    const head = TAG_HEAD.exec(html.slice(at, at + 40));
    if (!head) {
      at = html.indexOf('<', at + 1);
      continue;
    }
    const end = tagEndIndex(html, at + head[0].length);
    out += html.slice(textStart, at);
    if (end === -1) return out;
    out += onTag(html.slice(at, end + 1), head[2]!.toLowerCase(), head[1] === '/');
    textStart = end + 1;
    at = html.indexOf('<', textStart);
  }
  return out + html.slice(textStart);
}

/** The tags of the HTML that have one of the names, in page order; at most `limit` of them. */
function tagsNamed(html: string, names: readonly string[], limit = Number.POSITIVE_INFINITY): string[] {
  const found: string[] = [];
  mapTags(html, (tag, name, closing) => {
    if (!closing && found.length < limit && names.includes(name)) found.push(tag);
    return '';
  });
  return found;
}

const BLOCK_TAGS = new Set(
  'p div h1 h2 h3 h4 h5 h6 li ul ol section article header footer nav main aside form label button option tr td th table blockquote figure figcaption address dd dt br hr'.split(' '),
);
/** Elements that show as a box between the words around them. */
const SPACE_TAGS = new Set('img input select textarea iframe video audio picture canvas object embed'.split(' '));

/**
 * The classes that a stylesheet shows as a block. Key: the first class of a selector. Value: each full class
 * list that must be on the element (`.tag.is-row` is `['tag', 'is-row']`).
 */
export type BlockDisplayClasses = ReadonlyMap<string, ReadonlyArray<readonly string[]>>;

const BLOCK_DISPLAY = /(?:^|[;{\s])display\s*:\s*(?:block|flex|grid|table|list-item|flow-root)\b/i;

/** Where `blockDisplayClasses` puts the classes, and the limits of the read. */
export interface BlockDisplayRead {
  /** Classes from an earlier read; the new classes go into the same map. */
  into?: Map<string, string[][]>;
  /** A time (`Date.now()`); the read stops at the next check after it. */
  stopAt?: number;
  /** Each limit that the read reached: `time`, `rules`, `names`. */
  reached?: Set<'time' | 'rules' | 'names'>;
}

/**
 * Read the classes that the CSS shows as a block (`display: block`, flex, grid, table, list-item, flow-root).
 * It is an estimate from the text of the CSS, not a cascade: a rule in a media query counts, a later rule that
 * sets the class back to inline is not seen, and a selector that ends with a state or an attribute (`:hover`,
 * `[data-x]`) is left out. The cost of a wrong class is a space or a line break, not joined words.
 *
 * The time is in proportion to the size of the CSS: one pass over the text, at most MAX_BLOCK_CLASS_COMPOUND
 * classes for one selector, and at most MAX_BLOCK_CLASS_VARIANTS selectors for one first class.
 */
export function blockDisplayClasses(css: string, read: BlockDisplayRead = {}): Map<string, string[][]> {
  const into = read.into ?? new Map<string, string[][]>();
  // One pass from start to end. A pattern such as `[^{}]+\{[^{}]*\}` starts again at each character of a long
  // part that has no brace (a comment at the end of the file), and a timeout cannot stop a pattern that runs.
  const brace = /[{}]/g;
  const nextBrace = (from: number): number => {
    brace.lastIndex = from;
    return brace.exec(css)?.index ?? -1;
  };
  const className = /\.(-?[_a-zA-Z][\w-]*)/g;
  let rules = 0;
  let selectorStart = 0;
  let at = nextBrace(0);
  while (at !== -1) {
    const next = nextBrace(at + 1);
    // A rule with declarations is `{` and then `}` with no brace between them. The `{` of `@media` is not.
    if (css[at] !== '{' || next === -1 || css[next] !== '}') {
      selectorStart = at + 1;
      at = next;
      continue;
    }
    if (read.stopAt !== undefined && rules % 512 === 0 && Date.now() > read.stopAt) {
      read.reached?.add('time');
      return into;
    }
    rules += 1;
    if (rules > MAX_BLOCK_CLASS_RULES) {
      read.reached?.add('rules');
      return into;
    }
    const selectors = css.slice(selectorStart, at);
    const declarations = css.slice(at + 1, next);
    selectorStart = next + 1;
    at = nextBrace(next + 1);
    if (!BLOCK_DISPLAY.test(declarations)) continue;
    for (const selector of selectors.split(',')) {
      const last = selector.trim().split(/[\s>+~]+/).pop() ?? '';
      if (/[:[@]/.test(last)) continue;
      // Read one class more than the limit, and no more: a selector can have very many classes.
      const classes: string[] = [];
      className.lastIndex = 0;
      for (let match = className.exec(last); match && classes.length <= MAX_BLOCK_CLASS_COMPOUND; match = className.exec(last)) {
        if (!classes.includes(match[1]!)) classes.push(match[1]!);
      }
      if (classes.length === 0 || classes.length > MAX_BLOCK_CLASS_COMPOUND) continue;
      const first = classes[0]!;
      const lists = into.get(first);
      if (!lists) {
        if (into.size >= MAX_BLOCK_CLASS_NAMES) read.reached?.add('names');
        else into.set(first, [classes]);
        continue;
      }
      // The class by itself is a block: no selector with more classes can add to that.
      if (lists[0]!.length === 1) continue;
      if (classes.length === 1) {
        into.set(first, [classes]);
        continue;
      }
      // At most MAX_BLOCK_CLASS_VARIANTS lists of at most MAX_BLOCK_CLASS_COMPOUND classes: a small, fixed check.
      if (lists.length >= MAX_BLOCK_CLASS_VARIANTS) continue;
      if (!lists.some((list) => list.length === classes.length && list.every((name) => classes.includes(name)))) lists.push(classes);
    }
  }
  return into;
}

/** True when the class or style attribute of the tag shows the element as a block. */
function showsAsBlock(tag: string, blockClasses: BlockDisplayClasses | undefined): boolean {
  if (!/\b(?:class|style)\b/i.test(tag)) return false;
  const attributes = parseAttributes(tag);
  if (BLOCK_DISPLAY.test(attributes.get('style') ?? '')) return true;
  if (!blockClasses || blockClasses.size === 0) return false;
  // A set, so the check of one class of a list is one step also for an element with very many classes.
  const classes = new Set((attributes.get('class') ?? '').split(/\s+/));
  for (const name of classes) {
    if (blockClasses.get(name)?.some((list) => list.every((needed) => classes.has(needed)))) return true;
  }
  return false;
}

/**
 * The text that goes in place of each tag of a fragment. The text on each side of an inline tag stays together
 * (`Lo<span>rem</span>` is `Lorem`), and `separator` goes in at each block tag: a block element, a `<br>`, and
 * the start and the end of an inline element that the CSS shows as a block.
 */
function tagTextReader(separator: string, blockClasses: BlockDisplayClasses | undefined): (tag: string, name: string, closing: boolean) => string {
  // For each inline element that is open: is it shown as a block? The end tag has no class, so the start tag says.
  const open = new Map<string, boolean[]>();
  return (tag, name, closing) => {
    if (BLOCK_TAGS.has(name)) return separator;
    if (SPACE_TAGS.has(name)) return ' ';
    if (name === '!') return '';
    const stack = open.get(name) ?? [];
    if (closing) return stack.pop() ? separator : '';
    const block = showsAsBlock(tag, blockClasses);
    if (!tag.endsWith('/>')) {
      stack.push(block);
      open.set(name, stack);
    }
    return block ? separator : '';
  };
}

function plainText(fragment: string, blockClasses?: BlockDisplayClasses): string {
  return collapse(decodeHtmlEntities(mapTags(fragment, tagTextReader(' ', blockClasses))));
}

export function extractPageTitle(html: string): string | null {
  const title = firstElement(html, 'title');
  return title ? plainText(title.inner) || null : null;
}

export function extractMetaTags(html: string): { meta: PageMetaTag[]; total: number } {
  const head = firstElement(html, 'head')?.inner ?? html;
  const meta: PageMetaTag[] = [];
  for (const tag of tagsNamed(head, ['meta'])) {
    const key = readAttribute(tag, 'name') ?? readAttribute(tag, 'property') ?? readAttribute(tag, 'http-equiv');
    const content = readAttribute(tag, 'content');
    if (!key || content === null) continue;
    meta.push({ key: key.trim(), content: collapse(content) });
  }
  for (const tag of tagsNamed(head, ['link'])) {
    const rel = readAttribute(tag, 'rel');
    const href = readAttribute(tag, 'href');
    if (rel && /\bcanonical\b/i.test(rel) && href) meta.push({ key: 'canonical', content: href.trim() });
  }
  return { meta: meta.slice(0, MAX_META_TAGS), total: meta.length };
}

export function extractHeadings(html: string, blockClasses?: BlockDisplayClasses): PageHeading[] {
  const headings: PageHeading[] = [];
  const body = bodyOf(stripNonVisible(html));
  const opener = /<h([1-6])(?=[\s/>])/gi;
  // A level whose end tag was not found one time is not searched again: the search would read the rest once more.
  const noEndTag = new Set<string>();
  for (;;) {
    const match = opener.exec(body);
    if (!match) return headings;
    const level = match[1]!;
    if (noEndTag.has(level)) continue;
    // A `>` inside a quoted attribute value does not end the start tag (`<h2 data-label="a > b">`).
    const open = tagEndIndex(body, opener.lastIndex);
    if (open === -1) return headings;
    const end = findEndTag(body, `h${level}`, open + 1);
    if (!end) {
      noEndTag.add(level);
      continue;
    }
    headings.push({ level: Number(level), text: plainText(body.slice(open + 1, end.start), blockClasses) });
    opener.lastIndex = end.after;
  }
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
  for (const tag of tagsNamed(bodyOf(stripNonVisible(html)), ['img'])) {
    const source = readAttribute(tag, 'src') ?? readAttribute(tag, 'data-src') ?? '';
    images.push({ file: source ? fileNameOf(source) : '(no src)', alt: hasAttribute(tag, 'alt') ? (readAttribute(tag, 'alt') ?? '') : null });
  }
  return images;
}

/**
 * The visible text of the page body, one line for each block, with `[A:<href>]` before the text of each link.
 * The text on each side of an inline tag stays together, so a word that is split across spans reads as one word.
 * An inline element that `blockClasses` or its style attribute shows as a block is a line of its own.
 */
export function extractVisibleText(html: string, blockClasses?: BlockDisplayClasses): { text: string; linkCount: number } {
  let linkCount = 0;
  const tagText = tagTextReader('\n', blockClasses);
  const body = mapTags(bodyOf(stripNonVisible(html)), (tag, name, closing) => {
    if (name !== 'a') return tagText(tag, name, closing);
    if (closing) return '\n';
    const href = readAttribute(tag, 'href');
    if (href === null) return ' ';
    linkCount += 1;
    return ` [A:${href.trim()}] `;
  });
  const text = decodeHtmlEntities(body);
  const lines = text
    .split('\n')
    .map((line) => line.replace(/[ \t\r\f\v]+/g, ' ').trim())
    .filter((line) => line.length > 0);
  return { text: lines.join('\n'), linkCount };
}

/**
 * Read the search pattern and refuse the syntax that can make the regular expression engine try a very large
 * number of paths. A check of elapsed time cannot stop a regular expression that already runs, so the limit is
 * on the syntax: with these rules the work for each start position is at most (line length x pattern length).
 * Returns the number of quantifiers, or the reason for the refusal.
 */
function scanSearchPattern(pattern: string): { quantifiers: number } | { refused: string } {
  let depth = 0;
  let total = 0;
  let inBranch = 0;
  const quantifier = (): string | null => {
    total += 1;
    inBranch += 1;
    if (inBranch > MAX_SEARCH_QUANTIFIERS_PER_BRANCH) return 'search can have one quantifier (?, *, +, {n}) in each alternative.';
    if (total > MAX_SEARCH_QUANTIFIERS) return `search can have at most ${MAX_SEARCH_QUANTIFIERS} quantifiers.`;
    return null;
  };
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i]!;
    if (char === '\\') {
      const next = pattern[i + 1] ?? '';
      if (/[1-9k]/.test(next)) return { refused: 'search cannot use a backreference.' };
      i += 1;
    } else if (char === '[') {
      // In JavaScript the first `]` that is not escaped ends the class, also for the empty classes `[]` and `[^]`.
      i += 1;
      while (i < pattern.length && pattern[i] !== ']') i += pattern[i] === '\\' ? 2 : 1;
    } else if (char === '(') {
      if (pattern[i + 1] === '?' && pattern[i + 2] !== ':') return { refused: 'search cannot use a lookahead, a lookbehind or a named group.' };
      depth += 1;
    } else if (char === ')') {
      depth -= 1;
      if (/[?*+{]/.test(pattern[i + 1] ?? '')) return { refused: 'search cannot have a quantifier on a group. Write the group out, or use a simpler pattern.' };
    } else if (char === '|') {
      if (depth > 0) return { refused: 'search can use | only outside a group.' };
      inBranch = 0;
    } else if (char === '?' || char === '*' || char === '+' || char === '{') {
      if (char === '{') {
        const counted = /^\{(\d+)(?:,(\d*))?\}/.exec(pattern.slice(i));
        if (!counted) continue; // a literal brace
        if (Number(counted[1]) > MAX_SEARCH_REPEAT || Number(counted[2] ?? 0) > MAX_SEARCH_REPEAT) return { refused: `search cannot repeat more than ${MAX_SEARCH_REPEAT} times in {n,m}.` };
        i += counted[0].length - 1;
      }
      const reason = quantifier();
      if (reason) return { refused: reason };
      if (pattern[i + 1] === '?') i += 1; // the lazy mark of this quantifier
    }
  }
  return { quantifiers: total };
}

/**
 * Compile the search pattern. See `scanSearchPattern` for the syntax that is refused before the pattern runs.
 */
export function compileSearchPattern(pattern: string, caseSensitive: boolean): RegExp {
  const invalid = (message: string) => new PublishedSiteStylesheetError('INVALID_SEARCH_PATTERN', message, 400, { search: pattern });
  if (pattern.length === 0 || pattern.length > MAX_SEARCH_PATTERN_CHARS) {
    throw invalid(`search must be 1 to ${MAX_SEARCH_PATTERN_CHARS} characters.`);
  }
  const scan = scanSearchPattern(pattern);
  if ('refused' in scan) throw invalid(scan.refused);
  try {
    return new RegExp(pattern, caseSensitive ? 'g' : 'gi');
  } catch (error) {
    throw invalid(`search is not a valid regular expression: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Cut a text into pieces of at most `size` characters. */
function pieces(text: string, size: number): string[] {
  const out: string[] = [];
  for (let at = 0; at < text.length; at += size) out.push(text.slice(at, at + size));
  return out;
}

export function searchPage(regex: RegExp, text: string, images: readonly PageImage[], pattern: string, caseSensitive: boolean): PageSearchResult {
  const scan = scanSearchPattern(pattern);
  // A pattern with a quantifier runs on short pieces only, so the time for each piece has a known limit.
  const bounded = !('quantifiers' in scan) || scan.quantifiers > 0;
  const notes: string[] = [];
  const contexts = new Map<string, number>();
  let textHits = 0;
  let hitsLeftOut = 0;
  const collect = (source: string, piece: string, pieceStart: number) => {
    for (const match of piece.matchAll(regex)) {
      if (match[0].length === 0) continue;
      textHits += 1;
      const at = pieceStart + (match.index ?? 0);
      const context = source.slice(Math.max(0, at - SEARCH_CONTEXT_CHARS), at + match[0].length + SEARCH_CONTEXT_CHARS).trim();
      // Only the contexts that the answer can hold are kept, so a broad pattern cannot fill the memory.
      const seen = contexts.get(context);
      if (seen !== undefined) contexts.set(context, seen + 1);
      else if (contexts.size < MAX_SEARCH_CONTEXTS) contexts.set(context, 1);
      else hitsLeftOut += 1;
    }
  };
  if (bounded) {
    let searched = 0;
    let cut = false;
    for (const line of text.split('\n')) {
      if (searched >= MAX_BOUNDED_SEARCH_CHARS) {
        cut = true;
        break;
      }
      const fullLine = line.replace(/\s+/g, ' ');
      const flatLine = fullLine.slice(0, MAX_BOUNDED_SEARCH_CHARS - searched);
      if (flatLine.length < fullLine.length) cut = true;
      searched += flatLine.length;
      pieces(flatLine, BOUNDED_SEARCH_PIECE_CHARS).forEach((piece, index) => collect(flatLine, piece, index * BOUNDED_SEARCH_PIECE_CHARS));
    }
    notes.push(`The pattern has a quantifier, so it ran on each line of text and on each alt text in pieces of ${BOUNDED_SEARCH_PIECE_CHARS} characters: a hit that goes across a line end or a piece end is not found. A pattern with no quantifier runs on the full text.`);
    if (cut) notes.push(`Only the first ${MAX_BOUNDED_SEARCH_CHARS} characters of the text were searched.`);
  } else {
    const flat = text.replace(/\s+/g, ' ');
    collect(flat, flat, 0);
  }
  const altMatches: Array<{ file: string; alt: string }> = [];
  let altHits = 0;
  let altSearched = 0;
  let altCut = false;
  for (const image of images) {
    if (!image.alt) continue;
    // Counted one at a time: a list of all matches of a long alt text would use much memory.
    let hits = 0;
    let altPieces = [image.alt];
    if (bounded) {
      const alt = image.alt.slice(0, Math.max(0, MAX_BOUNDED_SEARCH_CHARS - altSearched));
      if (alt.length < image.alt.length) altCut = true;
      altSearched += alt.length;
      altPieces = pieces(alt, BOUNDED_SEARCH_PIECE_CHARS);
    }
    for (const piece of altPieces) for (const match of piece.matchAll(regex)) if (match[0].length > 0) hits += 1;
    if (hits === 0) continue;
    altHits += hits;
    if (altMatches.length < MAX_SEARCH_CONTEXTS) altMatches.push({ file: image.file, alt: image.alt.length > MAX_ALT_MATCH_CHARS ? `${image.alt.slice(0, MAX_ALT_MATCH_CHARS)}…` : image.alt });
  }
  if (altCut) notes.push(`Only the first ${MAX_BOUNDED_SEARCH_CHARS} characters of the alt texts were searched.`);
  if (hitsLeftOut > 0) notes.push(`Only the first ${MAX_SEARCH_CONTEXTS} distinct contexts are kept. ${hitsLeftOut} more hit(s) have a context that is not in the list: text_hits counts them, text_contexts does not.`);
  return {
    pattern,
    case_sensitive: caseSensitive,
    text_hits: textHits,
    text_contexts: [...contexts.entries()].map(([context, count]) => ({ context, count })),
    text_contexts_left_out: hitsLeftOut,
    alt_hits: altHits,
    alt_matches: altMatches,
    notes,
  };
}

/**
 * Read the body as text and stop at the limit. The body is read from the stream, so a very large or endless
 * response is not held in memory before the limit applies.
 */
async function readLimitedText(response: Response, maxChars: number): Promise<{ html: string; truncated: boolean }> {
  if (!response.body) {
    const all = await response.text();
    return { html: all.slice(0, maxChars), truncated: all.length > maxChars };
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let html = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      html += decoder.decode();
      break;
    }
    html += decoder.decode(value, { stream: true });
    if (html.length > maxChars) {
      await reader.cancel().catch(() => undefined);
      return { html: html.slice(0, maxChars), truncated: true };
    }
  }
  return { html: html.slice(0, maxChars), truncated: html.length > maxChars };
}

function boundedInt(value: number | undefined, fallback: number, min: number, max: number, field: string): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new PublishedSiteStylesheetError('INVALID_ARGUMENT', `${field} must be an integer from ${min} to ${max}.`, 400, { [field]: value });
  }
  return value;
}

const PAGE_TEXT_USER_AGENT = 'Mozilla/5.0 (compatible; WebflowTemplateReview/1.0; +https://createsomething.agency)';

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
          'User-Agent': PAGE_TEXT_USER_AGENT,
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
      const { html, truncated } = await readLimitedText(response, MAX_PAGE_HTML_CHARS);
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

/**
 * The text of each style element of the HTML, read in one pass; at most MAX_STYLE_ELEMENTS of them. A start tag
 * with no `>` or with no end tag ends the scan, as in `stripNonVisible`: a search for the end from each later
 * start tag would read the rest of the page again each time.
 */
function styleElementTexts(html: string): { texts: string[]; more: boolean } {
  const texts: string[] = [];
  const opener = /<style(?=[\s/>])/gi;
  for (;;) {
    if (!opener.exec(html)) return { texts, more: false };
    if (texts.length >= MAX_STYLE_ELEMENTS) return { texts, more: true };
    const open = tagEndIndex(html, opener.lastIndex);
    if (open === -1) return { texts, more: false };
    const end = findEndTag(html, 'style', open + 1);
    if (!end) return { texts, more: false };
    texts.push(html.slice(open + 1, end.start));
    opener.lastIndex = end.after;
  }
}

/**
 * The https stylesheet addresses of the page that are on a Webflow asset host, in page order. The link tags are
 * read with the one-pass tag scan of this file (a pattern such as `<link\b[^>]*>` starts again at each link
 * start tag that has no `>`), and at most MAX_STYLESHEET_LINK_TAGS link tags are checked.
 */
function webflowStylesheetHrefs(html: string, baseUrl: string): { hrefs: string[]; more: boolean } {
  const tags = tagsNamed(stripNonVisible(html), ['link'], MAX_STYLESHEET_LINK_TAGS + 1);
  const hrefs = new Set<string>();
  for (const tag of tags.slice(0, MAX_STYLESHEET_LINK_TAGS)) {
    const attributes = parseAttributes(tag);
    const href = attributes.get('href');
    if (!href || !/\bstylesheet\b/i.test(attributes.get('rel') ?? '')) continue;
    let resolved: URL;
    try {
      resolved = new URL(decodeHtmlEntities(href).trim(), baseUrl);
    } catch {
      continue;
    }
    resolved.hash = '';
    if (resolved.protocol === 'https:' && WEBFLOW_ASSET_HOSTS.has(resolved.hostname.toLowerCase())) hrefs.add(resolved.toString());
  }
  return { hrefs: [...hrefs], more: tags.length > MAX_STYLESHEET_LINK_TAGS };
}

/**
 * The block classes of the page: from its style elements and from its Webflow stylesheets. A stylesheet on
 * another host is not fetched, and a redirect is not followed.
 *
 * The read has hard limits: MAX_BLOCK_CLASS_STYLESHEETS stylesheets, MAX_BLOCK_CLASS_STYLESHEET_CHARS characters
 * of one stylesheet, MAX_BLOCK_CLASS_CSS_CHARS characters of CSS in total, and the time to `deadline`. A limit
 * or a stylesheet that cannot be read is not an error: `problems` says what was left out, and the text is read
 * with the classes that were found.
 */
async function readBlockDisplayClasses(
  html: string,
  baseUrl: string,
  timeoutMs: number,
  deadline: number,
  budgetMs: number,
  fetcher: typeof fetch,
): Promise<{ classes: BlockDisplayClasses; problems: string[] }> {
  const classes = new Map<string, string[][]>();
  const problems: string[] = [];
  const reached = new Set<'time' | 'rules' | 'names'>();
  const read: BlockDisplayRead = { into: classes, stopAt: deadline, reached };
  const overBudget = `the time budget of ${budgetMs}ms for the call was used`;
  const totalLimit = `the limit of ${MAX_BLOCK_CLASS_CSS_CHARS} characters of CSS for one page was reached`;
  let charsLeft = MAX_BLOCK_CLASS_CSS_CHARS;

  const styles = styleElementTexts(html);
  if (styles.more) problems.push(`only the first ${MAX_STYLE_ELEMENTS} style elements were read`);
  for (const css of styles.texts) {
    if (charsLeft <= 0) {
      problems.push(`${totalLimit} in the style elements`);
      break;
    }
    blockDisplayClasses(css.slice(0, charsLeft), read);
    charsLeft -= Math.min(css.length, charsLeft);
  }

  const links = webflowStylesheetHrefs(html, baseUrl);
  if (links.more) problems.push(`only the first ${MAX_STYLESHEET_LINK_TAGS} link tags were checked for a stylesheet`);
  if (links.hrefs.length > MAX_BLOCK_CLASS_STYLESHEETS) problems.push(`only the first ${MAX_BLOCK_CLASS_STYLESHEETS} of ${links.hrefs.length} Webflow stylesheets were read`);
  const controller = new AbortController();
  const timeLeft = Math.min(timeoutMs, deadline - Date.now());
  const timeout = setTimeout(() => controller.abort(), Math.max(0, timeLeft));
  try {
    for (const href of links.hrefs.slice(0, MAX_BLOCK_CLASS_STYLESHEETS)) {
      if (charsLeft <= 0) {
        problems.push(`${totalLimit} before ${href}`);
        break;
      }
      if (reached.has('time') || Date.now() > deadline) {
        problems.push(`${overBudget} before ${href}`);
        break;
      }
      try {
        const response = await fetcher(href, { method: 'GET', redirect: 'manual', headers: { Accept: 'text/css,*/*;q=0.1', 'User-Agent': PAGE_TEXT_USER_AGENT }, signal: controller.signal });
        if (response.status !== 200) {
          await response.body?.cancel().catch(() => undefined);
          problems.push(`HTTP ${response.status} for ${href}`);
          continue;
        }
        const limit = Math.min(MAX_BLOCK_CLASS_STYLESHEET_CHARS, charsLeft);
        const { html: css, truncated } = await readLimitedText(response, limit);
        if (truncated) problems.push(`only the first ${limit} characters of ${href} were read`);
        charsLeft -= css.length;
        blockDisplayClasses(css, read);
      } catch (error) {
        const timedOut = error instanceof Error && error.name === 'AbortError';
        if (!timedOut) {
          problems.push(`${error instanceof Error ? error.message : String(error)} for ${href}`);
          continue;
        }
        problems.push(timeLeft < timeoutMs ? `${overBudget} before ${href} gave an answer` : `no answer in ${timeoutMs}ms for ${href}`);
        break;
      }
    }
  } finally {
    clearTimeout(timeout);
  }
  if (reached.has('time') && !problems.some((problem) => problem.startsWith(overBudget))) problems.push(`${overBudget} before all the CSS was read`);
  if (reached.has('rules')) problems.push(`only the first ${MAX_BLOCK_CLASS_RULES} rules of a stylesheet were read`);
  if (reached.has('names')) problems.push(`only the first ${MAX_BLOCK_CLASS_NAMES} classes with a block display were kept`);
  return { classes, problems };
}

/** The first html start tag of the page. A `>` in a quoted attribute value does not end it; null when it has no end. */
function htmlStartTag(html: string): string | null {
  const start = html.search(/<html(?=[\s/>])/i);
  if (start === -1) return null;
  const end = tagEndIndex(html, start + 5);
  return end === -1 ? null : html.slice(start, end + 1);
}

export async function fetchPublishedPageText(input: PublishedPageTextInput, config: PublishedPageTextConfig = {}): Promise<PublishedPageTextResult> {
  const fetcher = config.fetcher ?? fetch;
  const timeoutMs = config.timeoutMs ?? DEFAULT_PAGE_TEXT_TIMEOUT_MS;
  const budgetMs = config.budgetMs ?? DEFAULT_PAGE_TEXT_BUDGET_MS;
  const deadline = Date.now() + budgetMs;
  const pageUrl = normalizePublishedWebflowUrl(input.published_url);
  const maxChars = boundedInt(input.max_chars, DEFAULT_PAGE_TEXT_MAX_CHARS, MIN_PAGE_TEXT_MAX_CHARS, MAX_PAGE_TEXT_MAX_CHARS, 'max_chars');
  const offset = boundedInt(input.offset, 0, 0, MAX_PAGE_HTML_CHARS, 'offset');
  const caseSensitive = input.case_sensitive === true;
  // Compiled before the fetch, so a bad pattern costs no network call.
  const regex = input.search !== undefined ? compileSearchPattern(input.search, caseSensitive) : null;
  const includeText = input.include_text ?? regex === null;

  const page = await fetchPublishedHtml(pageUrl, Math.min(timeoutMs, budgetMs), fetcher);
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
  const blocks = await readBlockDisplayClasses(page.html, page.finalUrl, timeoutMs, deadline, budgetMs, fetcher);
  if (blocks.problems.length > 0) {
    notes.push(`The stylesheets of the page were not read in full (${blocks.problems.join('; ')}). An inline element that the part not read shows as a block can read as joined to the word before it.`);
  }
  const headings = extractHeadings(page.html, blocks.classes);
  if (headings.length > MAX_HEADINGS) notes.push(`${headings.length - MAX_HEADINGS} heading(s) are left out (limit ${MAX_HEADINGS}).`);
  const images = extractImages(page.html);
  if (images.length > MAX_IMAGES) notes.push(`${images.length - MAX_IMAGES} image(s) are left out of the list (limit ${MAX_IMAGES}); the counts and the search cover all of them.`);
  const { text, linkCount } = extractVisibleText(page.html, blocks.classes);

  const slice = text.slice(offset, offset + maxChars);
  const truncated = offset + slice.length < text.length;
  const lang = htmlStartTag(page.html);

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
