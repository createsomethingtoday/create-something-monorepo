import { afterEach, describe, expect, it, vi } from 'vitest';
import { SYSTEM_PROMPT } from '../src/prompt.js';
import { AGENT_TOOLS, toolsForBrief, buildSearchUrl, TemplateToolExecutor, TEMPLATE_FEATURES } from '../src/tools.js';
import type { Env, TemplateSearchItem } from '../src/types.js';

const ENV: Env = {
  OPENROUTER_API_KEY: 'test-key',
  SEARCH_API_BASE: 'https://search.test',
};

function searchItem(slug: string, overrides: Partial<TemplateSearchItem> = {}): TemplateSearchItem {
  return {
    id: `id-${slug}`,
    template_slug: slug,
    name: slug,
    url: `https://webflow.com/templates/html/${slug}`,
    preview_url: null,
    creator_name: 'Test Studio',
    thumbnail_image_url: null,
    price: 79,
    is_free: false,
    features: ['Ecommerce', 'Forms'],
    has_cms: true,
    has_ecommerce: true,
    has_membership: false,
    has_multiple_layouts: null,
    is_ui_kit: null,
    template_type: null,
    popularity_score: 100,
    cumulative_purchases: 42,
    published_date: '2026-01-01',
    category_groups: [{ name: 'Technology', slug: 'technology', url: '' }],
    ...overrides,
  };
}

function mockSearchResponse(items: TemplateSearchItem[]) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({
      items,
      pagination: { total_items: items.length },
      applied_filters: {},
    }),
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('buildSearchUrl', () => {
  it('maps intent filters onto search API params', () => {
    const url = new URL(
      buildSearchUrl('https://search.test', {
        q: 'yoga studio',
        category_group_slug: 'medical',
        styles: ['dark-websites'],
        features: ['Ecommerce', 'Memberships'],
        has_membership: true,
        has_cms: true,
        sort: 'best_selling',
        page_size: 6,
      }),
    );

    expect(url.pathname).toBe('/api/templates/search');
    expect(url.searchParams.get('q')).toBe('yoga studio');
    expect(url.searchParams.get('category_group_slug')).toBe('medical');
    expect(url.searchParams.getAll('features')).toEqual(['Ecommerce', 'Memberships']);
    expect(url.searchParams.get('has_membership')).toBe('true');
    expect(url.searchParams.get('has_cms')).toBe('true');
    expect(url.searchParams.get('has_ecommerce')).toBeNull();
    expect(url.searchParams.get('sort')).toBe('best_selling');
    expect(url.searchParams.get('page_size')).toBe('6');
    expect(url.searchParams.get('view')).toBe('grid');
  });

  it('clamps page_size and omits falsy filters', () => {
    const url = new URL(buildSearchUrl('https://search.test', { page_size: 999, free_only: false, q: null }));
    expect(url.searchParams.get('page_size')).toBe('24');
    expect(url.searchParams.get('free_only')).toBeNull();
    expect(url.searchParams.get('q')).toBeNull();
  });
});

describe('TemplateToolExecutor search intent routing', () => {
  function mockLiveTaxonomySearch() {
    return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(input instanceof Request ? input.url : String(input));

      if (url.searchParams.get('include') === 'facets,pills') {
        return Response.json({
          items: [],
          pagination: { total_items: 0 },
          category_pills: [{ name: 'Documentation', slug: 'documentation-websites', count: 58 }],
          available_facets: { styles: [] },
        });
      }

      const isDocumentationCategory =
        url.searchParams.get('category_group_slug') === 'documentation-websites' && !url.searchParams.has('q');
      const items = isDocumentationCategory
        ? [
            searchItem('flowguide-website-template'),
            searchItem('notate-website-template'),
            searchItem('knowledgehub-x-help-center-website-template'),
            searchItem('bytefix-template-website-template'),
          ]
        : url.searchParams.get('q') === 'yoga studio'
          ? [searchItem('yoga-studio-template')]
          : [searchItem('helpdesk-documentation-website-template')];

      return Response.json({
        items,
        pagination: { total_items: items.length },
        applied_filters: {},
        category_pills: [{ name: 'Documentation', slug: 'documentation-websites', count: 58 }],
      });
    });
  }

  it('routes an exact broad category request through the canonical Popular category', async () => {
    const fetchMock = mockLiveTaxonomySearch();
    const executor = new TemplateToolExecutor(ENV);

    const result = JSON.parse(
      await executor.searchTemplates({ q: 'documentation template', sort: 'popular', page_size: 4 }),
    ) as { items: Array<{ template_slug: string }> };

    expect(result.items.map((item) => item.template_slug)).toEqual([
      'flowguide-website-template',
      'notate-website-template',
      'knowledgehub-x-help-center-website-template',
      'bytefix-template-website-template',
    ]);
    const searchUrl = new URL(String(fetchMock.mock.calls.at(-1)?.[0]));
    expect(searchUrl.searchParams.get('category_group_slug')).toBe('documentation-websites');
    expect(searchUrl.searchParams.has('q')).toBe(false);

    const { payload } = executor.buildDisplayPayload({
      layout: 'shortlist',
      title: 'Documentation templates',
      items: [
        { template_slug: 'knowledgehub-x-help-center-website-template', reason: 'A flexible help center.' },
        { template_slug: 'bytefix-template-website-template', reason: 'A compact support site.' },
        { template_slug: 'flowguide-website-template', reason: 'A strong guide layout.' },
      ],
      followups: ['Show more'],
    });

    expect(payload?.items.map((item) => item.template_slug)).toEqual([
      'flowguide-website-template',
      'notate-website-template',
      'knowledgehub-x-help-center-website-template',
    ]);
  });

  it('preserves full-text search for an unrecognized topic', async () => {
    const fetchMock = mockLiveTaxonomySearch();
    const executor = new TemplateToolExecutor(ENV);

    const result = JSON.parse(await executor.searchTemplates({ q: 'yoga studio', sort: 'popular' })) as {
      items: Array<{ template_slug: string }>;
    };

    expect(result.items.map((item) => item.template_slug)).toEqual(['yoga-studio-template']);
    const searchUrl = new URL(String(fetchMock.mock.calls.at(-1)?.[0]));
    expect(searchUrl.searchParams.get('q')).toBe('yoga studio');
    expect(searchUrl.searchParams.has('category_group_slug')).toBe(false);
  });
});

describe('TemplateToolExecutor display validation', () => {
  it('only renders slugs previously returned by search (anti-hallucination)', async () => {
    mockSearchResponse([searchItem('real-template')]);
    const executor = new TemplateToolExecutor(ENV);
    await executor.searchTemplates({ q: 'test' });

    const { payload, dropped } = executor.buildDisplayPayload({
      layout: 'shortlist',
      title: 'Picks',
      items: [
        { template_slug: 'real-template', reason: 'Fits the brief' },
        { template_slug: 'hallucinated-template', reason: 'Sounds nice' },
      ],
      followups: ['Show cheaper options'],
    });

    expect(dropped).toEqual(['hallucinated-template']);
    expect(payload?.items.map((entry) => entry.template_slug)).toEqual(['real-template']);
    expect(payload?.items[0]?.item.creator_name).toBe('Test Studio');
    expect(payload?.items[0]?.reason).toBe('Fits the brief');
  });

  it('returns null when nothing valid remains', () => {
    const executor = new TemplateToolExecutor(ENV);
    const { payload, dropped } = executor.buildDisplayPayload({
      layout: 'gallery',
      title: null,
      items: [{ template_slug: 'unknown', reason: null }],
      followups: null,
    });
    expect(payload).toBeNull();
    expect(dropped).toEqual(['unknown']);
  });

  it('caps followups at 4 and falls back to gallery for unknown layouts', async () => {
    mockSearchResponse([searchItem('a')]);
    const executor = new TemplateToolExecutor(ENV);
    await executor.searchTemplates({});

    const { payload } = executor.buildDisplayPayload({
      layout: 'hologram' as never,
      title: null,
      items: [{ template_slug: 'a', reason: null }],
      followups: ['1', '2', '3', '4', '5'],
    });

    expect(payload?.layout).toBe('gallery');
    expect(payload?.followups).toHaveLength(4);
  });
});

describe('feature vocabulary', () => {
  it('matches the CMS closed vocabulary shape', () => {
    expect(TEMPLATE_FEATURES).toContain('Ecommerce');
    expect(TEMPLATE_FEATURES).toContain('Memberships');
    expect(TEMPLATE_FEATURES.length).toBeGreaterThanOrEqual(19);
  });
});

describe('cross-turn continuity', () => {
  it('seeds the registry from echoed context so earlier templates can be re-displayed', () => {
    const executor = new TemplateToolExecutor(ENV);
    executor.seedFromContext({ known_templates: [searchItem('johnston'), searchItem('whitman')] });

    const { payload, dropped } = executor.buildDisplayPayload({
      layout: 'comparison',
      title: 'Compared',
      items: [
        { template_slug: 'johnston', reason: 'Strong seller' },
        { template_slug: 'whitman', reason: 'CMS-driven' },
      ],
      followups: null,
    });

    expect(dropped).toEqual([]);
    expect(payload?.items.map((entry) => entry.template_slug)).toEqual(['johnston', 'whitman']);
  });

  it('snapshots seeded + searched items and describes them for the model', async () => {
    mockSearchResponse([searchItem('fresh')]);
    const executor = new TemplateToolExecutor(ENV);
    executor.seedFromContext({ known_templates: [searchItem('prior')] });
    await executor.searchTemplates({});

    const snapshot = executor.snapshotContext();
    expect(snapshot.known_templates.map((item) => item.template_slug)).toEqual(['prior', 'fresh']);

    const note = executor.describeKnownItems();
    expect(note).toContain('already verified');
    expect(note).toContain('"template_slug":"prior"');
    expect(note).toContain('"template_slug":"fresh"');
  });

  it('describes nothing when the conversation has no verified templates', () => {
    const executor = new TemplateToolExecutor(ENV);
    expect(executor.describeKnownItems()).toBeNull();
    expect(executor.snapshotContext().known_templates).toEqual([]);
  });

  it('tolerates malformed echoed items without arrays', () => {
    const executor = new TemplateToolExecutor(ENV);
    executor.seedFromContext({
      known_templates: [
        { ...searchItem('partial'), features: undefined, category_groups: undefined } as never,
      ],
    });
    expect(executor.describeKnownItems()).toContain('"template_slug":"partial"');
  });
});

describe('surface hints', () => {
  it('maps surfaces to layout guidance and stays silent without a hint', async () => {
    const { surfaceNote } = await import('../src/prompt.js');
    expect(surfaceNote('immersive')).toContain('6-12');
    expect(surfaceNote('compact')).toContain('2-4');
    expect(surfaceNote('compact')).toContain('show more');
    expect(surfaceNote(undefined)).toBeNull();
  });
});

describe('ranking policy', () => {
  it('uses Popular for general discovery and reserves Best selling for explicit lifetime intent', () => {
    const searchTool = AGENT_TOOLS.find((tool) => tool.name === 'search_templates');
    const schema = searchTool?.input_schema as {
      properties?: { sort?: { description?: string } };
    };
    const policy = `${searchTool?.description ?? ''} ${schema.properties?.sort?.description ?? ''}`;

    expect(policy).toContain('General discovery defaults to "popular"');
    expect(policy).toContain('only when the user explicitly asks');
    expect(policy).not.toContain('recent sales');
    expect(SYSTEM_PROMPT).toContain('General discovery defaults to popular');
    expect(SYSTEM_PROMPT).toContain('Do not infer recent sales or conversion');
    expect(SYSTEM_PROMPT).not.toContain('selling well right now');
  });
});

describe('page actions', () => {
  it('does not let the agent describe an unverified client highlight as complete', () => {
    expect(SYSTEM_PROMPT).toContain('describe the exact-name search as applied and the highlight as requested, not confirmed');
  });

  it('forces an exact-name search and clears conflicting filters before a single highlight', () => {
    const executor = new TemplateToolExecutor(ENV);
    executor.seedFromContext({
      known_templates: [searchItem('archscale-website-template', { name: 'Archscale' })],
    });

    const { payload, unknownSlugs } = executor.buildPageAction({
      category_group_slug: 'real-estate-websites',
      types: ['Multi Layout'],
      highlight_slugs: ['archscale-website-template'],
    });

    expect(payload).toEqual({
      q: 'Archscale',
      clear_filters: true,
      highlight_slugs: ['archscale-website-template'],
    });
    expect(unknownSlugs).toEqual([]);
  });

  it('filters highlight slugs against the verified registry', () => {
    const executor = new TemplateToolExecutor(ENV);
    executor.seedFromContext({ known_templates: [searchItem('known')] });

    const { payload, unknownSlugs } = executor.buildPageAction({
      q: 'portfolio',
      category_group_slug: null,
      styles: ['dark-websites'],
      free_only: null,
      sort: 'best_selling',
      clear_filters: null,
      highlight_slugs: ['known', 'made-up'],
    });

    expect(payload).toEqual({
      q: 'known',
      sort: 'best_selling',
      clear_filters: true,
      highlight_slugs: ['known'],
    });
    expect(unknownSlugs).toEqual(['made-up']);
  });

  it('returns null for a no-op request and drops invalid sorts', () => {
    const executor = new TemplateToolExecutor(ENV);
    const { payload, unknownSlugs } = executor.buildPageAction({
      q: null,
      category_group_slug: null,
      styles: null,
      free_only: null,
      sort: 'sideways' as never,
      clear_filters: null,
      highlight_slugs: ['ghost'],
    });
    expect(payload).toBeNull();
    expect(unknownSlugs).toEqual(['ghost']);
  });
});

it('passes a zero price ceiling and explicit false CMS to the catalog',()=>{
 const p=new URL(buildSearchUrl('https://search.test',{max_price:0,has_cms:false})).searchParams;
 expect(p.get('max_price')).toBe('0');expect(p.get('has_cms')).toBe('false');
 expect(()=>buildSearchUrl('https://search.test',{max_price:NaN})).toThrow();
 expect(()=>buildSearchUrl('https://search.test',{max_price:-1})).toThrow();
});
it('preserves explicit budget and CMS page-action resets',()=>{
 const e=new TemplateToolExecutor(ENV);
 expect(e.buildPageAction({max_price:99,has_cms:true}).payload).toMatchObject({max_price:99,has_cms:true});
 expect(e.buildPageAction({max_price:null,has_cms:null}).payload).toMatchObject({max_price:null,has_cms:null});
 expect(e.buildPageAction({max_price:Infinity}).payload).toBeNull();
});

it('does not advertise brief-only page filters to legacy grids',()=>{
 const legacy=toolsForBrief(false).find(t=>'name' in t && t.name==='update_page') as any;
 const current=toolsForBrief(true).find(t=>'name' in t && t.name==='update_page') as any;
 expect(legacy.input_schema.properties).not.toHaveProperty('max_price');
 expect(legacy.input_schema.properties).not.toHaveProperty('has_cms');
 expect(current.input_schema.properties).toHaveProperty('max_price');
});

// Strict tool schemas reject these JSON Schema keywords, and the Messages API
// then fails the whole request. Ranges belong in the description and in code.
const STRICT_UNSUPPORTED_KEYWORDS = ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'minLength', 'maxLength'];

function unsupportedStrictKeywords(schema: unknown, path: string): string[] {
  if (!schema || typeof schema !== 'object') return [];
  const node = schema as Record<string, unknown>;
  const found = STRICT_UNSUPPORTED_KEYWORDS.filter((keyword) => keyword in node).map((keyword) => `${path}.${keyword}`);
  for (const [name, child] of Object.entries((node.properties ?? {}) as Record<string, unknown>)) {
    found.push(...unsupportedStrictKeywords(child, `${path}.${name}`));
  }
  found.push(...unsupportedStrictKeywords(node.items, `${path}[]`));
  for (const key of ['anyOf', 'allOf'] as const) {
    for (const child of (node[key] ?? []) as unknown[]) found.push(...unsupportedStrictKeywords(child, `${path}.${key}`));
  }
  return found;
}

it('keeps strict tool schemas free of keywords the Messages API rejects', () => {
  for (const tools of [toolsForBrief(true), toolsForBrief(false)]) {
    for (const tool of tools as any[]) {
      if (!tool.strict) continue;
      expect(unsupportedStrictKeywords(tool.input_schema, tool.name)).toEqual([]);
    }
  }
});
