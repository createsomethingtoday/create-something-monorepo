import { afterEach, describe, expect, it, vi } from 'vitest';

import { GUIDELINES_COLLECTION_ID, buildGuidelinesDocument, handleGuidelines } from '../src/guidelines.js';
import { htmlToMarkdown } from '../src/guidelinesMarkdown.js';
import { callWorker, createTestEnv } from './support/worker.js';

const SCHEMA = {
  id: GUIDELINES_COLLECTION_ID,
  fields: [
    {
      slug: 'section',
      type: 'Option',
      validations: { options: [{ id: 'sec-start', name: 'Start Here' }, { id: 'sec-req', name: 'Required Pages' }] },
    },
    {
      slug: 'kind',
      type: 'Option',
      validations: {
        options: [
          { id: 'k-h2', name: 'Heading 2' },
          { id: 'k-p', name: 'Paragraph' },
          { id: 'k-li', name: 'Bullet' },
        ],
      },
    },
    { slug: 'requirement-level', type: 'Option', validations: { options: [{ id: 'lvl-req', name: 'Required' }] } },
  ],
};

function item(fieldData: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return { id: String(fieldData.slug), isArchived: false, isDraft: false, fieldData, ...extra };
}

const ITEMS = [
  item({ slug: 'required-pages-02', section: 'sec-req', 'section-order': 2, order: 20, kind: 'k-li', content: '<ul><li>Licenses &amp; Changelog need <strong>noindex</strong></li></ul>', 'requirement-level': 'lvl-req', 'validator-checks': 'utility-page-indexable, seo.home-title-format' }),
  item({ slug: 'start-here-01', section: 'sec-start', 'section-order': 1, order: 10, kind: 'k-h2', content: '<h2>Start Here 👋</h2>' }),
  item({ slug: 'required-pages-01', section: 'sec-req', 'section-order': 2, order: 10, kind: 'k-h2', content: '<h2>Required Pages</h2>' }),
  item({ slug: 'start-here-02', section: 'sec-start', 'section-order': 1, order: 20, kind: 'k-p', content: '<p>Welcome.</p>' }),
  item({ slug: 'draft-rule', section: 'sec-start', 'section-order': 1, order: 30, kind: 'k-p', content: '<p>Draft</p>' }, { isDraft: true }),
];

function mockWebflow(items = ITEMS, status = 200, lastPublished = '2026-10-28T21:53:30.440Z') {
  const calls: string[] = [];
  const state = { status, lastPublished };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (state.status !== 200) return new Response('{"message":"nope"}', { status: state.status });
    if (url.endsWith(`/collections/${GUIDELINES_COLLECTION_ID}`)) return Response.json(SCHEMA);
    if (url.includes(`/collections/${GUIDELINES_COLLECTION_ID}/items`)) {
      const live = url.includes('/items/live') ? items.filter((i) => !i.isDraft) : items;
      const withDates = live.map((i) => ({ ...i, lastPublished: state.lastPublished }));
      const page = url.includes('limit=1&') ? withDates.slice(0, 1) : withDates;
      return Response.json({ items: page, pagination: { limit: 100, offset: 0, total: live.length } });
    }
    return new Response('unexpected', { status: 500 });
  }));
  return { calls, state };
}

class MemoryCache {
  entries = new Map<string, { body: string; headers: [string, string][] }>();
  async match(key: RequestInfo | URL) {
    const hit = this.entries.get(String(key));
    return hit ? new Response(hit.body, { headers: hit.headers }) : undefined;
  }
  async put(key: RequestInfo | URL, response: Response) {
    this.entries.set(String(key), { body: await response.text(), headers: [...response.headers.entries()] });
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('buildGuidelinesDocument', () => {
  it('orders sections and blocks, resolves option names, and adds plain text for agents', () => {
    const doc = buildGuidelinesDocument(SCHEMA as any, ITEMS.filter((i) => !i.isDraft) as any, 'live');

    expect(doc.sections.map((s) => [s.name, s.order, s.id])).toEqual([
      ['Start Here', 1, 'start-here'],
      ['Required Pages', 2, 'required-pages'],
    ]);
    expect(doc.sections[1].blocks.map((b) => b.id)).toEqual(['required-pages-01', 'required-pages-02']);

    const rule = doc.sections[1].blocks[1];
    expect(rule).toMatchObject({
      kind: 'bullet',
      requirementLevel: 'Required',
      validatorChecks: ['utility-page-indexable', 'seo.home-title-format'],
      text: 'Licenses & Changelog need noindex',
    });
    expect(doc.sections[0].blocks[0]).toMatchObject({ kind: 'heading-2', text: 'Start Here 👋', requirementLevel: null, validatorChecks: [] });
    expect(doc.blockCount).toBe(4);
    expect(doc.version).toMatch(/^[0-9a-f]{16}$/);
  });

  it('gives the same version for the same content and a new one when content changes', () => {
    const live = ITEMS.filter((i) => !i.isDraft) as any;
    const a = buildGuidelinesDocument(SCHEMA as any, live, 'live');
    const b = buildGuidelinesDocument(SCHEMA as any, [...live].reverse(), 'live');
    const changed = buildGuidelinesDocument(
      SCHEMA as any,
      live.map((i: any) => (i.id === 'start-here-02' ? { ...i, fieldData: { ...i.fieldData, content: '<p>Hi.</p>' } } : i)),
      'live',
    );
    expect(b.version).toBe(a.version);
    expect(changed.version).not.toBe(a.version);
  });
});

describe('GET /api/templates/guidelines', () => {
  it('serves live guidelines publicly with cache headers and skips drafts', async () => {
    const { env, close } = createTestEnv();
    env.WEBFLOW_API_TOKEN = 'wf-token';
    const { calls } = mockWebflow();
    try {
      const response = await callWorker(new Request('https://worker.test/api/templates/guidelines'), env);
      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toContain('public');
      const body = (await response.json()) as any;
      expect(body.source).toBe('live');
      expect(body.blockCount).toBe(4);
      expect(JSON.stringify(body)).not.toContain('draft-rule');
      expect(calls.some((u) => u.includes('/items/live'))).toBe(true);
    } finally {
      close();
    }
  });

  it('reads the CMS with CMS_READ_ONLY when credentials are split', async () => {
    const { env, close } = createTestEnv();
    env.WEBFLOW_API_TOKEN = 'assets-only';
    env.CMS_READ_ONLY = 'cms-read';
    const auth: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      auth.push(new Headers(init?.headers).get('Authorization') ?? '');
      const url = String(input);
      if (url.endsWith(`/collections/${GUIDELINES_COLLECTION_ID}`)) return Response.json(SCHEMA);
      return Response.json({ items: ITEMS, pagination: { limit: 100, offset: 0, total: ITEMS.length } });
    }));
    try {
      const response = await callWorker(new Request('https://worker.test/api/templates/guidelines'), env);
      expect(response.status).toBe(200);
      expect(new Set(auth)).toEqual(new Set(['Bearer cms-read']));
    } finally {
      close();
    }
  });

  it('filters to one section', async () => {
    const { env, close } = createTestEnv();
    env.WEBFLOW_API_TOKEN = 'wf-token';
    mockWebflow();
    try {
      const response = await callWorker(new Request('https://worker.test/api/templates/guidelines?section=required-pages'), env);
      const body = (await response.json()) as any;
      expect(body.sections.map((s: any) => s.id)).toEqual(['required-pages']);
    } finally {
      close();
    }
  });

  it('requires the admin token for the staged preview and never caches it', async () => {
    const { env, close } = createTestEnv();
    env.WEBFLOW_API_TOKEN = 'wf-token';
    const { calls } = mockWebflow();
    try {
      const denied = await callWorker(new Request('https://worker.test/api/templates/guidelines?source=staged'), env);
      expect(denied.status).toBe(401);

      const allowed = await callWorker(
        new Request('https://worker.test/api/templates/guidelines?source=staged', { headers: { Authorization: 'Bearer sync-token' } }),
        env,
      );
      expect(allowed.status).toBe(200);
      expect(allowed.headers.get('Cache-Control')).toBe('no-store');
      const staged = (await allowed.json()) as any;
      expect(staged.source).toBe('staged');
      const draft = staged.sections[0].blocks.find((b: any) => b.id === 'draft-rule');
      expect(draft?.draft).toBe(true);
      expect(calls.some((u) => /\/items\?/.test(u))).toBe(true);
    } finally {
      close();
    }
  });

  it('returns 503 when Webflow cannot serve the collection', async () => {
    const { env, close } = createTestEnv();
    env.WEBFLOW_API_TOKEN = 'wf-token';
    mockWebflow(ITEMS, 404);
    try {
      const response = await callWorker(new Request('https://worker.test/api/templates/guidelines'), env);
      expect(response.status).toBe(503);
      expect(((await response.json()) as any).error).toBe('guidelines_unavailable');
    } finally {
      close();
    }
  });
});

describe('htmlToMarkdown', () => {
  it('keeps bold, links and nested lists, and escapes literal tags', () => {
    expect(htmlToMarkdown('<ul><li><strong>Style Guide Page </strong>must be at /style-guide</li></ul>')).toBe('**Style Guide Page** must be at /style-guide');
    expect(htmlToMarkdown('<p>See <a href="#start-here-34">the rule</a> or <a href="/x" target="_blank">x</a><a href="javascript:alert(1)">y</a>.</p>')).toBe(
      'See [the rule](https://webflow.com/templates/submission-guidelines#start-here-34) or [x](https://webflow.com/x)y.',
    );
    expect(htmlToMarkdown('<ul><li>Styles<strong> </strong>for<br><ul role="list"><li>Colors<ul><li>Red</li></ul></li><li>Type</li></ul></li></ul>')).toBe(
      'Styles for\n- Colors\n  - Red\n- Type',
    );
    expect(htmlToMarkdown('<ul><li>Steps<ol><li>One</li><li>Two</li></ol></li></ul>')).toBe('Steps\n1. One\n2. Two');
    expect(htmlToMarkdown('<p>One&nbsp;&lt;h1&gt; &amp; 2 * 3</p>')).toBe('One \\<h1> & 2 \\* 3');
  });
});

describe('GET /api/templates/guidelines?format=md', () => {
  const get = async (query: string, headers: Record<string, string> = {}) => {
    const { env, close } = createTestEnv();
    env.WEBFLOW_API_TOKEN = 'wf-token';
    mockWebflow();
    try {
      const response = await callWorker(new Request(`https://worker.test/api/templates/guidelines${query}`, { headers }), env);
      return { response, body: await response.text() };
    } finally {
      close();
    }
  };

  it('serves the live rules as Markdown with ids, levels and Validator checks', async () => {
    const { response, body } = await get('?format=md');
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/markdown; charset=utf-8');
    expect(response.headers.get('Cache-Control')).toContain('public');
    expect(response.headers.get('Link')).toBe('<https://webflow.com/templates/submission-guidelines>; rel="canonical"');
    expect(body).toMatch(/^# Webflow template submission guidelines\n/);
    expect(body).toContain('- [Required Pages](https://templates.webflow.com/templates-api/api/templates/guidelines?format=md&section=required-pages)');
    expect(body).toContain('## Required Pages [required-pages-01]');
    expect(body).toContain('- Licenses & Changelog need **noindex** [required-pages-02; Required; Validator: utility-page-indexable, seo.home-title-format]');
    expect(body).not.toContain('draft-rule');
  });

  it('serves one section, and names the sections when the id is unknown', async () => {
    const one = await get('?format=md&section=start-here');
    expect(one.body).toContain('Welcome. [start-here-02]');
    expect(one.body).not.toContain('required-pages-01');
    expect(one.body).toContain('This is one section.');

    const unknown = await get('?format=md&section=nope');
    expect(unknown.response.status).toBe(404);
    expect(unknown.response.headers.get('Cache-Control')).toBe('no-store');
    expect(unknown.body).toContain('&section=start-here)');
  });

  it('keeps JSON at the plain URL for every Accept header', async () => {
    const { response } = await get('', { Accept: 'text/markdown, text/html, */*' });
    expect(response.headers.get('Content-Type')).toContain('application/json');
  });

  it('requires the admin token for the staged preview', async () => {
    expect((await get('?format=md&source=staged')).response.status).toBe(401);
    const staged = await get('?format=md&source=staged', { Authorization: 'Bearer sync-token' });
    expect(staged.response.headers.get('Cache-Control')).toBe('no-store');
    expect(staged.body).toContain('Draft [draft-rule; Draft]');
  });
});

describe('guidelines cache', () => {
  it('serves a hit, revalidates with one cheap call, refetches after a publish, and serves stale on errors', async () => {
    const { env, close } = createTestEnv();
    env.WEBFLOW_API_TOKEN = 'wf-token';
    const { calls, state } = mockWebflow();
    const cache = new MemoryCache() as unknown as Cache;
    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => pending.push(p), passThroughOnException() {}, props: {} } as unknown as ExecutionContext;
    let now = 1_000_000_000;
    const get = async () => {
      const response = await handleGuidelines(new Request('https://worker.test/api/templates/guidelines'), env, ctx, () => null, cache, () => now);
      await Promise.all(pending.splice(0));
      return response.headers.get('x-guidelines-cache');
    };
    try {
      expect(await get()).toBe('MISS');
      const afterMiss = calls.length;

      now += 5 * 60_000;
      expect(await get()).toBe('HIT');
      expect(calls.length).toBe(afterMiss);

      now += 6 * 60_000;
      expect(await get()).toBe('REVALIDATED');
      expect(calls.length).toBe(afterMiss + 1);
      expect(calls[calls.length - 1]).toContain('sortBy=lastPublished');

      state.lastPublished = '2026-11-28T10:00:00.000Z';
      now += 11 * 60_000;
      expect(await get()).toBe('MISS');

      state.status = 404;
      now += 11 * 60_000;
      expect(await get()).toBe('STALE');
    } finally {
      close();
    }
  });
});
