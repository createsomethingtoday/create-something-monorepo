import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { AirtableClient } from '../src/airtable.js';
import type { ReviewerProfile } from '../src/reviewer-directory.js';
import { TABLE_IDS } from '../src/schema.js';
import { clearSelectChoicesCache, parseSelectChoices, SELECT_CHOICES_TTL_MS } from '../src/select-choices.js';
import { registerTools } from '../src/tools.js';
import { fixtureAsset, fixtureVersion, FIXTURE_VERSION_ID } from './fixtures/answer-size.js';

type Payload = { ok: boolean; data?: Record<string, any>; error?: { code?: string; message?: string; details?: any } };

const reviewer: ReviewerProfile = {
  accountId: 'acct_eval',
  airtableCollaboratorId: 'usr_eval_reviewer',
  email: 'reviewer@example.com',
  name: 'Eval Reviewer',
  lane: 'wf-template-review-eval',
};

const REJECT_FIELD = '🚩Rejection Reason';

/** An invented schema answer: the three template tables with select fields, and one table that must be ignored. */
function schemaBody(rejectChoices: string[] = ['Reason A', 'Reason B']) {
  return {
    tables: [
      {
        id: TABLE_IDS.assetVersions,
        name: 'Versions',
        fields: [
          { id: 'fldReject00000001', name: REJECT_FIELD, type: 'singleSelect', options: { choices: rejectChoices.map((name, index) => ({ id: `selReject${index}`, name, color: 'red' })) } },
          { id: 'fldNotes000000001', name: 'Notes', type: 'multilineText' },
        ],
      },
      {
        id: TABLE_IDS.assets,
        name: 'Assets',
        fields: [{ id: 'fldTags000000001', name: 'Tags', type: 'multipleSelects', options: { choices: [{ id: 'selTag0', name: 'Tag A' }] } }],
      },
      { id: TABLE_IDS.reviewerVotes, name: 'Votes', fields: [{ id: 'fldVote00000001', name: 'Vote', type: 'singleSelect', options: { choices: [{ id: 'selVote0', name: 'Yes' }] } }] },
    ],
  };
}

function schemaFetch(respond: () => Response | Promise<Response>) {
  const calls: Array<{ url: string; auth: string | null }> = [];
  const fetchFn = (async (input: unknown, init?: RequestInit) => {
    calls.push({ url: String(input), auth: new Headers(init?.headers).get('Authorization') });
    return respond();
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => clearSelectChoicesCache());

test('parseSelectChoices keeps only select fields of the three template tables', () => {
  const fields = parseSelectChoices(schemaBody())!;
  assert.deepEqual(fields.map((field) => [field.table, field.field, field.type]), [
    ['versions', REJECT_FIELD, 'singleSelect'],
    ['assets', 'Tags', 'multipleSelects'],
  ]);
  assert.deepEqual(fields[0].choices.map((choice) => choice.name), ['Reason A', 'Reason B']);
  assert.equal(parseSelectChoices({}), null);
});

test('readSelectChoices reads the base schema with the token, then serves the cache until it expires', async () => {
  const { fetchFn, calls } = schemaFetch(() => json(schemaBody()));
  const client = new AirtableClient({ apiKey: 'fixture-token', baseId: 'appFixture', fetchFn });
  let clock = 1_000;
  const first = await client.readSelectChoices(() => clock);
  assert.equal(first.status, 'ok');
  assert.equal(first.status === 'ok' && first.cached, false);
  assert.equal(calls[0].url, 'https://api.airtable.com/v0/meta/bases/appFixture/tables');
  assert.equal(calls[0].auth, 'Bearer fixture-token');
  clock += 60_000;
  const second = await client.readSelectChoices(() => clock);
  assert.equal(second.status === 'ok' && second.cached, true);
  assert.equal(calls.length, 1);
  clock += SELECT_CHOICES_TTL_MS;
  await client.readSelectChoices(() => clock);
  assert.equal(calls.length, 2, 'the cache expires');
});

// SCOPE_ERROR is an INVENTED fixture: its type and message were not seen from Airtable. It stands in for any refusal whose
// error text names a missing scope. Do not read it as the text Airtable sends. NON_SCOPE_ERROR uses the error type seen in
// production; its message is also made up.
const SCOPE_ERROR = { error: { type: 'INVALID_PERMISSIONS', message: 'The token is missing the required scope schema.bases:read for this base.' } };
const NON_SCOPE_ERROR = { error: { type: 'INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND', message: 'Invalid permissions, or the requested model was not found.' } };

test('a 403 whose Airtable error names a missing scope is missing_scope, with the Airtable error kept', async () => {
  for (const status of [401, 403]) {
    clearSelectChoicesCache();
    const { fetchFn, calls } = schemaFetch(() => json(SCOPE_ERROR, status));
    const client = new AirtableClient({ apiKey: 'fixture-token', fetchFn });
    const result = await client.readSelectChoices();
    assert.equal(result.status, 'unavailable');
    assert.ok(result.status === 'unavailable');
    assert.equal(result.reason, 'missing_scope');
    assert.match(result.message, /schema\.bases:read/);
    assert.equal(result.http_status, status);
    assert.deepEqual(result.airtable_error, { type: 'INVALID_PERMISSIONS', message: SCOPE_ERROR.error.message });
    await client.readSelectChoices();
    assert.equal(calls.length, 2, 'a failure is not cached');
  }
});

test('a 403 that is not a scope error names the Airtable error type, keeps its message, and does not say to add a scope', async () => {
  const client = new AirtableClient({ apiKey: 'fixture-token', fetchFn: schemaFetch(() => json(NON_SCOPE_ERROR, 403)).fetchFn });
  const result = await client.readSelectChoices();
  assert.ok(result.status === 'unavailable');
  assert.equal(result.reason, 'airtable_invalid_permissions_or_model_not_found');
  assert.equal(result.http_status, 403);
  assert.deepEqual(result.airtable_error, { type: 'INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND', message: NON_SCOPE_ERROR.error.message });
  assert.match(result.message, /HTTP 403, INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND: Invalid permissions/);
  assert.match(result.message, /does not say that a scope is missing/);
  assert.doesNotMatch(result.message, /needs the schema\.bases:read/);
  assert.notEqual(result.reason, 'missing_scope');
});

test('a refusal with a plain-string error or no body still names a reason', async () => {
  const plain = await new AirtableClient({ apiKey: 'k', fetchFn: schemaFetch(() => json({ error: 'NOT_AUTHORIZED' }, 403)).fetchFn }).readSelectChoices();
  assert.ok(plain.status === 'unavailable');
  assert.equal(plain.reason, 'airtable_not_authorized');
  assert.deepEqual(plain.airtable_error, { type: 'NOT_AUTHORIZED', message: null });
  const empty = await new AirtableClient({ apiKey: 'k', fetchFn: schemaFetch(() => new Response('', { status: 401 })).fetchFn }).readSelectChoices();
  assert.ok(empty.status === 'unavailable');
  assert.equal(empty.reason, 'airtable_http_401');
  assert.deepEqual(empty.airtable_error, { type: null, message: null });
});

test('the result never carries the token value or an Authorization header, even if Airtable echoes them', async () => {
  const token = 'patFIXTUREFIXTURE.0123456789abcdef0123456789abcdef';
  const echo = { error: { type: 'AUTHENTICATION_REQUIRED', message: `Bad token ${token}; header was Bearer ${token} and Authorization: Bearer patOTHERFIXTURE123.aaaaaaaaaaaaaaaaaaaaaaaa` } };
  const result = await new AirtableClient({ apiKey: token, fetchFn: schemaFetch(() => json(echo, 401)).fetchFn }).readSelectChoices();
  const text = JSON.stringify(result);
  assert.ok(result.status === 'unavailable');
  assert.equal(text.includes(token), false);
  assert.equal(text.includes('patOTHERFIXTURE123'), false);
  assert.equal(/Bearer\s+(?!\[redacted\])/.test(text), false);
  assert.match(text, /\[redacted\]/);
  // a thrown network error that quotes the token is cleaned too
  const thrown = await new AirtableClient({ apiKey: token, fetchFn: (async () => { throw new Error(`fetch failed for ${token}`); }) as unknown as typeof fetch }).readSelectChoices();
  assert.equal(JSON.stringify(thrown).includes(token), false);
});

test('a long Airtable message is cut', async () => {
  const result = await new AirtableClient({ apiKey: 'k', fetchFn: schemaFetch(() => json({ error: { type: 'X', message: 'a'.repeat(2000) } }, 403)).fetchFn }).readSelectChoices();
  assert.ok(result.status === 'unavailable' && result.airtable_error);
  assert.ok(result.airtable_error.message!.length <= 301);
});

test('other failures are unavailable and never throw', async () => {
  const server = await new AirtableClient({ apiKey: 'k', fetchFn: schemaFetch(() => json({ error: { type: 'SERVER_ERROR', message: 'Try later.' } }, 500)).fetchFn }).readSelectChoices();
  assert.deepEqual([server.status, server.status === 'unavailable' && server.reason], ['unavailable', 'request_failed']);
  assert.ok(server.status === 'unavailable');
  assert.equal(server.airtable_error?.type, 'SERVER_ERROR');
  const network = await new AirtableClient({ apiKey: 'k', fetchFn: (async () => { throw new Error('network down'); }) as unknown as typeof fetch }).readSelectChoices();
  assert.equal(network.status === 'unavailable' && network.reason, 'request_failed');
  const odd = await new AirtableClient({ apiKey: 'k', fetchFn: schemaFetch(() => json({ nope: true })).fetchFn }).readSelectChoices();
  assert.equal(odd.status === 'unavailable' && odd.reason, 'unexpected_response');
});

function harness(client: Partial<AirtableClient>) {
  const handlers = new Map<string, (args: Record<string, unknown>) => Promise<{ content: Array<{ text?: string }> }>>();
  const descriptions = new Map<string, string>();
  const server = {
    registerTool() {},
    tool(name: string, ...args: unknown[]) {
      handlers.set(name, args.at(-1) as never);
      if (typeof args[0] === 'string') descriptions.set(name, args[0]);
    },
  } as unknown as McpServer;
  registerTools(server, () => client as AirtableClient, () => reviewer, {});
  const call = async (tool: string, args: Record<string, unknown>) => JSON.parse((await handlers.get(tool)!(args)).content[0]?.text ?? '{}') as Payload;
  return { call, descriptions };
}

/** A client whose schema read comes from a fetch stub, so the tools go through the real read and cache. */
function clientWithSchema(respond: () => Response | Promise<Response>) {
  const { fetchFn, calls } = schemaFetch(respond);
  const real = new AirtableClient({ apiKey: 'fixture-token', baseId: 'appFixture', fetchFn });
  const writes: Array<Record<string, unknown>> = [];
  let stored = fixtureVersion({});
  const client = {
    readSelectChoices: real.readSelectChoices.bind(real),
    requireAssignedVersion: async () => stored,
    getAssetById: async () => fixtureAsset(),
    getScopedVersion: async () => ({ version: stored, asset: fixtureAsset() }),
    updateVersionReview: async (_id: string, input: Record<string, unknown>) => {
      writes.push(input);
      stored = fixtureVersion({ reviewStatus: String(input.review_status ?? ''), rejectionFeedback: String(input.rejection_feedback ?? '') });
      return stored;
    },
  } as unknown as Partial<AirtableClient>;
  return { client, writes, calls };
}

test('get_field_map returns the select choices from the base schema, with the field map', async () => {
  const { client } = clientWithSchema(() => json(schemaBody()));
  const payload = await harness(client).call('template_review_get_field_map', {});
  assert.equal(payload.ok, true);
  assert.ok(payload.data!.confirmed, 'the field map is still returned');
  const choices = payload.data!.select_choices;
  assert.equal(choices.status, 'ok');
  const reject = choices.fields.find((field: any) => field.table === 'versions' && field.field === REJECT_FIELD);
  assert.deepEqual(reject.choices.map((choice: any) => choice.name), ['Reason A', 'Reason B']);
  assert.ok(choices.fields.some((field: any) => field.table === 'assets' && field.type === 'multipleSelects'));
});

test('get_field_map says select_choices is unavailable and why when the token is refused', async () => {
  const { client } = clientWithSchema(() => json(NON_SCOPE_ERROR, 403));
  const payload = await harness(client).call('template_review_get_field_map', {});
  assert.equal(payload.ok, true);
  assert.ok(payload.data!.confirmed);
  assert.equal(payload.data!.select_choices.status, 'unavailable');
  assert.equal(payload.data!.select_choices.reason, 'airtable_invalid_permissions_or_model_not_found');
  assert.equal(payload.data!.select_choices.airtable_error.type, 'INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND');
  assert.doesNotMatch(payload.data!.select_choices.message, /needs the schema\.bases:read/);

  const scoped = clientWithSchema(() => json(SCOPE_ERROR, 403));
  const named = await harness(scoped.client).call('template_review_get_field_map', {});
  assert.equal(named.data!.select_choices.reason, 'missing_scope');
  assert.match(named.data!.select_choices.message, /schema\.bases:read/);
});

test('reject_version refuses an unknown reason before the write and lists the valid values', async () => {
  const { client, writes } = clientWithSchema(() => json(schemaBody()));
  const payload = await harness(client).call('template_review_reject_version', { version_id: FIXTURE_VERSION_ID, reject_reason: 'Reason C', rejection_feedback: 'Text.' });
  assert.equal(payload.ok, false);
  assert.equal(payload.error!.code, 'INVALID_REJECT_REASON');
  assert.match(payload.error!.message!, /"Reason A", "Reason B"/);
  assert.match(payload.error!.message!, /Nothing was written/);
  assert.deepEqual(payload.error!.details.valid_values, ['Reason A', 'Reason B']);
  assert.equal(writes.length, 0);
});

test('reject_version writes a valid reason and reports the check', async () => {
  const { client, writes } = clientWithSchema(() => json(schemaBody()));
  const payload = await harness(client).call('template_review_reject_version', { version_id: FIXTURE_VERSION_ID, reject_reason: 'Reason B', rejection_feedback: 'Text.' });
  assert.equal(payload.ok, true, JSON.stringify(payload.error));
  assert.equal(writes.length, 1);
  assert.equal(writes[0].reject_reason, 'Reason B');
  assert.deepEqual(payload.data!.reject_reason_check, { status: 'valid' });
});

test('with the schema read refused, reject_version still writes and says the choices are unavailable', async () => {
  const { client, writes } = clientWithSchema(() => json(NON_SCOPE_ERROR, 403));
  const payload = await harness(client).call('template_review_reject_version', { version_id: FIXTURE_VERSION_ID, reject_reason: 'Anything', rejection_feedback: 'Text.' });
  assert.equal(payload.ok, true, JSON.stringify(payload.error));
  assert.equal(writes.length, 1, 'the write is not refused on that ground');
  assert.equal(payload.data!.reject_reason_check.status, 'unavailable');
  assert.equal(payload.data!.reject_reason_check.reason, 'airtable_invalid_permissions_or_model_not_found');
  assert.equal(payload.data!.reject_reason_check.airtable_error.type, 'INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND');
});

test('a schema without the Rejection Reason field is unavailable, not a refusal', async () => {
  const { client, writes } = clientWithSchema(() => json({ tables: [{ id: TABLE_IDS.assetVersions, name: 'Versions', fields: [] }] }));
  const payload = await harness(client).call('template_review_reject_version', { version_id: FIXTURE_VERSION_ID, reject_reason: 'Anything', rejection_feedback: 'Text.' });
  assert.equal(payload.ok, true);
  assert.equal(writes.length, 1);
  assert.equal(payload.data!.reject_reason_check.reason, 'field_not_found');
});

test('update_version_review checks reject_reason the same way, and only when it is sent', async () => {
  const refused = clientWithSchema(() => json(schemaBody()));
  const bad = await harness(refused.client).call('template_review_update_version_review', { version_id: FIXTURE_VERSION_ID, reject_reason: 'Reason C' });
  assert.equal(bad.error?.code, 'INVALID_REJECT_REASON');
  assert.equal(refused.writes.length, 0);

  const good = clientWithSchema(() => json(schemaBody()));
  const ok = await harness(good.client).call('template_review_update_version_review', { version_id: FIXTURE_VERSION_ID, reject_reason: 'Reason A' });
  assert.equal(ok.ok, true, JSON.stringify(ok.error));
  assert.deepEqual(ok.data!.reject_reason_check, { status: 'valid' });

  const none = clientWithSchema(() => json(schemaBody()));
  const unrelated = await harness(none.client).call('template_review_update_version_review', { version_id: FIXTURE_VERSION_ID, quality_rating: 'Good' });
  assert.equal(unrelated.ok, true, JSON.stringify(unrelated.error));
  assert.equal(none.calls.length, 0, 'no schema read when reject_reason is not sent');
  assert.equal('reject_reason_check' in unrelated.data!, false);
});

test('the field map description names select_choices, the cache and the scope', () => {
  const { descriptions } = harness({});
  const text = descriptions.get('template_review_get_field_map')!;
  assert.match(text, /select_choices/);
  assert.match(text, /ten minutes/);
  assert.match(text, /airtable_error/);
  assert.match(text, /missing_scope only when Airtable's own error says a scope is missing/);
  assert.match(text, /reject_reason/);
});
