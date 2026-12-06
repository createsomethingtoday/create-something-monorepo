import assert from 'node:assert/strict';
import test from 'node:test';

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { toQueueItem, type AirtableClient } from '../src/airtable.js';
import { deploymentInfo } from '../src/deployment-info.js';
import { precheckFeedbackText } from '../src/feedback-precheck.js';
import type { ReviewCommentsClient } from '../src/review-comments.js';
import type { ReviewerProfile } from '../src/reviewer-directory.js';
import { registerTools } from '../src/tools.js';
import { unusedStylesCheckState, unusedStylesEvidence } from '../src/validation.js';
import { fixtureAsset, fixtureVersion, FIXTURE_VERSION_ID } from './fixtures/answer-size.js';

type ToolResult = { content: Array<{ type?: string; text?: string }>; isError?: boolean };
type ToolHandler = (args: Record<string, unknown>) => Promise<ToolResult>;
type Payload = { ok: boolean; data?: Record<string, any>; error?: { code?: string; message?: string; details?: Record<string, unknown> } };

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
  const server = {
    registerTool(name: string, config: { description?: string }, handler: ToolHandler) {
      handlers.set(name, handler);
      descriptions.set(name, config.description ?? '');
    },
    tool(name: string, ...args: unknown[]) {
      handlers.set(name, args.at(-1) as ToolHandler);
      if (typeof args[0] === 'string') descriptions.set(name, args[0]);
    },
  } as unknown as McpServer;
  registerTools(server, () => client as AirtableClient, () => reviewer, runtimeConfig);
  const call = async (tool: string, args: Record<string, unknown>) => {
    const result = (await handlers.get(tool)?.(args))!;
    const text = result.content[0]?.text ?? '{}';
    return { payload: JSON.parse(text) as Payload, bytes: Buffer.byteLength(text, 'utf8') };
  };
  return { call, descriptions };
}

function readClient(versionOverrides = {}) {
  const version = fixtureVersion(versionOverrides);
  const writes: Array<Record<string, unknown>> = [];
  const client = {
    requireAssignedVersion: async () => version,
    getScopedVersion: async () => ({ version, asset: fixtureAsset() }),
    getVersionById: async () => version,
    getAssetById: async () => fixtureAsset(),
    updateVersionReview: async (_id: string, input: Record<string, unknown>) => {
      writes.push(input);
      return fixtureVersion({ ...versionOverrides, ...(typeof input.review_status === 'string' ? { reviewStatus: input.review_status } : {}) });
    },
    getReviewContext: async () => ({
      versionId: version.versionId,
      assetId: version.assetId,
      templateName: 'Northwind',
      reviewOwner: version.reviewOwner,
      reviewStatus: version.reviewStatus,
      reviewFeedback: version.reviewFeedback,
      reviewChecklist: version.reviewChecklist,
      publishingChecklist: version.publishingChecklist,
      checklistProgress: { review: { checked: 16, total: 24 }, publishing: { checked: 6, total: 9 } },
      canAssign: false,
      canReview: true,
      canPublish: false,
      isAssignedToCurrentReviewer: true,
      currentReviewer: version.reviewOwner,
      asset: fixtureAsset(),
      version,
    }),
  } as unknown as Partial<AirtableClient>;
  return { client, writes };
}

test('compact get_version and get_review_context are small, carry the triage fields, and leave the default answer unchanged', async () => {
  const { call } = harness(readClient().client);
  const full = await call('template_review_get_version', { version_id: FIXTURE_VERSION_ID });
  const compact = await call('template_review_get_version', { version_id: FIXTURE_VERSION_ID, compact: true });
  assert.equal(compact.payload.ok, true, JSON.stringify(compact.payload.error));
  const row = compact.payload.data!.version as Record<string, any>;
  assert.equal(row.compact, true);
  assert.equal(row.version_id, FIXTURE_VERSION_ID);
  assert.ok('review_status' in row && 'review_owner' in row && 'decision' in row && 'urls' in row && 'release' in row && 'feedback' in row);
  assert.equal('rawFields' in row, false);
  assert.ok(compact.bytes < full.bytes / 4, `compact ${compact.bytes} B, full ${full.bytes} B`);
  const fullVersion = full.payload.data!.version as Record<string, unknown>;
  assert.ok('rawFields' in fullVersion, 'the default answer still holds the full record');
  assert.equal('compact' in fullVersion, false);

  const context = await call('template_review_get_review_context', { version_id: FIXTURE_VERSION_ID, compact: true });
  assert.equal(context.payload.ok, true, JSON.stringify(context.payload.error));
  const compactContext = (context.payload.data!.context ?? context.payload.data) as Record<string, any>;
  assert.equal(compactContext.compact, true);
  assert.equal(compactContext.canReview, true);
  assert.deepEqual(compactContext.checklistProgress.review, { checked: 16, total: 24 });
});

test('set_review_status accepts the status name without its emoji and refuses an unknown name', async () => {
  for (const given of ['In Review', 'in review', '🏃🏾In Review']) {
    const { client, writes } = readClient();
    const { call } = harness(client);
    const { payload } = await call('template_review_set_review_status', { version_id: FIXTURE_VERSION_ID, review_status: given });
    assert.equal(payload.ok, true, `${given}: ${JSON.stringify(payload.error)}`);
    assert.equal(writes[0]?.review_status, '🏃🏾In Review', given);
  }
  const { client, writes } = readClient();
  const refused = await harness(client).call('template_review_set_review_status', { version_id: FIXTURE_VERSION_ID, review_status: 'Approved' });
  assert.equal(refused.payload.ok, false);
  assert.equal(refused.payload.error?.code, 'INVALID_REVIEW_STATUS');
  assert.equal(writes.length, 0, 'an unknown status writes nothing');
});

test('list_comments says what an empty answer means', async () => {
  const comments = { listVersion: async () => [], listEvents: async () => [], getSummary: async () => null } as unknown as ReviewCommentsClient;
  const { call } = harness(readClient().client, { getReviewCommentsClient: () => comments });
  const { payload } = await call('template_review_list_comments', { version_id: FIXTURE_VERSION_ID });
  assert.equal(payload.ok, true, JSON.stringify(payload.error));
  assert.match(String(payload.data!.empty_note), /does not mean no feedback was sent/);
});

test('the pre-check reports list markers, backslashes and underscore emphasis, and leaves clean text alone', () => {
  const clean = precheckFeedbackText('Heading wraps at 478 px.\nSee snake_case_name in the class list.');
  assert.equal(clean.ok, true);
  assert.deepEqual(clean.findings, []);

  const marker = precheckFeedbackText('1) First point\n2) Second point');
  assert.equal(marker.ok, false);
  assert.equal(marker.counts.list_marker_paren, 2);
  assert.equal(marker.suggested_text, '1. First point\n2. Second point');

  const slash = precheckFeedbackText('Use the \\@ sign');
  assert.equal(slash.counts.backslash, 1);

  const emphasis = precheckFeedbackText('The class _hero is unused');
  assert.equal(emphasis.counts.underscore_emphasis, 1);
});

test('the pre-check tool is read-only and makes no client call', async () => {
  const { call } = harness({} as Partial<AirtableClient>);
  const { payload } = await call('template_review_check_feedback_text', { text: '1) One' });
  assert.equal(payload.ok, true, JSON.stringify(payload.error));
  assert.equal(payload.data!.counts.list_marker_paren, 1);
});

test('the tools that return post_write_state name its fields, and reject_reason says where its choices come from', () => {
  const { descriptions } = harness({} as Partial<AirtableClient>);
  // set_review_status sends no feedback, so its description names the status parts only.
  const withState = [...descriptions].filter(([name, text]) => /post_write_state/.test(text) && name !== 'template_review_set_review_status');
  assert.ok(withState.length >= 9);
  for (const [name, text] of withState) {
    for (const field of ['released_at', 'released_snapshot_matches_sent', 'field_differs_only_by_markdown_escapes']) {
      assert.match(text, new RegExp(field), `${name} names ${field}`);
    }
  }
  assert.match(descriptions.get('template_review_reject_version') ?? '', /single select/);
});

test('deployment info reports the version id, and says when the commit is not recorded', () => {
  assert.equal(deploymentInfo(undefined).version_id, null);
  const untagged = deploymentInfo({ id: 'version-id-1', tag: '', timestamp: '2026-01-14T10:00:00Z' });
  assert.equal(untagged.version_id, 'version-id-1');
  assert.equal(untagged.tag, null);
  assert.match(untagged.note, /--tag/);
  assert.equal(deploymentInfo({ id: 'version-id-2', tag: 'abc1234' }).tag, 'abc1234');
});

const PREVIEW = 'https://preview.example.com/preview/site?preview=token';
const analysisWith = (issues: unknown[]) => ({ content: { issues }, assets: { issues: [] } });
const resultFor = (issues: unknown[]) => ({ webflow_way: { ok: true, unusedStylesEvidence: unusedStylesEvidence(analysisWith(issues)) } });
const designerIssue = (id: string) => ({ id, category: 'Content & Accessibility', details: { source: 'designer' } });

test('the validator run says whether the unused styles check ran, and only claims it with evidence', () => {
  assert.equal(unusedStylesCheckState(undefined, ['webflow_way'], {}).status, 'no_preview_link');
  assert.equal(unusedStylesCheckState(PREVIEW, ['gsap_custom_code'], {}).status, 'not_requested');
  assert.equal(unusedStylesCheckState(PREVIEW, ['webflow_way'], { webflow_way: { ok: false } }).status, 'worker_failed');

  // Ran, with findings.
  const withFindings = unusedStylesCheckState(PREVIEW, ['webflow_way'], resultFor([designerIssue('unused-styles')]));
  assert.deepEqual([withFindings.ran, withFindings.status], [true, 'ran']);

  // Ran, with zero counted styles: the worker lists styles it does not count, which only a run produces.
  const zeroCounted = unusedStylesCheckState(PREVIEW, ['webflow_way'], resultFor([designerIssue('unused-styles-not-counted')]));
  assert.deepEqual([zeroCounted.ran, zeroCounted.status], [true, 'ran']);

  // Successful response with no evidence (an expired link and a clean list look the same): not confirmed.
  const noEvidence = unusedStylesCheckState(PREVIEW, ['webflow_way'], resultFor([{ id: 'something-else' }]));
  assert.deepEqual([noEvidence.ran, noEvidence.status], [false, 'not_confirmed']);
  assert.match(noEvidence.reason, /Not confirmed/);
  // A finding that is not from the Designer data (published-page comparison) is not evidence either.
  assert.equal(unusedStylesCheckState(PREVIEW, ['webflow_way'], resultFor([{ id: 'unused-styles', details: { source: 'published' } }])).status, 'not_confirmed');

  // The worker's own note that the link is unusable is reported with its message.
  const expired = unusedStylesCheckState(PREVIEW, ['webflow_way'], resultFor([{ id: 'unused-styles-preview-link-expired', message: 'The preview link is expired.' }]));
  assert.deepEqual([expired.ran, expired.status, expired.reason], [false, 'preview_link_unusable', 'The preview link is expired.']);
});

test('evidence is read from every issue of the worker result, not only the first 25 of a category', () => {
  const many = Array.from({ length: 40 }, (_, index) => ({ id: `other-${index}` }));
  assert.equal(unusedStylesEvidence(analysisWith([...many, designerIssue('unused-styles')])).kind, 'finding');
});

test('queue rows label Changes Requested and Response to Review separately, and leave other rows without the label', () => {
  const kind = (reviewStatus: string) => toQueueItem(fixtureAsset({ latestReviewStatus: reviewStatus, marketplaceStatus: '1️⃣Upcoming' }), fixtureVersion({ reviewStatus }), {}).changesRequestedKind;
  assert.equal(kind('📤Changes Requested'), 'changes_requested');
  assert.equal(kind('💬Response to Review'), 'response_to_review');
  assert.equal(kind('🏃🏾In Review'), undefined);
});

test('a version in Response to Review is never labelled changes_requested, even when the asset still says Changes Requested', () => {
  const asset = fixtureAsset({ latestReviewStatus: '📤Changes Requested', marketplaceStatus: '1️⃣Upcoming' });
  assert.equal(toQueueItem(asset, fixtureVersion({ reviewStatus: '💬Response to Review' }), {}).changesRequestedKind, 'response_to_review');
  // And the other way round: the version's status wins there too.
  const answered = fixtureAsset({ latestReviewStatus: '💬Response to Review', marketplaceStatus: '1️⃣Upcoming' });
  assert.equal(toQueueItem(answered, fixtureVersion({ reviewStatus: '📤Changes Requested' }), {}).changesRequestedKind, 'changes_requested');
});
