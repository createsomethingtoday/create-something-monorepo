import assert from 'node:assert/strict';
import test from 'node:test';

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import type { AirtableClient } from '../src/airtable.js';
import type { ReviewerProfile } from '../src/reviewer-directory.js';
import { invocationMetadata } from '../src/invocation-metadata.js';
import { registerTools, WRITE_TOOL_NAMES } from '../src/tools.js';

type ToolResult = { content: Array<{ type?: string; text?: string }>; isError?: boolean };
type ToolHandler = (args: Record<string, unknown>) => Promise<ToolResult>;

const TOOL = 'template_review_mrp_route_check';
const KEY = 'k'.repeat(128);
const MRP_ID = '0123456789abcdef01234567';
const owner: ReviewerProfile = { accountId: 'acct_test_owner', airtableCollaboratorId: 'usr_owner', email: 'owner@example.com', name: 'Owner', lane: 'lane' };

const baseArgs = { name: 'zz test', site_slug: 'zz-test-site', support_email: 'team@example.com' };

const expectedFingerprint = {
  name: 'zz test',
  displayName: 'zz test',
  description: 'Internal validation, do not publish',
  resourceType: 'TEMPLATE',
  siteSlug: 'zz-test-site',
  visibility: 'PRIVATE',
  status: 'DRAFT',
  price: { value: 0, unit: 'USD' },
  support: { email: 'team@example.com' },
  templateMetadata: { type: 'basic', extCategory: 'not-a-category', extMainTag: 'validation' },
};
const expectedCreate = {
  ...expectedFingerprint,
  templateMetadata: { type: 'basic', extCategory: 'Technology', extMainTag: 'validation' },
  thumbnailImage: { url: 'https://placehold.co/800x1040.png', altText: 'validation' },
};

type Call = { method: string; headers: Record<string, string>; body: Record<string, unknown> };

function setup(options: { accountIds?: string; fingerprintAccountIds?: string; apiKey?: string | undefined; reviewer?: ReviewerProfile; respond?: (call: Call, index: number) => { status: number; body: unknown } } = {}) {
  const handlers = new Map<string, ToolHandler>();
  const server = {
    registerTool(name: string, _config: unknown, handler: ToolHandler) {
      handlers.set(name, handler);
    },
    tool(name: string, ...args: unknown[]) {
      handlers.set(name, args.at(-1) as ToolHandler);
    },
  } as unknown as McpServer;
  const calls: Call[] = [];
  const respond = options.respond ?? (() => ({ status: 200, body: {} }));
  const fetchFn = (async (_url: string | URL | Request, init?: RequestInit) => {
    const call: Call = { method: String(init?.method), headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) };
    const answer = respond(call, calls.length);
    calls.push(call);
    const text = typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body);
    return new Response(text, { status: answer.status });
  }) as typeof fetch;
  registerTools(server, () => ({}) as AirtableClient, () => options.reviewer ?? owner, {
    marketplaceAdmin: { apiKey: 'apiKey' in options ? options.apiKey : KEY, fetchFn },
    mrpRouteCheck: { accountIds: 'accountIds' in options ? options.accountIds : 'acct_test_owner', fingerprintAccountIds: options.fingerprintAccountIds },
    getDeployment: () => ({ version_id: 'version-test', tag: null, deployed_at: null, note: '' }),
  });
  const call = async (tool: string, args: Record<string, unknown>) => {
    const result = await handlers.get(tool)!(args);
    const text = result.content.map((item) => item.text ?? '').join('');
    return { result, text, payload: JSON.parse(text) as { ok: boolean; data?: Record<string, any>; error?: { code: string; message: string; details?: Record<string, any> } } };
  };
  const run = (args: Record<string, unknown>) => call(TOOL, args);
  return { run, call, calls };
}

const stored = (overrides: Record<string, unknown> = {}) => ({ _id: MRP_ID, name: 'zz test', displayName: 'zz test', visibility: 'PRIVATE', status: 'DRAFT', ...overrides });

test('the tool is a write tool', () => {
  assert.ok(WRITE_TOOL_NAMES.has(TOOL));
});

test('fingerprint: a 400 naming extCategory comes back as data, with the exact body and no thumbnail', async () => {
  const { run, calls } = setup({ respond: () => ({ status: 400, body: { msg: 'extCategory is not valid' } }) });
  const { payload } = await run({ step: 'fingerprint', ...baseArgs });
  assert.equal(payload.ok, true);
  assert.equal(payload.data?.http_status, 400);
  assert.deepEqual(payload.data?.body, { msg: 'extCategory is not valid' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(calls[0].body, expectedFingerprint);
  assert.deepEqual(Object.keys(calls[0].body), Object.keys(expectedFingerprint));
  assert.equal('thumbnailImage' in calls[0].body, false);
  assert.deepEqual(payload.data?.request_sent, expectedFingerprint);
  assert.match((payload.data?.notes as string[]).join(' '), /extCategory/);
});

test('fingerprint: a 404 "Site not found" is data with the old-code note', async () => {
  const { run } = setup({ respond: () => ({ status: 404, body: { msg: 'Site not found' } }) });
  const { payload } = await run({ step: 'fingerprint', ...baseArgs });
  assert.equal(payload.ok, true);
  assert.equal(payload.data?.http_status, 404);
  assert.match((payload.data?.notes as string[]).join(' '), /Site not found.*old code/);
  assert.match((payload.data?.notes as string[]).join(' '), /Archived\?/);
  assert.match((payload.data?.notes as string[]).join(' '), /Template-only/);
});

test('fingerprint: a non-JSON answer is returned as capped text', async () => {
  const { run } = setup({ respond: () => ({ status: 502, body: 'x'.repeat(9000) }) });
  const { payload } = await run({ step: 'fingerprint', ...baseArgs });
  assert.equal(payload.data?.http_status, 502);
  assert.equal((payload.data?.body as string).length, 4000);
});

test('create: sends the exact body and returns the answer; refuses without confirm_route_write', async () => {
  const { run, calls } = setup({ respond: () => ({ status: 200, body: { _id: MRP_ID } }) });
  const refused = await run({ step: 'create', ...baseArgs });
  assert.equal(refused.payload.error?.code, 'MRP_ROUTE_CHECK_CONFIRM_REQUIRED');
  assert.match(refused.payload.error?.message ?? '', /Nothing was sent/);
  assert.equal(calls.length, 0);

  const { payload } = await run({ step: 'create', ...baseArgs, confirm_route_write: true });
  assert.equal(payload.data?.http_status, 200);
  assert.deepEqual(payload.data?.body, { _id: MRP_ID });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(calls[0].body, expectedCreate);
  assert.deepEqual(Object.keys(calls[0].body), Object.keys(expectedCreate));
});

test('archive: reads the record, sends the PUT, reads it back', async () => {
  let archived = false;
  const { run, calls } = setup({
    respond: (call) => {
      if (call.body.status === 'ARCHIVED') {
        archived = true;
        return { status: 200, body: stored({ status: 'ARCHIVED' }) };
      }
      return { status: 200, body: stored({ status: archived ? 'ARCHIVED' : 'DRAFT' }) };
    },
  });
  const { payload } = await run({ step: 'archive', mrp_id: MRP_ID, confirm_route_write: true });
  assert.equal(payload.ok, true);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0].body, { mrpId: MRP_ID });
  assert.deepEqual(calls[1].body, { mrpId: MRP_ID, status: 'ARCHIVED' });
  assert.equal(calls[1].method, 'PUT');
  assert.deepEqual(calls[2].body, { mrpId: MRP_ID });
  assert.deepEqual(payload.data?.readback_before, { status: 'DRAFT', visibility: 'PRIVATE' });
  assert.deepEqual(payload.data?.readback_after, { status: 'ARCHIVED', visibility: 'PRIVATE' });
  assert.equal(payload.data?.http_status, 200);
});

test('archive: a failed readback after the PUT keeps the archive answer', async () => {
  const { run, calls } = setup({
    respond: (call, index) => {
      if (call.body.status === 'ARCHIVED') return { status: 200, body: stored({ status: 'ARCHIVED' }) };
      return index === 0 ? { status: 200, body: stored() } : { status: 503, body: { msg: 'unavailable' } };
    },
  });
  const { payload } = await run({ step: 'archive', mrp_id: MRP_ID, confirm_route_write: true });
  assert.equal(payload.ok, true);
  assert.equal(calls.length, 3);
  assert.equal(payload.data?.http_status, 200);
  assert.deepEqual(payload.data?.body, stored({ status: 'ARCHIVED' }));
  assert.equal(payload.data?.readback_after?.error?.code, 'MRP_READBACK_FAILED');
  assert.match((payload.data?.notes as string[]).join(' '), /readback after it failed/);
});

test('archive: refuses without confirm_route_write, without a fetch', async () => {
  const { run, calls } = setup();
  const { payload } = await run({ step: 'archive', mrp_id: MRP_ID });
  assert.equal(payload.error?.code, 'MRP_ROUTE_CHECK_CONFIRM_REQUIRED');
  assert.equal(calls.length, 0);
});

test('archive: a stored name without zz is refused and no PUT is sent', async () => {
  const { run, calls } = setup({ respond: () => ({ status: 200, body: stored({ name: 'northwind', displayName: 'Northwind' }) }) });
  const { payload } = await run({ step: 'archive', mrp_id: MRP_ID, confirm_route_write: true });
  assert.equal(payload.error?.code, 'MRP_ROUTE_CHECK_ARCHIVE_TARGET_REFUSED');
  assert.equal(calls.length, 1);
  assert.equal(calls.some((call) => call.body.status === 'ARCHIVED'), false);
});

test('archive: a record that is not PRIVATE is refused and no PUT is sent', async () => {
  const { run, calls } = setup({ respond: () => ({ status: 200, body: stored({ visibility: 'PUBLIC' }) }) });
  const { payload } = await run({ step: 'archive', mrp_id: MRP_ID, confirm_route_write: true });
  assert.equal(payload.error?.code, 'MRP_ROUTE_CHECK_ARCHIVE_TARGET_REFUSED');
  assert.equal(calls.length, 1);
  assert.equal(calls.some((call) => call.body.status === 'ARCHIVED'), false);
});

test('archive: a malformed mrp_id is refused without a fetch', async () => {
  const { run, calls } = setup();
  const { payload } = await run({ step: 'archive', mrp_id: 'not-hex', confirm_route_write: true });
  assert.equal(payload.error?.code, 'MRP_ROUTE_CHECK_PARAMS_INVALID');
  assert.equal(calls.length, 0);
});

test('account gate: an empty or missing list refuses everybody, an unlisted account is refused; no fetch', async () => {
  for (const options of [{ accountIds: '' }, { accountIds: undefined }, { accountIds: ' , ' }, { accountIds: 'acct_other' }, { accountIds: '', fingerprintAccountIds: ' , ' }, { accountIds: '', fingerprintAccountIds: 'acct_other' }]) {
    const { run, calls } = setup(options);
    const { payload } = await run({ step: 'fingerprint', ...baseArgs });
    assert.equal(payload.error?.code, 'MRP_ROUTE_CHECK_NOT_ALLOWED', JSON.stringify(options));
    assert.match(payload.error?.message ?? '', /Nothing was sent/);
    assert.equal(calls.length, 0);
  }
});

test('account gate: the fingerprint list admits the fingerprint step only; create and archive stay refused', async () => {
  const { run, calls } = setup({ accountIds: '', fingerprintAccountIds: ' acct_test_owner ', respond: () => ({ status: 400, body: { msg: 'extCategory is not valid' } }) });
  const fingerprint = await run({ step: 'fingerprint', ...baseArgs });
  assert.equal(fingerprint.payload.ok, true);
  assert.equal(fingerprint.payload.data?.http_status, 400);
  assert.equal(calls.length, 1);

  for (const args of [{ step: 'create', ...baseArgs, confirm_route_write: true }, { step: 'archive', mrp_id: MRP_ID, confirm_route_write: true }]) {
    const { payload } = await run(args);
    assert.equal(payload.error?.code, 'MRP_ROUTE_CHECK_NOT_ALLOWED', args.step);
    assert.match(payload.error?.message ?? '', /Nothing was sent/);
    assert.deepEqual(payload.error?.details, {
      step: args.step,
      acting_account: 'acct_test_owner',
      allow_list_variables: ['MRP_ROUTE_CHECK_ACCOUNT_IDS'],
      allow_list_size: 0,
      worker_version: 'version-test',
    });
  }
  assert.equal(calls.length, 1);
});

test('account gate: a refused fingerprint reports the account, both variables, the list size and the Worker version', async () => {
  const { run, calls } = setup({ accountIds: 'acct_a, acct_b', fingerprintAccountIds: 'acct_b,acct_c' });
  const { payload } = await run({ step: 'fingerprint', ...baseArgs });
  assert.equal(payload.error?.code, 'MRP_ROUTE_CHECK_NOT_ALLOWED');
  assert.match(payload.error?.message ?? '', /MRP_ROUTE_FINGERPRINT_ACCOUNT_IDS or MRP_ROUTE_CHECK_ACCOUNT_IDS/);
  assert.deepEqual(payload.error?.details, {
    step: 'fingerprint',
    acting_account: 'acct_test_owner',
    allow_list_variables: ['MRP_ROUTE_FINGERPRINT_ACCOUNT_IDS', 'MRP_ROUTE_CHECK_ACCOUNT_IDS'],
    allow_list_size: 3,
    worker_version: 'version-test',
  });
  assert.equal(JSON.stringify(payload).includes('acct_a'), false, 'the refusal gives the list size, not the listed accounts');
  assert.equal(calls.length, 0);
});

test('health gives the size of each allow-list, not the accounts', async () => {
  const handlers = new Map<string, ToolHandler>();
  const server = {
    registerTool(name: string, _config: unknown, handler: ToolHandler) {
      handlers.set(name, handler);
    },
    tool(name: string, ...args: unknown[]) {
      handlers.set(name, args.at(-1) as ToolHandler);
    },
  } as unknown as McpServer;
  registerTools(server, () => ({ healthCheck: async () => ({ ok: true }) }) as unknown as AirtableClient, () => owner, {
    mrpRouteCheck: { accountIds: '', fingerprintAccountIds: 'acct_test_owner' },
  });
  const result = await handlers.get('template_review_health')!({});
  const text = result.content.map((item) => item.text ?? '').join('');
  assert.deepEqual(JSON.parse(text).data.mrp_route_check, { fingerprint_allow_list_size: 1, write_allow_list_size: 0 });
  assert.equal(text.includes('acct_test_owner'), false);
});

test('call log metadata: Worker version on each row; step, route status and refusal code for the route check', async () => {
  const sent = setup({ respond: () => ({ status: 400, body: { msg: 'extCategory is not valid' } }) });
  const ok = await sent.run({ step: 'fingerprint', ...baseArgs });
  assert.deepEqual(invocationMetadata({ toolName: TOOL, args: { step: 'fingerprint', ...baseArgs }, result: ok.result }, 'version-test'), {
    worker_version: 'version-test',
    step: 'fingerprint',
    http_status: 400,
  });

  const refused = setup({ accountIds: '' });
  const no = await refused.run({ step: 'fingerprint', ...baseArgs });
  assert.deepEqual(invocationMetadata({ toolName: TOOL, args: { step: 'fingerprint', ...baseArgs }, result: no.result }, 'version-test'), {
    worker_version: 'version-test',
    step: 'fingerprint',
    http_status: null,
    error_code: 'MRP_ROUTE_CHECK_NOT_ALLOWED',
  });

  const unknownStep = invocationMetadata({ toolName: TOOL, args: { step: 'not-a-step', ...baseArgs } }, null);
  assert.deepEqual(unknownStep, { worker_version: null, step: null, http_status: null });
  assert.equal(JSON.stringify(unknownStep).includes('zz-test-site'), false, 'no argument value other than the step');
  assert.deepEqual(invocationMetadata({ toolName: 'template_review_get_asset', args: { asset_id: 'recAnyValue' }, result: ok.result }, 'version-test'), {
    worker_version: 'version-test',
  });
});

test('name, site_slug and email guards refuse before any fetch', async () => {
  const cases: Array<[Record<string, unknown>, string]> = [
    [{ ...baseArgs, name: 'Test' }, 'MRP_ROUTE_CHECK_NAME_REFUSED'],
    [{ ...baseArgs, name: 'ZZ test' }, 'MRP_ROUTE_CHECK_NAME_REFUSED'],
    [{ ...baseArgs, site_slug: 'test-site' }, 'MRP_ROUTE_CHECK_SITE_SLUG_REFUSED'],
    [{ ...baseArgs, site_slug: 'zztest' }, 'MRP_ROUTE_CHECK_SITE_SLUG_REFUSED'],
    [{ ...baseArgs, support_email: 'not-an-email' }, 'MRP_ROUTE_CHECK_EMAIL_INVALID'],
  ];
  for (const step of ['fingerprint', 'create']) {
    for (const [args, code] of cases) {
      const { run, calls } = setup();
      const { payload } = await run({ step, ...args, confirm_route_write: true });
      assert.equal(payload.error?.code, code);
      assert.equal(calls.length, 0);
    }
  }
});

test('a missing key refuses with MARKETPLACE_ADMIN_KEY_UNAVAILABLE', async () => {
  const { run, calls } = setup({ apiKey: undefined });
  const { payload } = await run({ step: 'fingerprint', ...baseArgs });
  assert.equal(payload.error?.code, 'MARKETPLACE_ADMIN_KEY_UNAVAILABLE');
  assert.equal(calls.length, 0);
});

test('the request carries the bearer key and X-Requested-With, and the key never appears in the result', async () => {
  const { run, calls } = setup({ respond: () => ({ status: 400, body: { msg: 'extCategory is not valid' } }) });
  const { text } = await run({ step: 'fingerprint', ...baseArgs });
  assert.equal(calls[0].headers.Authorization, `Bearer ${KEY}`);
  assert.equal(calls[0].headers['X-Requested-With'], 'XMLHttpRequest');
  assert.equal(text.includes(KEY), false);
});
