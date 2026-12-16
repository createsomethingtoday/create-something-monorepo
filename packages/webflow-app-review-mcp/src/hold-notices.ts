/**
 * Developer-facing hold notices for the exception loop (Gap 2, 9/16/2026).
 *
 * The intake hold used to be silent to the developer: the reviewer got a DM,
 * the channel got a post, the developer's Zendesk thread got nothing. Flowout
 * sat 29 days on "no action required." This module owns the two developer
 * touches the hold now makes:
 *
 *  - the notice, sent by the webhook leg when ⏸️Hold Reason becomes
 *    "Pending Exception Decision" on a version with a linked ticket
 *    (see exception-webhook.ts handleVersionHold);
 *  - the reminder, sent by the worker cron every HOLD_REMINDER_INTERVAL_DAYS
 *    while the version is still held — and ONLY for holds whose notice was
 *    recorded here. Legacy holds (before this shipped) never get an
 *    auto-reminder on top of whatever the reviewer wrote by hand.
 *
 * Both messages are creator-facing: plain language, greeting and sign-off,
 * no internal vocabulary (exception, Airtable, blocker, ⚖️). They render
 * through the same escape-first markdown path as review emails.
 *
 * Two routes (12/15/2026). A version with a Zendesk ticket keeps the ticket
 * route. A version with no ticket is on comment routing: the same text goes on
 * the version's review comment thread, which the developer reads in the Asset
 * Dashboard, and the comments service sends its notice email. The comment
 * route is off until the worker has an actor address for it (HoldCommentRoute).
 * A record keeps the route of its notice, so reminders follow it.
 */

import type { AirtableClient, AppReviewAsset, AppReviewVersion } from './airtable.js';
import { buildReleaseNotice, ReviewCommentsClientError, type ReviewCommentsClient } from './review-comments.js';
import type { SlackClient } from './slack.js';
import { renderCreatorFacingHtml, type ZendeskClient } from './zendesk.js';

export const HOLD_REMINDER_INTERVAL_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface HoldNoticeRecord {
  /** Null while the notice is pending a ticket (see pendingSince). */
  ticketId: string | null;
  /** ISO datetime the developer notice went out; null while pending. */
  noticeAt: string | null;
  reminders: number;
  lastReminderAt?: string;
  /**
   * Set when the hold fired before the Zap wrote the Zendesk ticket ID onto the
   * version (Awesome Popups v6, 9/17/2026: version 06:12:06Z, ticket 06:12:25Z).
   * The sweep completes the notice once the ticket exists, then clears this.
   */
  pendingSince?: string;
  /** Set by the sweep when the version left the hold; closed records are never touched again. */
  closedAt?: string;
  /** `comments`: the notice went on the review comment thread. Absent: the Zendesk ticket. */
  route?: 'comments';
  /**
   * Comment route: a notice or reminder of ours that waits on the thread as a
   * draft, because the version held other drafts. Removed when the hold ends,
   * so a later release of the reviewer's feedback cannot send it out of date.
   */
  draftId?: string;
  /** Comment route: the message is released but its email failed; the sweep repeats the send. */
  emailPending?: boolean;
}

export interface HoldNoticeStore {
  get(versionId: string): Promise<HoldNoticeRecord | null>;
  put(versionId: string, record: HoldNoticeRecord): Promise<void>;
  list(): Promise<Array<{ versionId: string } & HoldNoticeRecord>>;
}

const KEY_PREFIX = 'hold-notice:';
const STATE_TABLE = 'app_review_webhook_state';

/** Structural subset of D1Database so src/ stays free of workers-types. */
export interface HoldNoticeD1Like {
  prepare(query: string): {
    bind(...values: unknown[]): {
      first<T = Record<string, unknown>>(): Promise<T | null>;
      run(): Promise<unknown>;
    };
    all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
    run(): Promise<unknown>;
  };
}

/** Hold-notice records share the webhook leg's tiny D1 key/value table. */
export function createD1HoldNoticeStore(db: HoldNoticeD1Like): HoldNoticeStore {
  let ensured = false;
  const ensureTable = async () => {
    if (ensured) return;
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS ${STATE_TABLE} (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)`,
      )
      .run();
    ensured = true;
  };

  return {
    async get(versionId) {
      await ensureTable();
      const row = await db
        .prepare(`SELECT value FROM ${STATE_TABLE} WHERE key = ?`)
        .bind(`${KEY_PREFIX}${versionId}`)
        .first<{ value: string }>();
      return row ? (JSON.parse(row.value) as HoldNoticeRecord) : null;
    },
    async put(versionId, record) {
      await ensureTable();
      await db
        .prepare(
          `INSERT INTO ${STATE_TABLE} (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        )
        .bind(`${KEY_PREFIX}${versionId}`, JSON.stringify(record), new Date().toISOString())
        .run();
    },
    async list() {
      await ensureTable();
      const { results } = await db
        .prepare(`SELECT key, value FROM ${STATE_TABLE} WHERE key LIKE '${KEY_PREFIX}%'`)
        .all<{ key: string; value: string }>();
      return results.map((row) => ({
        versionId: row.key.slice(KEY_PREFIX.length),
        ...(JSON.parse(row.value) as HoldNoticeRecord),
      }));
    },
  };
}

// --- Developer-facing copy -----------------------------------------------------

export interface HoldNoticeCopyInput {
  appName: string;
  versionNumber: number | null;
  creatorName: string | null;
}

function greeting(creatorName: string | null): string {
  return `Hi ${creatorName?.trim() || 'there'},`;
}

function versionLabel(input: HoldNoticeCopyInput): string {
  return input.versionNumber !== null && input.versionNumber !== undefined
    ? `${input.appName} v${input.versionNumber}`
    : input.appName;
}

export function renderHoldNoticeMarkdown(input: HoldNoticeCopyInput): string {
  return [
    greeting(input.creatorName),
    '',
    `We received ${versionLabel(input)} and it is in our review queue. Before we can start the testing round, our team needs to make an internal policy decision on findings carried over from your previous version. That decision is on our side, and there is nothing you need to do right now.`,
    '',
    'If this version already fixed some of the items from your last review, reply here and tell us which ones. We will verify those first so they stop counting against your submission while the rest is decided.',
    '',
    'We will write back on this thread as soon as the decision lands.',
    '',
    'The Webflow Marketplace Team',
  ].join('\n');
}

export function renderHoldReminderMarkdown(input: HoldNoticeCopyInput & { daysOnHold: number }): string {
  return [
    greeting(input.creatorName),
    '',
    `A quick update on ${versionLabel(input)}: it has been on hold for ${input.daysOnHold} days while our team finishes an internal policy decision. That is longer than we aim for, and we are sorry for the wait. There is still nothing you need to do right now.`,
    '',
    'If you have fixed any items from your last review in the meantime, reply here and tell us which ones so we can verify them ahead of the decision.',
    '',
    'The Webflow Marketplace Team',
  ].join('\n');
}

// --- Comment route -------------------------------------------------------------

/**
 * How the worker writes on a review comment thread with no reviewer session:
 * the comments client and the address the comment is recorded under. The
 * developer never sees that address; the dashboard shows "Webflow review team".
 */
export interface HoldCommentRoute {
  comments: Pick<ReviewCommentsClient, 'add' | 'release' | 'remove'>;
  actorEmail: string;
}

/** The comments service keeps an unsent email for this long; after that it drops it. */
const EMAIL_RETRY_WINDOW_MS = DAY_MS;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Null unless the comments client and a valid actor address are both present. */
export function buildHoldCommentRoute(
  comments: ReviewCommentsClient | null,
  actorEmail: string | undefined,
): HoldCommentRoute | null {
  const email = actorEmail?.trim().toLowerCase() ?? '';
  if (!comments || !EMAIL_PATTERN.test(email)) return null;
  return { comments, actorEmail: email };
}

function epochSeconds(iso: string): number {
  return Math.floor(new Date(iso).getTime() / 1000);
}

/** One key for one hold: a repeat of the send returns the first comment and writes nothing. */
export function holdNoticeRequestKey(versionId: string, pendingSince: string): string {
  return `hold-notice-${versionId}-${epochSeconds(pendingSince)}`;
}

export function holdReminderRequestKey(versionId: string, noticeAt: string, nth: number): string {
  return `hold-remind-${versionId}-${epochSeconds(noticeAt)}-${nth}`;
}

/**
 * Puts one message on the version's comment thread and releases it to the
 * developer, with the notice email when the asset has a usable address.
 *
 * `blocked`: the version holds other drafts (a reviewer's feedback in
 * progress). A release sends every draft on a version, so nothing is released;
 * our draft stays and the next sweep tries again. If the reviewer releases
 * first, the message goes out with their feedback and the next sweep sees it.
 * The caller records `commentId` so the draft is removed if the hold ends first.
 *
 * `email_failed`: the message is released, but the service could not send the
 * email. The caller records that; `retryHoldEmail` repeats the send.
 */
export interface HoldCommentResult {
  outcome: 'sent' | 'blocked' | 'email_failed';
  commentId: string;
}

export async function postHoldComment(
  route: HoldCommentRoute,
  input: {
    version: Pick<AppReviewVersion, 'versionId' | 'versionNumber'>;
    asset: Pick<AppReviewAsset, 'assetId' | 'appName' | 'creatorEmail' | 'creatorName'>;
    body: string;
    requestKey: string;
    /**
     * Runs once the message exists as a draft, before the release. The caller
     * saves the draft id here, so the draft can be removed later also when the
     * release fails with a service error.
     */
    onDraft?: (commentId: string) => Promise<void>;
  },
): Promise<HoldCommentResult> {
  const { version, asset } = input;
  const comment = await route.comments.add(version.versionId, route.actorEmail, {
    assetRef: asset.assetId,
    body: input.body,
    visibility: 'draft',
    requestKey: input.requestKey,
  });
  const commentId = comment.id;
  if (comment.visibility === 'released') return { outcome: 'sent', commentId };
  await input.onDraft?.(commentId);
  const notice = buildReleaseNotice({
    email: asset.creatorEmail,
    name: asset.creatorName,
    assetName: asset.appName,
    assetType: 'App',
    versionNumber: version.versionNumber,
    // Not review feedback: the service sends its notice email, not "new review feedback".
    kind: 'policy_notice',
  });
  try {
    const { notification } = await route.comments.release(version.versionId, route.actorEmail, notice, [
      { id: commentId, editedAt: comment.editedAt },
    ]);
    return { outcome: notification?.status === 'failed' ? 'email_failed' : 'sent', commentId };
  } catch (error) {
    if (error instanceof ReviewCommentsClientError && error.status === 409) return { outcome: 'blocked', commentId };
    throw error;
  }
}

/**
 * Repeats the send of an email the service still owes for the version. A
 * release that expects no drafts releases nothing and only delivers what is
 * queued. False: the email is still owed (the send failed again, or the version
 * holds drafts and the service refused the call).
 */
export async function retryHoldEmail(route: HoldCommentRoute, versionId: string): Promise<boolean> {
  try {
    const { notification } = await route.comments.release(versionId, route.actorEmail, undefined, []);
    return notification?.status !== 'failed';
  } catch (error) {
    if (error instanceof ReviewCommentsClientError && error.status === 409) return false;
    throw error;
  }
}

/** Removes a message of ours that still waits as a draft. One that is already released, or gone, stays as it is. */
export async function discardHoldDraft(route: HoldCommentRoute, draftId: string): Promise<void> {
  try {
    await route.comments.remove(draftId, route.actorEmail);
  } catch (error) {
    if (error instanceof ReviewCommentsClientError && (error.status === 409 || error.status === 404)) return;
    throw error;
  }
}

// --- Reminder sweep (worker cron) ---------------------------------------------

export interface HoldReminderDeps {
  /** Null: the ticket route is off. */
  zendesk: ZendeskClient | null;
  /** Null or absent: the comment route is off. */
  comments?: HoldCommentRoute | null;
  slack: SlackClient;
  airtable: AirtableClient;
  store: HoldNoticeStore;
  exceptionChannelId: string;
  /** View-scoped record URL base ending in `/`. */
  versionViewUrlBase: string;
  now?: () => Date;
  logger?: (message: string) => void;
}

export interface HoldReminderResult {
  /** Pending notices completed this pass (ticket appeared after the hold). */
  noticed: string[];
  reminded: string[];
  closed: string[];
  skipped: string[];
  errors: string[];
}

function daysBetween(fromIso: string, to: Date): number {
  return Math.floor((to.getTime() - new Date(fromIso).getTime()) / DAY_MS);
}

/**
 * Walk recorded hold notices. A version that left the hold is closed out
 * silently; a version still held past the interval (since the notice or the
 * last reminder) gets one public reminder, on the route its notice took, plus
 * a channel nudge so the decision-makers see the clock too.
 */
export async function sendPendingHoldReminders(deps: HoldReminderDeps): Promise<HoldReminderResult> {
  const now = (deps.now ?? (() => new Date()))();
  const log = deps.logger ?? (() => {});
  const result: HoldReminderResult = { noticed: [], reminded: [], closed: [], skipped: [], errors: [] };

  const records = await deps.store.list();
  for (const record of records) {
    if (record.closedAt) continue;
    const { versionId, ...notice } = record;
    try {
      const version = await deps.airtable.getVersionById(versionId);
      const stillHeld =
        version !== null &&
        version.reviewStatus === '⏸️On Hold' &&
        version.holdReason === 'Pending Exception Decision';
      if (!stillHeld) {
        // A message that never went out is now out of date: take it off the thread before the record closes.
        const { draftId, emailPending: _emailPending, ...kept } = notice;
        if (draftId && deps.comments) await discardHoldDraft(deps.comments, draftId);
        await deps.store.put(versionId, { ...kept, closedAt: now.toISOString() });
        result.closed.push(versionId);
        continue;
      }

      const asset = version.assetId ? await deps.airtable.getAssetById(version.assetId) : null;
      const appName = asset?.appName ?? version.versionId;
      const versionLabelText = `${appName}${version.versionNumber !== undefined ? ` v${version.versionNumber}` : ''}`;
      const copy = { appName, versionNumber: version.versionNumber ?? null, creatorName: null };
      const link = `<${deps.versionViewUrlBase}${versionId}|Open Asset Version>`;

      // Pending: the hold fired before the ticket existed, or the comment thread
      // could not take the notice then. Complete the notice now.
      if (notice.noticeAt === null) {
        const ticketId = version.zendeskTicketId ?? notice.ticketId;
        if (ticketId && deps.zendesk) {
          // A ticket appeared while our notice waited on the thread as a draft: the ticket takes the
          // notice, so remove the draft first, or a later release would send the notice a second time.
          if (notice.draftId && deps.comments) await discardHoldDraft(deps.comments, notice.draftId);
          await deps.zendesk.addTicketComment(ticketId, {
            htmlBody: renderCreatorFacingHtml(renderHoldNoticeMarkdown(copy)),
            isPublic: true,
          });
          const { pendingSince: _pendingSince, draftId: _draftId, ...rest } = notice;
          await deps.store.put(versionId, { ...rest, ticketId, noticeAt: now.toISOString(), reminders: 0 });
          await deps.slack.postMessage({
            channel: deps.exceptionChannelId,
            text: [
              `:mailbox_with_mail: Developer hold notice sent — \`${versionLabelText}\` on Zendesk ticket ${ticketId}.`,
              `The ticket ID landed on the version after the hold fired, so the notice went out on the sweep${notice.pendingSince ? ` (${Math.round((now.getTime() - new Date(notice.pendingSince).getTime()) / 60000)} min late)` : ''}.`,
              link,
            ].join('\n'),
          });
          result.noticed.push(versionId);
          continue;
        }
        // No ticket: the version is on comment routing. `asset` is null for a record that is not an app.
        if (!ticketId && deps.comments && asset) {
          const pendingSince = notice.pendingSince ?? now.toISOString();
          const { outcome } = await postHoldComment(deps.comments, {
            version,
            asset,
            body: renderHoldNoticeMarkdown(copy),
            requestKey: holdNoticeRequestKey(versionId, pendingSince),
            onDraft: (draftId) => deps.store.put(versionId, { ...notice, pendingSince, draftId }),
          });
          if (outcome === 'blocked') {
            log(`hold-notice ${versionId} waits: the comment thread holds other drafts`);
            result.skipped.push(versionId);
            continue;
          }
          const { pendingSince: _pendingSince, draftId: _draftId, ...rest } = notice;
          await deps.store.put(versionId, {
            ...rest,
            ticketId: null,
            noticeAt: now.toISOString(),
            reminders: 0,
            route: 'comments',
            ...(outcome === 'email_failed' ? { emailPending: true } : {}),
          });
          await deps.slack.postMessage({
            channel: deps.exceptionChannelId,
            text: [
              `:mailbox_with_mail: Developer hold notice sent — \`${versionLabelText}\` on its review comment thread.`,
              'The notice could not go out when the hold fired, so it went out on the sweep.',
              link,
            ].join('\n'),
          });
          result.noticed.push(versionId);
          continue;
        }
        result.skipped.push(versionId);
        continue;
      }

      const sinceIso = notice.lastReminderAt ?? notice.noticeAt;

      // The last message is on the thread but its email failed: repeat the send while the service still keeps it.
      if (notice.emailPending) {
        const inWindow = now.getTime() - new Date(sinceIso).getTime() < EMAIL_RETRY_WINDOW_MS;
        const owed = inWindow && deps.comments ? !(await retryHoldEmail(deps.comments, versionId)) : false;
        if (!owed) {
          const { emailPending: _emailPending, ...rest } = notice;
          await deps.store.put(versionId, rest);
          log(`hold-email ${versionId} ${inWindow ? 'sent on retry' : 'dropped: past the retry window'}`);
        }
      }

      if (daysBetween(sinceIso, now) < HOLD_REMINDER_INTERVAL_DAYS) {
        result.skipped.push(versionId);
        continue;
      }

      const daysOnHold = daysBetween(notice.noticeAt, now);
      const nth = notice.reminders + 1;
      let where: string;
      let emailFailed = false;
      if (notice.route === 'comments') {
        if (!deps.comments || !asset) {
          result.skipped.push(versionId);
          continue;
        }
        const { outcome } = await postHoldComment(deps.comments, {
          version,
          asset,
          body: renderHoldReminderMarkdown({ ...copy, daysOnHold }),
          requestKey: holdReminderRequestKey(versionId, notice.noticeAt, nth),
          onDraft: (draftId) => deps.store.put(versionId, { ...notice, draftId }),
        });
        if (outcome === 'blocked') {
          log(`hold-reminder ${versionId} waits: the comment thread holds other drafts`);
          result.skipped.push(versionId);
          continue;
        }
        emailFailed = outcome === 'email_failed';
        where = 'its review comment thread';
      } else {
        const ticketId = version.zendeskTicketId ?? notice.ticketId;
        if (!ticketId || !deps.zendesk) {
          result.skipped.push(versionId);
          continue;
        }
        await deps.zendesk.addTicketComment(ticketId, {
          htmlBody: renderCreatorFacingHtml(renderHoldReminderMarkdown({ ...copy, daysOnHold })),
          isPublic: true,
        });
        where = `Zendesk ticket ${ticketId}`;
      }
      await deps.slack.postMessage({
        channel: deps.exceptionChannelId,
        text: [
          `:hourglass_flowing_sand: *Still on hold ${daysOnHold} days* — \`${versionLabelText}\``,
          `Developer reminded on ${where} (reminder ${nth}). The hold clears when every ⚖️ row on this app is decided or resolved in resubmission.`,
          link,
        ].join('\n'),
      });
      const { draftId: _draftId, emailPending: _emailPending, ...sent } = notice;
      await deps.store.put(versionId, {
        ...sent,
        reminders: nth,
        lastReminderAt: now.toISOString(),
        ...(emailFailed ? { emailPending: true } : {}),
      });
      result.reminded.push(versionId);
    } catch (error) {
      result.errors.push(`${versionId}: ${String(error)}`);
    }
  }

  if (result.noticed.length > 0 || result.reminded.length > 0 || result.errors.length > 0) {
    log(`hold-reminders noticed=${result.noticed.join(',') || '-'} reminded=${result.reminded.join(',') || '-'} closed=${result.closed.join(',') || '-'} errors=${result.errors.join('; ') || '-'}`);
  }
  return result;
}
