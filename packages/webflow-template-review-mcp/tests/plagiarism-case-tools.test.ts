import assert from 'node:assert/strict';
import test from 'node:test';

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import type { AirtableClient } from '../src/airtable.js';
import { hasParagraph, PLAGIARISM_CASE_WRITE_TOOL_NAMES, registerPlagiarismCaseTools } from '../src/plagiarism-case-tools.js';
import {
  AirtablePlagiarismCaseStore,
  caseWriteFields,
  PLAGIARISM_CASE_FIELDS as F,
  TEMPLATE_SYNC_FIELDS as T,
  type PlagiarismCase,
  type PlagiarismCaseStore,
  type PlagiarismCaseWrite,
  type TemplateSyncRow,
} from '../src/plagiarism-notices.js';
import type { ReviewerProfile } from '../src/reviewer-directory.js';
import { registerTools, WRITE_TOOL_NAMES } from '../src/tools.js';

type ToolResult = { content: Array<{ type?: string; text?: string }>; isError?: boolean };
type ToolHandler = (args: Record<string, unknown>) => Promise<ToolResult>;
type Answer = Record<string, any>;

const FILE = 'template_review_file_plagiarism_case';
const UPDATE = 'template_review_update_plagiarism_case';

const CASE_ID = 'recCASE0000000001';
const ASSET_ID = 'recASSET000000001';
const ROW_ID = 'recSYNC0000000001';
const NOW = new Date('2026-12-10T15:00:00.000Z');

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
    reasonForComplaint: null,
    decision: null,
    outcome: null,
    resolved: false,
    templateNames: ['Copycat'],
    templateCount: 1,
    violatingCreators: ['Copy Studio'],
    offendingUrl: 'https://copycat.webflow.io/',
    offendedReference: null,
    offense: 'The hero and pricing sections are copied.',
    reporterEmail: null,
    offenderMessageLink: null,
    reporterResponseLink: null,
    owner: null,
    evaluation: { protectable: false, extent: null, transformation: null, importance: null, impact: null },
    ...overrides,
  };
}

const row = (overrides: Partial<TemplateSyncRow> = {}): TemplateSyncRow => ({
  id: ROW_ID,
  name: 'Copycat',
  creator: 'Copy Studio',
  marketplaceStatus: '3️⃣Published🚀',
  listingUrl: 'https://webflow.com/templates/html/copycat-website-template',
  ...overrides,
});

function setup(options: { who?: ReviewerProfile | null; cases?: PlagiarismCase[]; rows?: TemplateSyncRow[]; asset?: Record<string, unknown> | null } = {}) {
  const cases = options.cases ?? [];
  const writes: Array<{ method: string; caseId?: string; fields: PlagiarismCaseWrite }> = [];

  const applied = (entry: PlagiarismCase, fields: PlagiarismCaseWrite): PlagiarismCase => ({
    ...entry,
    ...(fields.offense !== undefined ? { offense: fields.offense } : {}),
    ...(fields.decision !== undefined ? { decision: fields.decision } : {}),
    ...(fields.outcome !== undefined ? { outcome: fields.outcome } : {}),
    ...(fields.resolved !== undefined ? { resolved: fields.resolved } : {}),
    ...(fields.offenderMessageLink !== undefined ? { offenderMessageLink: fields.offenderMessageLink } : {}),
    ...(fields.reporterResponseLink !== undefined ? { reporterResponseLink: fields.reporterResponseLink } : {}),
    evaluation: {
      protectable: fields.protectable ?? entry.evaluation.protectable,
      extent: fields.extent === undefined ? entry.evaluation.extent : fields.extent,
      transformation: fields.transformation === undefined ? entry.evaluation.transformation : fields.transformation,
      importance: fields.importance === undefined ? entry.evaluation.importance : fields.importance,
      impact: fields.impact === undefined ? entry.evaluation.impact : fields.impact,
    },
  });

  const store: PlagiarismCaseStore = {
    list: async () => cases,
    get: async (caseId) => cases.find((entry) => entry.caseId === caseId) ?? null,
    recordOffenderNotice: async () => {
      throw new Error('not used');
    },
    findTemplateRows: async () => options.rows ?? [row()],
    async create(fields) {
      writes.push({ method: 'create', fields });
      const created = applied(plagiarismCase({ caseId: 'recCASENEW0000001', date: fields.date ?? null, typeOfViolation: fields.typeOfViolation ?? null, offense: null }), fields);
      cases.push(created);
      return created;
    },
    async update(caseId, fields) {
      writes.push({ method: 'update', caseId, fields });
      const index = cases.findIndex((entry) => entry.caseId === caseId);
      cases[index] = applied(cases[index], fields);
      return cases[index];
    },
    caseUrl: (caseId) => `https://airtable.example/cases/${caseId}`,
  };

  const client = {
    async getAssetById(assetId: string) {
      if (options.asset === null || assetId !== ASSET_ID) return null;
      return { assetId: ASSET_ID, templateName: 'Copycat', creatorName: 'Copy Studio', websiteUrl: 'https://copycat.webflow.io/', ...options.asset };
    },
  } as unknown as AirtableClient;

  const handlers = new Map<string, ToolHandler>();
  const server = {
    tool(name: string, ...args: unknown[]) {
      handlers.set(name, args.at(-1) as ToolHandler);
    },
  } as unknown as McpServer;
  registerPlagiarismCaseTools(
    server,
    () => client,
    () => (options.who === undefined ? reviewer : options.who),
    { getCaseStore: () => store, now: () => NOW },
  );

  const file = async (args: Record<string, unknown> = {}) =>
    handlers.get(FILE)!({ asset_id: ASSET_ID, offense: 'Reported in the creator community: https://community.example/post/1', type_of_violation: 'Plagiarism', allow_duplicate: false, ...args });
  const update = async (args: Record<string, unknown> = {}) => handlers.get(UPDATE)!({ case_id: CASE_ID, confirm_overwrite: false, ...args });
  return { handlers, writes, cases, file, update };
}

test('the two case tools are in the write set, so a read-only session never sees them', () => {
  for (const name of PLAGIARISM_CASE_WRITE_TOOL_NAMES) assert.equal(WRITE_TOOL_NAMES.has(name), true, name);
  const seen = (allowWrites: boolean) => {
    const names: string[] = [];
    const server = {
      registerTool: (name: string) => names.push(name),
      tool: (name: string) => names.push(name),
    } as unknown as McpServer;
    registerTools(server, () => ({}) as AirtableClient, () => reviewer, {}, { allowWrites });
    return names;
  };
  assert.equal(seen(false).includes(FILE) || seen(false).includes(UPDATE), false);
  assert.equal(seen(true).includes(FILE) && seen(true).includes(UPDATE), true);
});

test('a write maps to Airtable field ids, and only the keys that are set', () => {
  assert.deepEqual(caseWriteFields({ decision: null, resolved: false, templateLinks: [ROW_ID], offense: 'x', extent: undefined }), {
    [F.decision]: null,
    [F.resolved]: false,
    [F.templateLinks]: [ROW_ID],
    [F.offense]: 'x',
  });
});

test('the Airtable store finds the synced row by exact name, creates and updates', async () => {
  const requests: Array<{ url: string; method: string; body: unknown }> = [];
  const store = new AirtablePlagiarismCaseStore({
    apiKey: 'key',
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      requests.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url.includes('/tbleZGhA3X6lEroXW')) {
        return Response.json({
          records: [
            { id: ROW_ID, fields: { [T.name]: 'Say "Hi"', [T.creator]: 'Copy Studio' } },
            { id: 'recSYNC0000000002', fields: { [T.name]: 'Say "Hi" Two' } },
          ],
        });
      }
      return Response.json({ id: CASE_ID, fields: { [F.decision]: 'Minor violation' } });
    }) as typeof fetch,
  });

  const rows = await store.findTemplateRows(' Say "Hi" ');
  assert.deepEqual(rows.map((entry) => entry.id), [ROW_ID]);
  const lookup = new URL(requests[0].url);
  assert.equal(lookup.pathname, '/v0/appr9Ws3qU2ivrGbC/tbleZGhA3X6lEroXW');
  assert.equal(lookup.searchParams.get('filterByFormula'), '{Name} = "Say \\"Hi\\""');

  await store.create({ templateLinks: [ROW_ID], offense: 'x' });
  assert.equal(requests[1].method, 'POST');
  assert.equal(requests[1].url, 'https://api.airtable.com/v0/appr9Ws3qU2ivrGbC/tblKcOdBV5c7L2sro');
  assert.deepEqual(requests[1].body, { returnFieldsByFieldId: true, fields: { [F.templateLinks]: [ROW_ID], [F.offense]: 'x' } });

  const updated = await store.update(CASE_ID, { decision: 'Minor violation', resolved: true });
  assert.equal(requests[2].method, 'PATCH');
  assert.deepEqual(requests[2].body, { returnFieldsByFieldId: true, fields: { [F.decision]: 'Minor violation', [F.resolved]: true } });
  assert.equal(updated.decision, 'Minor violation');
  assert.equal(store.caseUrl(CASE_ID), `https://airtable.com/appr9Ws3qU2ivrGbC/tblKcOdBV5c7L2sro/${CASE_ID}`);
});

test('filing links the synced row, takes the published site and the date by default, and says who filed', async () => {
  const { file, writes } = setup();
  const answer = payload(await file({ reason: 'asset_licensing', outcome: 'Delisted template', offended_reference: 'Original: https://original.webflow.io/' }));
  assert.equal(answer.filed, true);
  assert.equal(answer.case_url, 'https://airtable.example/cases/recCASENEW0000001');
  assert.deepEqual(writes, [
    {
      method: 'create',
      fields: {
        templateLinks: [ROW_ID],
        typeOfViolation: 'Plagiarism',
        date: '2026-12-10',
        offense: 'Reported in the creator community: https://community.example/post/1\n\nFiled 2026-12-10 by Reviewer (Template Review MCP).',
        // The choice name in Airtable ends in a space.
        reasonForComplaint: 'Assets within a template violating copyright / licensing ',
        offendedReference: 'Original: https://original.webflow.io/',
        offendingUrl: 'https://copycat.webflow.io/',
        outcome: 'Delisted template',
      },
    },
  ]);
});

test('filing refuses when the synced table has no row, or several, for the template', async () => {
  const none = setup({ rows: [] });
  assert.equal(payload(await none.file()).error.code, 'TEMPLATE_ROW_NOT_FOUND');
  assert.equal(none.writes.length, 0);

  const two = setup({ rows: [row(), row({ id: 'recSYNC0000000002', creator: 'Another Studio' })] });
  const refused = payload(await two.file());
  assert.equal(refused.error.code, 'TEMPLATE_ROW_AMBIGUOUS');
  assert.equal(refused.error.details.rows.length, 2);
  assert.equal(payload(await two.file({ template_row_id: 'recSYNC0000000009' })).error.code, 'TEMPLATE_ROW_AMBIGUOUS');
  assert.equal(two.writes.length, 0);

  const picked = payload(await two.file({ template_row_id: 'recSYNC0000000002' }));
  assert.equal(picked.filed, true);
  assert.deepEqual(two.writes[0].fields.templateLinks, ['recSYNC0000000002']);
});

test('filing refuses a second open case for a template, unless the reviewer allows it', async () => {
  const open = setup({ cases: [plagiarismCase()] });
  const refused = payload(await open.file());
  assert.equal(refused.error.code, 'PLAGIARISM_CASE_EXISTS');
  assert.deepEqual(refused.error.details.open_cases.map((entry: Answer) => entry.case_id), [CASE_ID]);
  assert.equal(open.writes.length, 0);
  assert.equal(payload(await open.file({ allow_duplicate: true })).filed, true);

  // A resolved case does not block a new report.
  const resolved = setup({ cases: [plagiarismCase({ resolved: true })] });
  assert.equal(payload(await resolved.file()).filed, true);
});

test('a note is added to the end of the case text with the date and the reviewer, once', async () => {
  const { update, writes, cases } = setup({ cases: [plagiarismCase()] });
  const first = payload(await update({ note: ' The creator sent design files. ' }));
  assert.equal(first.updated, true);
  assert.deepEqual(first.changed_fields, ['note']);
  assert.equal(
    cases[0].offense,
    'The hero and pricing sections are copied.\n\nReview note 2026-12-10, Reviewer: The creator sent design files.',
  );

  const again = payload(await update({ note: 'The creator sent design files.' }));
  assert.equal(again.updated, false);
  assert.equal(writes.length, 1);

  // A shorter note that only starts like the first one is a new note.
  const shorter = payload(await update({ note: 'The creator sent design' }));
  assert.equal(shorter.updated, true);
  assert.equal(writes.length, 2);
  assert.match(cases[0].offense ?? '', /design files\.\n\nReview note 2026-12-10, Reviewer: The creator sent design$/);
});

test('a paragraph is found only as a whole', () => {
  assert.equal(hasParagraph('a\n\nnote one\n\nb', 'note one'), true);
  assert.equal(hasParagraph('note one', 'note one'), true);
  assert.equal(hasParagraph('a\n\nnote one and more', 'note one'), false);
  assert.equal(hasParagraph('prefix note one', 'note one'), false);
  assert.equal(hasParagraph('note one and more\n\nnote one', 'note one'), true);
});

test('the update writes only what differs, and reports the values before', async () => {
  const { update, writes } = setup({ cases: [plagiarismCase()] });
  const answer = payload(await update({ decision: 'Major violation', extent: 'Extensive', protectable: true, resolved: false }));
  assert.equal(answer.updated, true);
  assert.deepEqual(writes[0].fields, { decision: 'Major violation', protectable: true, extent: 'Extensive' });
  assert.deepEqual(answer.changed_fields, ['decision', 'protectable', 'extent']);
  assert.equal(answer.before.decision, null);
  assert.equal(answer.case.decision, 'Major violation');
});

test('a Decision or an Outcome that is set is replaced or cleared only with confirm_overwrite', async () => {
  const { update, writes } = setup({ cases: [plagiarismCase({ decision: 'Minor violation', outcome: 'Delisted template' })] });
  for (const args of [{ decision: 'Major violation' }, { outcome: null }, { decision: 'Major violation', note: 'A note.' }]) {
    const refused = await update(args);
    assert.equal(refused.isError, true);
    assert.equal(payload(refused).error.code, 'CASE_VALUE_ALREADY_SET');
  }
  assert.equal(writes.length, 0);

  // The same value again is not a replacement.
  assert.equal(payload(await update({ decision: 'Minor violation' })).updated, false);

  const replaced = payload(await update({ decision: 'Major violation', outcome: null, confirm_overwrite: true }));
  assert.equal(replaced.updated, true);
  assert.deepEqual(writes[0].fields, { decision: 'Major violation', outcome: null });
});

test('the case tools need a mapped reviewer and an existing case', async () => {
  const anonymous = setup({ who: null, cases: [plagiarismCase()] });
  assert.equal(payload(await anonymous.file()).error.code, 'REVIEWER_IDENTITY_UNAVAILABLE');
  assert.equal(payload(await anonymous.update({ note: 'x' })).error.code, 'REVIEWER_IDENTITY_UNAVAILABLE');
  assert.equal(anonymous.writes.length, 0);

  const missing = setup();
  assert.equal(payload(await missing.update({ note: 'x' })).error.code, 'PLAGIARISM_CASE_NOT_FOUND');
  assert.equal(payload(await missing.file({ asset_id: 'recASSET000000009' })).error.code, 'ASSET_NOT_FOUND_OR_OUT_OF_SCOPE');
});
