import assert from 'node:assert/strict';
import test from 'node:test';

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import type { AirtableClient } from '../src/airtable.js';
import {
  AirtablePlagiarismCaseStore,
  buildPlagiarismCaseStore,
  mapPlagiarismCase,
  NOTIFIED_OUTCOME,
  noticeRef,
  offenderNoticeState,
  PLAGIARISM_CASE_FIELDS as F,
  PLAGIARISM_NOTICE_WRITE_TOOL_NAMES,
  type PlagiarismCase,
  type PlagiarismCaseStore,
} from '../src/plagiarism-notices.js';
import type { ReviewComment, ReviewCommentsClient } from '../src/review-comments.js';
import type { ReviewerProfile } from '../src/reviewer-directory.js';
import { registerTools, WRITE_TOOL_NAMES } from '../src/tools.js';

type ToolResult = { content: Array<{ type?: string; text?: string }>; isError?: boolean };
type ToolHandler = (args: Record<string, unknown>) => Promise<ToolResult>;
type Answer = Record<string, any>;

const CASES = 'template_review_plagiarism_cases';
const SEND = 'template_review_send_plagiarism_notice';

const CASE_ID = 'recCASE0000000001';
const ASSET_ID = 'recASSET000000001';
const VERSION_ID = 'recVERSION0000001';
const OLD_VERSION_ID = 'recVERSION0000000';
const MESSAGE = 'We removed Copycat from the Marketplace.\n\nIt is too similar to an existing template.';

const reviewer: ReviewerProfile = { accountId: 'acct_reviewer', airtableCollaboratorId: 'usr_reviewer', email: 'reviewer@example.com', name: 'Reviewer' };

function payload(result: ToolResult): Answer {
  return JSON.parse(result.content[0]?.text ?? '{}') as Answer;
}

function plagiarismCase(overrides: Partial<PlagiarismCase> = {}): PlagiarismCase {
  return {
    caseId: CASE_ID,
    createdAt: '2026-12-01T10:00:00.000Z',
    date: '2026-12-01',
    typeOfViolation: 'Plagiarism',
    reasonForComplaint: "Template is copying my, or another template creator's work",
    decision: 'Major violation',
    outcome: 'Delisted template',
    resolved: false,
    templateNames: ['Copycat'],
    templateCount: 1,
    violatingCreators: ['Copy Studio'],
    offendingUrl: 'https://webflow.com/templates/html/copycat-website-template',
    offendedReference: 'https://original.webflow.io/',
    offense: 'The hero and pricing sections are copied.',
    reporterEmail: 'reporter@example.com',
    offenderMessageLink: null,
    reporterResponseLink: null,
    owner: null,
    evaluation: { protectable: true, extent: 'Extensive', transformation: 'Low', importance: 'Significant', impact: 'Significant harm' },
    ...overrides,
  };
}

function comment(overrides: Partial<ReviewComment> = {}): ReviewComment {
  return {
    id: 'c-other',
    assetRef: ASSET_ID,
    versionRef: VERSION_ID,
    parentId: null,
    authorEmail: 'other@example.com',
    authorRole: 'reviewer',
    body: 'An earlier comment.',
    visibility: 'released',
    releasedAt: '2026-11-25T00:00:00.000Z',
    resolution: 'open',
    rubricRef: null,
    createdAt: '2026-11-25T00:00:00.000Z',
    editedAt: null,
    ...overrides,
  };
}

function setup(options: {
  who?: ReviewerProfile | null;
  cases?: PlagiarismCase[];
  thread?: ReviewComment[];
  asset?: Record<string, unknown> | null;
  versions?: Array<Record<string, unknown>>;
  allowWrites?: boolean;
  noComments?: boolean;
  failCaseWrite?: boolean;
  email?: 'sent' | 'failed';
} = {}) {
  const cases = options.cases ?? [plagiarismCase()];
  const thread = [...(options.thread ?? [])];
  const calls: Array<{ method: string; input?: unknown }> = [];

  const store: PlagiarismCaseStore = {
    async list() {
      calls.push({ method: 'store.list' });
      return cases;
    },
    async get(caseId) {
      calls.push({ method: 'store.get', input: caseId });
      return cases.find((entry) => entry.caseId === caseId) ?? null;
    },
    async recordOffenderNotice(caseId, fields) {
      calls.push({ method: 'store.recordOffenderNotice', input: { caseId, fields } });
      if (options.failCaseWrite) throw new Error('Airtable returned HTTP 422 for the plagiarism case table.');
      // As Airtable does: the case keeps what was written.
      const entry = cases.find((candidate) => candidate.caseId === caseId)!;
      Object.assign(entry, { offenderMessageLink: fields.messageLink ?? entry.offenderMessageLink, outcome: fields.outcome ?? entry.outcome });
      return { ...entry };
    },
    // The case tools use these; the notice tools do not.
    findTemplateRows: async () => [],
    create: async () => {
      throw new Error('not used');
    },
    update: async () => {
      throw new Error('not used');
    },
    caseUrl: (caseId) => `https://airtable.example/cases/${caseId}`,
  };

  const comments = {
    async listVersion(versionRef: string, actorEmail: string) {
      calls.push({ method: 'comments.listVersion', input: { versionRef, actorEmail } });
      return thread.filter((entry) => entry.versionRef === versionRef);
    },
    async add(versionRef: string, actorEmail: string, input: Record<string, unknown>) {
      calls.push({ method: 'comments.add', input: { versionRef, actorEmail, ...input } });
      const added = comment({
        id: thread.some((entry) => entry.id === 'c-notice') ? `c-notice-${thread.length + 1}` : 'c-notice',
        versionRef,
        authorEmail: actorEmail,
        body: input.body as string,
        visibility: 'draft',
        releasedAt: null,
        rubricRef: (input.rubricRef as string | undefined) ?? null,
      });
      thread.push(added);
      return added;
    },
    async release(versionRef: string, actorEmail: string, notice: unknown, expected: unknown) {
      calls.push({ method: 'comments.release', input: { versionRef, actorEmail, notice, expected } });
      // As the service does: the named drafts become visible to the creator.
      const ids = (expected as Array<{ id: string }>).map((entry) => entry.id);
      for (const entry of thread) {
        if (ids.includes(entry.id)) Object.assign(entry, { visibility: 'released', releasedAt: '2026-12-10T00:00:00.000Z' });
      }
      const released = ids.length;
      return {
        released,
        notification: options.email === 'failed' ? { status: 'failed', sent: 0, pending: 1, error: 'Knock returned HTTP 500' } : { status: 'sent', sent: 1 },
      };
    },
  } as unknown as ReviewCommentsClient;

  const client = {
    async getAssetById(assetId: string) {
      calls.push({ method: 'airtable.getAssetById', input: assetId });
      if (options.asset === null || assetId !== ASSET_ID) return null;
      return {
        assetId: ASSET_ID,
        templateName: 'Copycat',
        marketplaceStatus: '4️⃣Delisted☠️',
        creatorEmail: 'creator@example.com',
        creatorName: 'Copy Studio',
        ...options.asset,
      };
    },
    async listVersionsForAsset(assetId: string) {
      calls.push({ method: 'airtable.listVersionsForAsset', input: assetId });
      return (
        options.versions ?? [
          { versionId: VERSION_ID, assetId: ASSET_ID, versionNumber: 1, reviewStatus: '✅Approved' },
          { versionId: OLD_VERSION_ID, assetId: ASSET_ID, versionNumber: 0, reviewStatus: '✅Approved' },
        ]
      );
    },
  } as unknown as AirtableClient;

  const handlers = new Map<string, ToolHandler>();
  const server = {
    registerTool(name: string, _config: unknown, handler: ToolHandler) {
      handlers.set(name, handler);
    },
    tool(name: string, ...args: unknown[]) {
      handlers.set(name, args.at(-1) as ToolHandler);
    },
  } as unknown as McpServer;
  registerTools(
    server,
    () => client,
    () => (options.who === undefined ? reviewer : options.who),
    { getPlagiarismCaseStore: () => store, getReviewCommentsClient: () => (options.noComments ? null : comments) },
    { allowWrites: options.allowWrites ?? true },
  );

  const writes = () => calls.filter((call) => ['comments.add', 'comments.release', 'store.recordOffenderNotice'].includes(call.method));
  const send = async (args: Record<string, unknown> = {}) => handlers.get(SEND)!({ case_id: CASE_ID, asset_id: ASSET_ID, message: MESSAGE, ...args });
  /** Preview, then the confirmed send with the preview's token. */
  const previewThenSend = async (args: Record<string, unknown> = {}) => {
    const preview = payload(await send(args));
    assert.equal(preview.can_send, true, JSON.stringify(preview.blockers));
    return payload(await send({ ...args, confirm_send: true, plan_token: preview.plan_token }));
  };
  return { handlers, calls, writes, send, previewThenSend };
}

test('the send tool is in the write set, so a read-only session never sees it', () => {
  for (const name of PLAGIARISM_NOTICE_WRITE_TOOL_NAMES) assert.equal(WRITE_TOOL_NAMES.has(name), true, name);
  const { handlers } = setup({ allowWrites: false });
  assert.equal(handlers.has(SEND), false);
  assert.equal(handlers.has(CASES), true);
});

test('a case maps from an Airtable record read by field id', () => {
  const entry = mapPlagiarismCase({
    id: CASE_ID,
    createdTime: '2026-12-01T10:00:00.000Z',
    fields: {
      [F.templateNames]: 'Copycat, Copycat Two',
      [F.templateLinks]: ['recSYNC0000000001', 'recSYNC0000000002'],
      [F.typeOfViolation]: 'Plagiarism',
      [F.decision]: 'Minor violation',
      [F.resolved]: true,
      [F.violatingCreators]: ['Copy Studio'],
      [F.reporterEmail]: 'reporter@example.com',
      [F.owner]: { id: 'usr1', email: 'owner@example.com', name: 'Owner' },
      [F.protectable]: true,
      [F.extent]: 'Moderate',
    },
  });
  assert.deepEqual(entry.templateNames, ['Copycat', 'Copycat Two']);
  assert.equal(entry.templateCount, 2);
  // One link: the name stays whole, also with ", " in it.
  const single = mapPlagiarismCase({ id: CASE_ID, fields: { [F.templateNames]: 'Copy, Paste', [F.templateLinks]: ['recSYNC0000000001'] } });
  assert.deepEqual(single.templateNames, ['Copy, Paste']);
  assert.equal(single.templateCount, 1);
  assert.equal(entry.decision, 'Minor violation');
  assert.equal(entry.resolved, true);
  assert.equal(entry.owner, 'Owner');
  assert.equal(entry.outcome, null);
  assert.equal(entry.offenderMessageLink, null);
  assert.deepEqual(entry.evaluation, { protectable: true, extent: 'Moderate', transformation: null, importance: null, impact: null });
});

test('the notice state follows the decision and the recorded message link', () => {
  assert.equal(offenderNoticeState({ decision: 'Major violation', outcome: null, offenderMessageLink: null }), 'needed');
  assert.equal(offenderNoticeState({ decision: 'Minor violation', outcome: null, offenderMessageLink: 'https://example.com/t/1' }), 'sent');
  assert.equal(offenderNoticeState({ decision: null, outcome: null, offenderMessageLink: null }), 'awaiting_decision');
  assert.equal(offenderNoticeState({ decision: 'No violation', outcome: null, offenderMessageLink: null }), 'not_required');
  // An action was taken before the decision: the creator must hear about it.
  assert.equal(offenderNoticeState({ decision: null, outcome: 'Delisted template', offenderMessageLink: null }), 'needed');
  assert.equal(offenderNoticeState({ decision: null, outcome: 'Banned creator', offenderMessageLink: null }), 'needed');
  assert.equal(offenderNoticeState({ decision: null, outcome: 'Notified Creator(s)', offenderMessageLink: null }), 'awaiting_decision');
});

test('the Airtable store reads every page by field id, and writes only the fields given', async () => {
  const requests: Array<{ url: string; method: string; body: unknown }> = [];
  const store = new AirtablePlagiarismCaseStore({
    apiKey: 'key',
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      requests.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (init?.method === 'PATCH') return Response.json({ id: CASE_ID, fields: { [F.offenderMessageLink]: 'https://example.com/link' } });
      if (url.includes('/recMISSING00000001')) return Response.json({ error: 'NOT_FOUND' }, { status: 404 });
      if (url.includes('offset=next')) return Response.json({ records: [{ id: 'recCASE0000000002', fields: {} }] });
      return Response.json({ records: [{ id: CASE_ID, fields: { [F.decision]: 'Major violation' } }], offset: 'next' });
    }) as typeof fetch,
  });

  const cases = await store.list();
  assert.deepEqual(cases.map((entry) => entry.caseId), [CASE_ID, 'recCASE0000000002']);
  assert.match(requests[0].url, /^https:\/\/api\.airtable\.com\/v0\/appr9Ws3qU2ivrGbC\/tblKcOdBV5c7L2sro\?/);
  assert.match(requests[0].url, /returnFieldsByFieldId=true/);
  assert.equal(await store.get('recMISSING00000001'), null);

  const updated = await store.recordOffenderNotice(CASE_ID, { messageLink: 'https://example.com/link' });
  assert.equal(updated.offenderMessageLink, 'https://example.com/link');
  assert.deepEqual(requests.at(-1)?.body, { returnFieldsByFieldId: true, fields: { [F.offenderMessageLink]: 'https://example.com/link' } });
});

test('a refused table read says which access is missing', async () => {
  const store = new AirtablePlagiarismCaseStore({
    apiKey: 'key',
    fetch: (async () => Response.json({ error: { type: 'INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND', message: 'Invalid permissions' } }, { status: 403 })) as typeof fetch,
  });
  await assert.rejects(store.list(), (error: { code?: string; status?: number; message?: string; details?: Answer }) => {
    assert.equal(error.code, 'PLAGIARISM_CASES_REQUEST_FAILED');
    assert.equal(error.status, 403);
    assert.match(error.message ?? '', /Asset Operations Scratch/);
    assert.match(error.message ?? '', /PLAGIARISM_CASES_API_KEY/);
    assert.equal(error.details?.airtable_error.type, 'INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND');
    return true;
  });
});

test('the case store sends its own Airtable token when one is set, and the deployment token when not', async () => {
  const sent: string[] = [];
  const fetchStub = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    sent.push(String(new Headers(init?.headers).get('authorization')));
    return Response.json({ records: [] });
  }) as typeof fetch;

  await buildPlagiarismCaseStore({ apiKey: 'deployment-key', casesApiKey: ' cases-key ', fetch: fetchStub })?.list();
  await buildPlagiarismCaseStore({ apiKey: 'deployment-key', casesApiKey: '  ', fetch: fetchStub })?.list();
  await buildPlagiarismCaseStore({ apiKey: 'deployment-key', fetch: fetchStub })?.list();
  await buildPlagiarismCaseStore({ casesApiKey: 'cases-key', fetch: fetchStub })?.list();

  assert.deepEqual(sent, ['Bearer cases-key', 'Bearer deployment-key', 'Bearer deployment-key', 'Bearer cases-key']);
  assert.equal(buildPlagiarismCaseStore({ fetch: fetchStub }), null);
});

test('the case list filters by state and leaves out the reporter address', async () => {
  const cases = [
    plagiarismCase(),
    plagiarismCase({ caseId: 'recCASE0000000002', decision: null, outcome: null }),
    plagiarismCase({ caseId: 'recCASE0000000003', offenderMessageLink: 'https://example.com/t/3' }),
    plagiarismCase({ caseId: 'recCASE0000000004', resolved: true }),
  ];
  const { handlers } = setup({ cases });
  const open = payload(await handlers.get(CASES)!({ state: 'open', limit: 25, text_chars: 400 }));
  assert.equal(open.count, 3);
  assert.deepEqual(open.totals, { all: 4, open: 3, needs_notice: 1, needs_reporter_answer: 3, awaiting_decision: 1 });
  assert.deepEqual(open.data.map((entry: Answer) => entry.offender_notice), ['needed', 'awaiting_decision', 'sent']);
  assert.equal('reporter_email' in open.data[0], false);

  const needs = payload(await handlers.get(CASES)!({ state: 'needs_notice', limit: 25, text_chars: 400 }));
  assert.deepEqual(needs.data.map((entry: Answer) => entry.case_id), [CASE_ID]);

  const one = payload(await handlers.get(CASES)!({ case_id: CASE_ID, state: 'open', limit: 25, text_chars: 400 }));
  assert.equal(one.data.reporter_email, 'reporter@example.com');
});

test('cases need a mapped reviewer', async () => {
  const { handlers, calls } = setup({ who: null });
  const result = await handlers.get(CASES)!({ state: 'open', limit: 25, text_chars: 400 });
  assert.equal(result.isError, true);
  assert.equal(payload(result).error.code, 'REVIEWER_IDENTITY_UNAVAILABLE');
  assert.equal(calls.length, 0);
});

test('a preview writes nothing and names the recipient, the version and the text', async () => {
  const { send, writes } = setup();
  const preview = payload(await send());
  assert.equal(preview.ok, true);
  assert.equal(preview.sent, false);
  assert.equal(preview.can_send, true);
  assert.deepEqual(preview.recipient, { email: 'creator@example.com', name: 'Copy Studio' });
  assert.equal(preview.version.version_id, VERSION_ID);
  assert.equal(preview.message, MESSAGE);
  assert.match(preview.plan_token, /^[0-9a-f]{64}$/);
  assert.equal(writes().length, 0);
});

test('a send without the preview token writes nothing', async () => {
  const { send, writes } = setup();
  const result = await send({ confirm_send: true });
  assert.equal(result.isError, true);
  assert.equal(payload(result).error.code, 'PLAN_TOKEN_MISMATCH');

  const preview = payload(await send());
  const changed = await send({ message: `${MESSAGE} One more line.`, confirm_send: true, plan_token: preview.plan_token });
  assert.equal(payload(changed).error.code, 'PLAN_TOKEN_MISMATCH');
  assert.equal(writes().length, 0);
});

test('a confirmed send posts one comment, releases only that comment, emails the creator and records the link', async () => {
  const { previewThenSend, writes } = setup({ thread: [comment()] });
  const answer = await previewThenSend();
  assert.equal(answer.sent, true);
  assert.equal(answer.email_accepted, true);
  assert.equal(answer.recipient_email, 'creator@example.com');

  const [add, release, record] = writes();
  assert.equal(add.method, 'comments.add');
  const added = add.input as Answer;
  assert.equal(added.versionRef, VERSION_ID);
  assert.equal(added.actorEmail, 'reviewer@example.com');
  assert.equal(added.assetRef, ASSET_ID);
  assert.equal(added.body, MESSAGE);
  assert.equal(added.visibility, 'draft');
  assert.equal(added.rubricRef, `plagiarism-case-${CASE_ID}`);
  assert.match(added.requestKey, /^plg-[0-9a-f]{48}$/);

  const released = release.input as Answer;
  assert.deepEqual(released.expected, [{ id: 'c-notice', editedAt: null }]);
  assert.deepEqual(released.notice, {
    recipientEmail: 'creator@example.com',
    assetName: 'Copycat',
    assetType: 'Template',
    recipientName: 'Copy Studio',
    versionNumber: 1,
    kind: 'policy_notice',
  });

  // The decided outcome stays; only the missing link is written.
  assert.deepEqual(record.input, {
    caseId: CASE_ID,
    fields: { messageLink: `https://airtable.com/appMoIgXMTTTNIc3p/tblHxZ2hgSFLZxsZu/${VERSION_ID}` },
  });
  assert.equal(answer.case_update.ok, true);
});

test('a case with no outcome gets "Notified Creator(s)"', async () => {
  const { previewThenSend, writes } = setup({ cases: [plagiarismCase({ decision: 'Minor violation', outcome: null })] });
  await previewThenSend();
  assert.equal((writes().at(-1)?.input as Answer).fields.outcome, NOTIFIED_OUTCOME);
});

test('the send refuses a template the case does not link', async () => {
  const { send, writes } = setup({ asset: { templateName: 'Another Template' } });
  const result = await send();
  assert.equal(result.isError, true);
  const error = payload(result).error;
  assert.equal(error.code, 'PLAGIARISM_CASE_TEMPLATE_MISMATCH');
  assert.deepEqual(error.details, { case_template_names: ['Copycat'], asset_template_name: 'Another Template' });
  assert.equal(writes().length, 0);
});

test('blockers stop the send and are all listed', async () => {
  const { send, writes } = setup({
    cases: [plagiarismCase({ decision: null, outcome: null, offenderMessageLink: 'https://example.com/t/1' })],
    asset: { creatorEmail: undefined },
    versions: [{ versionId: VERSION_ID, assetId: ASSET_ID, versionNumber: 1, reviewStatus: '✅Approved (No Notification)' }],
    thread: [comment({ id: 'c-draft', visibility: 'draft', releasedAt: null })],
  });
  const preview = payload(await send());
  assert.equal(preview.can_send, false);
  assert.equal('plan_token' in preview, false);
  assert.deepEqual(
    preview.blockers.map((blocker: Answer) => blocker.code),
    ['CASE_HAS_NO_DECISION_OR_OUTCOME', 'THREAD_HIDDEN_FROM_CREATOR', 'OTHER_DRAFTS_ON_THREAD', 'NO_CREATOR_EMAIL', 'CASE_ALREADY_NOTIFIED'],
  );

  const confirmed = await send({ confirm_send: true, plan_token: 'a'.repeat(64) });
  assert.equal(confirmed.isError, true);
  assert.equal(payload(confirmed).sent, false);
  assert.equal(writes().length, 0);
});

test('a case with an Outcome and no Decision can be sent: a first contact can come before the decision', async () => {
  const { previewThenSend, writes } = setup({ cases: [plagiarismCase({ decision: null, outcome: 'Delisted template' })] });
  const answer = await previewThenSend();
  assert.equal(answer.sent, true);
  // The outcome that was recorded stays; only the link is written.
  assert.deepEqual((writes().at(-1)?.input as Answer).fields, { messageLink: `https://airtable.com/appMoIgXMTTTNIc3p/tblHxZ2hgSFLZxsZu/${VERSION_ID}` });
});

test('a case that links several templates is refused, because it records one message link', async () => {
  const { send, writes } = setup({ cases: [plagiarismCase({ templateNames: ['Copycat', 'Copycat Two'], templateCount: 2 })] });
  const preview = payload(await send());
  assert.equal(preview.can_send, false);
  assert.deepEqual(preview.blockers.map((blocker: Answer) => blocker.code), ['CASE_LINKS_SEVERAL_TEMPLATES']);
  assert.equal(writes().length, 0);
});

test('a thread that holds a notice of this case blocks a second one, also when the case has no link', async () => {
  const first = comment({ id: 'c-first', authorEmail: 'other@example.com', body: 'An earlier notice.', rubricRef: noticeRef(CASE_ID) });
  const { send, writes } = setup({ thread: [first] });
  const preview = payload(await send());
  assert.deepEqual(preview.blockers.map((blocker: Answer) => blocker.code), ['CASE_ALREADY_NOTIFIED']);
  assert.equal(preview.thread.notices_of_this_case, 1);
  assert.equal(writes().length, 0);
});

test('allow_repeat with the same text posts it again as the next notice, and the first token still posts nothing', async () => {
  const { send, previewThenSend, writes } = setup();
  const firstPreview = payload(await send());
  const first = payload(await send({ confirm_send: true, plan_token: firstPreview.plan_token }));
  assert.equal(first.notice_number, 1);

  const second = await previewThenSend({ allow_repeat: true });
  assert.equal(second.sent, true);
  assert.equal('already_released' in second, false);
  assert.equal(second.notice_number, 2);
  assert.notEqual(second.comment_id, first.comment_id);
  const adds = writes().filter((call) => call.method === 'comments.add').map((call) => (call.input as Answer).rubricRef);
  assert.deepEqual(adds, [noticeRef(CASE_ID), `${noticeRef(CASE_ID)}-2`]);

  // A repeat of the first send, with the first token, is a retry of that send.
  const before = writes().length;
  const retry = payload(await send({ allow_repeat: true, confirm_send: true, plan_token: firstPreview.plan_token }));
  assert.equal(retry.sent, true);
  assert.equal(retry.already_released, true);
  assert.deepEqual(writes().slice(before).map((call) => call.method), ['comments.release']);
});

test('allow_repeat sends one more notice and keeps the first link', async () => {
  const { previewThenSend, writes } = setup({ cases: [plagiarismCase({ offenderMessageLink: 'https://example.com/t/1' })] });
  const answer = await previewThenSend({ allow_repeat: true });
  assert.equal(answer.sent, true);
  assert.deepEqual(writes().map((call) => call.method), ['comments.add', 'comments.release']);
  assert.deepEqual(answer.case_update.written, {});
});

test('version_id picks another version of the same asset, and no other', async () => {
  const picked = setup();
  const answer = await picked.previewThenSend({ version_id: OLD_VERSION_ID });
  assert.equal(answer.version_id, OLD_VERSION_ID);

  const foreign = setup();
  const result = await foreign.send({ version_id: 'recVERSIONFOREIGN' });
  assert.equal(payload(result).error.code, 'VERSION_NOT_FOUND');
});

test('a repeated call after a send posts nothing twice and sends an email that is still owed', async () => {
  const sentBefore = comment({ id: 'c-notice', authorEmail: 'reviewer@example.com', body: MESSAGE, rubricRef: noticeRef(CASE_ID) });
  const { previewThenSend, writes } = setup({
    cases: [plagiarismCase({ offenderMessageLink: `https://airtable.com/appMoIgXMTTTNIc3p/tblHxZ2hgSFLZxsZu/${VERSION_ID}` })],
    thread: [sentBefore],
  });
  const answer = await previewThenSend();
  assert.equal(answer.sent, true);
  assert.equal(answer.already_released, true);
  assert.equal(answer.comment_id, 'c-notice');
  assert.deepEqual(writes().map((call) => call.method), ['comments.release']);
  assert.deepEqual((writes()[0].input as Answer).expected, []);
});

test('the same text for another case, or in ordinary feedback, is not taken for this notice', async () => {
  const otherCase = comment({ id: 'c-other-case', authorEmail: 'reviewer@example.com', body: MESSAGE, rubricRef: noticeRef('recCASE0000000009') });
  const feedback = comment({ id: 'c-feedback', authorEmail: 'reviewer@example.com', body: MESSAGE });
  const { previewThenSend, writes } = setup({ thread: [otherCase, feedback] });
  const answer = await previewThenSend();
  assert.equal(answer.sent, true);
  assert.equal('already_released' in answer, false);
  assert.equal(answer.comment_id, 'c-notice');
  assert.deepEqual(writes().map((call) => call.method), ['comments.add', 'comments.release', 'store.recordOffenderNotice']);
  assert.deepEqual((writes()[1].input as Answer).expected, [{ id: 'c-notice', editedAt: null }]);
});

test('a failed email or a failed case write does not read as a failed send', async () => {
  const { previewThenSend } = setup({ email: 'failed', failCaseWrite: true });
  const answer = await previewThenSend();
  assert.equal(answer.ok, true);
  assert.equal(answer.sent, true);
  assert.equal(answer.email_accepted, false);
  assert.match(answer.email_next_step, /same arguments/);
  assert.equal(answer.case_update.ok, false);
  assert.deepEqual(answer.case_update.set_by_hand, { messageLink: `https://airtable.com/appMoIgXMTTTNIc3p/tblHxZ2hgSFLZxsZu/${VERSION_ID}` });
});

test('the send fails closed without the comments service or a reviewer email', async () => {
  const noService = await setup({ noComments: true }).send();
  assert.equal(payload(noService).error.code, 'REVIEW_COMMENTS_NOT_CONFIGURED');

  const noEmail = await setup({ who: { ...reviewer, email: undefined } }).send();
  assert.equal(payload(noEmail).error.code, 'REVIEWER_EMAIL_UNAVAILABLE');
});
