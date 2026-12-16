import { describe, expect, it, vi } from 'vitest';

import type { AirtableClient, AppReviewVersion } from './airtable.js';
import {
  HOLD_REMINDER_INTERVAL_DAYS,
  createD1HoldNoticeStore,
  renderHoldNoticeMarkdown,
  renderHoldReminderMarkdown,
  sendPendingHoldReminders,
  buildHoldCommentRoute,
  holdNoticeRequestKey,
  holdReminderRequestKey,
  type HoldCommentRoute,
  type HoldNoticeRecord,
  type HoldNoticeStore,
} from './hold-notices.js';
import { ReviewCommentsClientError, type ReviewComment, type ReviewCommentsClient } from './review-comments.js';
import type { SlackClient } from './slack.js';
import type { ZendeskClient } from './zendesk.js';

function memoryHoldNotices(seed: Record<string, HoldNoticeRecord> = {}): HoldNoticeStore & { records: Map<string, HoldNoticeRecord> } {
  const records = new Map<string, HoldNoticeRecord>(Object.entries(seed));
  return {
    records,
    async get(versionId) {
      return records.get(versionId) ?? null;
    },
    async put(versionId, record) {
      records.set(versionId, record);
    },
    async list() {
      return [...records.entries()].map(([versionId, record]) => ({ versionId, ...record }));
    },
  };
}

function heldVersion(overrides: Partial<AppReviewVersion> = {}): AppReviewVersion {
  return {
    versionId: 'recV5',
    assetId: 'recAsset',
    versionNumber: 5,
    reviewStatus: '⏸️On Hold',
    holdReason: 'Pending Exception Decision',
    zendeskTicketId: '1178490',
    daysInCurrentStage: 29,
    ...overrides,
  };
}

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-09-16T21:00:00.000Z');

/** A comment route whose service keeps drafts in memory. `otherDrafts` makes a release answer 409. */
function commentRoute(options: { otherDrafts?: boolean; emailFails?: boolean } = {}) {
  const saved = new Map<string, ReviewComment>();
  const add = vi.fn(async (versionRef: string, authorEmail: string, input: { assetRef: string; body: string; requestKey?: string }) => {
    const key = input.requestKey ?? String(saved.size);
    const existing = saved.get(key);
    if (existing) return existing;
    const comment: ReviewComment = {
      id: `c${saved.size + 1}`,
      assetRef: input.assetRef,
      versionRef,
      parentId: null,
      authorEmail,
      authorRole: 'reviewer',
      body: input.body,
      visibility: 'draft',
      releasedAt: null,
      resolution: 'open',
      rubricRef: null,
      createdAt: NOW.toISOString(),
      editedAt: null,
    };
    saved.set(key, comment);
    return comment;
  });
  const release = vi.fn(async (_versionRef: string, _actor: string, _notice?: unknown, expected?: Array<{ id: string }>) => {
    if (options.otherDrafts) throw new ReviewCommentsClientError('REVIEW_COMMENTS_REQUEST_FAILED', 'the drafts on this version changed', 409);
    for (const comment of saved.values()) {
      if (expected?.some((draft) => draft.id === comment.id)) comment.visibility = 'released';
    }
    return {
      released: expected?.length ?? 0,
      notification: options.emailFails
        ? { status: 'failed' as const, sent: 0, pending: 1, error: 'Knock returned HTTP 500' }
        : { status: 'sent' as const, sent: 1 },
    };
  });
  const remove = vi.fn(async (id: string) => {
    for (const [key, comment] of saved) {
      if (comment.id !== id) continue;
      if (comment.visibility === 'released') throw new ReviewCommentsClientError('REVIEW_COMMENTS_REQUEST_FAILED', 'comment was released while deleting', 409);
      saved.delete(key);
    }
    return { deleted: id };
  });
  const route: HoldCommentRoute = {
    comments: { add, release, remove } as unknown as HoldCommentRoute['comments'],
    actorEmail: 'marketplace-bot@webflow.com',
  };
  return { route, add, release, remove, saved, options };
}

function deps(options: {
  versions?: Record<string, AppReviewVersion | null>;
  store: HoldNoticeStore;
  comments?: HoldCommentRoute | null;
  asset?: Record<string, unknown> | null;
}) {
  const zendesk = { addTicketComment: vi.fn().mockResolvedValue({ ticketId: '1178490', isPublic: true }) } as unknown as ZendeskClient;
  const slack = { postMessage: vi.fn().mockResolvedValue({ ts: '1.2', channel: 'C0BN54FQU84' }) } as unknown as SlackClient;
  const airtable = {
    getVersionById: vi.fn(async (id: string) => options.versions?.[id] ?? null),
    getAssetById: vi
      .fn()
      .mockResolvedValue(
        options.asset === undefined
          ? { assetId: 'recAsset', appName: 'Awesome Popups', creatorEmail: 'dev@example.com', creatorName: 'Flowout' }
          : options.asset,
      ),
  } as unknown as AirtableClient;
  return {
    zendesk,
    slack,
    airtable,
    store: options.store,
    comments: options.comments,
    exceptionChannelId: 'C0BN54FQU84',
    versionViewUrlBase: 'https://airtable.com/appMoIgXMTTTNIc3p/tblHxZ2hgSFLZxsZu/viwM48eXQT4Mxc4Ak/',
    now: () => NOW,
  };
}

describe('hold notices', () => {
  it('reminder interval is one week', () => {
    expect(HOLD_REMINDER_INTERVAL_DAYS).toBe(7);
  });

  it('renders a plain developer-facing notice with greeting, no-action line, and sign-off', () => {
    const md = renderHoldNoticeMarkdown({ appName: 'Awesome Popups', versionNumber: 5, creatorName: 'Flowout' });
    expect(md).toMatch(/^Hi Flowout,/);
    expect(md).toContain('Awesome Popups');
    expect(md).toContain('v5');
    expect(md).toContain('nothing you need to do');
    expect(md).toContain('already fixed');
    expect(md.trim()).toMatch(/The Webflow Marketplace Team$/);
    // No internal vocabulary leaks into the developer message.
    expect(md).not.toMatch(/exception|Airtable|blocker|⚖️/i);
  });

  it('renders a reminder that states how long the hold has lasted', () => {
    const md = renderHoldReminderMarkdown({ appName: 'Awesome Popups', versionNumber: 5, creatorName: null, daysOnHold: 14 });
    expect(md).toMatch(/^Hi there,/);
    expect(md).toContain('14 days');
    expect(md).toContain('nothing you need to do');
    expect(md).not.toMatch(/exception|Airtable|blocker|⚖️/i);
  });

  it('sends a reminder only for recorded notices older than the interval, and nudges the channel', async () => {
    const store = memoryHoldNotices({
      recV5: { ticketId: '1178490', noticeAt: new Date(NOW.getTime() - 8 * DAY).toISOString(), reminders: 0 },
      recFresh: { ticketId: '2', noticeAt: new Date(NOW.getTime() - 2 * DAY).toISOString(), reminders: 0 },
    });
    const d = deps({
      store,
      versions: {
        recV5: heldVersion(),
        recFresh: heldVersion({ versionId: 'recFresh', zendeskTicketId: '2', daysInCurrentStage: 2 }),
      },
    });

    const result = await sendPendingHoldReminders(d);

    expect(result.reminded).toEqual(['recV5']);
    expect(d.zendesk.addTicketComment).toHaveBeenCalledTimes(1);
    expect(d.zendesk.addTicketComment).toHaveBeenCalledWith('1178490', expect.objectContaining({ isPublic: true }));
    const html = (d.zendesk.addTicketComment as ReturnType<typeof vi.fn>).mock.calls[0]?.[1]?.htmlBody as string;
    expect(html).toContain('8 days');
    expect(d.slack.postMessage).toHaveBeenCalledTimes(1);
    const slackText = String((d.slack.postMessage as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]?.text);
    expect(slackText).toContain('Awesome Popups');
    expect(slackText).toContain('8 days');
    expect(store.records.get('recV5')).toMatchObject({ reminders: 1 });
    expect(store.records.get('recV5')?.lastReminderAt).toBe(NOW.toISOString());
  });

  it('paces repeat reminders by the interval since the last reminder', async () => {
    const store = memoryHoldNotices({
      recV5: {
        ticketId: '1178490',
        noticeAt: new Date(NOW.getTime() - 20 * DAY).toISOString(),
        reminders: 1,
        lastReminderAt: new Date(NOW.getTime() - 3 * DAY).toISOString(),
      },
    });
    const d = deps({ store, versions: { recV5: heldVersion() } });
    const result = await sendPendingHoldReminders(d);
    expect(result.reminded).toEqual([]);
    expect(d.zendesk.addTicketComment).not.toHaveBeenCalled();
  });

  it('closes out notices whose version left the hold, without emailing', async () => {
    const store = memoryHoldNotices({
      recV5: { ticketId: '1178490', noticeAt: new Date(NOW.getTime() - 10 * DAY).toISOString(), reminders: 0 },
      recGone: { ticketId: '3', noticeAt: new Date(NOW.getTime() - 10 * DAY).toISOString(), reminders: 0 },
    });
    const d = deps({
      store,
      versions: {
        recV5: heldVersion({ reviewStatus: '🆕Ready for Review', holdReason: undefined }),
        recGone: null,
      },
    });
    const result = await sendPendingHoldReminders(d);
    expect(result.reminded).toEqual([]);
    expect(result.closed.sort()).toEqual(['recGone', 'recV5']);
    expect(d.zendesk.addTicketComment).not.toHaveBeenCalled();
    expect(store.records.get('recV5')?.closedAt).toBe(NOW.toISOString());
  });

  it('never reminds a held version that has no recorded notice (legacy holds stay manual)', async () => {
    const store = memoryHoldNotices({});
    const d = deps({ store, versions: { recV5: heldVersion() } });
    const result = await sendPendingHoldReminders(d);
    expect(result.reminded).toEqual([]);
    expect(d.zendesk.addTicketComment).not.toHaveBeenCalled();
  });

  it('completes a pending notice once the version has a ticket, sending the NOTICE copy, not a reminder', async () => {
    const store = memoryHoldNotices({
      recV6: { ticketId: null, noticeAt: null, reminders: 0, pendingSince: new Date(NOW.getTime() - 60 * 60 * 1000).toISOString() },
    });
    const d = deps({ store, versions: { recV6: heldVersion({ versionId: 'recV6', versionNumber: 6, zendeskTicketId: '1193675', daysInCurrentStage: 0 }) } });

    const result = await sendPendingHoldReminders(d);

    expect(result.noticed).toEqual(['recV6']);
    expect(result.reminded).toEqual([]);
    expect(d.zendesk.addTicketComment).toHaveBeenCalledTimes(1);
    expect(d.zendesk.addTicketComment).toHaveBeenCalledWith('1193675', expect.objectContaining({ isPublic: true }));
    const html = (d.zendesk.addTicketComment as ReturnType<typeof vi.fn>).mock.calls[0]?.[1]?.htmlBody as string;
    expect(html).toContain('We received');
    expect(html).toContain('Awesome Popups v6');
    expect(html).not.toContain('on hold for');
    expect(store.records.get('recV6')).toMatchObject({ ticketId: '1193675', noticeAt: NOW.toISOString(), reminders: 0 });
    expect(store.records.get('recV6')?.pendingSince).toBeUndefined();
    // Internal trace so the channel knows the late notice went out.
    const slackText = String((d.slack.postMessage as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]?.text);
    expect(slackText).toContain('notice sent');
    expect(slackText).toContain('1193675');
  });

  it('keeps a pending notice waiting while the version still has no ticket, and closes it if the hold lifts', async () => {
    const store = memoryHoldNotices({
      recNoTicket: { ticketId: null, noticeAt: null, reminders: 0, pendingSince: NOW.toISOString() },
      recLifted: { ticketId: null, noticeAt: null, reminders: 0, pendingSince: NOW.toISOString() },
    });
    const d = deps({
      store,
      versions: {
        recNoTicket: heldVersion({ versionId: 'recNoTicket', zendeskTicketId: undefined }),
        recLifted: heldVersion({ versionId: 'recLifted', reviewStatus: '🆕Ready for Review', holdReason: undefined }),
      },
    });
    const result = await sendPendingHoldReminders(d);
    expect(result.noticed).toEqual([]);
    expect(result.skipped).toContain('recNoTicket');
    expect(result.closed).toEqual(['recLifted']);
    expect(d.zendesk.addTicketComment).not.toHaveBeenCalled();
    expect(store.records.get('recNoTicket')?.pendingSince).toBe(NOW.toISOString());
  });

  it('round-trips records through the D1-shaped store', async () => {
    const rows = new Map<string, string>();
    const db = {
      prepare(query: string) {
        const run = async () => undefined;
        return {
          bind(...values: unknown[]) {
            return {
              async first<T>() {
                if (query.startsWith('SELECT value')) {
                  const value = rows.get(String(values[0]));
                  return (value ? { value } : null) as T | null;
                }
                return null as T | null;
              },
              async run() {
                if (query.startsWith('INSERT')) rows.set(String(values[0]), String(values[1]));
                return undefined;
              },
            };
          },
          async all<T>() {
            if (query.startsWith('SELECT key, value')) {
              return { results: [...rows.entries()].filter(([k]) => k.startsWith('hold-notice:')).map(([key, value]) => ({ key, value })) as T[] };
            }
            return { results: [] as T[] };
          },
          run,
        };
      },
    };
    const store = createD1HoldNoticeStore(db);
    await store.put('recV5', { ticketId: '1178490', noticeAt: '2026-09-16T00:00:00.000Z', reminders: 0 });
    expect(await store.get('recV5')).toMatchObject({ ticketId: '1178490', reminders: 0 });
    expect(await store.get('recNope')).toBeNull();
    const listed = await store.list();
    expect(listed).toEqual([{ versionId: 'recV5', ticketId: '1178490', noticeAt: '2026-09-16T00:00:00.000Z', reminders: 0 }]);
  });
  describe('comment route (a version with no Zendesk ticket)', () => {
    const noTicket = (overrides: Partial<AppReviewVersion> = {}) => heldVersion({ zendeskTicketId: undefined, ...overrides });

    it('is off without a valid actor address', () => {
      const client = {} as ReviewCommentsClient;
      expect(buildHoldCommentRoute(client, undefined)).toBeNull();
      expect(buildHoldCommentRoute(client, 'not an address')).toBeNull();
      expect(buildHoldCommentRoute(null, 'marketplace-bot@webflow.com')).toBeNull();
      expect(buildHoldCommentRoute(client, ' Marketplace-Bot@webflow.com ')?.actorEmail).toBe('marketplace-bot@webflow.com');
    });

    it('completes a pending notice on the comment thread and releases only its own draft, with the notice email', async () => {
      const pendingSince = new Date(NOW.getTime() - 60 * 60 * 1000).toISOString();
      const store = memoryHoldNotices({ recV5: { ticketId: null, noticeAt: null, reminders: 0, pendingSince } });
      const c = commentRoute();
      const d = deps({ store, comments: c.route, versions: { recV5: noTicket() } });

      const result = await sendPendingHoldReminders(d);

      expect(result.errors).toEqual([]);
      expect(result.noticed).toEqual(['recV5']);
      expect(d.zendesk.addTicketComment).not.toHaveBeenCalled();
      expect(c.add).toHaveBeenCalledWith('recV5', 'marketplace-bot@webflow.com', {
        assetRef: 'recAsset',
        body: expect.stringContaining('We received Awesome Popups v5'),
        visibility: 'draft',
        requestKey: holdNoticeRequestKey('recV5', pendingSince),
      });
      expect(c.release).toHaveBeenCalledWith(
        'recV5',
        'marketplace-bot@webflow.com',
        { recipientEmail: 'dev@example.com', recipientName: 'Flowout', assetName: 'Awesome Popups', assetType: 'App', versionNumber: 5, kind: 'policy_notice' },
        [{ id: 'c1', editedAt: null }],
      );
      expect(store.records.get('recV5')).toEqual({ ticketId: null, noticeAt: NOW.toISOString(), reminders: 0, route: 'comments' });
      const slackText = String((d.slack.postMessage as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]?.text);
      expect(slackText).toContain('review comment thread');
      expect(slackText).not.toContain('Zendesk');
    });

    it('releases nothing while the thread holds other drafts, and sends once they are gone', async () => {
      const pendingSince = NOW.toISOString();
      const store = memoryHoldNotices({ recV5: { ticketId: null, noticeAt: null, reminders: 0, pendingSince } });
      const blocked = commentRoute({ otherDrafts: true });
      const d = deps({ store, comments: blocked.route, versions: { recV5: noTicket() } });

      const first = await sendPendingHoldReminders(d);
      expect(first.noticed).toEqual([]);
      expect(first.skipped).toEqual(['recV5']);
      expect(first.errors).toEqual([]);
      expect(store.records.get('recV5')).toMatchObject({ noticeAt: null, pendingSince, draftId: 'c1' });
      expect(d.slack.postMessage).not.toHaveBeenCalled();

      // The reviewer released their feedback, and the notice with it: the same key answers the released comment.
      for (const comment of blocked.saved.values()) comment.visibility = 'released';
      blocked.release.mockClear();
      const second = await sendPendingHoldReminders(d);
      expect(second.noticed).toEqual(['recV5']);
      expect(blocked.saved.size).toBe(1);
      expect(blocked.release).not.toHaveBeenCalled();
      expect(store.records.get('recV5')?.draftId).toBeUndefined();
    });

    it('removes a notice that still waits as a draft when the hold ends, so a later release cannot send it', async () => {
      const store = memoryHoldNotices({ recV5: { ticketId: null, noticeAt: null, reminders: 0, pendingSince: NOW.toISOString() } });
      const blocked = commentRoute({ otherDrafts: true });
      const versions: Record<string, AppReviewVersion> = { recV5: noTicket() };
      const d = deps({ store, comments: blocked.route, versions });
      await sendPendingHoldReminders(d);
      expect(blocked.saved.size).toBe(1);

      versions.recV5 = noTicket({ reviewStatus: '🆕Ready for Review', holdReason: undefined });
      const result = await sendPendingHoldReminders(d);

      expect(result.closed).toEqual(['recV5']);
      expect(blocked.remove).toHaveBeenCalledWith('c1', 'marketplace-bot@webflow.com');
      expect(blocked.saved.size).toBe(0);
      expect(store.records.get('recV5')).toMatchObject({ closedAt: NOW.toISOString() });
      expect(store.records.get('recV5')?.draftId).toBeUndefined();
    });

    it('repeats the send of a failed email on the next sweep and writes no second comment', async () => {
      const pendingSince = new Date(NOW.getTime() - 60 * 60 * 1000).toISOString();
      const store = memoryHoldNotices({ recV5: { ticketId: null, noticeAt: null, reminders: 0, pendingSince } });
      const c = commentRoute({ emailFails: true });
      const d = deps({ store, comments: c.route, versions: { recV5: noTicket() } });

      expect((await sendPendingHoldReminders(d)).noticed).toEqual(['recV5']);
      expect(store.records.get('recV5')).toMatchObject({ noticeAt: NOW.toISOString(), route: 'comments', emailPending: true });

      // Still failing: the email stays owed.
      await sendPendingHoldReminders(d);
      expect(c.release).toHaveBeenLastCalledWith('recV5', 'marketplace-bot@webflow.com', undefined, []);
      expect(store.records.get('recV5')?.emailPending).toBe(true);

      c.options.emailFails = false;
      await sendPendingHoldReminders(d);
      expect(store.records.get('recV5')?.emailPending).toBeUndefined();
      expect(c.add).toHaveBeenCalledTimes(1);

      // No call once nothing is owed.
      c.release.mockClear();
      await sendPendingHoldReminders(d);
      expect(c.release).not.toHaveBeenCalled();
    });

    it('stops the email retry after the service has dropped the email', async () => {
      const store = memoryHoldNotices({
        recV5: { ticketId: null, noticeAt: new Date(NOW.getTime() - 2 * DAY).toISOString(), reminders: 0, route: 'comments', emailPending: true },
      });
      const c = commentRoute({ emailFails: true });
      const d = deps({ store, comments: c.route, versions: { recV5: noTicket() } });
      await sendPendingHoldReminders(d);
      expect(c.release).not.toHaveBeenCalled();
      expect(store.records.get('recV5')?.emailPending).toBeUndefined();
    });

    it('keeps a version with a ticket on the ticket route, also with the comment route on', async () => {
      const store = memoryHoldNotices({ recV5: { ticketId: null, noticeAt: null, reminders: 0, pendingSince: NOW.toISOString() } });
      const c = commentRoute();
      const d = deps({ store, comments: c.route, versions: { recV5: heldVersion() } });
      const result = await sendPendingHoldReminders(d);
      expect(result.noticed).toEqual(['recV5']);
      expect(d.zendesk.addTicketComment).toHaveBeenCalledTimes(1);
      expect(c.add).not.toHaveBeenCalled();
      expect(store.records.get('recV5')?.route).toBeUndefined();
    });

    it('removes its waiting draft when a ticket appears and the ticket takes the notice', async () => {
      const store = memoryHoldNotices({ recV5: { ticketId: null, noticeAt: null, reminders: 0, pendingSince: NOW.toISOString() } });
      const blocked = commentRoute({ otherDrafts: true });
      const versions: Record<string, AppReviewVersion> = { recV5: noTicket() };
      const d = deps({ store, comments: blocked.route, versions });
      await sendPendingHoldReminders(d);
      expect(store.records.get('recV5')?.draftId).toBe('c1');

      versions.recV5 = heldVersion();
      const result = await sendPendingHoldReminders(d);

      expect(result.noticed).toEqual(['recV5']);
      expect(d.zendesk.addTicketComment).toHaveBeenCalledTimes(1);
      expect(blocked.remove).toHaveBeenCalledWith('c1', 'marketplace-bot@webflow.com');
      expect(blocked.saved.size).toBe(0);
      expect(store.records.get('recV5')).toMatchObject({ ticketId: '1178490', noticeAt: NOW.toISOString() });
      expect(store.records.get('recV5')?.draftId).toBeUndefined();
    });

    it('keeps the draft id when the release fails with a service error, and removes the draft when the hold ends', async () => {
      const store = memoryHoldNotices({ recV5: { ticketId: null, noticeAt: null, reminders: 0, pendingSince: NOW.toISOString() } });
      const c = commentRoute();
      c.release.mockRejectedValueOnce(new ReviewCommentsClientError('REVIEW_COMMENTS_UNREACHABLE', 'down', 503));
      const versions: Record<string, AppReviewVersion> = { recV5: noTicket() };
      const d = deps({ store, comments: c.route, versions });

      const first = await sendPendingHoldReminders(d);
      expect(first.errors).toHaveLength(1);
      expect(store.records.get('recV5')).toMatchObject({ noticeAt: null, draftId: 'c1' });

      versions.recV5 = noTicket({ reviewStatus: '🆕Ready for Review', holdReason: undefined });
      await sendPendingHoldReminders(d);
      expect(c.remove).toHaveBeenCalledWith('c1', 'marketplace-bot@webflow.com');
      expect(c.saved.size).toBe(0);
    });

    it('sends the reminder on the route of the notice', async () => {
      const noticeAt = new Date(NOW.getTime() - 8 * DAY).toISOString();
      const store = memoryHoldNotices({ recV5: { ticketId: null, noticeAt, reminders: 0, route: 'comments' } });
      const c = commentRoute();
      // A ticket that appears later does not move the reminders off the thread the notice is on.
      const d = deps({ store, comments: c.route, versions: { recV5: heldVersion() } });

      const result = await sendPendingHoldReminders(d);

      expect(result.reminded).toEqual(['recV5']);
      expect(d.zendesk.addTicketComment).not.toHaveBeenCalled();
      expect(c.add).toHaveBeenCalledWith(
        'recV5',
        'marketplace-bot@webflow.com',
        expect.objectContaining({ body: expect.stringContaining('on hold for 8 days'), requestKey: holdReminderRequestKey('recV5', noticeAt, 1) }),
      );
      expect(c.release).toHaveBeenCalledTimes(1);
      expect(store.records.get('recV5')).toMatchObject({ reminders: 1, lastReminderAt: NOW.toISOString(), route: 'comments' });
      expect(String((d.slack.postMessage as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]?.text)).toContain('its review comment thread (reminder 1)');
    });

    it('leaves a record that is not an app, and a version with no ticket when the route is off', async () => {
      const pending: HoldNoticeRecord = { ticketId: null, noticeAt: null, reminders: 0, pendingSince: NOW.toISOString() };
      const c = commentRoute();
      const notApp = deps({ store: memoryHoldNotices({ recV5: pending }), comments: c.route, asset: null, versions: { recV5: noTicket() } });
      expect((await sendPendingHoldReminders(notApp)).skipped).toEqual(['recV5']);
      expect(c.add).not.toHaveBeenCalled();

      const off = deps({ store: memoryHoldNotices({ recV5: pending }), versions: { recV5: noTicket() } });
      expect((await sendPendingHoldReminders(off)).skipped).toEqual(['recV5']);
    });

    it('request keys stay inside the limit of the comments service', () => {
      const keys = [
        holdNoticeRequestKey('recAbCdEfGhIjKlMnO', NOW.toISOString()),
        holdReminderRequestKey('recAbCdEfGhIjKlMnO', NOW.toISOString(), 12),
      ];
      for (const key of keys) expect(key).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    });
  });
});
