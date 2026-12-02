import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { describe, expect, it, vi } from 'vitest';

import type { AirtableClient } from './airtable.js';
import type { AccessProfile } from './profiles.js';
import {
  APPROVAL_WINDOW_MS,
  EXECUTION_WINDOW_MS,
  createD1ProposalStore,
  createMemoryProposalStore,
  effectiveStatus,
  hashItems,
  type ProposalD1Like,
  type ProposalRecord,
  type ProposalStore,
} from './proposals.js';
import { REJECTION_REASON_OPTIONS } from './schema.js';
import type { ReviewCommentsClient } from './review-comments.js';
import { registerTools } from './tools.js';

const MARKER = 'S3CRET-MARK-9431';
const IN_REVIEW = '🏃🏾In Review';
const START = Date.parse('2026-03-02T09:00:00Z');
const HOUR = 60 * 60 * 1000;

type Handler = (args: Record<string, unknown>) => Promise<{ content: Array<{ text: string }> }>;
type Answer = { ok: boolean; data?: any; error?: { code: string; message: string } };

function setup(
  options: {
    profile?: AccessProfile;
    identity?: 'person' | 'service-token';
    email?: string | null;
    store?: ProposalStore | null;
    clock?: { t: number };
    statuses?: Record<string, string>;
    comments?: ReviewCommentsClient | null;
    client?: Partial<Record<string, unknown>>;
  } = {},
) {
  const handlers = new Map<string, Handler>();
  const server = {
    tool(name: string, _description: string, _schema: unknown, handler: Handler) {
      handlers.set(name, handler);
    },
  } as unknown as McpServer;
  const clock = options.clock ?? { t: START };
  const updateVersionReview = vi.fn().mockResolvedValue({ versionId: 'updated' });
  const client = {
    getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset', appName: 'Example App' }),
    getVersionById: vi.fn(async (id: string) => ({ versionId: id, assetId: 'recAsset', versionNumber: 1, reviewStatus: options.statuses?.[id] ?? IN_REVIEW })),
    updateVersionReview,
    ...options.client,
  } as unknown as AirtableClient;
  const email = options.email === undefined ? 'reviewer@example.test' : options.email;
  registerTools(
    server,
    () => client,
    () => (email ? { email } : null),
    () => null,
    () => options.comments ?? null,
    () => ({}),
    () => ({}),
    {
      profile: options.profile ?? 'reviewer',
      identity: options.identity ?? 'person',
      actor: options.profile && options.profile !== 'reviewer' ? `bot:paragon#${options.profile}` : 'acct_example',
      proposals: options.store === undefined ? createMemoryProposalStore() : options.store,
      now: () => clock.t,
    },
  );
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<Answer> => {
    const handler = handlers.get(name);
    if (!handler) throw new Error(`${name} is not registered`);
    return JSON.parse((await handler(args)).content[0]!.text) as Answer;
  };
  return { handlers, call, updateVersionReview, client, clock };
}

const approveLine = (line: number, version = `recV${line}`) => ({
  line,
  action: 'app_review_approve_version',
  args: { version_id: version, review_feedback: `Looks good ${line}` },
  expected_review_status: IN_REVIEW,
});
const changesLine = (line: number, version = `recV${line}`) => ({
  line,
  action: 'app_review_request_changes',
  args: { version_id: version, review_feedback: 'Please fix the scope list.' },
  expected_review_status: IN_REVIEW,
});
const rejectLine = (line: number, version = `recV${line}`) => ({
  line,
  action: 'app_review_reject_version',
  args: { version_id: version, rejection_reason: REJECTION_REASON_OPTIONS[0], review_feedback: 'The app breaks the rules.' },
  expected_review_status: IN_REVIEW,
});

/** A bot proposes three lines; a person approves some; returns the pieces. */
async function proposeThree(store = createMemoryProposalStore(), clock = { t: START }) {
  const bot = setup({ profile: 'bot-decide', identity: 'service-token', store, clock });
  const person = setup({ store, clock });
  const proposed = await bot.call('app_review_propose_decisions', { items: [approveLine(1), changesLine(2), rejectLine(3)], note: 'batch' });
  expect(proposed.ok, JSON.stringify(proposed)).toBe(true);
  return { store, clock, bot, person, id: proposed.data.id as string };
}

describe('proposing', () => {
  it('stores the lines, gives an unguessable id and both deadlines, and writes nothing', async () => {
    const { bot, store, id } = await proposeThree();
    expect(id).toMatch(/^prop_[0-9a-f]{32}$/);
    const record = store.records.get(id)!;
    expect(record.status).toBe('proposed');
    expect(record.createdBy).toBe('bot:paragon#bot-decide');
    expect(record.itemsHash).toBe(hashItems(record.items));
    const answer = await bot.call('app_review_get_proposal', { proposal_id: id });
    expect(answer.data.approve_before).toBe(new Date(START + APPROVAL_WINDOW_MS).toISOString());
    expect(bot.updateVersionReview).not.toHaveBeenCalled();
  });

  const bad: Array<[string, unknown[]]> = [
    ['an action outside the allow list', [{ ...approveLine(1), action: 'app_review_set_review_status' }]],
    ['the release tool, which is not on the list', [{ ...approveLine(1), action: 'app_review_release_feedback' }]],
    ['arguments the tool does not take', [{ ...approveLine(1), args: { version_id: 'recV1', approve_everything: true } }]],
    ['arguments that fail the schema of the tool', [{ ...rejectLine(1), args: { version_id: 'recV1', rejection_reason: 'because', review_feedback: 'x' } }]],
    ['a missing required argument', [{ ...changesLine(1), args: { version_id: 'recV1' } }]],
    ['a duplicate line number', [approveLine(1, 'recA'), approveLine(1, 'recB')]],
    ['the same version on two lines', [approveLine(1, 'recA'), changesLine(2, 'recA')]],
    ['no lines', []],
    ['more than 25 lines', Array.from({ length: 26 }, (_, index) => approveLine(index + 1))],
    ['a line number of 0', [approveLine(0)]],
  ];
  it.each(bad)('refuses %s and stores nothing', async (_label, items) => {
    const store = createMemoryProposalStore();
    const bot = setup({ profile: 'bot-decide', identity: 'service-token', store });
    const answer = await bot.call('app_review_propose_decisions', { items });
    expect(answer.ok).toBe(false);
    expect(answer.error?.code).toMatch(/^PROPOSAL_(INVALID|DUPLICATE_VERSION)$/);
    expect(store.records.size).toBe(0);
  });

  it('stores the arguments as the tool schema parsed them', async () => {
    const { store, id } = await proposeThree();
    expect(store.records.get(id)!.items[1]!.args).toEqual({ version_id: 'recV2', review_feedback: 'Please fix the scope list.' });
  });
});

describe('running a proposal', () => {
  it('refuses before any approval and calls no handler', async () => {
    const { bot, id } = await proposeThree();
    const answer = await bot.call('app_review_execute_proposal', { proposal_id: id });
    expect(answer).toMatchObject({ ok: false, error: { code: 'PROPOSAL_NOT_APPROVED' } });
    expect(bot.updateVersionReview).not.toHaveBeenCalled();
    expect(bot.client.getVersionById).not.toHaveBeenCalled();
  });

  it('runs exactly the approved lines with the stored args, and lists the other as not approved', async () => {
    const { bot, person, id } = await proposeThree();
    const approved = await person.call('app_review_approve_proposal', { proposal_id: id, lines: [1, 3], confirm_read_feedback: true });
    expect(approved.ok, JSON.stringify(approved)).toBe(true);
    expect(approved.data.items.map((item: { line: number }) => item.line)).toEqual([1, 3]);

    const run = await bot.call('app_review_execute_proposal', { proposal_id: id });
    expect(run.ok, JSON.stringify(run)).toBe(true);
    expect(bot.updateVersionReview.mock.calls).toEqual([
      ['recV1', { review_status: '✅Approved', review_type: undefined, review_feedback: 'Looks good 1' }],
      ['recV3', { review_status: '❌Rejected', review_type: undefined, rejection_reason: REJECTION_REASON_OPTIONS[0], rejection_feedback: 'The app breaks the rules.' }],
    ]);
    expect(run.data.results.map((r: { line: number; outcome: string }) => [r.line, r.outcome])).toEqual([[1, 'ok'], [2, 'not_approved'], [3, 'ok']]);
    expect(run.data.approved_by).toBe('reviewer@example.test');
    const after = await bot.call('app_review_get_proposal', { proposal_id: id });
    expect(after.data.status).toBe('executed');
    expect(after.data.results).toHaveLength(3);
  });

  it('refuses a second run and writes nothing more', async () => {
    const { bot, person, id } = await proposeThree();
    await person.call('app_review_approve_proposal', { proposal_id: id, confirm_read_feedback: true });
    await bot.call('app_review_execute_proposal', { proposal_id: id });
    expect(bot.updateVersionReview).toHaveBeenCalledTimes(3);
    const again = await bot.call('app_review_execute_proposal', { proposal_id: id });
    expect(again).toMatchObject({ ok: false, error: { code: 'PROPOSAL_ALREADY_EXECUTED' } });
    expect(bot.updateVersionReview).toHaveBeenCalledTimes(3);
  });

  it('lets only one of two simultaneous runs write', async () => {
    const { bot, person, id } = await proposeThree();
    await person.call('app_review_approve_proposal', { proposal_id: id, lines: [1], confirm_read_feedback: true });
    const [a, b] = await Promise.all([
      bot.call('app_review_execute_proposal', { proposal_id: id }),
      bot.call('app_review_execute_proposal', { proposal_id: id }),
    ]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect(bot.updateVersionReview).toHaveBeenCalledTimes(1);
  });

  it('stays executed when a line fails part way, and runs the later lines', async () => {
    const { bot, person, id } = await proposeThree();
    await person.call('app_review_approve_proposal', { proposal_id: id, confirm_read_feedback: true });
    bot.updateVersionReview.mockRejectedValueOnce(new Error('Airtable down'));
    const run = await bot.call('app_review_execute_proposal', { proposal_id: id });
    expect(run.data.results.map((r: { outcome: string }) => r.outcome)).toEqual(['error', 'ok', 'ok']);
    expect(run.data.results[0].error.message).toBe('Airtable down');
    expect((await bot.call('app_review_execute_proposal', { proposal_id: id })).error?.code).toBe('PROPOSAL_ALREADY_EXECUTED');
    expect(bot.updateVersionReview).toHaveBeenCalledTimes(3);
  });

  it('skips a line whose version changed status, and runs the others', async () => {
    const { bot, person, id, store } = await proposeThree();
    await person.call('app_review_approve_proposal', { proposal_id: id, confirm_read_feedback: true });
    const moved = setup({ profile: 'bot-decide', identity: 'service-token', store, statuses: { recV2: '✅Approved' } });
    const run = await moved.call('app_review_execute_proposal', { proposal_id: id });
    expect(run.data.results.map((r: { outcome: string }) => r.outcome)).toEqual(['ok', 'skipped_stale', 'ok']);
    expect(run.data.results[1].error.code).toBe('REVIEW_STATUS_CHANGED');
    expect(moved.updateVersionReview.mock.calls.map((c) => c[0])).toEqual(['recV1', 'recV3']);
  });

  it('refuses an approval older than 24 hours, and the status then reads expired', async () => {
    const { bot, person, id, clock } = await proposeThree();
    await person.call('app_review_approve_proposal', { proposal_id: id, confirm_read_feedback: true });
    clock.t += EXECUTION_WINDOW_MS + 1;
    const run = await bot.call('app_review_execute_proposal', { proposal_id: id });
    expect(run).toMatchObject({ ok: false, error: { code: 'PROPOSAL_EXPIRED' } });
    expect(bot.updateVersionReview).not.toHaveBeenCalled();
    expect((await bot.call('app_review_get_proposal', { proposal_id: id })).data.status).toBe('expired');
  });

  it('still runs just inside the 24 hours', async () => {
    const { bot, person, id, clock } = await proposeThree();
    await person.call('app_review_approve_proposal', { proposal_id: id, lines: [1], confirm_read_feedback: true });
    clock.t += EXECUTION_WINDOW_MS - 1;
    expect((await bot.call('app_review_execute_proposal', { proposal_id: id })).ok).toBe(true);
  });

  it('refuses when the stored lines changed after the approval', async () => {
    const { bot, person, id, store } = await proposeThree();
    await person.call('app_review_approve_proposal', { proposal_id: id, lines: [1], confirm_read_feedback: true });
    store.records.get(id)!.items[0]!.args.review_feedback = 'Changed after approval';
    const run = await bot.call('app_review_execute_proposal', { proposal_id: id });
    expect(run).toMatchObject({ ok: false, error: { code: 'PROPOSAL_ITEMS_CHANGED' } });
    expect(bot.updateVersionReview).not.toHaveBeenCalled();
  });

  it('refuses a proposal that was rejected, even after it was approved', async () => {
    const { bot, person, id } = await proposeThree();
    await person.call('app_review_approve_proposal', { proposal_id: id, confirm_read_feedback: true });
    expect((await person.call('app_review_reject_proposal', { proposal_id: id })).ok).toBe(true);
    expect(await bot.call('app_review_execute_proposal', { proposal_id: id })).toMatchObject({ ok: false, error: { code: 'PROPOSAL_REJECTED' } });
    expect(bot.updateVersionReview).not.toHaveBeenCalled();
  });

  it('refuses an unknown proposal id', async () => {
    const { bot } = await proposeThree();
    expect(await bot.call('app_review_execute_proposal', { proposal_id: 'prop_nothing' })).toMatchObject({ ok: false, error: { code: 'PROPOSAL_NOT_FOUND' } });
  });

  it('runs a line as the approver, for each call on its own, also when two runs overlap', async () => {
    const releases: string[] = [];
    const comments = {
      listVersion: vi.fn().mockResolvedValue([]),
      release: vi.fn(async (_versionId: string, actorEmail: string) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        releases.push(actorEmail);
        return { released: 0, notification: undefined };
      }),
      add: vi.fn(),
    } as unknown as ReviewCommentsClient;
    const store = createMemoryProposalStore();
    const clock = { t: START };
    const alice = setup({ store, clock, email: 'alice@example.test', comments });
    const bob = setup({ store, clock, email: 'bob@example.test', comments });
    const bot = setup({ profile: 'bot-decide', identity: 'service-token', store, clock, email: 'owner@example.test', comments });

    const first = (await bot.call('app_review_propose_decisions', { items: [approveLine(1, 'recA')] })).data.id;
    const second = (await bot.call('app_review_propose_decisions', { items: [approveLine(1, 'recB')] })).data.id;
    await alice.call('app_review_approve_proposal', { proposal_id: first, confirm_read_feedback: true });
    await bob.call('app_review_approve_proposal', { proposal_id: second, confirm_read_feedback: true });
    const runs = await Promise.all([
      bot.call('app_review_execute_proposal', { proposal_id: first }),
      bot.call('app_review_execute_proposal', { proposal_id: second }),
    ]);
    expect(runs.map((run) => run.ok)).toEqual([true, true]);
    expect(releases.sort()).toEqual(['alice@example.test', 'bob@example.test']);
    // Outside a proposal run, the session's own reviewer is still the one the handlers see.
    expect(comments.release).not.toHaveBeenCalledWith(expect.anything(), 'owner@example.test', expect.anything(), expect.anything());
  });
});

describe('approving and rejecting', () => {
  it('refuses a service-token identity, even with a reviewer email on the session', async () => {
    const { id, store } = await proposeThree();
    const bot = setup({ profile: 'reviewer', identity: 'service-token', store });
    expect(await bot.call('app_review_approve_proposal', { proposal_id: id, confirm_read_feedback: true })).toMatchObject({ ok: false, error: { code: 'APPROVAL_REQUIRES_PERSON' } });
    expect(await bot.call('app_review_reject_proposal', { proposal_id: id })).toMatchObject({ ok: false, error: { code: 'APPROVAL_REQUIRES_PERSON' } });
    expect(store.records.get(id)!.status).toBe('proposed');
  });

  it('does not register approve or reject for a bot profile, so a bot cannot approve its own proposal', async () => {
    const bot = setup({ profile: 'bot-decide', identity: 'service-token' });
    expect(bot.handlers.has('app_review_approve_proposal')).toBe(false);
    expect(bot.handlers.has('app_review_reject_proposal')).toBe(false);
  });

  it('needs a signed-in reviewer with an email', async () => {
    const { id, store } = await proposeThree();
    const legacy = setup({ store, email: null });
    expect(await legacy.call('app_review_approve_proposal', { proposal_id: id, confirm_read_feedback: true })).toMatchObject({ ok: false, error: { code: 'REVIEWER_EMAIL_UNAVAILABLE' } });
    expect(await legacy.call('app_review_reject_proposal', { proposal_id: id })).toMatchObject({ ok: false, error: { code: 'REVIEWER_EMAIL_UNAVAILABLE' } });
  });

  it.each([[false], [undefined], ['true']])('needs confirm_read_feedback to be true (got %s)', async (value) => {
    const { person, id, store } = await proposeThree();
    const answer = await person.call('app_review_approve_proposal', { proposal_id: id, confirm_read_feedback: value });
    expect(answer).toMatchObject({ ok: false, error: { code: 'CONFIRMATION_REQUIRED' } });
    expect(store.records.get(id)!.status).toBe('proposed');
  });

  it('refuses a proposal older than 72 hours', async () => {
    const { person, id, clock, store } = await proposeThree();
    clock.t += APPROVAL_WINDOW_MS + 1;
    expect(await person.call('app_review_approve_proposal', { proposal_id: id, confirm_read_feedback: true })).toMatchObject({ ok: false, error: { code: 'PROPOSAL_EXPIRED' } });
    expect(store.records.get(id)!.status).toBe('proposed');
  });

  it('refuses a line the proposal does not have, an empty line list, and a second approval', async () => {
    const { person, id } = await proposeThree();
    expect((await person.call('app_review_approve_proposal', { proposal_id: id, lines: [1, 9], confirm_read_feedback: true })).error?.code).toBe('PROPOSAL_UNKNOWN_LINE');
    expect((await person.call('app_review_approve_proposal', { proposal_id: id, lines: [], confirm_read_feedback: true })).error?.code).toBe('PROPOSAL_UNKNOWN_LINE');
    expect((await person.call('app_review_approve_proposal', { proposal_id: id, lines: [2], confirm_read_feedback: true })).ok).toBe(true);
    expect((await person.call('app_review_approve_proposal', { proposal_id: id, confirm_read_feedback: true })).error?.code).toBe('PROPOSAL_ALREADY_APPROVED');
  });

  it('refuses to approve lines that changed after the proposal was made', async () => {
    const { person, id, store } = await proposeThree();
    store.records.get(id)!.items[1]!.args.review_feedback = 'Other text';
    expect((await person.call('app_review_approve_proposal', { proposal_id: id, confirm_read_feedback: true })).error?.code).toBe('PROPOSAL_ITEMS_CHANGED');
  });

  it('refuses to approve or reject a proposal that already ran', async () => {
    const { bot, person, id } = await proposeThree();
    await person.call('app_review_approve_proposal', { proposal_id: id, confirm_read_feedback: true });
    await bot.call('app_review_execute_proposal', { proposal_id: id });
    expect((await person.call('app_review_approve_proposal', { proposal_id: id, confirm_read_feedback: true })).error?.code).toBe('PROPOSAL_ALREADY_EXECUTED');
    expect((await person.call('app_review_reject_proposal', { proposal_id: id })).error?.code).toBe('PROPOSAL_ALREADY_EXECUTED');
  });

  it('refuses to approve a rejected proposal', async () => {
    const { person, id } = await proposeThree();
    await person.call('app_review_reject_proposal', { proposal_id: id, reason: 'wrong batch' });
    expect((await person.call('app_review_approve_proposal', { proposal_id: id, confirm_read_feedback: true })).error?.code).toBe('PROPOSAL_REJECTED');
  });
});

describe('without a proposal store', () => {
  it.each([
    ['app_review_propose_decisions', { items: [approveLine(1)] }],
    ['app_review_execute_proposal', { proposal_id: 'prop_x' }],
    ['app_review_get_proposal', { proposal_id: 'prop_x' }],
    ['app_review_list_proposals', {}],
    ['app_review_approve_proposal', { proposal_id: 'prop_x', confirm_read_feedback: true }],
    ['app_review_reject_proposal', { proposal_id: 'prop_x' }],
  ])('%s answers PROPOSALS_UNAVAILABLE', async (name, args) => {
    const answer = await setup({ store: null }).call(name, args);
    expect(answer).toMatchObject({ ok: false, error: { code: 'PROPOSALS_UNAVAILABLE' } });
  });
});

describe('the credentials mask on proposals', () => {
  it('masks the answer of execute and of get under bot-decide, and not for the reviewer', async () => {
    const { bot, person, id, store } = await proposeThree();
    await person.call('app_review_approve_proposal', { proposal_id: id, lines: [1], confirm_read_feedback: true });
    bot.updateVersionReview.mockRejectedValueOnce(new Error(`Airtable said: password: ${MARKER}`));
    const run = await bot.handlers.get('app_review_execute_proposal')!({ proposal_id: id });
    expect(run.content[0]!.text).not.toContain(MARKER);
    expect(run.content[0]!.text).toContain('password: [masked]');

    const withMarker = setup({ profile: 'bot-decide', identity: 'service-token', store });
    const stored = await withMarker.call('app_review_propose_decisions', { items: [{ ...changesLine(1, 'recMark'), args: { version_id: 'recMark', review_feedback: `Log in with password: ${MARKER}` } }] });
    for (const name of ['app_review_get_proposal', 'app_review_list_proposals']) {
      const text = (await withMarker.handlers.get(name)!({ proposal_id: stored.data.id })).content[0]!.text;
      expect(text, name).not.toContain(MARKER);
    }
    const reviewerText = (await setup({ store }).handlers.get('app_review_get_proposal')!({ proposal_id: stored.data.id })).content[0]!.text;
    expect(reviewerText).toContain(MARKER);
  });
});

describe('listing', () => {
  it('filters by the status as it reads now, and lists newest first', async () => {
    const store = createMemoryProposalStore();
    const clock = { t: START };
    const bot = setup({ profile: 'bot-decide', identity: 'service-token', store, clock });
    const old = (await bot.call('app_review_propose_decisions', { items: [approveLine(1, 'recOld')] })).data.id;
    clock.t += APPROVAL_WINDOW_MS + HOUR;
    const fresh = (await bot.call('app_review_propose_decisions', { items: [approveLine(1, 'recNew')] })).data.id;
    const all = await bot.call('app_review_list_proposals', {});
    expect(all.data.proposals.map((p: { id: string }) => p.id)).toEqual([fresh, old]);
    expect((await bot.call('app_review_list_proposals', { status: 'expired' })).data.proposals.map((p: { id: string }) => p.id)).toEqual([old]);
    expect((await bot.call('app_review_list_proposals', { status: 'proposed' })).data.proposals.map((p: { id: string }) => p.id)).toEqual([fresh]);
  });
});

describe('effectiveStatus', () => {
  const base: ProposalRecord = {
    id: 'prop_x', createdAt: new Date(START).toISOString(), createdBy: 'x', status: 'proposed', note: null, items: [], itemsHash: hashItems([]),
    approvedBy: null, approvedAt: null, approvedLines: null, executedAt: null, results: null,
  };
  it('expires an approved record with no approval time, and never expires a finished one', () => {
    expect(effectiveStatus({ ...base, status: 'approved' }, START)).toBe('expired');
    const late = START + 1000 * HOUR;
    expect(effectiveStatus({ ...base, status: 'executed' }, late)).toBe('executed');
    expect(effectiveStatus({ ...base, status: 'rejected' }, late)).toBe('rejected');
  });
});

describe('the hash', () => {
  it('does not depend on key order and changes with any value', () => {
    const a = [approveLine(1)];
    const b = [{ expected_review_status: IN_REVIEW, args: { review_feedback: 'Looks good 1', version_id: 'recV1' }, action: 'app_review_approve_version', line: 1 }];
    expect(hashItems(a as never)).toBe(hashItems(b as never));
    expect(hashItems([{ ...approveLine(1), line: 2 }] as never)).not.toBe(hashItems(a as never));
  });
});

/** A D1-shaped adapter over node:sqlite, so the real SQL of the store runs, including its compare-and-set updates. */
async function sqliteD1(): Promise<ProposalD1Like> {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  return {
    prepare(query: string) {
      return {
        bind: (...values: unknown[]) => ({
          first: async <T>() => (db.prepare(query).get(...(values as never[])) as T | undefined) ?? null,
          run: async () => ({ meta: { changes: Number(db.prepare(query).run(...(values as never[])).changes) } }),
        }),
        all: async <T>() => ({ results: db.prepare(query).all() as T[] }),
        run: async () => db.exec(query),
      };
    },
  };
}

describe('the D1 store', () => {
  it('runs the whole flow, and only one caller can start the run', async () => {
    const store = createD1ProposalStore(await sqliteD1());
    const clock = { t: START };
    const bot = setup({ profile: 'bot-decide', identity: 'service-token', store, clock });
    const person = setup({ store, clock });
    const id = (await bot.call('app_review_propose_decisions', { items: [approveLine(1), changesLine(2)] })).data.id;
    expect((await bot.call('app_review_execute_proposal', { proposal_id: id })).error?.code).toBe('PROPOSAL_NOT_APPROVED');
    expect((await person.call('app_review_approve_proposal', { proposal_id: id, lines: [2], confirm_read_feedback: true })).ok).toBe(true);
    expect((await person.call('app_review_approve_proposal', { proposal_id: id, confirm_read_feedback: true })).error?.code).toBe('PROPOSAL_ALREADY_APPROVED');
    const [a, b] = await Promise.all([bot.call('app_review_execute_proposal', { proposal_id: id }), bot.call('app_review_execute_proposal', { proposal_id: id })]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect(bot.updateVersionReview).toHaveBeenCalledTimes(1);
    const read = await bot.call('app_review_get_proposal', { proposal_id: id });
    expect(read.data).toMatchObject({ status: 'executed', approved_lines: [2], approved_by: 'reviewer@example.test' });
    expect(read.data.results.map((r: { outcome: string }) => r.outcome)).toEqual(['not_approved', 'ok']);
    expect((await bot.call('app_review_list_proposals', {})).data.count).toBe(1);
  });

  it('refuses to reject after the run started', async () => {
    const store = createD1ProposalStore(await sqliteD1());
    const record: ProposalRecord = {
      id: 'prop_a', createdAt: new Date(START).toISOString(), createdBy: 'x', status: 'proposed', note: null, items: [], itemsHash: hashItems([]),
      approvedBy: null, approvedAt: null, approvedLines: null, executedAt: null, results: null,
    };
    await store.insert(record);
    expect(await store.startExecution('prop_a', 'now')).toBe(false);
    expect(await store.approve('prop_a', { approvedBy: 'p', approvedAt: new Date(START).toISOString(), lines: [] })).toBe(true);
    expect(await store.approve('prop_a', { approvedBy: 'q', approvedAt: new Date(START).toISOString(), lines: [] })).toBe(false);
    expect(await store.startExecution('prop_a', 'now')).toBe(true);
    expect(await store.startExecution('prop_a', 'now')).toBe(false);
    expect(await store.reject('prop_a')).toBe(false);
    expect((await store.get('prop_a'))?.approvedBy).toBe('p');
  });
});
