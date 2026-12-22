import type { MarketplaceAgentTool } from './webMcp';
import {
  fetchGuidelinesMarkdown,
  filterGuidelines,
  prepareGuidelines,
  searchTerms,
  type GuidelinesDocument,
} from './submissionGuidelinesData';

export interface GuidelinesAgentToolsOptions {
  apiBase: string;
  /** Page address without a hash: each result links to its rule on this page. */
  pageUrl: string;
  /** The document that the page shows, or a fetch of it when the page has none yet. */
  loadDocument: () => Promise<GuidelinesDocument>;
  fetchImpl?: typeof fetch;
  onToolCall?: (info: { tool: string; ok: boolean; durationMs: number }) => void;
}

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

/** Read-only WebMCP tools for the submission guidelines page. */
export function createGuidelinesAgentTools(options: GuidelinesAgentToolsOptions): MarketplaceAgentTool[] {
  const measured = (tool: MarketplaceAgentTool): MarketplaceAgentTool => ({
    ...tool,
    execute: async (input) => {
      const start = Date.now();
      let ok = false;
      try {
        const result = await tool.execute(input ?? {});
        ok = true;
        return result;
      } finally {
        try {
          options.onToolCall?.({ tool: tool.name, ok, durationMs: Date.now() - start });
        } catch {
          // Analytics must not change the result of a tool.
        }
      }
    },
  });

  const requireSection = (doc: GuidelinesDocument, value: unknown): string => {
    const id = typeof value === 'string' ? value.trim() : '';
    if (id && !doc.sections.some((section) => section.id === id)) {
      throw new Error(`Unknown section "${id}". Sections: ${doc.sections.map((section) => section.id).join(', ')}`);
    }
    return id;
  };

  const tools: MarketplaceAgentTool[] = [
    {
      name: 'search_submission_guidelines',
      description:
        'Search the Webflow template submission guidelines on this page. Returns the matching rules with their full text, requirement level, Webflow Way Validator checks and a link to each rule. Every word of the query must occur in a rule or in a heading above it, so use one to three keywords, for example "alt text" or "licenses". Leave the query empty to list rules by filter.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'One to three keywords.' },
          section: { type: 'string', description: 'Only this section id, for example "required-pages".' },
          required_only: { type: 'boolean', description: 'Only rules marked Required.' },
          validator_only: { type: 'boolean', description: 'Only rules that the Webflow Way Validator checks.' },
          limit: { type: 'integer', minimum: 1, maximum: MAX_LIMIT, description: `Maximum results. Default ${DEFAULT_LIMIT}.` },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      execute: async (input) => {
        const doc = await options.loadDocument();
        const section = requireSection(doc, input.section);
        const query = typeof input.query === 'string' ? input.query : '';
        const terms = searchTerms(query);
        const filter = { terms, required: input.required_only === true, validator: input.validator_only === true };
        if (query.trim() && terms.length === 0) throw new Error('The query is too short. Use a word of two or more characters.');
        if (terms.length === 0 && !filter.required && !filter.validator && !section) {
          throw new Error('Give a query, a section, required_only or validator_only. For all the rules, use get_submission_guidelines.');
        }
        const all = terms.length === 0 && !filter.required && !filter.validator;
        const visible = all ? null : filterGuidelines(prepareGuidelines(doc), filter).visible;
        const matches = doc.sections
          .filter((entry) => !section || entry.id === section)
          .flatMap((entry) => {
            let heading = '';
            return entry.blocks.flatMap((block) => {
              if (block.kind.startsWith('heading-')) {
                heading = block.kind === 'heading-2' ? '' : block.text;
                return [];
              }
              if (visible && !visible.has(block.id)) return [];
              return [
                {
                  id: block.id,
                  section: entry.name,
                  ...(heading ? { heading } : {}),
                  text: block.text,
                  requirement: block.requirementLevel,
                  validator_checks: block.validatorChecks,
                  url: `${options.pageUrl}#${block.id}`,
                },
              ];
            });
          });
        const limit = Math.min(MAX_LIMIT, Math.max(1, Math.trunc(Number(input.limit)) || DEFAULT_LIMIT));
        return {
          version: doc.version,
          total: matches.length,
          returned: Math.min(limit, matches.length),
          rules: matches.slice(0, limit),
          ...(matches.length === 0 ? { note: 'No rule matches. Try fewer or different words. No match does not mean that no rule applies.' } : {}),
        };
      },
    },
    {
      name: 'get_submission_guidelines',
      description:
        'Read the Webflow template submission guidelines as Markdown: one section, or the full document (about 50 KB) when no section is given. Each entry shows its id, requirement level and Validator checks. Use it before you check a template against all the rules.',
      inputSchema: {
        type: 'object',
        properties: {
          section: { type: 'string', description: 'Section id, for example "required-pages". Leave out for the full document, which lists the sections.' },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      execute: async (input) => {
        const section = input.section ? requireSection(await options.loadDocument(), input.section) : '';
        return fetchGuidelinesMarkdown(options.apiBase, section, options.fetchImpl);
      },
    },
  ];
  return tools.map(measured);
}
