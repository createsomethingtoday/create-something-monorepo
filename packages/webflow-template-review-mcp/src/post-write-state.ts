/**
 * Read-after-write state and the publishing guard for decision writes.
 *
 * A write tool that returns ok says only that the write call was accepted. Airtable automations can change
 * the record afterwards, so the tools re-read the record and report what is stored now. The same record
 * shape feeds the approve guard, which refuses a New Asset whose publishing steps are not done.
 */

import { findFeedbackTextChange, findMarkdownEscapes } from './airtable.js';
import { parseChecklist } from './checklist.js';
import { MARKETPLACE_STATUS_DELISTED, MARKETPLACE_STATUS_PUBLISHED } from './schema.js';

/** The part of a version record that the state and the guard read. */
export interface StateVersion {
  reviewStatus?: string;
  reviewFeedback?: string;
  rejectionFeedback?: string;
  zendeskTicketId?: string;
  releaseId?: string;
  publishingChecklist?: string;
}

/** The part of an asset record that the state and the guard read. */
export interface StateAsset {
  marketplaceStatus?: string;
  publishedDate?: string;
  mrpId?: string;
  mrpIdOverride?: string;
  primaryTagIds?: string[];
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
   * True when the stored text differs from the sent text only by Markdown backslash escapes that Airtable added.
   * `field_matches_sent` is still true then (the creator sees the same text); this flag keeps the difference visible.
   * null: not comparable.
   */
  field_differs_only_by_markdown_escapes: boolean | null;
  /** The characters that carry an added escape in the stored text. Empty when there is none. */
  markdown_escaped_characters: string[];
  /**
   * Do the comments released in this call equal the text just sent? `not_tracked`: another sender (the Airtable
   * automation) releases the feedback and the comments service is off. `not_yet_released`: the automation releases
   * the feedback and no comment is released yet (it can still come; read the version again). `unavailable`: the read failed.
   */
  released_snapshot_matches_sent: boolean | 'not_tracked' | 'not_yet_released' | 'unavailable';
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
  /** Only when the version's ticket link changed in this call. */
  ticket?: { id: string | null; id_before: string | null };
  /** Which signal decided whether the asset is a New Asset (never live). */
  new_asset: NewAssetDetection;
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
  /** Which version field holds the text that was sent. Default review_feedback. */
  sentFeedbackField?: 'review_feedback' | 'rejection_feedback';
  /** True when the Airtable automation, not this server, releases the feedback comments. */
  releasedByAutomation?: boolean;
  /** False for a write that must not change the status (a draft save). Default true. */
  expectStatusChange?: boolean;
  /** True for a write that sends no feedback (a status change alone): the no-change note then says only that. */
  statusOnly?: boolean;
  /** The ticket link before the write. Pass it for a write that can change the link. */
  ticketBefore?: string | null;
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
  const stored = context.sentFeedbackField === 'rejection_feedback' ? version.rejectionFeedback : version.reviewFeedback;
  const field_matches_sent = stored === undefined ? null : findFeedbackTextChange(sent, stored) === null;
  const markdown_escaped_characters = stored === undefined || !field_matches_sent ? [] : findMarkdownEscapes(sent, stored);
  const field_differs_only_by_markdown_escapes = stored === undefined ? null : field_matches_sent === true && markdown_escaped_characters.length > 0;
  const base = { field_matches_sent, field_differs_only_by_markdown_escapes, markdown_escaped_characters };
  if (!context.readComments) return { ...base, released_snapshot_matches_sent: 'not_tracked', released_at: null };
  try {
    const since = (context.startedAt ?? new Date()).getTime() - CLOCK_SKEW_MS;
    const released = (await context.readComments())
      .filter((comment) => comment.visibility === 'released' && (context.releasedByAutomation || comment.authorRole === 'reviewer') && comment.releasedAt && Date.parse(comment.releasedAt) >= since)
      .sort((a, b) => Date.parse(a.releasedAt as string) - Date.parse(b.releasedAt as string));
    // Feedback over the service limit goes out as several comments, so the parts are joined before the compare.
    const matches = released.length > 0 && compact(released.map((comment) => comment.body).join('')) .includes(compact(sent));
    if (context.releasedByAutomation && released.length === 0) return { ...base, released_snapshot_matches_sent: 'not_yet_released', released_at: null };
    return {
      ...base,
      released_snapshot_matches_sent: matches,
      released_at: released.length > 0 ? (released[released.length - 1].releasedAt as string) : null,
    };
  } catch {
    return { ...base, released_snapshot_matches_sent: 'unavailable', released_at: null };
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
  if (changed === false && context.expectStatusChange !== false) {
    attention.push(
      context.statusOnly
        ? `The review status did not change in this call (it was already ${before ?? 'the same'}).`
        : `The review status did not change in this call (it was already ${before ?? 'the same'}). A write that changes no status can leave the decision automation idle: check released_at and the feedback state before you report the feedback as sent.`,
    );
  }
  if (context.feedback) {
    if (context.feedback.field_matches_sent === false) attention.push('The Review Feedback field does not equal the text that was sent.');
    if (context.feedback.field_differs_only_by_markdown_escapes) {
      attention.push(`The stored text carries Markdown escapes that were not sent (characters: ${context.feedback.markdown_escaped_characters.join(' ')}). The creator sees the same text; field_matches_sent is true.`);
    }
    if (context.feedback.released_snapshot_matches_sent === 'not_yet_released') {
      attention.push('The release automation has not released the feedback yet. Read the version again before you report it as sent.');
    }
    if (context.feedback.released_snapshot_matches_sent === false) {
      attention.push('No released comment equals the text that was sent: nothing was released in this call, or what was released differs.');
    }
  }
  const ticketNow = version.zendeskTicketId ?? null;
  const ticketChanged = context.ticketBefore !== undefined && context.ticketBefore !== ticketNow;
  if (ticketChanged) attention.push(`The ticket link of the version changed in this call: ${context.ticketBefore ?? 'none'} -> ${ticketNow ?? 'none'}. Decision emails now go to the new ticket.`);
  const newAsset = detectNewAsset(asset);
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
    ...(ticketChanged ? { ticket: { id: ticketNow, id_before: context.ticketBefore ?? null } } : {}),
    new_asset: newAsset,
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

export interface NewAssetDetection {
  is_new: boolean;
  /** The signal that decided it. The record has no explicit "new" flag, so this is an inference. */
  signal: 'published_date_present' | 'marketplace_status_published_or_delisted' | 'no_published_date_and_status_not_published_or_delisted';
  marketplace_status: string | null;
  published_date_present: boolean;
}

/**
 * A New Asset has never been live: no published date and no Published or Delisted Marketplace status.
 * (Assumption: the record has no explicit "new" flag; the Marketplace status and published date are the signal.)
 * The result names the signal that decided it, so a reviewer can see why a refusal did or did not apply.
 */
export function detectNewAsset(asset: StateAsset): NewAssetDetection {
  const status = asset.marketplaceStatus ?? '';
  const published_date_present = Boolean(asset.publishedDate?.trim());
  const base = { marketplace_status: asset.marketplaceStatus ?? null, published_date_present };
  if (published_date_present) return { ...base, is_new: false, signal: 'published_date_present' };
  if (status === MARKETPLACE_STATUS_PUBLISHED || status === MARKETPLACE_STATUS_DELISTED || /publish|delist/i.test(status)) {
    return { ...base, is_new: false, signal: 'marketplace_status_published_or_delisted' };
  }
  return { ...base, is_new: true, signal: 'no_published_date_and_status_not_published_or_delisted' };
}

export function isNewAsset(asset: StateAsset): boolean {
  return detectNewAsset(asset).is_new;
}

export interface PublishingGap {
  new_asset: boolean;
  /** Which signal decided the New Asset check. */
  new_asset_detection: NewAssetDetection;
  missing: string[];
}

/** What a call that also completes publishing will fill in itself, so it does not count as missing. */
export interface PublishingFills {
  /** A release is attached by the call (complete_publishing always resolves one). */
  release?: boolean;
  /** The call writes a valid Template ID (mrp_id_overwrite). */
  templateId?: boolean;
  /** The call checks every Publishing Checklist item (mark_all_publishing_items). */
  allChecklistItems?: boolean;
}

/** What is not done yet before a New Asset can be approved. Empty `missing` for an asset that has been live. */
export function findPublishingGap(version: StateVersion, asset: StateAsset, releaseRecordId?: string, fills: PublishingFills = {}): PublishingGap {
  const new_asset_detection = detectNewAsset(asset);
  if (!new_asset_detection.is_new) return { new_asset: false, new_asset_detection, missing: [] };
  const missing: string[] = [];
  if (!fills.allChecklistItems) {
    for (const item of parseChecklist(version.publishingChecklist).items) {
      if (!item.checked) missing.push(`Publishing Checklist item ${item.index} is not checked: ${item.text.trim()}`);
    }
  }
  if (!fills.templateId && !hasTemplateId(asset)) missing.push('No Template ID is recorded in MRP ID (Override).');
  if (!fills.release && !version.releaseId && !releaseRecordId) missing.push('No release is linked to the version (pass release_record_id or link one first).');
  return { new_asset: true, new_asset_detection, missing };
}

export const PRIMARY_TAG_FIELD_NAME = 'Tags (Primary; 🏗️ only)';

/**
 * A New Asset publishes with empty primary-tag slots (breadcrumb, description) when the Airtable primary-tag
 * link is empty. `missing` is true only for a New Asset with no linked Tags record. An asset that has been
 * live is not refused: its listing already exists.
 */
export function findPrimaryTagGap(asset: StateAsset): { new_asset: boolean; missing: boolean; new_asset_detection: NewAssetDetection } {
  const new_asset_detection = detectNewAsset(asset);
  const hasTag = (asset.primaryTagIds ?? []).some((id) => id.trim() !== '');
  return { new_asset: new_asset_detection.is_new, missing: new_asset_detection.is_new && !hasTag, new_asset_detection };
}
