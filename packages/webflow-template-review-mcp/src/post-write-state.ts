/**
 * Read-after-write state and the publishing guard for decision writes.
 *
 * A write tool that returns ok says only that the write call was accepted. Airtable automations can change
 * the record afterwards, so the tools re-read the record and report what is stored now. The same record
 * shape feeds the approve guard, which refuses a New Asset whose publishing steps are not done.
 */

import { findFeedbackTextChange } from './airtable.js';
import { parseChecklist } from './checklist.js';
import { MARKETPLACE_STATUS_DELISTED, MARKETPLACE_STATUS_PUBLISHED } from './schema.js';

/** The part of a version record that the state and the guard read. */
export interface StateVersion {
  reviewStatus?: string;
  reviewFeedback?: string;
  releaseId?: string;
  publishingChecklist?: string;
}

/** The part of an asset record that the state and the guard read. */
export interface StateAsset {
  marketplaceStatus?: string;
  publishedDate?: string;
  mrpId?: string;
  mrpIdOverride?: string;
}

/** A comment of the review thread, as far as the state needs it. */
export interface StateComment {
  body: string;
  visibility: string;
  authorRole: string;
  releasedAt: string | null;
}

/** What a feedback-sending write (request changes) wanted the creator to get, and what is stored now. */
export interface FeedbackState {
  /** Does the Review Feedback field of the record read after the write equal the text just sent? null: not comparable. */
  field_matches_sent: boolean | null;
  /**
   * Do the comments released in this call equal the text just sent? `not_tracked`: another sender (the Airtable
   * automation) releases the feedback, or the comments service is off. `unavailable`: the read failed.
   */
  released_snapshot_matches_sent: boolean | 'not_tracked' | 'unavailable';
  /** The newest release time among the comments released in this call, or null when nothing was released. */
  released_at: string | null;
}

export interface PostWriteStateOk {
  status: 'ok';
  source: 'read_after_write';
  read_at: string;
  review_status: string | null;
  /** The status before the write, from the record read just before it. null when it was not read. */
  review_status_before: string | null;
  /** Did the review status change in this call? null when the status before is unknown. */
  review_status_changed: boolean | null;
  asset_marketplace_status: string | null;
  publishing_progress: { checked: number; total: number } | null;
  mrp_id_present: boolean;
  release_linked: boolean;
  /** Only for a write that sends feedback. */
  feedback?: FeedbackState;
  /** Facts that the reviewer must read before they report the result as done. */
  attention: string[];
  note: string;
}

export interface PostWriteStateUnavailable {
  status: 'unavailable';
  source: 'read_after_write';
  reason: string;
  note: string;
}

export type PostWriteState = PostWriteStateOk | PostWriteStateUnavailable;

const STATE_NOTE =
  'Read from the record after the write. Airtable automations can still change it within minutes; read the version again before you report a final status.';

const TEMPLATE_ID = /^[0-9a-f]{24}$/i;

function hasTemplateId(asset: StateAsset): boolean {
  return [asset.mrpIdOverride, asset.mrpId].some((value) => typeof value === 'string' && TEMPLATE_ID.test(value.trim()));
}

/** What the caller knew before the write, and what the write was meant to send. */
export interface WriteContext {
  statusBefore?: string | null;
  /** The feedback text that the write sent to the creator (request changes). Omit for a write that sends none. */
  sentFeedback?: string;
  /** Start of the write. Only comments released at or after this time (less a clock skew) count as released by it. */
  startedAt?: Date;
  /** Reads the thread comments; undefined when another sender releases the feedback or the comments service is off. */
  readComments?: () => Promise<StateComment[]>;
}

// The comments service and this server do not share a clock. A release a little before the write started
// does not count, but a skew of this size is allowed.
const CLOCK_SKEW_MS = 60_000;

const compact = (text: string) => text.replace(/\s+/g, '');

async function feedbackState(version: StateVersion, context: WriteContext): Promise<FeedbackState> {
  const sent = context.sentFeedback ?? '';
  const stored = version.reviewFeedback;
  const field_matches_sent = stored === undefined ? null : findFeedbackTextChange(sent, stored) === null;
  if (!context.readComments) return { field_matches_sent, released_snapshot_matches_sent: 'not_tracked', released_at: null };
  try {
    const since = (context.startedAt ?? new Date()).getTime() - CLOCK_SKEW_MS;
    const released = (await context.readComments())
      .filter((comment) => comment.visibility === 'released' && comment.authorRole === 'reviewer' && comment.releasedAt && Date.parse(comment.releasedAt) >= since)
      .sort((a, b) => Date.parse(a.releasedAt as string) - Date.parse(b.releasedAt as string));
    // Feedback over the service limit goes out as several comments, so the parts are joined before the compare.
    const matches = released.length > 0 && compact(released.map((comment) => comment.body).join('')) .includes(compact(sent));
    return {
      field_matches_sent,
      released_snapshot_matches_sent: matches,
      released_at: released.length > 0 ? (released[released.length - 1].releasedAt as string) : null,
    };
  } catch {
    return { field_matches_sent, released_snapshot_matches_sent: 'unavailable', released_at: null };
  }
}

/** Build the state block from records that were read after the write. */
export function buildPostWriteState(
  version: StateVersion,
  asset: StateAsset,
  readAt: Date = new Date(),
  context: WriteContext & { feedback?: FeedbackState } = {},
): PostWriteStateOk {
  const checklist = parseChecklist(version.publishingChecklist);
  const before = context.statusBefore ?? null;
  const after = version.reviewStatus ?? null;
  const changed = before === null ? null : before !== after;
  const attention: string[] = [];
  if (changed === false) {
    attention.push(
      `The review status did not change in this call (it was already ${before ?? 'the same'}). A write that changes no status can leave the decision automation idle: check released_at and the feedback state before you report the feedback as sent.`,
    );
  }
  if (context.feedback) {
    if (context.feedback.field_matches_sent === false) attention.push('The Review Feedback field does not equal the text that was sent.');
    if (context.feedback.released_snapshot_matches_sent === false) {
      attention.push('No released comment equals the text that was sent: nothing was released in this call, or what was released differs.');
    }
  }
  return {
    status: 'ok',
    source: 'read_after_write',
    read_at: readAt.toISOString(),
    review_status: after,
    review_status_before: before,
    review_status_changed: changed,
    asset_marketplace_status: asset.marketplaceStatus ?? null,
    publishing_progress: checklist.summary.total > 0 ? { checked: checklist.summary.checked, total: checklist.summary.total } : null,
    mrp_id_present: hasTemplateId(asset),
    release_linked: Boolean(version.releaseId),
    ...(context.feedback ? { feedback: context.feedback } : {}),
    attention,
    note: STATE_NOTE,
  };
}

/**
 * Re-read the version and its asset. Never throws: a failed read must not turn a finished write into an
 * error, so it returns an `unavailable` block that says the read failed and not the write.
 */
export async function readPostWriteState(
  readScoped: (versionId: string) => Promise<{ version: StateVersion; asset: StateAsset }>,
  versionId: string,
  context: WriteContext = {},
): Promise<PostWriteState> {
  try {
    const { version, asset } = await readScoped(versionId);
    const feedback = context.sentFeedback?.trim() ? await feedbackState(version, { ...context, sentFeedback: context.sentFeedback.trim() }) : undefined;
    return buildPostWriteState(version, asset, new Date(), { ...context, feedback });
  } catch (error) {
    return {
      status: 'unavailable',
      source: 'read_after_write',
      reason: error instanceof Error ? error.message : String(error),
      note: 'The write was made. The read after the write failed, so the stored state is not confirmed. Read the version again before you report a status.',
    };
  }
}

/**
 * A New Asset has never been live: no published date and no Published or Delisted Marketplace status.
 * (Assumption: the record has no explicit "new" flag; the Marketplace status and published date are the signal.)
 */
export function isNewAsset(asset: StateAsset): boolean {
  if (asset.publishedDate?.trim()) return false;
  const status = asset.marketplaceStatus ?? '';
  return status !== MARKETPLACE_STATUS_PUBLISHED && status !== MARKETPLACE_STATUS_DELISTED && !/publish|delist/i.test(status);
}

export interface PublishingGap {
  new_asset: boolean;
  missing: string[];
}

/** What is not done yet before a New Asset can be approved. Empty `missing` for an asset that has been live. */
export function findPublishingGap(version: StateVersion, asset: StateAsset, releaseRecordId?: string): PublishingGap {
  if (!isNewAsset(asset)) return { new_asset: false, missing: [] };
  const missing: string[] = [];
  for (const item of parseChecklist(version.publishingChecklist).items) {
    if (!item.checked) missing.push(`Publishing Checklist item ${item.index} is not checked: ${item.text.trim()}`);
  }
  if (!hasTemplateId(asset)) missing.push('No Template ID is recorded in MRP ID (Override).');
  if (!version.releaseId && !releaseRecordId) missing.push('No release is linked to the version (pass release_record_id or link one first).');
  return { new_asset: true, missing };
}
