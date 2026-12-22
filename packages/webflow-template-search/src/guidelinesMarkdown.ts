import type { GuidelineBlock, GuidelinesDocument, GuidelineSection } from './guidelines.js';

// Markdown form of the submission guidelines, for agents and other text readers
// (/api/templates/guidelines?format=md). The page itself loads the rules with a
// script, so a reader that runs no scripts gets them here.

export const GUIDELINES_PAGE_URL = 'https://webflow.com/templates/submission-guidelines';
/** The public address of this endpoint (the templates-api proxy). */
export const GUIDELINES_MARKDOWN_URL = 'https://templates.webflow.com/templates-api/api/templates/guidelines?format=md';

export function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Wraps each line of an inline run. Spaces at the edges move outside: "**Title: **x" is not bold in Markdown. */
function wrap(content: string, open: string, close: string): string {
  return content
    .split('\n')
    .map((line) => {
      const inner = line.trim();
      if (!inner) return line;
      const start = line.indexOf(inner);
      return `${line.slice(0, start)}${open}${inner}${close}${line.slice(start + inner.length)}`;
    })
    .join('\n');
}

function absoluteUrl(href: string): string | null {
  try {
    const url = new URL(decodeEntities(href), GUIDELINES_PAGE_URL);
    return ['https:', 'http:', 'mailto:'].includes(url.protocol) ? url.href.replace(/\(/g, '%28').replace(/\)/g, '%29') : null;
  } catch {
    return null;
  }
}

/**
 * Markdown for the rich-text subset the guidelines use. A bullet or numbered
 * block is a one-item list: its own item gets no marker, nested items do.
 */
export function htmlToMarkdown(html: string): string {
  const frames: Array<{ name: string; href?: string | null; text: string }> = [{ name: '', text: '' }];
  const lists: Array<{ ordered: boolean; count: number }> = [];
  const top = () => frames[frames.length - 1];
  const indent = () => '  '.repeat(Math.max(0, lists.length - 1));

  for (const [token, tagName, attrs = ''] of html.matchAll(/<\/?([a-z][a-z0-9]*)\b([^>]*)>|[^<]+|</gi)) {
    if (!tagName) {
      top().text += decodeEntities(token).replace(/\s+/g, ' ').replace(/[\\*<]/g, '\\$&');
      continue;
    }
    const name = tagName.toLowerCase();
    const closing = token.startsWith('</');
    if (name === 'strong' || name === 'b' || name === 'em' || name === 'i' || name === 'a') {
      if (!closing) {
        const href = name === 'a' ? /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs) : null;
        frames.push({ name, href: href ? absoluteUrl(href[1] ?? href[2] ?? '') : null, text: '' });
      } else if (frames.length > 1 && top().name === name) {
        const { href, text } = frames.pop() as (typeof frames)[number];
        if (name === 'a') top().text += href ? wrap(text, '[', `](${href})`) : text;
        else top().text += name === 'strong' || name === 'b' ? wrap(text, '**', '**') : wrap(text, '*', '*');
      }
    } else if (name === 'ul' || name === 'ol') {
      if (closing) lists.pop();
      else lists.push({ ordered: name === 'ol', count: 0 });
      top().text += '\n';
    } else if (name === 'li' && !closing) {
      const list = lists[lists.length - 1];
      if (!list) continue;
      list.count += 1;
      if (lists.length > 1) top().text += `\n${'  '.repeat(lists.length - 2)}${list.ordered ? `${list.count}.` : '-'} `;
    } else if (name === 'br' || (name === 'p' && closing)) {
      top().text += `\n${indent()}`;
    }
  }
  // An inline tag that never closes keeps its text.
  while (frames.length > 1) {
    const { text } = frames.pop() as (typeof frames)[number];
    top().text += text;
  }
  return frames[0].text
    .split('\n')
    .map((line) => (/^ */.exec(line)?.[0] ?? '') + line.trim().replace(/ {2,}/g, ' '))
    .filter((line) => line.trim() !== '')
    .join('\n')
    .trim();
}

/** "[required-pages-02; Required; Validator: licenses-noindex]" */
function blockTag(block: GuidelineBlock): string {
  const parts = [block.id];
  if (block.requirementLevel) parts.push(block.requirementLevel);
  if (block.validatorChecks.length > 0) parts.push(`Validator: ${block.validatorChecks.join(', ')}`);
  if (block.draft) parts.push('Draft');
  return `[${parts.join('; ')}]`;
}

/** The tag goes on the first line, so it stays with the rule and not with its last nested item. */
function taggedLines(block: GuidelineBlock): string[] {
  const [first = '', ...rest] = htmlToMarkdown(block.html).split('\n');
  return [`${first} ${blockTag(block)}`.trim(), ...rest];
}

function sectionMarkdown(section: GuidelineSection): string {
  const out: string[] = [];
  if (section.blocks[0]?.kind !== 'heading-2') out.push(`## ${section.name}`);
  let number = 0;
  let previous = '';
  for (const block of section.blocks) {
    const lines = taggedLines(block);
    number = block.kind === 'numbered' ? number + 1 : 0;
    const isList = block.kind === 'bullet' || block.kind === 'numbered';
    if (out.length > 0 && !(isList && previous === block.kind)) out.push('');
    if (block.kind.startsWith('heading-')) {
      out.push(`${'#'.repeat(Number(block.kind.slice(-1)))} ${lines.join(' ')}`);
    } else if (isList) {
      const marker = block.kind === 'numbered' ? `${number}. ` : '- ';
      const pad = ' '.repeat(marker.length);
      out.push(`${marker}${lines[0]}`, ...lines.slice(1).map((line) => pad + line));
    } else {
      out.push(...lines.map((line) => (block.kind === 'quote' ? `> ${line}` : line)));
    }
    previous = block.kind;
  }
  return out.join('\n');
}

export function sectionMarkdownUrl(sectionId: string): string {
  return `${GUIDELINES_MARKDOWN_URL}&section=${encodeURIComponent(sectionId)}`;
}

/** `sections` is every section of the guidelines; `doc` can hold only the one that was asked for. */
export function formatGuidelinesMarkdown(doc: GuidelinesDocument, sections: GuidelineSection[] = doc.sections): string {
  const partial = doc.sections.length < sections.length;
  const intro = [
    '# Webflow template submission guidelines',
    '',
    `Rules for templates submitted to the Webflow Template Marketplace. Page: ${GUIDELINES_PAGE_URL}`,
    '',
    'Each entry ends its first line with a tag in brackets:',
    '',
    `- The entry id. Link to an entry with \`${GUIDELINES_PAGE_URL}#<entry-id>\`.`,
    '- "Required" or "Conditional" when the guidelines give the rule a level. An entry with no level can still be a rule: read its text.',
    '- "Validator" and the check names when the Webflow Way Validator checks the rule.',
    '',
    `Version: ${doc.version}`,
  ];
  const index = partial
    ? [`This is one section. All sections: ${GUIDELINES_MARKDOWN_URL}`]
    : ['Sections, each also on its own:', '', ...sections.map((s) => `- [${s.name}](${sectionMarkdownUrl(s.id)})`)];
  return `${[intro.join('\n'), index.join('\n'), ...doc.sections.map(sectionMarkdown)].join('\n\n')}\n`;
}

export function unknownSectionMarkdown(sectionId: string, sections: GuidelineSection[]): string {
  const id = sectionId.replace(/[^\w-]/g, '').slice(0, 80);
  return `# Section not found\n\nThe submission guidelines have no section "${id}". Sections:\n\n${sections
    .map((s) => `- [${s.name}](${sectionMarkdownUrl(s.id)})`)
    .join('\n')}\n`;
}
