import assert from 'node:assert/strict';
import test from 'node:test';

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import type { AirtableClient } from '../src/airtable.js';
import { reviewContextSummary, updatedVersionAnswer, validationSummary, versionRow } from '../src/answer-size.js';
import type { ReviewCommentsClient } from '../src/review-comments.js';
import type { ReviewerProfile } from '../src/reviewer-directory.js';
import { registerTools } from '../src/tools.js';
import { fixtureAsset, fixtureValidation, fixtureVersion, FIXTURE_FEEDBACK, FIXTURE_VERSION_ID } from './fixtures/answer-size.js';

type ToolResult = { content: Array<{ type?: string; text?: string }>; isError?: boolean };
type ToolHandler = (args: Record<string, unknown>) => Promise<ToolResult>;
type Payload = { ok: boolean; data?: Record<string, unknown>; error?: { code?: string; message?: string } };

const reviewer: ReviewerProfile = {
  accountId: 'acct_eval',
  airtableCollaboratorId: 'usr_eval_reviewer',
  email: 'reviewer@example.com',
  name: 'Eval Reviewer',
  lane: 'wf-template-review-eval',
};

const CHANGES_REQUESTED = '📤Changes Requested';

function harness(client: Partial<AirtableClient>, runtimeConfig: Parameters<typeof registerTools>[3] = {}) {
  const handlers = new Map<string, ToolHandler>();
  const server = {
    registerTool(name: string, _config: unknown, handler: ToolHandler) {
      handlers.set(name, handler);
    },
    tool(name: string, ...args: unknown[]) {
      handlers.set(name, args.at(-1) as ToolHandler);
    },
  } as unknown as McpServer;
  registerTools(server, () => client as AirtableClient, () => reviewer, runtimeConfig);
  return async (tool: string, args: Record<string, unknown>) => {
    const result = (await handlers.get(tool)?.(args))!;
    const text = result.content[0]?.text ?? '{}';
    return { payload: JSON.parse(text) as Payload, bytes: Buffer.byteLength(text, 'utf8') };
  };
}

/** A client whose writes return the full fixture record, as the real client does. */
function writeClient(before: Record<string, unknown> = {}) {
  const writes: Array<Record<string, unknown>> = [];
  let stored = fixtureVersion(before);
  const client = {
    requireAssignedVersion: async () => stored,
    getScopedVersion: async () => ({ version: stored, asset: fixtureAsset() }),
    assignSelfToVersion: async () => stored,
    updateVersionReview: async (_id: string, input: Record<string, unknown>) => {
      writes.push(input);
      stored = fixtureVersion({
        ...before,
        ...(typeof input.review_status === 'string' ? { reviewStatus: input.review_status } : {}),
        ...(typeof input.review_feedback === 'string' ? { reviewFeedback: input.review_feedback } : {}),
        ...(Array.isArray(input.improvement_areas) ? { improvementAreas: input.improvement_areas as string[] } : {}),
      });
      return stored;
    },
    completePublishing: async () => ({
      updatedVersion: fixtureVersion({ reviewStatus: '✅Approved' }),
      updatedAsset: fixtureAsset(),
      resolvedRelease: { releaseId: 'recCCCCCCCCCCCCCC', releaseName: 'January release' },
      resolvedLocalDate: '2026-01-14',
    }),
    getReviewContext: async () => {
      const version = fixtureVersion();
      return {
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
      };
    },
    getAssetById: async () => fixtureAsset(),
    listVersionsForAsset: async () => [fixtureVersion({ versionNumber: 2 }), fixtureVersion({ versionNumber: 1, reviewStatus: CHANGES_REQUESTED })],
  } as unknown as Partial<AirtableClient>;
  return { client, writes };
}

const WRITE_CALLS: Array<{ tool: string; args: Record<string, unknown> }> = [
  { tool: 'template_review_assign_self', args: { version_id: FIXTURE_VERSION_ID } },
  { tool: 'template_review_request_changes', args: { version_id: FIXTURE_VERSION_ID, review_feedback: FIXTURE_FEEDBACK, improvement_areas: ['Responsiveness'] } },
  { tool: 'template_review_update_version_review', args: { version_id: FIXTURE_VERSION_ID, quality_rating: 'Good', review_feedback: FIXTURE_FEEDBACK } },
  { tool: 'template_review_complete_publishing', args: { version_id: FIXTURE_VERSION_ID, release_record_id: 'recCCCCCCCCCCCCCC', mrp_id_overwrite: '0123456789abcdef01234567' } },
];

test('each write tool answers with a short confirmation, and with the full record only on include_record', async () => {
  const sizes: Array<Record<string, unknown>> = [];
  for (const { tool, args } of WRITE_CALLS) {
    const short = await harness(writeClient().client)(tool, args);
    const full = await harness(writeClient().client)(tool, { ...args, include_record: true });
    assert.equal(short.payload.ok, true, `${tool}: ${JSON.stringify(short.payload.error)}`);
    assert.equal(full.payload.ok, true, `${tool}: ${JSON.stringify(full.payload.error)}`);

    const shortVersion = short.payload.data!.updated_version as Record<string, unknown>;
    assert.equal(shortVersion.versionId, FIXTURE_VERSION_ID);
    assert.equal(typeof shortVersion.reviewStatus, 'string');
    assert.equal((shortVersion.reviewOwner as { email?: string }).email, 'reviewer@example.com', 'a caller that reads updated_version.reviewOwner.email reads the same path');
    assert.equal(shortVersion.record_included, false);
    assert.equal('rawFields' in shortVersion, false);
    assert.ok(Array.isArray(shortVersion.changed_fields));

    const fullVersion = full.payload.data!.updated_version as Record<string, unknown>;
    assert.ok('rawFields' in fullVersion, 'include_record returns the record as before');
    assert.equal('record_included' in fullVersion, false);

    assert.ok(short.bytes < 4_000, `${tool} short answer is ${short.bytes} bytes`);
    assert.ok(full.bytes > 15_000, `${tool} full answer is ${full.bytes} bytes`);
    sizes.push({ tool, full_bytes: full.bytes, short_bytes: short.bytes, short_percent_of_full: Math.round((short.bytes / full.bytes) * 100) });
  }
  console.log('ANSWER SIZE, write tools (synthetic fixture):');
  console.table(sizes);
});

test('the short answer names the fields the call changed, and gives a long text as its length', async () => {
  const { payload } = await harness(writeClient().client)('template_review_request_changes', {
    version_id: FIXTURE_VERSION_ID,
    review_feedback: FIXTURE_FEEDBACK,
    improvement_areas: ['Responsiveness'],
  });
  const version = payload.data!.updated_version as Record<string, unknown>;
  assert.deepEqual(version.changed_fields, ['reviewOwner', 'reviewStatus', 'improvementAreas', 'reviewFeedback']);
  assert.equal(version.reviewStatus, CHANGES_REQUESTED);
  assert.deepEqual(version.improvementAreas, ['Responsiveness']);
  assert.equal(version.reviewFeedbackChars, FIXTURE_FEEDBACK.length);
  assert.equal('reviewFeedback' in version, false, 'the caller sent the text; post_write_state confirms it');
  assert.ok(payload.data!.post_write_state, 'the state read after the write is still in the answer');

  const publishing = await harness(writeClient().client)('template_review_complete_publishing', { version_id: FIXTURE_VERSION_ID, release_record_id: 'recCCCCCCCCCCCCCC', mrp_id_overwrite: '0123456789abcdef01234567' });
  const asset = publishing.payload.data!.updated_asset as Record<string, unknown>;
  assert.equal(asset.assetId, 'recBBBBBBBBBBBBBB');
  assert.equal(asset.record_included, false);
  assert.equal('descriptionLongHtml' in asset, false);
  assert.deepEqual((publishing.payload.data!.updated_version as { changed_fields: string[] }).changed_fields, ['reviewOwner', 'releaseId', 'mrpIdOverwrite']);
});

test('updatedVersionAnswer leaves a value that is not a record as it is', () => {
  assert.equal(updatedVersionAnswer(undefined, ['reviewOwner'], false), undefined);
  assert.equal(updatedVersionAnswer(null, ['reviewOwner'], false), null);
  const record = fixtureVersion();
  assert.equal(updatedVersionAnswer(record, ['reviewOwner'], true), record);
});

test('the read tools keep the full form by default and give the summary form on summary=true', async () => {
  const sizes: Array<Record<string, unknown>> = [];
  const call = harness(writeClient().client);

  const contextFull = await call('template_review_get_review_context', { version_id: FIXTURE_VERSION_ID });
  const contextShort = await call('template_review_get_review_context', { version_id: FIXTURE_VERSION_ID, summary: true });
  const full = contextFull.payload.data!.context as Record<string, unknown>;
  const short = contextShort.payload.data!.context as Record<string, unknown>;
  assert.ok('rawFields' in (full.version as object), 'default is unchanged');
  assert.equal('summary' in full, false);
  assert.equal('rawFields' in (short.version as object), false);
  // Everything a decision needs is still there.
  for (const key of ['canAssign', 'canReview', 'canPublish', 'isAssignedToCurrentReviewer', 'reviewStatus', 'reviewFeedback', 'reviewChecklist', 'publishingChecklist', 'checklistProgress', 'asset']) {
    assert.deepEqual(short[key], full[key], key);
  }
  assert.equal((short.asset as { websiteUrl: string }).websiteUrl, 'https://northwind-template.webflow.io/');
  assert.deepEqual(short.omitted, ['version.rawFields', 'version.reviewFeedback', 'version.reviewChecklist', 'version.publishingChecklist']);
  sizes.push({ tool: 'template_review_get_review_context', full_bytes: contextFull.bytes, summary_bytes: contextShort.bytes });

  const assetFull = await call('template_review_get_asset', { asset_id: 'recBBBBBBBBBBBBBB' });
  const assetShort = await call('template_review_get_asset', { asset_id: 'recBBBBBBBBBBBBBB', summary: true });
  const fullVersions = assetFull.payload.data!.versions as Array<Record<string, unknown>>;
  const shortVersions = assetShort.payload.data!.versions as Array<Record<string, unknown>>;
  assert.ok('rawFields' in fullVersions[0]!, 'default is unchanged');
  assert.equal(shortVersions.length, fullVersions.length);
  assert.equal('rawFields' in shortVersions[0]!, false);
  assert.equal(shortVersions[1]!.reviewStatus, CHANGES_REQUESTED);
  assert.equal(shortVersions[0]!.reviewFeedbackChars, FIXTURE_FEEDBACK.length);
  assert.deepEqual(assetShort.payload.data!.asset, assetFull.payload.data!.asset);
  sizes.push({ tool: 'template_review_get_asset (2 versions)', full_bytes: assetFull.bytes, summary_bytes: assetShort.bytes });

  const validation = fixtureValidation();
  const validationShort = validationSummary(validation);
  const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify({ ok: true, data: { validation: value } }, null, 2), 'utf8');
  sizes.push({ tool: 'template_review_run_published_site_validation', full_bytes: bytes(validation), summary_bytes: bytes(validationShort) });

  console.log('ANSWER SIZE, read tools (synthetic fixture):');
  console.table(sizes.map((row) => ({ ...row, summary_percent_of_full: Math.round((Number(row.summary_bytes) / Number(row.full_bytes)) * 100) })));
  for (const row of sizes) assert.ok(Number(row.summary_bytes) < Number(row.full_bytes) / 2, String(row.tool));
});

test('the validation summary keeps the gate, the counts and each page that did not pass, and states each cut', () => {
  const validation = fixtureValidation();
  const short = validationSummary(validation);
  assert.deepEqual(short.submissionGate, validation.submissionGate);
  assert.deepEqual(short.caveats, validation.caveats);
  const results = short.results as { webflow_way: { categories: Array<{ issueCount: number; sampleIssues: unknown[] }> }; gsap: { siteResults: unknown; pages: Array<{ passed: boolean; flaggedCode: unknown[] }> } };
  assert.equal(results.webflow_way.categories[0]!.issueCount, 40, 'a count is for the full result');
  assert.equal(results.webflow_way.categories[0]!.sampleIssues.length, 5);
  assert.equal(results.gsap.pages.length, 4, 'only the pages that did not pass');
  assert.ok(results.gsap.pages.every((page) => page.passed === false && page.flaggedCode.length === 3));
  assert.deepEqual(results.gsap.siteResults, (validation.results as { gsap: { siteResults: unknown } }).gsap.siteResults);
  const leftOut = short.left_out as string[];
  assert.ok(leftOut.some((line) => /webflow_way\.assets: 20 sample issue/.test(line)));
  assert.ok(leftOut.some((line) => /gsap: 21 page\(s\) that passed/.test(line)));

  // A failed check has no lists; it passes through.
  const failed = validationSummary({ results: { gsap: { ok: false, error: { code: 'TIMEOUT' } } } });
  assert.deepEqual((failed.results as { gsap: unknown }).gsap, { ok: false, error: { code: 'TIMEOUT' } });
});

test('versionRow and reviewContextSummary do not change the record they read', () => {
  const version = fixtureVersion();
  const before = JSON.stringify(version);
  versionRow(version);
  reviewContextSummary({ versionId: version.versionId, checklistProgress: {} as never, canAssign: false, canReview: true, canPublish: false, isAssignedToCurrentReviewer: true, version });
  assert.equal(JSON.stringify(version), before);
});

// ---- request_changes: a repeat of a call that was already applied ----

function commentsStub() {
  const calls: string[] = [];
  const comments = {
    listVersion: async () => {
      calls.push('listVersion');
      return [{ body: FIXTURE_FEEDBACK, visibility: 'released', authorRole: 'reviewer', authorEmail: 'reviewer@example.com', releasedAt: '2026-01-05T16:00:00.000Z' }];
    },
    add: async () => {
      calls.push('add');
      return {};
    },
    release: async () => {
      calls.push('release');
      return { released: 1, notification: null };
    },
  } as unknown as ReviewCommentsClient;
  return { comments, calls };
}

test('request_changes with the same text on a version that is already Changes Requested writes nothing and sends nothing', async () => {
  for (const status of [CHANGES_REQUESTED, '📤Changes Requested (No Notification)']) {
    const { client, writes } = writeClient({ reviewStatus: status, improvementAreas: ['Content', 'Responsiveness'] });
    const { comments, calls } = commentsStub();
    const { payload, bytes } = await harness(client, { getReviewCommentsClient: () => comments })('template_review_request_changes', {
      version_id: FIXTURE_VERSION_ID,
      // A retry sends the same words. Airtable stores "1)" as "1." and adds line ends; both still compare as equal.
      review_feedback: `${FIXTURE_FEEDBACK.replace(/\n/g, '\r\n')}\n`,
      improvement_areas: ['Responsiveness', 'Content'],
    });

    assert.equal(payload.ok, true, JSON.stringify(payload.error));
    assert.equal(payload.data!.already_applied, true);
    assert.equal(payload.data!.wrote, false);
    assert.equal(payload.data!.sent, false);
    assert.equal(writes.length, 0, 'no Airtable write');
    assert.deepEqual(calls.filter((call) => call !== 'listVersion'), [], 'no comment added and nothing released');
    assert.equal('review_comments' in payload.data!, false);

    const state = payload.data!.post_write_state as { status: string; review_status: string; review_status_changed: boolean; attention: string[]; note: string; feedback: { field_matches_sent: boolean; released_snapshot_matches_sent: unknown } };
    assert.equal(state.status, 'ok');
    assert.equal(state.review_status, status);
    assert.equal(state.review_status_changed, false);
    assert.equal(state.feedback.field_matches_sent, true);
    assert.equal(state.feedback.released_snapshot_matches_sent, true, 'the thread already holds a released comment with this text');
    assert.match(state.note, /No write was made in this call/);
    assert.deepEqual(state.attention, [], 'a repeat is not a failed status change');
    assert.ok(bytes < 4_000, `the repeat answer is ${bytes} bytes`);
  }
});

test('request_changes still refuses a different text, or other improvement areas, on a version that is already Changes Requested', async () => {
  const differentText = writeClient({ reviewStatus: CHANGES_REQUESTED });
  const first = await harness(differentText.client)('template_review_request_changes', { version_id: FIXTURE_VERSION_ID, review_feedback: `${FIXTURE_FEEDBACK} One more item.` });
  assert.equal(first.payload.ok, false);
  assert.equal(first.payload.error?.code, 'ALREADY_CHANGES_REQUESTED');
  assert.equal(differentText.writes.length, 0);

  const differentAreas = writeClient({ reviewStatus: CHANGES_REQUESTED, improvementAreas: ['Content'] });
  const second = await harness(differentAreas.client)('template_review_request_changes', { version_id: FIXTURE_VERSION_ID, review_feedback: FIXTURE_FEEDBACK, improvement_areas: ['Design'] });
  assert.equal(second.payload.error?.code, 'ALREADY_CHANGES_REQUESTED');
  assert.equal(differentAreas.writes.length, 0);

  // A record with no stored text is never "the same text".
  const emptyField = writeClient({ reviewStatus: CHANGES_REQUESTED, reviewFeedback: undefined });
  const third = await harness(emptyField.client)('template_review_request_changes', { version_id: FIXTURE_VERSION_ID, review_feedback: FIXTURE_FEEDBACK });
  assert.equal(third.payload.error?.code, 'ALREADY_CHANGES_REQUESTED');
});

test('acknowledge_no_status_change still forces the write, also for the same text', async () => {
  const { client, writes } = writeClient({ reviewStatus: CHANGES_REQUESTED });
  const { payload } = await harness(client)('template_review_request_changes', { version_id: FIXTURE_VERSION_ID, review_feedback: FIXTURE_FEEDBACK, acknowledge_no_status_change: true });
  assert.equal(payload.ok, true, JSON.stringify(payload.error));
  assert.equal(writes.length, 1);
  assert.equal('already_applied' in payload.data!, false);
});

test('two identical request_changes calls at the same time make one write and one send', async () => {
  const { client, writes } = writeClient({ reviewStatus: '🏃🏾In Review', reviewFeedback: undefined });
  const { comments, calls } = commentsStub();
  // The write waits, so the second call starts while the first one is in progress.
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const write = client.updateVersionReview!.bind(client);
  client.updateVersionReview = (async (...args: Parameters<typeof write>) => {
    await gate;
    return write(...args);
  }) as typeof client.updateVersionReview;

  const call = harness(client, { getReviewCommentsClient: () => comments });
  const args = { version_id: FIXTURE_VERSION_ID, review_feedback: FIXTURE_FEEDBACK };
  const first = call('template_review_request_changes', args);
  const second = call('template_review_request_changes', { ...args, review_feedback: `${FIXTURE_FEEDBACK}\n` });
  await new Promise((resolve) => setTimeout(resolve, 20));
  release();
  const [a, b] = await Promise.all([first, second]);

  assert.equal(a.payload.ok, true, JSON.stringify(a.payload.error));
  assert.equal(b.payload.ok, true, JSON.stringify(b.payload.error));
  assert.equal(writes.length, 1, 'one Airtable write for the two calls');
  assert.equal(calls.filter((name) => name === 'release').length, 1, 'one release for the two calls');
  assert.equal('joined_identical_call' in a.payload.data!, false);
  assert.equal(b.payload.data!.joined_identical_call, true);
  assert.deepEqual(b.payload.data!.updated_version, a.payload.data!.updated_version);

  // After the first call ended, the same call is a repeat on a Changes Requested version: no write, no send.
  const third = await call('template_review_request_changes', args);
  assert.equal(third.payload.data!.already_applied, true);
  assert.equal(writes.length, 1);
  assert.equal(calls.filter((name) => name === 'release').length, 1);
});

test('two request_changes calls with different text at the same time are not joined', async () => {
  const { client, writes } = writeClient({ reviewStatus: '🏃🏾In Review', reviewFeedback: undefined });
  const call = harness(client);
  const [a, b] = await Promise.all([
    call('template_review_request_changes', { version_id: FIXTURE_VERSION_ID, review_feedback: 'Fix the footer links.' }),
    call('template_review_request_changes', { version_id: FIXTURE_VERSION_ID, review_feedback: 'Fix the header links.' }),
  ]);
  assert.equal(a.payload.ok, true);
  assert.equal(b.payload.ok, true);
  assert.equal('joined_identical_call' in b.payload.data!, false);
  assert.equal(writes.length, 2);
});
