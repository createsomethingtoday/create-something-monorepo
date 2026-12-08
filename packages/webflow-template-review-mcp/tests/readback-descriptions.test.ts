import assert from 'node:assert/strict';
import test from 'node:test';

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import type { AirtableClient } from '../src/airtable.js';
import { deploymentInfo } from '../src/deployment-info.js';
import type { ReviewerProfile } from '../src/reviewer-directory.js';
import { registerTools } from '../src/tools.js';
import { fixtureAsset, fixtureVersion, FIXTURE_VERSION_ID } from './fixtures/answer-size.js';

type ToolResult = { content: Array<{ type?: string; text?: string }>; isError?: boolean };
type ToolHandler = (args: Record<string, unknown>) => Promise<ToolResult>;
type Payload = { ok: boolean; data?: Record<string, any>; error?: { code?: string; message?: string } };

const reviewer: ReviewerProfile = {
  accountId: 'acct_eval',
  airtableCollaboratorId: 'usr_eval_reviewer',
  email: 'reviewer@example.com',
  name: 'Eval Reviewer',
  lane: 'wf-template-review-eval',
};

function harness(client: Partial<AirtableClient>, runtimeConfig: Parameters<typeof registerTools>[3] = {}) {
  const handlers = new Map<string, ToolHandler>();
  const descriptions = new Map<string, string>();
  const schemas = new Map<string, Record<string, { description?: string }>>();
  const server = {
    registerTool(name: string, config: { description?: string }, handler: ToolHandler) {
      handlers.set(name, handler);
      descriptions.set(name, config.description ?? '');
    },
    tool(name: string, ...args: unknown[]) {
      handlers.set(name, args.at(-1) as ToolHandler);
      if (typeof args[0] === 'string') descriptions.set(name, args[0]);
      const shape = args.find((arg) => arg && typeof arg === 'object' && !Array.isArray(arg)) as Record<string, { description?: string }> | undefined;
      if (shape) schemas.set(name, shape);
    },
  } as unknown as McpServer;
  registerTools(server, () => client as AirtableClient, () => reviewer, runtimeConfig);
  const call = async (tool: string, args: Record<string, unknown>) => {
    const text = (await handlers.get(tool)!(args)).content[0]?.text ?? '{}';
    return JSON.parse(text) as Payload;
  };
  return { call, descriptions, schemas };
}

/** A client that stores the writes, so the read after the write shows them. `failReadAfterWrite` makes that read throw. */
function statefulClient(options: { failReadAfterWrite?: boolean; before?: Parameters<typeof fixtureVersion>[0] } = {}) {
  let stored = fixtureVersion(options.before ?? {});
  let written = false;
  const writes: Array<Record<string, unknown>> = [];
  const client = {
    requireAssignedVersion: async () => stored,
    getAssetById: async () => fixtureAsset(),
    getScopedVersion: async () => {
      if (written && options.failReadAfterWrite) throw new Error('airtable unavailable');
      return { version: stored, asset: fixtureAsset() };
    },
    updateVersionReview: async (_id: string, input: Record<string, unknown>) => {
      written = true;
      writes.push(input);
      stored = fixtureVersion({
        ...(options.before ?? {}),
        ...(typeof input.review_status === 'string' ? { reviewStatus: input.review_status } : {}),
        ...(typeof input.review_feedback === 'string' ? { reviewFeedback: input.review_feedback } : {}),
        ...(typeof input.rejection_feedback === 'string' ? { rejectionFeedback: input.rejection_feedback } : {}),
      });
      return stored;
    },
  } as unknown as Partial<AirtableClient>;
  return { client, writes };
}

test('set_review_status returns post_write_state with the status parts only, and keeps updated_version', async () => {
  const { client } = statefulClient();
  const payload = await harness(client).call('template_review_set_review_status', { version_id: FIXTURE_VERSION_ID, review_status: 'Admin Feedback Review' });
  assert.equal(payload.ok, true, JSON.stringify(payload.error));
  const state = payload.data!.post_write_state;
  assert.equal(state.status, 'ok');
  assert.equal(state.review_status, '👀Admin Feedback Review');
  assert.equal(state.review_status_before, '🏃🏾In Review');
  assert.equal(state.review_status_changed, true);
  assert.equal('feedback' in state, false, 'a status change alone has no feedback part');
  assert.equal((payload.data!.updated_version as Record<string, unknown>).reviewStatus, '👀Admin Feedback Review');
  assert.ok(payload.data!.reviewer && payload.data!.acting_reviewer);
});

test('a status that did not change says only that, with no feedback advice', async () => {
  const { client } = statefulClient();
  const payload = await harness(client).call('template_review_set_review_status', { version_id: FIXTURE_VERSION_ID, review_status: 'In Review' });
  const attention = payload.data!.post_write_state.attention as string[];
  assert.equal(attention.length, 1);
  assert.doesNotMatch(attention[0], /released_at|feedback/);
});

test('update_version_review shows the feedback part only when a feedback field was sent', async () => {
  const withFeedback = await harness(statefulClient().client).call('template_review_update_version_review', {
    version_id: FIXTURE_VERSION_ID,
    review_feedback: 'Fix the heading.',
  });
  assert.equal(withFeedback.ok, true, JSON.stringify(withFeedback.error));
  const state = withFeedback.data!.post_write_state;
  assert.equal(state.feedback.field_matches_sent, true);
  assert.equal(state.feedback.released_snapshot_matches_sent, 'not_tracked', 'no status was written, so no release is tracked');
  assert.equal(state.review_status_changed, false);
  assert.deepEqual(state.attention, [], 'a feedback save with no status write expects no status change');
  assert.ok(withFeedback.data!.updated_version, 'updated_version stays');

  const noFeedback = await harness(statefulClient().client).call('template_review_update_version_review', { version_id: FIXTURE_VERSION_ID, quality_rating: 'Good' });
  assert.equal(noFeedback.ok, true, JSON.stringify(noFeedback.error));
  assert.equal(noFeedback.data!.post_write_state.status, 'ok');
  assert.equal('feedback' in noFeedback.data!.post_write_state, false);

  const statusWrite = await harness(statefulClient().client).call('template_review_update_version_review', { version_id: FIXTURE_VERSION_ID, review_status: '❌Rejected', rejection_feedback: 'Does not meet the guidelines.' });
  assert.equal(statusWrite.data!.post_write_state.review_status, '❌Rejected');
  assert.equal(statusWrite.data!.post_write_state.review_status_changed, true);
  assert.equal(statusWrite.data!.post_write_state.feedback.field_matches_sent, true, 'rejection_feedback is compared with the rejection field');
});

test('update_version_review gives a second feedback field its own part', async () => {
  const { payload } = await (async () => ({
    payload: await harness(statefulClient().client).call('template_review_update_version_review', {
      version_id: FIXTURE_VERSION_ID,
      review_feedback: 'First text.',
      rejection_feedback: 'Second text.',
    }),
  }))();
  const state = payload.data!.post_write_state;
  assert.equal(state.feedback.field_matches_sent, true);
  assert.equal(state.rejection_feedback.field_matches_sent, true);
});

test('a failed second read-back stays visible under rejection_feedback instead of looking fully verified', async () => {
  const { client, writes } = statefulClient();
  let readsAfterWrite = 0;
  const base = client.getScopedVersion!.bind(client);
  const failing = {
    ...client,
    updateVersionReview: async (id: string, input: Record<string, unknown>) => {
      const result = await client.updateVersionReview!(id, input as never);
      readsAfterWrite = 0;
      return result;
    },
    getScopedVersion: async (id: string) => {
      if (writes.length > 0 && ++readsAfterWrite > 1) throw new Error('airtable unavailable');
      return base(id);
    },
  } as unknown as Partial<AirtableClient>;
  const payload = await harness(failing).call('template_review_update_version_review', {
    version_id: FIXTURE_VERSION_ID,
    review_feedback: 'First text.',
    rejection_feedback: 'Second text.',
  });
  assert.equal(payload.ok, true);
  const state = payload.data!.post_write_state;
  assert.equal(state.feedback.field_matches_sent, true);
  assert.equal(state.rejection_feedback.status, 'unavailable');
  assert.match(state.rejection_feedback.note, /The write was made/);
});

test('a failed read after a successful write keeps the write and marks the read-back unavailable', async () => {
  for (const [tool, args] of [
    ['template_review_set_review_status', { review_status: 'In Review' }],
    ['template_review_update_version_review', { review_feedback: 'Fix the heading.' }],
  ] as const) {
    const { client, writes } = statefulClient({ failReadAfterWrite: true });
    const payload = await harness(client).call(tool, { version_id: FIXTURE_VERSION_ID, ...args });
    assert.equal(payload.ok, true, `${tool}: ${JSON.stringify(payload.error)}`);
    assert.equal(writes.length, 1);
    assert.equal(payload.data!.post_write_state.status, 'unavailable');
    assert.match(payload.data!.post_write_state.note, /The write was made/);
    assert.ok(payload.data!.updated_version, 'the write result is returned');
  }
});

test('every tool whose include_record text points at post_write_state returns it, and says so in its description', () => {
  const { descriptions, schemas } = harness({} as Partial<AirtableClient>);
  const carrying = [...schemas].filter(([, shape]) => /post_write_state/.test(shape.include_record?.description ?? ''));
  assert.ok(carrying.length >= 7);
  for (const [name] of carrying) assert.match(descriptions.get(name) ?? '', /post_write_state/, `${name} names post_write_state in its description`);
  const without = [...schemas].filter(([, shape]) => shape.include_record && !/post_write_state/.test(shape.include_record.description ?? ''));
  for (const [name] of without) assert.doesNotMatch(descriptions.get(name) ?? '', /includes post_write_state/, `${name} does not return it`);
  for (const name of ['template_review_assign_self', 'template_review_unassign_self', 'template_review_assign_reviewer', 'template_review_save_agent_feedback']) {
    assert.ok(without.some(([n]) => n === name), `${name} carries the plain include_record text`);
  }
});

test('the health tool result carries the deployment, and the description says so', async () => {
  const deployment = deploymentInfo({ id: 'version-id-1', tag: '', timestamp: '2026-01-14T10:00:00Z' });
  const client = { healthCheck: async () => ({ ok: true }) } as unknown as Partial<AirtableClient>;
  const { call, descriptions } = harness(client, { getDeployment: () => deployment });
  const payload = await call('template_review_health', {});
  assert.equal(payload.data!.deployment.version_id, 'version-id-1');
  assert.match(descriptions.get('template_review_health') ?? '', /deployment: the Cloudflare version id/);
  const local = await harness(client).call('template_review_health', {});
  assert.equal('deployment' in local.data!, false, 'a runtime without version metadata adds nothing');
});

test('the reject_reason text names the route to the choices, the refusal and the unavailable case', () => {
  const { descriptions, schemas } = harness({} as Partial<AirtableClient>);
  for (const tool of ['template_review_reject_version', 'template_review_update_version_review']) {
    const text = `${descriptions.get(tool)} ${schemas.get(tool)!.reject_reason.description}`;
    assert.match(text, /Rejection Reason single select/);
    assert.match(text, /template_review_get_field_map reads them from the Airtable base schema at run time/);
    assert.match(text, /select_choices/);
    assert.match(text, /INVALID_REJECT_REASON/);
    assert.match(text, /airtable_error/);
    assert.match(text, /missing_scope only when Airtable's own error says a scope is missing/);
    assert.match(text, /reject_reason_check/);
  }
});

test('list_comments and get_ticket_thread name the empty-result fields', () => {
  const { descriptions } = harness({} as Partial<AirtableClient>, { getReviewCommentsClient: () => ({}) as never });
  const comments = descriptions.get('template_review_list_comments') ?? '';
  assert.match(comments, /empty_note/);
  assert.match(comments, /does not mean no feedback was sent/);
  const thread = descriptions.get('template_review_get_ticket_thread') ?? '';
  for (const word of ['thread_status', 'no_ticket_linked', 'review_comments_status', 'read_empty', 'empty_note']) assert.match(thread, new RegExp(word));
});

test('list_queue and my_queue name changesRequestedKind and its values', () => {
  const { descriptions, schemas } = harness({} as Partial<AirtableClient>);
  for (const tool of ['template_review_list_queue', 'template_review_my_queue']) {
    for (const text of [descriptions.get(tool) ?? '', schemas.get(tool)!.status.description ?? '']) {
      assert.match(text, /changesRequestedKind/);
      assert.match(text, /changes_requested/);
      assert.match(text, /response_to_review/);
    }
  }
});

test('complete_admin_template description names the Template only readback, so it can be found from the tool list', () => {
  const { descriptions } = harness({});
  const description = descriptions.get('template_review_complete_admin_template') ?? '';
  assert.match(description, /sent_template_only/);
  assert.match(description, /template_review_prepare_admin_template_verify/);
});
