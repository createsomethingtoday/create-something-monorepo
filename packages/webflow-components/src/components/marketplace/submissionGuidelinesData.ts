// Data helpers for the SubmissionGuidelines code component. The guidelines live
// in the Template Marketplace CMS and are served by the template-search Worker
// at /api/templates/guidelines (through the templates-api proxy on webflow.com).

export const DEFAULT_GUIDELINES_API_BASE = 'https://templates.webflow.com/templates-api';
const WORKER_ORIGIN = 'https://webflow-template-search.webflow-inc.workers.dev';

export type GuidelineKind = 'heading-2' | 'heading-3' | 'heading-4' | 'paragraph' | 'bullet' | 'numbered' | 'quote';

export interface GuidelineBlock {
  id: string;
  kind: GuidelineKind;
  html: string;
  text: string;
  requirementLevel: string | null;
  validatorChecks: string[];
}

export interface GuidelineSection {
  id: string;
  name: string;
  order: number;
  blocks: GuidelineBlock[];
}

export interface GuidelinesDocument {
  version: string;
  sections: GuidelineSection[];
}

export type GuidelineRenderGroup =
  | { type: 'heading'; level: 2 | 3 | 4; block: GuidelineBlock }
  | { type: 'html'; tag: 'p' | 'blockquote'; block: GuidelineBlock }
  | { type: 'list'; ordered: boolean; blocks: GuidelineBlock[] };

/** webflow.com's CSP only allows *.webflow.com, so a direct Worker base is rewritten to the proxy. */
export function resolveGuidelinesApiBase(apiBase?: string): string {
  const base = (apiBase || DEFAULT_GUIDELINES_API_BASE).trim().replace(/\/+$/, '');
  return base.startsWith(WORKER_ORIGIN) ? DEFAULT_GUIDELINES_API_BASE : base;
}

export async function fetchGuidelines(apiBase: string, fetchImpl: typeof fetch = fetch): Promise<GuidelinesDocument> {
  const response = await fetchImpl(`${resolveGuidelinesApiBase(apiBase)}/api/templates/guidelines`, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`Guidelines request failed (${response.status})`);
  const data = (await response.json()) as Partial<GuidelinesDocument>;
  if (!Array.isArray(data.sections)) throw new Error('Guidelines response has no sections');
  return { version: String(data.version ?? ''), sections: data.sections };
}

/** The guidelines as Markdown: the full document, or one section. */
export function guidelinesMarkdownUrl(apiBase?: string, section = ''): string {
  return `${resolveGuidelinesApiBase(apiBase)}/api/templates/guidelines?format=md${section ? `&section=${encodeURIComponent(section)}` : ''}`;
}

export async function fetchGuidelinesMarkdown(apiBase: string, section = '', fetchImpl: typeof fetch = fetch): Promise<string> {
  const response = await fetchImpl(guidelinesMarkdownUrl(apiBase, section), { headers: { Accept: 'text/markdown' } });
  if (!response.ok) throw new Error(`Guidelines request failed (${response.status})`);
  const text = await response.text();
  // An API that does not know format=md answers with JSON.
  if (!text.startsWith('# ')) throw new Error('Guidelines response is not Markdown');
  return text;
}

const ALLOWED_TAGS = new Set(['p', 'br', 'strong', 'b', 'em', 'i', 'a', 'ul', 'ol', 'li', 'blockquote', 'code', 'span']);

/**
 * Keeps the rich-text subset the guidelines use and drops every attribute
 * except safe link targets. CMS content is internal, but the page renders it
 * as HTML, so nothing executable passes through.
 */
export function sanitizeGuidelineHtml(html: string): string {
  return html
    .replace(/<(script|style|iframe|object|embed|template)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?([a-z][a-z0-9]*)\b([^>]*)>/gi, (tag, rawName: string, attrs: string) => {
      const name = rawName.toLowerCase();
      if (!ALLOWED_TAGS.has(name)) return '';
      if (tag.startsWith('</')) return `</${name}>`;
      if (name !== 'a') return `<${name}>`;
      const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
      const href = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? '').trim();
      if (!/^(https?:|mailto:|#|\/)/i.test(href)) return '<a>';
      const newTab = /\btarget\s*=\s*["']?_blank/i.test(attrs);
      return `<a href="${href.replace(/"/g, '&quot;')}"${newTab ? ' target="_blank" rel="noopener noreferrer"' : ''}>`;
    });
}

/** Content of the single <li> in a Bullet or Numbered block's one-item list. */
export function listItemInnerHtml(block: GuidelineBlock): string {
  return block.html
    .trim()
    .replace(/^<(ul|ol)\b[^>]*>\s*<li\b[^>]*>/i, '')
    .replace(/<\/li>\s*<\/(ul|ol)>$/i, '');
}

/** Adjacent Bullet (or Numbered) blocks render as one list. */
export function groupGuidelineBlocks(blocks: GuidelineBlock[]): GuidelineRenderGroup[] {
  const groups: GuidelineRenderGroup[] = [];
  for (const block of blocks) {
    if (block.kind === 'bullet' || block.kind === 'numbered') {
      const ordered = block.kind === 'numbered';
      const last = groups[groups.length - 1];
      if (last?.type === 'list' && last.ordered === ordered) last.blocks.push(block);
      else groups.push({ type: 'list', ordered, blocks: [block] });
    } else if (block.kind === 'paragraph' || block.kind === 'quote') {
      groups.push({ type: 'html', tag: block.kind === 'quote' ? 'blockquote' : 'p', block });
    } else {
      groups.push({ type: 'heading', level: Number(block.kind.slice(-1)) as 2 | 3 | 4, block });
    }
  }
  return groups;
}

/** Inner HTML of a paragraph or quote block, without its outer wrapper. */
export function blockInnerHtml(block: GuidelineBlock): string {
  return block.html
    .trim()
    .replace(/^<(p|blockquote)\b[^>]*>/i, '')
    .replace(/<\/(p|blockquote)>$/i, '');
}

/** The URL fragment as an id; a malformed escape (e.g. "#100%") reads as no id. */
export function hashId(hash: string): string {
  try {
    return decodeURIComponent(hash.replace(/^#/, ''));
  } catch {
    return '';
  }
}

/** Room left for webflow.com's sticky nav when returning to the top of the guidelines. */
export const SECTION_SCROLL_OFFSET = 96;

/**
 * Where to scroll when a search or a filter gives new results: back to the top
 * of the guidelines when that top has scrolled above the nav, so the results
 * start at their beginning. Null when the top is already in view.
 */
export function sectionScrollTarget(guidelinesTop: number, scrollY: number, offset = SECTION_SCROLL_OFFSET): number | null {
  if (guidelinesTop >= offset) return null;
  return Math.max(0, Math.round(scrollY + guidelinesTop - offset));
}

// ---------------------------------------------------------------------------
// One document: the guidelines prepared one time for rendering, search and
// filters. Sanitizing and grouping happen here, not per keystroke.
// ---------------------------------------------------------------------------

export type RequirementTag = 'Required' | 'Conditional';

/** The tag for a CMS requirement level. Only the two known levels get a tag. */
export function requirementTag(level: string | null | undefined): RequirementTag | null {
  const value = (level ?? '').trim().toLowerCase();
  if (value === 'required') return 'Required';
  if (value === 'conditional') return 'Conditional';
  return null;
}

export interface PreparedBlock {
  id: string;
  kind: GuidelineKind;
  /** Sanitized inner HTML. A heading holds its text, escaped. */
  html: string;
  text: string;
  /** Lower-case text with single spaces, for matching. */
  search: string;
  level: RequirementTag | null;
  validator: boolean;
  /** Position in a numbered list (1-based), so a filtered list keeps its numbers. */
  number?: number;
}

/** A dated note ("Updated December 20, 2026. ..."): its first sentence is the headline. */
export interface PreparedUpdate extends PreparedBlock {
  /** For the time element, for example "2026-12-20". */
  isoDate: string;
  /** For the reader, for example "Dec 20, 2026". */
  date: string;
  titleHtml: string;
  /** The text after the headline. Empty when the note is one sentence. */
  restHtml: string;
  /** The headline opens a list: its colon shows when the text below it shows. */
  colon: boolean;
}

export type PreparedNode =
  | { type: 'heading'; level: 2 | 3 | 4; block: PreparedBlock }
  | { type: 'paragraph'; block: PreparedBlock }
  | { type: 'note'; block: PreparedBlock; collapsible: boolean }
  | { type: 'updates'; items: PreparedUpdate[] }
  | { type: 'list'; ordered: boolean; items: PreparedBlock[] };

export interface PreparedSection {
  id: string;
  name: string;
  search: string;
  /** Block id of the heading that opens the section, when the CMS has one. */
  titleId: string | null;
  nodes: PreparedNode[];
  /** Level 3 headings, for the index. */
  subheadings: Array<{ id: string; text: string }>;
}

export interface PreparedGuidelines {
  version: string;
  sections: PreparedSection[];
  sectionIds: Set<string>;
  sectionOfBlock: Map<string, string>;
  /** Blocks marked Required, and blocks the Validator checks: the counts on the filters. */
  counts: { required: number; validator: number };
}

/** A quote block longer than this shows its first lines with a control that opens the rest. */
export const NOTE_COLLAPSE_LENGTH = 260;

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const searchText = (text: string) => text.replace(/[\s\u00a0]+/g, ' ').trim().toLowerCase();

function prepareBlock(block: GuidelineBlock, html: string, number?: number): PreparedBlock {
  const text = block.text.replace(/\u00a0/g, ' ').trim();
  return {
    id: block.id,
    kind: block.kind,
    html,
    text,
    search: searchText(text),
    level: requirementTag(block.requirementLevel),
    validator: Array.isArray(block.validatorChecks) && block.validatorChecks.length > 0,
    ...(number === undefined ? {} : { number }),
  };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const UPDATE_LEAD = /^(?:<(?:strong|b)>)?\s*Updated\s+([A-Z][a-z]+)\s+(\d{1,2}),\s+(\d{4})\s*[.:]?\s*(?:<\/(?:strong|b)>)?\s*[.:]?\s*/;

/** Splits a note after its first sentence, or after a colon that opens a list. Marks inside a tag or a link do not count. */
function splitHeadline(html: string): Pick<PreparedUpdate, 'titleHtml' | 'restHtml' | 'colon'> {
  let depth = 0;
  for (let i = 0; i < html.length; i += 1) {
    if (html[i] === '<') {
      const end = html.indexOf('>', i);
      if (end < 0) break;
      if (html[i + 1] === '/') depth -= 1;
      else if (!/^<br\b/i.test(html.slice(i, end))) depth += 1;
      i = end;
    } else if (depth === 0 && (/^[.!?]\s+[A-Z<“"]/.test(html.slice(i, i + 12)) || /^:\s/.test(html.slice(i, i + 2)))) {
      const keep = html[i] === '!' || html[i] === '?' ? i + 1 : i;
      return { titleHtml: html.slice(0, keep), restHtml: html.slice(i + 1).trim(), colon: html[i] === ':' };
    }
  }
  return { titleHtml: html.replace(/\.\s*$/, ''), restHtml: '', colon: false };
}

/** Null when the note does not start with "Updated <month> <day>, <year>": it stays a plain note. */
export function prepareUpdate(block: PreparedBlock): PreparedUpdate | null {
  const html = block.html.replace(/&nbsp;|\u00a0/g, ' ').trim();
  const lead = UPDATE_LEAD.exec(html);
  const month = lead ? MONTHS.indexOf(lead[1]) : -1;
  if (!lead || month < 0 || lead[0].length === html.length) return null;
  const [, name, day, year] = lead;
  return {
    ...block,
    isoDate: `${year}-${String(month + 1).padStart(2, '0')}-${day.padStart(2, '0')}`,
    date: `${name.slice(0, 3)} ${Number(day)}, ${year}`,
    ...splitHeadline(html.slice(lead[0].length)),
  };
}

export function prepareGuidelines(doc: GuidelinesDocument): PreparedGuidelines {
  const sectionOfBlock = new Map<string, string>();
  const counts = { required: 0, validator: 0 };
  const count = (block: PreparedBlock) => {
    if (block.level === 'Required') counts.required += 1;
    if (block.validator) counts.validator += 1;
    return block;
  };
  const sections = doc.sections.map((section): PreparedSection => {
    const nodes: PreparedNode[] = [];
    const subheadings: PreparedSection['subheadings'] = [];
    let titleId: string | null = null;
    for (const group of groupGuidelineBlocks(section.blocks)) {
      if (group.type === 'heading') {
        const block = prepareBlock(group.block, escapeHtml(group.block.text.trim()));
        if (group.level === 2 && nodes.length === 0) titleId = block.id;
        if (group.level === 3) subheadings.push({ id: block.id, text: block.text });
        nodes.push({ type: 'heading', level: group.level, block });
      } else if (group.type === 'html') {
        const block = count(prepareBlock(group.block, sanitizeGuidelineHtml(blockInnerHtml(group.block))));
        const update = group.tag === 'blockquote' ? prepareUpdate(block) : null;
        const last = nodes[nodes.length - 1];
        if (update && last?.type === 'updates') last.items.push(update);
        else if (update) nodes.push({ type: 'updates', items: [update] });
        else if (group.tag === 'blockquote') nodes.push({ type: 'note', block, collapsible: block.text.length > NOTE_COLLAPSE_LENGTH });
        else nodes.push({ type: 'paragraph', block });
      } else {
        nodes.push({
          type: 'list',
          ordered: group.ordered,
          items: group.blocks.map((item, index) =>
            count(prepareBlock(item, sanitizeGuidelineHtml(listItemInnerHtml(item)), group.ordered ? index + 1 : undefined)),
          ),
        });
      }
    }
    for (const block of section.blocks) sectionOfBlock.set(block.id, section.id);
    return { id: section.id, name: section.name, search: searchText(section.name), titleId, nodes, subheadings };
  });
  return { version: doc.version, sections, sectionIds: new Set(sections.map((s) => s.id)), sectionOfBlock, counts };
}

export interface GuidelineFilter {
  /** Lower-case words; a block must hold all of them. */
  terms: string[];
  /** Only blocks marked Required. A Conditional rule is not in this set. */
  required: boolean;
  /** Only blocks the Validator checks. */
  validator: boolean;
}

export interface GuidelineFilterResult {
  /** Ids of the blocks that stay in view, with the headings above them. */
  visible: Set<string>;
  /** Result count for each section that has one. Headings are not counted. */
  perSection: Map<string, number>;
  total: number;
}

/** Words of a search query. A query shorter than 2 characters does not filter. */
export function searchTerms(query: string): string[] {
  const clean = searchText(query);
  if (clean.length < 2) return [];
  return Array.from(new Set(clean.split(' '))).slice(0, 8);
}

const holdsAll = (text: string, terms: string[]) => terms.every((term) => text.includes(term));

/**
 * Blocks that pass the filter. A heading that matches the words keeps all the
 * blocks below it; a block that matches keeps the headings above it.
 */
export function filterGuidelines(prepared: PreparedGuidelines, filter: GuidelineFilter): GuidelineFilterResult {
  const visible = new Set<string>();
  const perSection = new Map<string, number>();
  const hasTerms = filter.terms.length > 0;
  let total = 0;
  for (const section of prepared.sections) {
    const sectionMatch = hasTerms && holdsAll(section.search, filter.terms);
    const trail: Array<{ id: string; match: boolean } | null> = [null, null, null];
    let count = 0;
    for (const node of section.nodes) {
      if (node.type === 'heading') {
        const slot = node.level - 2;
        trail[slot] = { id: node.block.id, match: hasTerms && holdsAll(node.block.search, filter.terms) };
        for (let deeper = slot + 1; deeper < trail.length; deeper += 1) trail[deeper] = null;
        continue;
      }
      const headingMatch = sectionMatch || trail.some((entry) => entry?.match);
      for (const block of node.type === 'list' || node.type === 'updates' ? node.items : [node.block]) {
        if (filter.required && block.level !== 'Required') continue;
        if (filter.validator && !block.validator) continue;
        if (hasTerms && !headingMatch && !holdsAll(block.search, filter.terms)) continue;
        visible.add(block.id);
        for (const entry of trail) if (entry) visible.add(entry.id);
        count += 1;
      }
    }
    if (count > 0) {
      perSection.set(section.id, count);
      total += count;
    }
  }
  return { visible, perSection, total };
}

/** Wraps the search words in <mark>, in the text of sanitized HTML only (not in tags or entities). */
export function highlightHtml(html: string, terms: string[]): string {
  if (terms.length === 0) return html;
  const words = [...terms].sort((a, b) => b.length - a.length).map((term) => escapeHtml(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = new RegExp(`(${words.join('|')})`, 'gi');
  return html.replace(/<[^>]*>|&[a-z0-9#]+;|[^<&]+/gi, (part) =>
    part.startsWith('<') || part.startsWith('&') ? part : part.replace(pattern, '<mark>$1</mark>'),
  );
}
