import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { registerMarketplaceAgentTools } from '../src/components/marketplace/agentTools';
import { createGuidelinesAgentTools } from '../src/components/marketplace/guidelinesAgentTools';
import {
  fetchGuidelinesMarkdown,
  guidelinesMarkdownUrl,
  type GuidelineBlock,
  type GuidelinesDocument,
} from '../src/components/marketplace/submissionGuidelinesData';

const block = (id: string, kind: GuidelineBlock['kind'], text: string, extra: Partial<GuidelineBlock> = {}): GuidelineBlock => ({
  id,
  kind,
  html: `<p>${text}</p>`,
  text,
  requirementLevel: null,
  validatorChecks: [],
  ...extra,
});

const DOC: GuidelinesDocument = {
  version: 'v1',
  sections: [
    { id: 'start-here', name: 'Start Here', order: 1, blocks: [block('start-here-01', 'heading-2', 'Start Here'), block('start-here-02', 'paragraph', 'Welcome.')] },
    {
      id: 'required-pages',
      name: 'Required Pages',
      order: 2,
      blocks: [
        block('required-pages-01', 'heading-2', 'Required Pages'),
        block('required-pages-02', 'heading-3', 'Utility'),
        block('required-pages-03', 'bullet', 'Add noindex to Licenses', { requirementLevel: 'Required', validatorChecks: ['licenses-noindex'] }),
        block('required-pages-04', 'bullet', 'Style the 401 page'),
      ],
    },
  ],
};

const requests: string[] = [];
const calls: Array<{ tool: string; ok: boolean }> = [];
const fetchImpl = (async (url: RequestInfo | URL) => {
  requests.push(String(url));
  return new Response('# Guidelines\n');
}) as typeof fetch;
const tools = createGuidelinesAgentTools({
  apiBase: 'https://templates.webflow.com/templates-api',
  pageUrl: 'https://webflow.com/templates/submission-guidelines',
  loadDocument: async () => DOC,
  fetchImpl,
  onToolCall: ({ tool, ok }) => calls.push({ tool, ok }),
});
const call = (name: string, input: Record<string, unknown> = {}) => tools.find((tool) => tool.name === name)!.execute(input) as Promise<any>;

const globals = globalThis as { document?: unknown };
afterEach(() => {
  delete globals.document;
  requests.length = 0;
  calls.length = 0;
});

test('both guideline tools are read-only', () => {
  assert.deepEqual(tools.map((tool) => [tool.name, tool.annotations.readOnlyHint]), [
    ['search_submission_guidelines', true],
    ['get_submission_guidelines', true],
  ]);
});

test('search returns rules with their level, checks, heading and link', async () => {
  assert.deepEqual(await call('search_submission_guidelines', { query: 'noindex licenses' }), {
    version: 'v1',
    total: 1,
    returned: 1,
    rules: [
      {
        id: 'required-pages-03',
        section: 'Required Pages',
        heading: 'Utility',
        text: 'Add noindex to Licenses',
        requirement: 'Required',
        validator_checks: ['licenses-noindex'],
        url: 'https://webflow.com/templates/submission-guidelines#required-pages-03',
      },
    ],
  });
  assert.equal((await call('search_submission_guidelines', { section: 'required-pages' })).total, 2);
  assert.equal((await call('search_submission_guidelines', { validator_only: true })).total, 1);
  const limited = await call('search_submission_guidelines', { section: 'required-pages', limit: 1 });
  assert.deepEqual([limited.total, limited.returned, limited.rules.length], [2, 1, 1]);
  assert.match((await call('search_submission_guidelines', { query: 'zebra' })).note, /does not mean/);
});

test('search refuses an empty request and names the sections for an unknown one', async () => {
  await assert.rejects(call('search_submission_guidelines'), /Give a query/);
  await assert.rejects(call('search_submission_guidelines', { query: 'a' }), /too short/);
  await assert.rejects(call('get_submission_guidelines', { section: 'nope' }), /start-here, required-pages/);
  assert.deepEqual(calls.map((entry) => entry.ok), [false, false, false]);
});

test('get reads the full document or one section as Markdown', async () => {
  assert.equal(await call('get_submission_guidelines'), '# Guidelines\n');
  await call('get_submission_guidelines', { section: 'required-pages' });
  assert.deepEqual(requests, [
    'https://templates.webflow.com/templates-api/api/templates/guidelines?format=md',
    'https://templates.webflow.com/templates-api/api/templates/guidelines?format=md&section=required-pages',
  ]);
  assert.equal(guidelinesMarkdownUrl(), requests[0]);
});

test('an API that answers with JSON is an error, not a copy of JSON', async () => {
  await assert.rejects(fetchGuidelinesMarkdown('', '', (async () => new Response('{"sections":[]}')) as typeof fetch), /not Markdown/);
});

test('registration passes the signal and survives a rejected promise', async () => {
  const seen: unknown[] = [];
  globals.document = {
    modelContext: {
      registerTool: (tool: { name: string }, options?: { signal?: AbortSignal }) => {
        seen.push([tool.name, options?.signal]);
        return Promise.reject(new Error('duplicate name'));
      },
    },
  };
  const { signal } = new AbortController();
  assert.deepEqual(registerMarketplaceAgentTools(tools, signal), { api: 'registerTool', registered: 2 });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(seen, [['search_submission_guidelines', signal], ['get_submission_guidelines', signal]]);
});
