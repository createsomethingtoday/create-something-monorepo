import assert from 'node:assert/strict';
import test from 'node:test';

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import type { AirtableClient } from '../src/airtable.js';
import { registerPlagiarismCaseTools } from '../src/plagiarism-case-tools.js';
import { registerPlagiarismNoticeTools, type PlagiarismCase, type PlagiarismCaseStore } from '../src/plagiarism-notices.js';
import {
  AirtableCreatorBanReader,
  CREATOR_BAN_FIELDS as B,
  creatorStanding,
  parseRuleDate,
  repeatCreators,
  reporterAnswerState,
  type CreatorBan,
  type CreatorBanReader,
} from '../src/plagiarism-standing.js';
import type { ReviewerProfile } from '../src/reviewer-directory.js';

type ToolResult = { content: Array<{ type?: string; text?: string }>; isError?: boolean };
type ToolHandler = (args: Record<string, unknown>) => Promise<ToolResult>;
type Answer = Record<string, any>;

const CASES = 'template_review_plagiarism_cases';
const UPDATE = 'template_review_update_plagiarism_case';
const RULE_FROM = '2027-01-01';
const MAJOR = 'Major violation';
const MINOR = 'Minor violation';

const reviewer: ReviewerProfile = { accountId: 'acct_reviewer', airtableCollaboratorId: 'usr_reviewer', email: 'reviewer@example.com', name: 'Reviewer' };

function payload(result: ToolResult): Answer {
  return JSON.parse(result.content[0]?.text ?? '{}') as Answer;
}

let nextCase = 0;
function plagiarismCase(overrides: Partial<PlagiarismCase> = {}): PlagiarismCase {
  nextCase += 1;
  return {
    caseId: `recCASE${String(nextCase).padStart(10, '0')}`,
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
    offendingUrl: null,
    offendedReference: null,
    offense: null,
    reporterEmail: null,
    offenderMessageLink: null,
    reporterResponseLink: null,
    owner: null,
    evaluation: { protectable: false, extent: null, transformation: null, importance: null, impact: null },
    ...overrides,
  };
}

const ban = (overrides: Partial<CreatorBan> = {}): CreatorBan => ({
  banId: 'recBAN00000000001',
  creators: ['Copy Studio'],
  reason: 'Second major violation',
  type: 'Temporary',
  startDate: '2026-06-01',
  endDate: '2026-07-01',
  status: 'Lifted',
  ...overrides,
});

test('reports made on one day count as one incident', () => {
  const cases = [
    plagiarismCase({ decision: MAJOR, date: '2026-03-01' }),
    plagiarismCase({ decision: MAJOR, date: '2026-03-01', templateNames: ['Copycat Two'] }),
    plagiarismCase({ decision: MINOR, date: '2026-04-01' }),
    plagiarismCase({ decision: MAJOR, date: '2026-03-01', violatingCreators: ['Other Studio'] }),
  ];
  const standing = creatorStanding('copy studio ', cases, { bans: [], ruleFrom: RULE_FROM });
  assert.equal(standing.major_incidents, 1);
  assert.equal(standing.minor_cases, 1);
  assert.equal(standing.cases.length, 3);
  assert.equal(standing.repeat_rule.step, 'first_major');
  assert.equal(standing.repeat_rule.action_due, false);
  assert.match(standing.repeat_rule.rule ?? '', /^First major violation/);
});

test('a second major incident is due for action only on or after the rule start', () => {
  const before = [plagiarismCase({ decision: MAJOR, date: '2025-03-29' }), plagiarismCase({ decision: MAJOR, date: '2025-06-01' })];
  const old = creatorStanding('Copy Studio', before, { bans: [], ruleFrom: RULE_FROM });
  assert.equal(old.repeat_rule.step, 'second_major');
  assert.equal(old.repeat_rule.action_due, false);
  assert.match(old.repeat_rule.notes.join(' '), /before the rule start \(2027-01-01\)\. The review lead decides/);

  const after = [...before.slice(0, 1), plagiarismCase({ decision: MAJOR, date: '2027-01-01' })];
  const due = creatorStanding('Copy Studio', after, { bans: [], ruleFrom: RULE_FROM });
  assert.equal(due.repeat_rule.action_due, true);
  assert.match(due.repeat_rule.rule ?? '', /^Second major violation/);

  const notInEffect = creatorStanding('Copy Studio', after, { bans: [], ruleFrom: null });
  assert.equal(notInEffect.repeat_rule.in_effect, false);
  assert.equal(notInEffect.repeat_rule.action_due, false);
  assert.match(notInEffect.repeat_rule.notes[0], /not in effect/);
});

test('a permanent ban that is active closes the action, a lifted or temporary one does not', () => {
  const cases = [plagiarismCase({ decision: MAJOR, date: '2026-03-01' }), plagiarismCase({ decision: MAJOR, date: '2027-02-01' })];
  const lifted = creatorStanding('Copy Studio', cases, { bans: [ban()], ruleFrom: RULE_FROM });
  assert.equal(lifted.active_ban, false);
  assert.equal(lifted.repeat_rule.action_due, true);
  assert.equal(lifted.bans?.length, 1);

  const temporary = creatorStanding('Copy Studio', cases, { bans: [ban({ status: 'Active' })], ruleFrom: RULE_FROM });
  assert.equal(temporary.active_ban, true);
  assert.equal(temporary.repeat_rule.action_due, true);

  const permanent = creatorStanding('Copy Studio', cases, { bans: [ban({ type: 'Permanent', status: 'Active', endDate: null })], ruleFrom: RULE_FROM });
  assert.equal(permanent.repeat_rule.action_due, false);
  assert.match(permanent.repeat_rule.notes.join(' '), /permanent ban is active/);
});

test('a standing says when the ban table was not read', () => {
  const standing = creatorStanding('Copy Studio', [plagiarismCase({ decision: MAJOR })], { bans: null, ruleFrom: RULE_FROM });
  assert.equal(standing.bans, null);
  assert.equal(standing.active_ban, null);
  assert.match(standing.repeat_rule.notes.join(' '), /ban table was not read/);
});

test('three minor violations ask for a review of the pattern, not an action', () => {
  const cases = ['2025-02-02', '2025-02-02', '2025-02-10'].map((date) => plagiarismCase({ decision: MINOR, date }));
  const standing = creatorStanding('Copy Studio', cases, { bans: [], ruleFrom: RULE_FROM });
  assert.equal(standing.minor_cases, 3);
  assert.equal(standing.repeat_rule.step, 'no_major');
  assert.equal(standing.repeat_rule.action_due, false);
  assert.match(standing.repeat_rule.notes.join(' '), /review lead looks at the pattern/);
});

test('the repeat list holds creators with a repeat or a ban, action due first', () => {
  const cases = [
    plagiarismCase({ decision: MAJOR, date: '2025-01-01', violatingCreators: ['Old Repeat'] }),
    plagiarismCase({ decision: MAJOR, date: '2025-02-01', violatingCreators: ['Old Repeat'] }),
    plagiarismCase({ decision: MAJOR, date: '2026-01-01', violatingCreators: ['New Repeat'] }),
    plagiarismCase({ decision: MAJOR, date: '2027-03-01', violatingCreators: ['New Repeat'] }),
    plagiarismCase({ decision: MAJOR, date: '2027-03-01', violatingCreators: ['Once'] }),
  ];
  const list = repeatCreators(cases, { bans: [ban({ creators: ['Banned Only'] })], ruleFrom: RULE_FROM });
  assert.deepEqual(list.map((standing) => standing.creator), ['New Repeat', 'Old Repeat', 'Banned Only']);
  assert.deepEqual(list.map((standing) => standing.repeat_rule.action_due), [true, false, false]);
});

test('a reporter answer is needed only when the team decided and the case holds an address', () => {
  assert.equal(reporterAnswerState(plagiarismCase()), 'awaiting_decision');
  assert.equal(reporterAnswerState(plagiarismCase({ decision: MINOR })), 'no_address');
  assert.equal(reporterAnswerState(plagiarismCase({ decision: MINOR, reporterEmail: 'reporter@example.com' })), 'needed');
  assert.equal(reporterAnswerState(plagiarismCase({ decision: MINOR, reporterEmail: 'reporter@example.com', reporterResponseLink: 'https://example.com/t/1' })), 'sent');
});

test('the rule date is a date or nothing', () => {
  assert.equal(parseRuleDate(' 2027-01-01 '), '2027-01-01');
  assert.equal(parseRuleDate('January 2027'), null);
  assert.equal(parseRuleDate(undefined), null);
});

test('the ban reader reads by field id and takes creator names from the creators table', async () => {
  const urls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    urls.push(decodeURIComponent(url.pathname + url.search));
    assert.equal((init?.headers as Record<string, string>).Authorization, 'Bearer key-1');
    if (url.pathname.endsWith('/tblEaBjs3Y6f4YmlR')) {
      return Response.json({
        records: [
          { id: 'recBAN00000000001', fields: { [B.reason]: 'Second major violation', [B.type]: 'Temporary', [B.creators]: ['recCREATOR0000001'], [B.startDate]: '2025-07-08', [B.endDate]: '2025-08-08', [B.status]: 'Lifted' } },
          { id: 'recBAN00000000002', fields: { [B.type]: 'Permanent', [B.creators]: ['recCREATOR0000002', 'recCREATOR0000001'], [B.status]: 'Active' } },
        ],
      });
    }
    return Response.json({ records: [{ id: 'recCREATOR0000001', fields: { Name: 'Copy Studio' } }, { id: 'recCREATOR0000002', fields: { Name: 'Second Account' } }] });
  }) as typeof fetch;

  const bans = await new AirtableCreatorBanReader({ apiKey: 'key-1', fetch: fetchImpl }).list();
  assert.deepEqual(bans, [
    { banId: 'recBAN00000000001', creators: ['Copy Studio'], reason: 'Second major violation', type: 'Temporary', startDate: '2025-07-08', endDate: '2025-08-08', status: 'Lifted' },
    { banId: 'recBAN00000000002', creators: ['Second Account', 'Copy Studio'], reason: null, type: 'Permanent', startDate: null, endDate: null, status: 'Active' },
  ]);
  assert.equal(urls.length, 2);
  assert.match(urls[0], /^\/v0\/appMoIgXMTTTNIc3p\/tblEaBjs3Y6f4YmlR\?returnFieldsByFieldId=true/);
  assert.match(urls[1], /^\/v0\/appMoIgXMTTTNIc3p\/tbljt0plqxdMARZXb\?filterByFormula=OR\(RECORD_ID\(\)='recCREATOR0000001',RECORD_ID\(\)='recCREATOR0000002'\)&fields\[\]=Name$/);
});

function setup(options: { cases: PlagiarismCase[]; bans?: CreatorBan[] | 'fails' | 'none'; ruleFrom?: string | null; listFails?: { now: boolean } }) {
  const cases = options.cases;
  const store: PlagiarismCaseStore = {
    list: async () => {
      if (options.listFails?.now) throw new Error('Airtable returned HTTP 503 for the plagiarism case table.');
      return cases;
    },
    get: async (caseId) => cases.find((entry) => entry.caseId === caseId) ?? null,
    recordOffenderNotice: async () => {
      throw new Error('not used');
    },
    findTemplateRows: async () => [],
    create: async () => {
      throw new Error('not used');
    },
    async update(caseId, fields) {
      const index = cases.findIndex((entry) => entry.caseId === caseId);
      cases[index] = { ...cases[index], ...(fields.decision !== undefined ? { decision: fields.decision } : {}) };
      return cases[index];
    },
    caseUrl: (caseId) => `https://airtable.example/cases/${caseId}`,
  };
  const reader: CreatorBanReader = {
    async list() {
      if (options.bans === 'fails') throw new Error('Airtable returned HTTP 403 for the creator ban table.');
      return (options.bans as CreatorBan[] | undefined) ?? [];
    },
  };
  const handlers = new Map<string, ToolHandler>();
  const server = {
    tool(name: string, ...args: unknown[]) {
      handlers.set(name, args.at(-1) as ToolHandler);
    },
  } as unknown as McpServer;
  const config = {
    getCaseStore: () => store,
    getCreatorBans: () => (options.bans === 'none' ? null : reader),
    repeatRuleFrom: options.ruleFrom === undefined ? RULE_FROM : options.ruleFrom,
  };
  registerPlagiarismNoticeTools(server, () => ({}) as AirtableClient, () => reviewer, config);
  registerPlagiarismCaseTools(server, () => ({}) as AirtableClient, () => reviewer, config);
  const list = async (args: Record<string, unknown> = {}) => payload(await handlers.get(CASES)!({ state: 'open', limit: 25, text_chars: 400, ...args }));
  return { handlers, list };
}

test('one case read in full gives the standing of each creator of the case', async () => {
  const first = plagiarismCase({ decision: MAJOR, date: '2026-03-01', resolved: true });
  const second = plagiarismCase({ decision: MAJOR, date: '2027-02-01' });
  const { list } = setup({ cases: [second, first], bans: [ban()] });
  const one = await list({ case_id: second.caseId });
  assert.equal(one.data.creator_standing.length, 1);
  const [standing] = one.data.creator_standing;
  assert.equal(standing.creator, 'Copy Studio');
  assert.equal(standing.major_incidents, 2);
  assert.equal(standing.repeat_rule.action_due, true);
  assert.deepEqual(standing.cases.map((entry: Answer) => entry.case_id), [second.caseId, first.caseId]);
  assert.equal(standing.bans[0].status, 'Lifted');
});

test('a ban table that does not answer does not fail the case read', async () => {
  const entry = plagiarismCase({ decision: MAJOR });
  for (const bans of ['fails', 'none'] as const) {
    const { list } = setup({ cases: [entry], bans });
    const one = await list({ case_id: entry.caseId });
    assert.equal(one.ok, true);
    assert.equal(one.data.creator_standing[0].bans, null);
  }
});

test('the case list has a reporter answer queue, a repeat creator list and a creator filter', async () => {
  const cases = [
    plagiarismCase({ decision: MINOR, reporterEmail: 'reporter@example.com', resolved: true }),
    plagiarismCase({ decision: MINOR, reporterEmail: 'reporter@example.com', reporterResponseLink: 'https://example.com/t/2' }),
    plagiarismCase({ decision: MAJOR, date: '2026-03-01', violatingCreators: ['Repeat Studio'] }),
    plagiarismCase({ decision: MAJOR, date: '2027-02-01', violatingCreators: ['Repeat Studio'] }),
  ];
  const { list } = setup({ cases });

  const answers = await list({ state: 'needs_reporter_answer' });
  assert.deepEqual(answers.data.map((entry: Answer) => entry.case_id), [cases[0].caseId]);
  assert.equal(answers.data[0].reporter_answer, 'needed');
  assert.equal('reporter_email' in answers.data[0], false);
  assert.equal(answers.totals.needs_reporter_answer, 1);

  const repeats = await list({ state: 'repeat_creators' });
  assert.deepEqual(repeats.data.map((standing: Answer) => standing.creator), ['Repeat Studio']);
  assert.equal(repeats.totals.repeat_creators, 1);
  assert.equal(repeats.totals.creator_action_due, 1);

  const filtered = await list({ state: 'all', creator: 'repeat studio' });
  assert.equal(filtered.count, 2);
  assert.equal(filtered.creator_standing.major_incidents, 2);
});

test('a Major decision on the update returns the standing and the next steps of the rule', async () => {
  const first = plagiarismCase({ decision: MAJOR, date: '2026-03-01' });
  const second = plagiarismCase({ date: '2027-02-01' });
  const { handlers } = setup({ cases: [first, second] });
  const update = async (args: Record<string, unknown>) => payload(await handlers.get(UPDATE)!({ confirm_overwrite: false, ...args }));

  const major = await update({ case_id: second.caseId, decision: MAJOR });
  assert.equal(major.creator_standing[0].repeat_rule.action_due, true);
  assert.match(major.repeat_rule_next_steps[0], /^Copy Studio: action due\. Second major violation/);
  assert.match(major.repeat_rule_next_steps[0], /review lead's approval/);

  const third = plagiarismCase({ violatingCreators: ['First Time'] });
  const { handlers: other } = setup({ cases: [third] });
  const firstMajor = payload(await other.get(UPDATE)!({ case_id: third.caseId, decision: MAJOR, confirm_overwrite: false }));
  assert.match(firstMajor.repeat_rule_next_steps[0], /^First Time: First major violation/);

  const fourth = plagiarismCase();
  const { handlers: minor } = setup({ cases: [fourth] });
  const minorAnswer = payload(await minor.get(UPDATE)!({ case_id: fourth.caseId, decision: MINOR, confirm_overwrite: false }));
  assert.equal('creator_standing' in minorAnswer, false);
});

test('a standing that cannot be read does not make a written decision look failed', async () => {
  const entry = plagiarismCase();
  const listFails = { now: true };
  const { handlers } = setup({ cases: [entry], listFails });
  const update = async () => handlers.get(UPDATE)!({ case_id: entry.caseId, decision: MAJOR, confirm_overwrite: false });

  const written = await update();
  assert.equal(written.isError, undefined);
  const answer = payload(written);
  assert.equal(answer.updated, true);
  assert.equal(answer.case.decision, MAJOR);
  assert.equal(answer.creator_standing, null);
  assert.match(answer.creator_standing_warning, /case record was written/);

  // The same call again writes nothing and now gives the standing.
  listFails.now = false;
  const again = payload(await update());
  assert.equal(again.updated, false);
  assert.equal(again.creator_standing[0].repeat_rule.step, 'first_major');
  assert.match(again.repeat_rule_next_steps[0], /First major violation/);
});
