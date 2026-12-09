import assert from 'node:assert/strict';
import test from 'node:test';

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import type { AirtableClient } from '../src/airtable.js';
import {
  assertIdentityGate,
  createHttpIdentityVerifier,
  createMockIdentityVerifier,
  evaluateIdentityGate,
  IDENTITY_STATUS_LINES,
  normalizeEmails,
  parseIdentityGateSettings,
  verificationFixture,
  type IdentityCreatorRecord,
  type IdentityGateSettings,
  type IdentityStatus,
} from '../src/identity-gate.js';
import type { ReviewerProfile } from '../src/reviewer-directory.js';
import { registerTools } from '../src/tools.js';

type ToolResult = { content: Array<{ type?: string; text?: string }>; isError?: boolean };
type ToolHandler = (args: Record<string, unknown>) => Promise<ToolResult>;

const VERSION_ID = 'rec_version_fixture';
const ASSET_ID = 'rec_asset_fixture';
const START = '2026-01-01T00:00:00Z';
const NEW_PROFILE = '2026-03-01T00:00:00Z';
const OLD_PROFILE = '2025-06-01T00:00:00Z';
const PASS_EMAIL = 'pass@example.com';
const NO_PASS_EMAIL = 'nopass@example.com';
const DOWN_EMAIL = 'down@example.com';
const NOT_ENFORCED_EMAIL = 'notenforced@example.com';
const CONFIG_EMAIL = 'config@example.com';

const reviewer: ReviewerProfile = { accountId: 'acct_test', airtableCollaboratorId: 'usr_test', email: 'reviewer@example.com', name: 'Test Reviewer' };
const version = { versionId: VERSION_ID, assetId: ASSET_ID, versionNumber: 1, reviewOwner: { id: 'usr_test' }, reviewStatus: '🏃🏾In Review', rawFields: {} };

const verifier = () =>
  createMockIdentityVerifier({
    [PASS_EMAIL]: verificationFixture(),
    [NO_PASS_EMAIL]: verificationFixture({ status: 'none', pass: false, method: null, verifiedAt: null, consumed: false, consumedAt: null, profileRef: null }),
    [NOT_ENFORCED_EMAIL]: verificationFixture({ status: 'none', pass: false, enforced: false, mode: 'test', method: null }),
    [DOWN_EMAIL]: 'down',
    [CONFIG_EMAIL]: 'config',
  });

const settings = (over: Partial<IdentityGateSettings> = {}): IdentityGateSettings => ({ mode: 'enforce', startDate: START, serviceDown: 'refuse', ...over });
const emailsOf = (email: string | string[] | undefined): string[] => (email === undefined ? [] : Array.isArray(email) ? email : [email]);
const creatorOf = (email: string | string[] | undefined, createdTime: string | undefined = NEW_PROFILE): (() => Promise<IdentityCreatorRecord | null>) => async () => ({ createdTime, emails: emailsOf(email) });
const noLink = async () => null;

function logs() {
  const lines: string[] = [];
  const errors: string[] = [];
  return { lines, errors, logger: { warn: (line: string) => lines.push(line), error: (line: string) => errors.push(line) } };
}

const gate = (email: string | string[], over: Partial<IdentityGateSettings> = {}, v = verifier(), createdTime = NEW_PROFILE) =>
  evaluateIdentityGate({ settings: settings(over), verifier: v, getCreator: creatorOf(email, createdTime) });

// ---- pure gate -------------------------------------------------------------------------------------

test('pass: verified email on a new profile is allowed; audit fields are carried', async () => {
  const result = await gate(PASS_EMAIL);
  assert.equal(result.status, 'verified');
  assert.equal(result.refuse, false);
  assert.equal(result.service?.profileRef, 'audit-ref-a');
  assert.equal(result.service?.consumedAt, '2026-04-01T00:00:00Z');
  assert.match(result.line, /pass true, method stripe/);
});

test('no pass: a new profile without a pass is refused in enforce', async () => {
  const result = await gate(NO_PASS_EMAIL);
  assert.equal(result.status, 'not_verified');
  assert.equal(result.refuse, true);
});

test('profile before the start date is not gated and the service is not called', async () => {
  const v = verifier();
  const result = await gate(NO_PASS_EMAIL, {}, v, OLD_PROFILE);
  assert.equal(result.status, 'not_required');
  assert.equal(result.refuse, false);
  assert.deepEqual(v.calls, []);
});

test('createdTime exactly on the start date is gated (>=)', async () => {
  assert.equal((await gate(NO_PASS_EMAIL, { startDate: NEW_PROFILE })).status, 'not_verified');
});

test('start date unset: the gate never applies, even in enforce, and Airtable is not read', async () => {
  const v = verifier();
  let reads = 0;
  const result = await evaluateIdentityGate({ settings: settings({ startDate: undefined }), verifier: v, getCreator: async () => (reads += 1, { createdTime: NEW_PROFILE, email: NO_PASS_EMAIL }) });
  assert.equal(result.status, 'not_required');
  assert.equal(result.refuse, false);
  assert.deepEqual(v.calls, []);
  assert.equal(reads, 0);
});

test('service down: default setting (refuse) refuses in enforce with a try-again message', async () => {
  const parsed = parseIdentityGateSettings({ IDENTITY_GATE_MODE: 'enforce', IDENTITY_GATE_START_DATE: START });
  assert.equal(parsed.serviceDown, 'refuse');
  const input = { settings: parsed, verifier: verifier(), getCreator: creatorOf(DOWN_EMAIL), versionId: VERSION_ID };
  assert.equal((await evaluateIdentityGate(input)).refuse, true);
  await assert.rejects(assertIdentityGate(input), (error: any) => error.code === 'IDENTITY_SERVICE_DOWN' && /try again later/i.test(error.message));
});

test('service down: allow_and_log allows and logs', async () => {
  const { lines, logger } = logs();
  const result = await assertIdentityGate({ settings: settings({ serviceDown: 'allow_and_log' }), verifier: verifier(), getCreator: creatorOf(DOWN_EMAIL), versionId: VERSION_ID, logger });
  assert.equal(result.status, 'unknown_service_down');
  assert.equal(result.refuse, false);
  assert.equal(JSON.parse(lines[0]!).event, 'identity_gate_service_down_allowed');
});

test('enforced=false: the service is not enforcing, nothing is refused, and the line says so', async () => {
  const result = await gate(NOT_ENFORCED_EMAIL);
  assert.equal(result.status, 'service_not_enforcing');
  assert.equal(result.refuse, false);
  assert.equal(result.wouldRefuse, false);
  assert.match(result.line, /service not enforcing \(mode=test\)/);
});

test('no creator link: allowed and logged in enforce and shadow, never refused', async () => {
  const run = async (over: Partial<IdentityGateSettings>) => {
    const log = logs();
    const r = await assertIdentityGate({ settings: settings(over), verifier: verifier(), getCreator: noLink, versionId: VERSION_ID, logger: log.logger });
    return { r, log };
  };
  const enforce = await run({});
  assert.equal(enforce.r.status, 'unknown_no_creator');
  assert.equal(enforce.r.refuse, false);
  assert.equal(JSON.parse(enforce.log.lines[0]!).event, 'identity_gate_no_creator_allowed');
  const shadow = await run({ mode: 'shadow' });
  assert.equal(shadow.r.refuse, false);
  assert.equal(JSON.parse(shadow.log.lines[0]!).event, 'identity_gate_no_creator_allowed');
});

test('empty email + new creator: enforce refuses with the staff message, shadow logs would-refuse with a reason', async () => {
  const input = { verifier: verifier(), getCreator: creatorOf(undefined), versionId: VERSION_ID };
  await assert.rejects(assertIdentityGate({ settings: settings(), ...input }), (e: any) => e.code === 'IDENTITY_NO_PRIMARY_EMAIL' && /link a Primary/.test(e.message) && /this creator only/.test(e.message) && /more than one creator/.test(e.message));
  const log = logs();
  const out = await assertIdentityGate({ settings: settings({ mode: 'shadow' }), ...input, logger: log.logger });
  assert.equal(out.refuse, false);
  assert.equal(out.status, 'no_primary_email_new_creator');
  assert.deepEqual(JSON.parse(log.lines[0]!), { event: 'identity_gate_would_refuse', mode: 'shadow', status: 'no_primary_email_new_creator', version_id: VERSION_ID, reason: 'no-primary-email', service_down_policy: 'refuse' });
  assert.equal((await gate([''])).status, 'no_primary_email_new_creator');
  assert.equal((await gate([' , '])).refuse, true);
});

test('empty email + old creator, or no start date: allowed', async () => {
  const old = await evaluateIdentityGate({ settings: settings(), verifier: verifier(), getCreator: creatorOf(undefined, OLD_PROFILE) });
  assert.equal(old.status, 'no_primary_email_before_start');
  assert.equal(old.refuse, false);
  assert.match(old.line, /no primary email \(before start date\)/);
  const unset = await evaluateIdentityGate({ settings: settings({ startDate: undefined }), verifier: verifier(), getCreator: creatorOf(undefined) });
  assert.equal(unset.refuse, false);
});

test('empty email + new creator during an outage: refused under enforce, and no call is made', async () => {
  const down = createMockIdentityVerifier({});
  const r = await evaluateIdentityGate({ settings: settings({ serviceDown: 'allow_and_log' }), verifier: down, getCreator: creatorOf(undefined) });
  assert.equal(r.status, 'no_primary_email_new_creator');
  assert.equal(r.refuse, true);
  assert.deepEqual(down.calls, []);
});

// ---- http client -----------------------------------------------------------------------------------

const OK_BODY = {
  status: 'verified', pass: true, method: 'stripe', name_match: 'not_checked', verified_at: '2026-04-01T00:00:00Z', consumed: true, consumed_at: '2026-04-01T00:00:00Z',
  profile_ref: 'audit-ref-a', attempts_today: 0, attempts_left: 3, mode: 'live', enforced: true, checked_at: '2026-04-02T00:00:00Z',
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const httpVerifier = (fetcher: (url: string, init: RequestInit) => Promise<Response>, timeoutMs?: number) =>
  createHttpIdentityVerifier({ baseUrl: 'https://verify.example.test/', secret: 'placeholder-secret', timeoutMs, fetcher: fetcher as unknown as typeof fetch });
const gateWith = (v: ReturnType<typeof httpVerifier>, over: Partial<IdentityGateSettings> = {}) =>
  evaluateIdentityGate({ settings: settings(over), verifier: v, getCreator: creatorOf(PASS_EMAIL) });

test('http client: POST /v1/status, lowercased email in the body only, bearer key, v1 response shape', async () => {
  let seen: { url: string; init: RequestInit } | undefined;
  const client = httpVerifier(async (url, init) => {
    seen = { url, init };
    return json(200, OK_BODY);
  });
  const result = await client.checkEmail('  Pass@Example.com ');
  assert.equal(result.pass, true);
  assert.equal(result.consumedAt, '2026-04-01T00:00:00Z');
  assert.equal(seen?.url, 'https://verify.example.test/v1/status');
  assert.equal(seen?.url.includes('example.com'), false, 'email is never in the URL');
  assert.equal(seen?.init.method, 'POST');
  assert.deepEqual(JSON.parse(String(seen?.init.body)), { email: 'pass@example.com' });
  assert.equal((seen?.init.headers as Record<string, string>).authorization, 'Bearer placeholder-secret');
  await assert.rejects(createHttpIdentityVerifier({ baseUrl: 'http://insecure.example.test', secret: 'x' }).checkEmail(PASS_EMAIL), (e: any) => e.kind === 'config');
  await assert.rejects(createHttpIdentityVerifier({}).checkEmail(PASS_EMAIL), (e: any) => e.kind === 'config');
});

test('401: a configuration error, refused under enforce with a message that is not "service down"', async () => {
  let calls = 0;
  const v = httpVerifier(async () => {
    calls += 1;
    return json(401, { error: 'unauthorized', message: 'no' });
  });
  const result = await gateWith(v);
  assert.equal(result.status, 'unknown_config_error');
  assert.equal(result.refuse, true);
  assert.equal(calls, 1, 'no retry on 401');
  assert.equal((await gateWith(v, { serviceDown: 'allow_and_log' })).refuse, true, 'config error ignores the service-down setting');
  await assert.rejects(
    assertIdentityGate({ settings: settings(), verifier: v, getCreator: creatorOf(PASS_EMAIL), versionId: VERSION_ID }),
    (e: any) => e.code === 'IDENTITY_SERVICE_CONFIG_ERROR' && /configuration/i.test(e.message) && !/service is down/i.test(e.message),
  );
  assert.equal((await gateWith(httpVerifier(async () => json(400, { error: 'bad_request', message: 'x' })))).status, 'unknown_config_error');
});

test('any 4xx (404, 403, 409, 429): no retry, refused under enforce even with allow_and_log, logged at error level', async () => {
  for (const status of [404, 403, 409, 429]) {
    let calls = 0;
    const v = httpVerifier(async () => (calls += 1, json(status, { error: 'x', message: 'x' })));
    const log = logs();
    await assert.rejects(
      assertIdentityGate({ settings: settings({ serviceDown: 'allow_and_log' }), verifier: v, getCreator: creatorOf(PASS_EMAIL), versionId: VERSION_ID, logger: log.logger }),
      (e: any) => e.code === 'IDENTITY_SERVICE_CONFIG_ERROR',
    );
    assert.equal(calls, 1, `no retry on ${status}`);
    assert.equal(log.errors.length, 1);
    assert.deepEqual(JSON.parse(log.errors[0]!), { event: 'identity_gate_caller_config_fault', http_status: status, mode: 'enforce', version_id: VERSION_ID });
    assert.equal(JSON.stringify(log.errors).includes('example.com'), false);
  }
  // Shadow: logged, nothing refused.
  const shadow = logs();
  const out = await assertIdentityGate({ settings: settings({ mode: 'shadow' }), verifier: httpVerifier(async () => json(404, {})), getCreator: creatorOf(PASS_EMAIL), versionId: VERSION_ID, logger: shadow.logger });
  assert.equal(out.refuse, false);
  assert.equal(shadow.errors.length, 1);
});

test('200 with a non-boolean pass or enforced is service down; other missing fields are tolerated', async () => {
  assert.equal((await gateWith(httpVerifier(async () => json(200, { ...OK_BODY, pass: 'true' })))).status, 'unknown_service_down');
  assert.equal((await gateWith(httpVerifier(async () => json(200, { ...OK_BODY, enforced: 1 })))).status, 'unknown_service_down');
  assert.equal((await gateWith(httpVerifier(async () => new Response('not json', { status: 200 })))).status, 'unknown_service_down');
  const lean = await gateWith(httpVerifier(async () => json(200, { pass: true, enforced: true })));
  assert.equal(lean.status, 'verified');
});

// ---- several emails on the creator record ------------------------------------------------------------

test('several emails: only the second has a pass -> pass', async () => {
  const v = verifier();
  const r = await gate([NO_PASS_EMAIL, PASS_EMAIL], {}, v);
  assert.equal(r.status, 'verified');
  assert.equal(r.refuse, false);
  assert.deepEqual(v.calls, [NO_PASS_EMAIL, PASS_EMAIL]);
});

test('several emails: one enforced, none passing -> refuse under enforce; none enforced -> service not enforcing', async () => {
  const v = createMockIdentityVerifier({
    'a@example.com': verificationFixture({ pass: false, enforced: false, status: 'none', method: null }),
    'b@example.com': verificationFixture({ pass: false, enforced: true, status: 'none', method: null }),
  });
  const r = await gate(['a@example.com', 'b@example.com'], {}, v);
  assert.equal(r.status, 'not_verified');
  assert.equal(r.refuse, true);
  assert.equal(r.service?.enforced, true);
  const none = createMockIdentityVerifier({ 'a@example.com': verificationFixture({ pass: false, enforced: false, mode: 'test' }), 'b@example.com': verificationFixture({ pass: false, enforced: false, mode: 'test' }) });
  const n = await gate(['a@example.com', 'b@example.com'], {}, none);
  assert.equal(n.status, 'service_not_enforcing');
  assert.equal(n.refuse, false);
});

test('several emails: one down and another with a pass -> pass', async () => {
  const r = await gate([DOWN_EMAIL, PASS_EMAIL]);
  assert.equal(r.status, 'verified');
  assert.equal(r.refuse, false);
});

test('several emails: one down and none passing -> the outage rule', async () => {
  const refuse = await gate([DOWN_EMAIL, NO_PASS_EMAIL]);
  assert.equal(refuse.status, 'unknown_service_down');
  assert.equal(refuse.refuse, true);
  const allow = await gate([NO_PASS_EMAIL, DOWN_EMAIL], { serviceDown: 'allow_and_log' });
  assert.equal(allow.status, 'unknown_service_down');
  assert.equal(allow.refuse, false);
  const shadow = logs();
  const out = await assertIdentityGate({ settings: settings({ mode: 'shadow' }), verifier: verifier(), getCreator: creatorOf([DOWN_EMAIL, NO_PASS_EMAIL]), versionId: VERSION_ID, logger: shadow.logger });
  assert.equal(out.refuse, false);
  assert.equal(JSON.parse(shadow.lines[0]!).event, 'identity_gate_would_refuse');
});

test('duplicates, case and comma-joined values fold to one call each', async () => {
  const v = verifier();
  const r = await gate(['  NoPass@Example.com', 'nopass@example.com ', 'NOPASS@EXAMPLE.COM, other-nopass@example.com'], {}, v);
  void r;
  assert.deepEqual(v.calls, [NO_PASS_EMAIL, 'other-nopass@example.com']);
  assert.deepEqual(normalizeEmails([' A@Example.com,b@example.com', 'a@example.com', '', ' ']), ['a@example.com', 'b@example.com']);
});

test('more than 5 emails: only 5 calls', async () => {
  const many = ['1', '2', '3', '4', '5', '6', '7'].map((n) => `n${n}@example.com`);
  const v = createMockIdentityVerifier(Object.fromEntries(many.map((e) => [e, verificationFixture({ pass: false })])));
  const r = await gate(many, {}, v);
  assert.equal(v.calls.length, 5);
  assert.deepEqual(v.calls, many.slice(0, 5));
  assert.equal(r.emailsChecked, 5);
  assert.equal(r.status, 'not_verified');
});

test('5xx: one retry, then service down; a 5xx then a good answer succeeds; a network error is retried once', async () => {
  let calls = 0;
  const down = await gateWith(httpVerifier(async () => (calls += 1, json(502, { error: 'stripe_unavailable', message: 'x' }))));
  assert.equal(calls, 2);
  assert.equal(down.status, 'unknown_service_down');
  assert.equal(down.refuse, true);

  let n = 0;
  assert.equal((await gateWith(httpVerifier(async () => (n += 1, n === 1 ? json(500, { error: 'internal', message: 'x' }) : json(200, OK_BODY))))).status, 'verified');
  assert.equal(n, 2);

  let net = 0;
  const networkOnce = httpVerifier(async () => {
    net += 1;
    if (net === 1) throw new TypeError('fetch failed');
    return json(200, OK_BODY);
  });
  assert.equal((await gateWith(networkOnce)).status, 'verified');
});

test('timeout: service down without a retry; unreadable or partial body: service down', async () => {
  let calls = 0;
  const slow = httpVerifier(
    (_url, init) => {
      calls += 1;
      return new Promise<Response>((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(init.signal?.reason)));
    },
    20,
  );
  const result = await gateWith(slow);
  assert.equal(result.status, 'unknown_service_down');
  assert.equal(result.refuse, true);
  assert.equal(calls, 1);
  assert.equal((await gateWith(httpVerifier(async () => new Response('<html>', { status: 200 })))).status, 'unknown_service_down');
  assert.equal((await gateWith(httpVerifier(async () => json(200, { status: 'verified' })))).status, 'unknown_service_down');
});

// ---- settings and switch ---------------------------------------------------------------------------

test('settings default to off, refuse, allow_and_log and no start date; bad values fall back', () => {
  assert.deepEqual(parseIdentityGateSettings({}), { mode: 'off', serviceDown: 'refuse' });
  assert.deepEqual(
    parseIdentityGateSettings({ IDENTITY_GATE_MODE: 'ENFORCE ', IDENTITY_GATE_START_DATE: '2026-01-01T00:00:00Z', IDENTITY_GATE_SERVICE_DOWN: 'allow_and_log' }),
    { mode: 'enforce', serviceDown: 'allow_and_log', startDate: '2026-01-01T00:00:00Z' },
  );
  assert.deepEqual(parseIdentityGateSettings({ IDENTITY_GATE_MODE: 'on', IDENTITY_GATE_START_DATE: 'not a date', IDENTITY_GATE_SERVICE_DOWN: 'x' }), { mode: 'off', serviceDown: 'refuse' });
});

test('switch off: nothing is read, checked or refused', async () => {
  const v = verifier();
  let reads = 0;
  const result = await assertIdentityGate({ settings: settings({ mode: 'off' }), verifier: v, getCreator: async () => (reads += 1, null), versionId: VERSION_ID });
  assert.equal(result.status, 'gate_off');
  assert.equal(result.refuse, false);
  assert.deepEqual(v.calls, []);
  assert.equal(reads, 0);
});

test('shadow: logs a would-refuse line and refuses nothing (no pass, and service down); no email in a log line', async () => {
  const noPass = logs();
  const a = await assertIdentityGate({ settings: settings({ mode: 'shadow' }), verifier: verifier(), getCreator: creatorOf(NO_PASS_EMAIL), versionId: VERSION_ID, logger: noPass.logger });
  assert.equal(a.refuse, false);
  assert.equal(a.wouldRefuse, true);
  assert.deepEqual(JSON.parse(noPass.lines[0]!), { event: 'identity_gate_would_refuse', mode: 'shadow', status: 'not_verified', service_down_policy: 'refuse', version_id: VERSION_ID });

  const down = logs();
  const b = await assertIdentityGate({ settings: settings({ mode: 'shadow' }), verifier: verifier(), getCreator: creatorOf(DOWN_EMAIL), versionId: VERSION_ID, logger: down.logger });
  assert.equal(b.refuse, false);
  assert.equal(JSON.parse(down.lines[0]!).event, 'identity_gate_would_refuse');
  assert.equal(JSON.parse(down.lines[0]!).status, 'unknown_service_down');

  const pass = logs();
  await assertIdentityGate({ settings: settings({ mode: 'shadow' }), verifier: verifier(), getCreator: creatorOf(PASS_EMAIL), versionId: VERSION_ID, logger: pass.logger });
  assert.deepEqual(pass.lines, []);
  assert.equal(JSON.stringify([...noPass.lines, ...down.lines]).includes('example.com'), false);
});

test('enforce refuses a missing pass with IDENTITY_PASS_REQUIRED', async () => {
  await assert.rejects(assertIdentityGate({ settings: settings(), verifier: verifier(), getCreator: creatorOf(NO_PASS_EMAIL), versionId: VERSION_ID }), (error: any) => error.code === 'IDENTITY_PASS_REQUIRED');
});

// ---- tools: approval paths and the review-context status line ----------------------------------------

function harness() {
  const handlers = new Map<string, ToolHandler>();
  const server = {
    registerTool(name: string, _config: unknown, handler: ToolHandler) {
      handlers.set(name, handler);
    },
    tool(name: string, ...args: unknown[]) {
      handlers.set(name, args.at(-1) as ToolHandler);
    },
  } as unknown as McpServer;
  return { server, handlers };
}

function payload(result: ToolResult | undefined) {
  assert.ok(result);
  return JSON.parse(result.content[0]?.text ?? '{}') as { ok: boolean; data?: any; error?: any };
}

type CreatorSpec = IdentityCreatorRecord | null | 'lookup_fails';

function fakeAirtable(creator: CreatorSpec, extraAsset: Record<string, unknown> = {}) {
  const writes: unknown[] = [];
  const asset = { assetId: ASSET_ID, marketplaceStatus: '3️⃣Published🚀', creatorRecordId: creator === null ? undefined : 'rec_creator_fixture', ...extraAsset };
  const client = {
    getScopedVersion: async () => ({ version, asset }),
    getReviewContext: async () => ({ versionId: VERSION_ID, asset, version, canAssign: false, canReview: true, canPublish: false, isAssignedToCurrentReviewer: true, checklistProgress: {} }),
    getCreatorRecord: async (id: string | undefined) => {
      if (creator === 'lookup_fails') throw new Error('airtable read failed');
      return id ? creator : null;
    },
    readSelectChoices: async () => ({ status: 'unavailable', reason: 'missing_scope', message: 'fixture' }),
    requireAssignedVersion: async () => version,
    updateVersionReview: async (id: string, input: unknown) => {
      writes.push([id, input]);
      return { ...version, ...(input as object) };
    },
  } as unknown as AirtableClient;
  return { client, writes };
}

function wire(creator: CreatorSpec, gateSettings: IdentityGateSettings, extraAsset: Record<string, unknown> = {}) {
  const airtable = fakeAirtable(creator, extraAsset);
  const h = harness();
  const log = logs();
  registerTools(h.server, () => airtable.client, () => reviewer, { identityGate: { settings: gateSettings, verifier: verifier(), logger: log.logger } });
  return { ...h, writes: airtable.writes, log };
}

const creator = (email: string | string[] | undefined, createdTime = NEW_PROFILE): IdentityCreatorRecord => ({ emails: emailsOf(email), createdTime });
const approve = (w: ReturnType<typeof wire>) => w.handlers.get('template_review_approve_version')?.({ version_id: VERSION_ID }).then(payload);

test('approve_version in enforce: no pass writes nothing; pass writes', async () => {
  const refused = wire(creator(NO_PASS_EMAIL), settings());
  const out = await approve(refused);
  assert.equal(out?.error.code, 'IDENTITY_PASS_REQUIRED');
  assert.deepEqual(refused.writes, []);

  const allowed = wire(creator(PASS_EMAIL), settings());
  assert.equal((await approve(allowed))?.ok, true);
  assert.equal(allowed.writes.length, 1);
});

test('approve_version with the service down, enforce, default setting: refused, nothing written; allow_and_log approves and logs', async () => {
  const parsed = parseIdentityGateSettings({ IDENTITY_GATE_MODE: 'enforce', IDENTITY_GATE_START_DATE: START });
  const w = wire(creator(DOWN_EMAIL), parsed);
  assert.equal((await approve(w))?.error.code, 'IDENTITY_SERVICE_DOWN');
  assert.deepEqual(w.writes, []);

  const lenient = wire(creator(DOWN_EMAIL), settings({ serviceDown: 'allow_and_log' }));
  assert.equal((await approve(lenient))?.ok, true);
  assert.equal(lenient.writes.length, 1);
  assert.equal(lenient.log.lines.length, 1);
});

test('approve_version with no creator link: allowed and logged; empty email on a new creator refuses; old creator allowed', async () => {
  const allowed = wire(null, settings());
  assert.equal((await approve(allowed))?.ok, true);
  assert.equal(JSON.parse(allowed.log.lines[0]!).event, 'identity_gate_no_creator_allowed');

  const refused = wire(creator(undefined), settings());
  assert.equal((await approve(refused))?.error.code, 'IDENTITY_NO_PRIMARY_EMAIL');
  assert.deepEqual(refused.writes, []);

  assert.equal((await approve(wire(creator(undefined, OLD_PROFILE), settings())))?.ok, true);
});

test('approve_version in shadow approves and logs the would-refuse line; off approves silently', async () => {
  const shadow = wire(creator(NO_PASS_EMAIL), settings({ mode: 'shadow' }));
  assert.equal((await approve(shadow))?.ok, true);
  assert.equal(shadow.writes.length, 1);
  assert.equal(JSON.parse(shadow.log.lines[0]!).event, 'identity_gate_would_refuse');

  const off = wire(creator(NO_PASS_EMAIL), settings({ mode: 'off' }));
  assert.equal((await approve(off))?.ok, true);
  assert.deepEqual(off.log.lines, []);
});

test('approve_version for a profile before the start date is not gated', async () => {
  assert.equal((await approve(wire(creator(NO_PASS_EMAIL, OLD_PROFILE), settings())))?.ok, true);
});

test('complete_publishing with approve_version=true is gated the same way', async () => {
  const w = wire(creator(NO_PASS_EMAIL), settings(), { primaryTagIds: ['rec_tag'] });
  const out = payload(await w.handlers.get('template_review_complete_publishing')?.({ version_id: VERSION_ID, release_date_local: '2026-05-01', approve_version: true }));
  assert.equal(out.error.code, 'IDENTITY_PASS_REQUIRED');
  assert.deepEqual(w.writes, []);
});

test('review context renders each identity status line, in every form', async () => {
  const cases: Array<[string, CreatorSpec, IdentityGateSettings, string]> = [
    ['gate_off', creator(PASS_EMAIL), settings({ mode: 'off' }), 'Identity pass: gate off'],
    ['not_required', creator(PASS_EMAIL, OLD_PROFILE), settings(), 'Identity pass: not required (before start date'],
    ['not_required', creator(PASS_EMAIL), settings({ startDate: undefined }), 'Identity pass: not required'],
    ['verified', creator(PASS_EMAIL), settings(), 'Identity pass: verified'],
    ['not_verified', creator(NO_PASS_EMAIL), settings(), 'Identity pass: not verified'],
    ['service_not_enforcing', creator(NOT_ENFORCED_EMAIL), settings(), 'Identity pass: service not enforcing (mode=test)'],
    ['unknown_service_down', creator(DOWN_EMAIL), settings(), 'Identity pass: unknown (service down)'],
    ['unknown_config_error', creator(CONFIG_EMAIL), settings(), 'Identity pass: unknown (service configuration problem'],
    ['unknown_no_creator', null, settings(), 'Identity pass: unknown (no creator record)'],
    ['no_primary_email_new_creator', creator(undefined), settings(), 'Identity pass: no primary email (new creator)'],
    ['no_primary_email_before_start', creator(undefined, OLD_PROFILE), settings(), 'Identity pass: no primary email (before start date)'],
    ['unknown_creator_lookup_failed', 'lookup_fails', settings(), 'Identity pass: unknown (creator record could not be read)'],
  ];
  for (const [status, spec, gateSettings, line] of cases) {
    const w = wire(spec, gateSettings);
    for (const args of [{}, { compact: true }, { summary: true }]) {
      const out = payload(await w.handlers.get('template_review_get_review_context')?.({ version_id: VERSION_ID, ...args }));
      const shown = out.data.context.identityVerification;
      assert.equal(shown.status, status);
      assert.ok(shown.line.startsWith(line), `${shown.line} should start with ${line}`);
    }
  }
  // The verified line lists the service fields, including the audit profile_ref and consumed_at.
  const verified = payload(await wire(creator(PASS_EMAIL), settings()).handlers.get('template_review_get_review_context')?.({ version_id: VERSION_ID }));
  assert.match(verified.data.context.identityVerification.line, /method stripe.*verified_at 2026-04-01.*consumed true.*consumed_at 2026-04-01.*profile_ref audit-ref-a.*enforced true/);
  // Every status in the table has a line.
  for (const status of Object.keys(IDENTITY_STATUS_LINES) as IdentityStatus[]) assert.ok(IDENTITY_STATUS_LINES[status].startsWith('Identity pass:'));
});
