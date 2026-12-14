import {
  CHECKLIST_KINDS,
  parseChecklist,
  setAllChecklistItems,
  setChecklistItemStates,
  type ChecklistItemChange,
  type ChecklistItemUpdate,
  type ChecklistKind,
  type ChecklistSummary,
  type ParsedChecklist,
} from './checklist.js';
import {
  ASSET_COMPATIBILITY_ALIASES,
  CONFIRMED_ASSET_FIELDS,
  CONFIRMED_RELEASE_FIELDS,
  CONFIRMED_WRITE_FIELD_IDS,
  CONFIRMED_VERSION_FIELDS,
  DEFAULT_AIRTABLE_BASE_ID,
  DELIST_ASSET_FIELD_IDS,
  CREATOR_PRIMARY_EMAIL_FIELD,
  CREATOR_TABLE_NAME,
  FEATURED_ASSET_FIELDS,
  FEATURED_ASSET_FIELD_IDS,
  FEATURED_VOTE_FIELDS,
  FEATURED_VOTE_OPTIONS,
  FEATURED_VOTING_STATE_FIELDS,
  IMPROVEMENT_AREA_OPTIONS,
  MARKETPLACE_STATUS_DELISTED,
  MARKETPLACE_STATUS_PUBLISHED,
  METRICS_ASSET_FIELD_IDS,
  QUALITY_RATING_OPTIONS,
  REVIEW_STATUS_OPTIONS,
  TABLE_IDS,
  TAG_FIELD_IDS,
  isTemplateLikeAsset,
} from './schema.js';
import { parseSelectChoices, readAirtableError, readCachedSelectChoices, refusedSelectChoices, storeSelectChoices, type SelectChoicesResult } from './select-choices.js';

type CollaboratorRef = {
  id: string;
  email?: string;
  name?: string;
};

export type TemplateReviewQueueStatus = 'ready_to_review' | 'in_review' | 'changes_requested' | 'approved' | 'published';
export type TemplateReviewQueueAssignmentFilter = 'any' | 'assigned' | 'unassigned';
export type TemplateReviewQueueSort = 'submittedDate_desc' | 'submittedDate_asc' | 'decisionDate_desc' | 'decisionDate_asc';

export class AirtableClientError extends Error {
  code: string;
  status?: number;
  details?: unknown;

  constructor(code: string, message: string, status?: number, details?: unknown) {
    super(message);
    this.name = 'AirtableClientError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

// The Airtable → Zendesk email composer renders feedback as HTML without escaping,
// so a literal tag like <script type="…"> is parsed as markup and Zendesk's sanitizer
// drops it plus everything after it — the creator receives a silently truncated email
// (observed: Onart, ZD 1170959, 2026-08-08). Matches tag-shaped sequences like
// <script …>, </div>, <br/>; deliberately not <https://…> autolinks or "x < y".
const RAW_HTML_TAG_PATTERN = /<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]*)?\/?>/;

export function findRawHtmlTag(text: string): string | null {
  const match = RAW_HTML_TAG_PATTERN.exec(text);
  return match ? match[0] : null;
}

function assertNoRawHtmlInCreatorFeedback(field: 'review_feedback' | 'rejection_feedback', value: string | undefined): void {
  if (value === undefined) return;
  const tag = findRawHtmlTag(value);
  if (tag !== null) {
    throw new AirtableClientError(
      'RAW_HTML_IN_FEEDBACK',
      `${field} contains a raw HTML tag (${tag}). The Zendesk email pipeline parses creator-facing feedback as HTML, and a raw tag truncates the delivered email — everything after it is silently dropped. Rewrite the reference without angle brackets, e.g. \`script type="application/ld+json"\` in backticks.`,
      400,
      { field, tag },
    );
  }
}

// 📝Review Feedback is a rich text field: Airtable parses the text as Markdown when it is
// saved and can change it (a backslash before punctuation is dropped; observed: Nooir,
// 2026-11-23, a quoted "\@" reached the creator as "@"). The Review Status Trigger
// automation sends the stored text to the creator, so a changed text must stop the decision.
//
// A list marker is also rewritten: "1)" is stored as "1.", and both mean the same list. The compare treats
// them as equal, so a reviewer is not stopped for a change that the creator cannot see.
function normalizeFeedbackText(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/^(\s*)(\d+)[.)]/gm, '$1$2.').trim();
}

// Airtable also adds Markdown backslash escapes to the stored text (an underscore after a dot comes back as
// "\_"). The creator sees the rendered character, so an added escape is not a change. This applies to the
// STORED side only: a backslash that the reviewer sent and Airtable dropped ("\@" stored as "@") is a
// change that the creator can see, and it must still stop the decision.
function unescapeStoredMarkdown(text: string): string {
  return text.replace(/\\([!-/:-@[-`{-~])/g, '$1');
}

/**
 * The characters that carry a Markdown backslash escape in the stored text but not in the sent text. These are
 * escapes that Airtable added; `findFeedbackTextChange` ignores them because the creator sees the same text.
 */
export function findMarkdownEscapes(sent: string, stored: string): string[] {
  const pattern = /\\([!-/:-@[-`{-~])/g;
  const sentEscapes = new Set([...sent.matchAll(pattern)].map((match) => match[1]));
  return [...new Set([...stored.matchAll(pattern)].map((match) => match[1]).filter((char) => !sentEscapes.has(char)))];
}

/** Null when the stored text is the text that was sent; otherwise where they first differ. */
export function findFeedbackTextChange(sent: string, stored: string): { index: number; sent: string; stored: string } | null {
  const a = normalizeFeedbackText(sent);
  const b = normalizeFeedbackText(unescapeStoredMarkdown(stored));
  if (a === b) return null;
  let index = 0;
  while (index < a.length && index < b.length && a[index] === b[index]) index += 1;
  const from = Math.max(0, index - 30);
  return { index, sent: a.slice(from, index + 30), stored: b.slice(from, index + 30) };
}

type FeedbackFieldName = 'review_feedback' | 'rejection_feedback';

/** What happened to the field after the compare found a change. Only `restored` means the field holds the earlier text again. */
export type FeedbackRestoreStatus =
  | 'restored'
  | 'restore_write_failed'
  | 'restore_readback_failed'
  | 'restore_readback_mismatch'
  | 'kept_new_text'
  | 'previous_text_unknown';

export interface FeedbackRestoreResult {
  field: FeedbackFieldName;
  status: FeedbackRestoreStatus;
  detail?: string;
}

function describeRestore(result: FeedbackRestoreResult): string {
  const field = result.field;
  switch (result.status) {
    case 'restored':
      return `The ${field} field was restored to the text it held before this call, and a read after the restore confirms it.`;
    case 'kept_new_text':
      return `The ${field} field now holds the new text as Airtable changed it. It was NOT restored, because keep_changed_feedback was set.`;
    case 'previous_text_unknown':
      return `The ${field} field now holds the new text as Airtable changed it. It was NOT restored, because the earlier text was not available to this call.`;
    case 'restore_write_failed':
      return `The ${field} field now holds the new text as Airtable changed it. The restore write FAILED (${result.detail ?? 'unknown error'}), so the field was NOT restored.`;
    case 'restore_readback_failed':
      return `A restore of the ${field} field was written, but the read after it FAILED (${result.detail ?? 'unknown error'}), so it is NOT confirmed. Read the field before you rely on it.`;
    case 'restore_readback_mismatch':
      return `A restore of the ${field} field was written, but the read after it does not equal the earlier text, so it is NOT confirmed. The field may hold changed text.`;
  }
}

/**
 * Compare each saved feedback field with what was sent. On a change, put the earlier text back, read the field
 * again, and refuse with the result. The refusal says "restored" only when the read proves it.
 */
async function enforceFeedbackStoredAsSent(
  fields: Array<{ field: FeedbackFieldName; sent: string | undefined; stored: string | undefined; previous: string | null | undefined; fieldKey: string }>,
  statusHeld: boolean,
  keepChanged: boolean,
  restore: (fieldKey: string, previous: string) => Promise<void>,
  readBack: (field: FeedbackFieldName) => Promise<string | undefined>,
): Promise<void> {
  const changed: Array<{ field: FeedbackFieldName; change: NonNullable<ReturnType<typeof findFeedbackTextChange>>; result: FeedbackRestoreResult }> = [];
  for (const entry of fields) {
    // A response without the field cannot be compared; Airtable returns it by name on every update.
    if (entry.sent === undefined || entry.stored === undefined) continue;
    const change = findFeedbackTextChange(entry.sent, entry.stored);
    if (change === null) continue;
    let result: FeedbackRestoreResult;
    if (keepChanged) {
      result = { field: entry.field, status: 'kept_new_text' };
    } else if (entry.previous === undefined) {
      result = { field: entry.field, status: 'previous_text_unknown' };
    } else {
      const previous = entry.previous ?? '';
      try {
        await restore(entry.fieldKey, previous);
      } catch (error) {
        changed.push({ field: entry.field, change, result: { field: entry.field, status: 'restore_write_failed', detail: error instanceof Error ? error.message : String(error) } });
        continue;
      }
      try {
        const after = await readBack(entry.field);
        const holds = findFeedbackTextChange(previous, after ?? '') === null;
        result = { field: entry.field, status: holds ? 'restored' : 'restore_readback_mismatch' };
      } catch (error) {
        result = { field: entry.field, status: 'restore_readback_failed', detail: error instanceof Error ? error.message : String(error) };
      }
    }
    changed.push({ field: entry.field, change, result });
  }
  if (changed.length === 0) return;
  const first = changed[0];
  const restored = changed.every((item) => item.result.status === 'restored');
  throw new AirtableClientError(
    'FEEDBACK_TEXT_CHANGED',
    `Airtable changed the ${first.field} text when it saved it (rich text Markdown), near "${first.change.sent}" (stored as "${first.change.stored}"). ` +
      (statusHeld ? 'The review status was not changed and nothing was sent to the creator. ' : '') +
      changed.map((item) => describeRestore(item.result)).join(' ') +
      ' Reword that part without Markdown characters such as a backslash, then send it again.',
    409,
    {
      field: first.field,
      ...first.change,
      status_changed: false,
      restored,
      restore: changed.map((item) => item.result),
      // True only when the read after the restore proved it. Never inferred.
      field_holds_new_text: !restored,
    },
  );
}

function assertFeedbackUnchangedAfterStatus(field: 'review_feedback' | 'rejection_feedback', sent: string | undefined, stored: string | undefined): void {
  if (sent === undefined || stored === undefined) return;
  const change = findFeedbackTextChange(sent, stored);
  if (change === null) return;
  throw new AirtableClientError(
    'FEEDBACK_REPLACED_DURING_DECISION',
    `Another save replaced the ${field} text while this decision was written, near "${change.stored}". The review status WAS changed, so the creator may get the other text. Read the review thread now and send a correction if it is wrong.`,
    409,
    { field, ...change, status_changed: true },
  );
}

// A published Webflow site legitimately serves assets under two cdn.prod.website-files.com
// prefixes: the site ID (Designer/Assets-panel uploads) and the CMS database ID (uploads
// made through CMS image fields). Reviewer sessions that crawl the HTML and group image
// URLs by prefix read the second one as "another project" and ask the creator to
// re-upload — a fix the creator cannot make, because CMS uploads always land under the
// CMS database ID (observed: Aentoria ZD 1193704 2026-10-01, Upodes ZD 1203560 2026-10-13).
// A genuine cross-site dependency does exist: elements pasted between sites keep the
// original site's asset URLs, which die if that site is deleted (Webflow Help Center,
// "Copy and paste between sites"). That shows up as a THIRD prefix, neither the site ID
// nor the CMS database ID, and the feedback must cite it. So this guard rejects only an
// UNEVIDENCED claim: the item asserts a source relationship ("served from a different
// project", "hosted in other projects", "another project's images") about an asset and
// cites no 24-hex ID. An item that withdraws or negates the claim ("ignore the earlier
// item about images from a different project", "not from another project") is the
// correction the policy asks for and must go through. An item that both asserts and
// mentions an earlier round slips past this backstop; the prompt and contract policy
// are the primary defence.
// A feedback item is a numbered/bulleted line plus any continuation lines up to the next
// marker or blank line, so "Images:\nThese come from another project" is one item.
const CROSS_PROJECT_PHRASE = '(?:different|another|other|separate|external)\\s+(?:webflow\\s+)?projects?';
const ASSET_NOUN = '(?:images?|assets?|files?|photos?|videos?|media|thumbnails?|cdn|urls?|prefix(?:es)?)';
// A hosting/transfer construction, not any preposition: "used in another project" is an
// originality remark, "served from another project" is a hosting claim.
const HOSTING_RELATION =
  `(?:(?:served|hosted|load(?:s|ed|ing)?|stored|uploaded|come(?:s)?|coming|pulled|referenced|linked|sourced|fetched|delivered)\\s+(?:from|in|on|by|within|under)` +
  `|(?:are|is|were|was)\\s+(?:also\\s+|still\\s+)?(?:from|in|on)` +
  `|${ASSET_NOUN}\\s+(?:from|in|on))`;
const CROSS_PROJECT_CLAIM_PATTERN = new RegExp(
  `\\b${HOSTING_RELATION}\\s+(?:a\\s+|an\\s+|the\\s+|this\\s+|that\\s+|some\\s+)?(${CROSS_PROJECT_PHRASE})\\b` +
    `|\\b(${CROSS_PROJECT_PHRASE.replace('projects?', "project(?:s'|'s)")})\\s+(?:images?|assets?|files?|photos?|videos?|media|cdn|urls?)\\b`,
  'gi',
);
const ASSET_NOUN_PATTERN = new RegExp(`\\b${ASSET_NOUN}\\b`, 'i');
const ASSET_ID_EVIDENCE_PATTERN = /\b[0-9a-f]{24}\b/i;
const WITHDRAWAL_CONTEXT_PATTERN =
  /\b(?:ignore|disregard|withdraw(?:n|s|ing|al)?|retract(?:ed|s|ing|ion)?|false positive|no change (?:is )?needed|not\s+(?:from|served|hosted|loaded|in)\b|(?:earlier|previous|prior)\s+(?:item|request|claim|feedback|round|note)|in error|was (?:wrong|incorrect|mistaken|withdrawn))\b/i;
// A list marker or a Markdown heading starts a new feedback item; only the list marker
// makes it a list item (a heading is carried into the list items that follow it).
const FEEDBACK_LIST_MARKER_PATTERN = /^\s*(?:\d+[.)]|[-*•])\s/;
const FEEDBACK_ITEM_START_PATTERN = /^\s*(?:\d+[.)]|[-*•]|#{1,6})\s/;

const FEEDBACK_HEADING_MAX_LENGTH = 120;

// Returns the feedback item containing `index`. A list item also carries the short
// heading/label line that introduces its list ("### Images" / "Images:"), so a claim split
// across a heading and a bullet is evaluated with both.
function feedbackItemAt(text: string, index: number): string {
  const items: Array<{ start: number; end: number; listItem: boolean }> = [];
  let itemStart = 0;
  let offset = 0;
  let previousBlank = false;
  let currentIsListItem = false;
  for (const [i, line] of text.split('\n').entries()) {
    if (i > 0 && (FEEDBACK_ITEM_START_PATTERN.test(line) || previousBlank)) {
      items.push({ start: itemStart, end: offset - 1, listItem: currentIsListItem });
      itemStart = offset;
      currentIsListItem = false;
    }
    if (offset === itemStart) currentIsListItem = FEEDBACK_LIST_MARKER_PATTERN.test(line);
    previousBlank = line.trim() === '';
    offset += line.length + 1;
  }
  items.push({ start: itemStart, end: text.length, listItem: currentIsListItem });

  const position = items.findIndex((range) => index >= range.start && index <= range.end);
  const item = items[position === -1 ? items.length - 1 : position];
  const body = text.slice(item.start, item.end);
  if (!item.listItem) return body;
  const heading = items
    .slice(0, position === -1 ? items.length - 1 : position)
    .reverse()
    .find((range) => !range.listItem);
  const headingText = heading ? text.slice(heading.start, heading.end).trim() : '';
  // A heading is one short line with no sentence punctuation ("### Images", "Images:");
  // an intro sentence or paragraph is not carried, so its withdrawals and asset words
  // stay out of the list items.
  const isHeading =
    headingText.length > 0 &&
    headingText.length <= FEEDBACK_HEADING_MAX_LENGTH &&
    !headingText.includes('\n') &&
    !/[.;!?](?:\s|$)/.test(headingText);
  return isHeading ? `${headingText}\n${body}` : body;
}

// The sentence containing `index`: withdrawal and evidence must sit in the same sentence as
// the claim, so "not hosted on this project; they come from another project" is still a
// claim and "Site ID: <id>. Images are hosted in another project" is still unevidenced.
// A dot ends a sentence only before whitespace or end of text, so a cited
// cdn.prod.website-files.com/<id>/ prefix stays in the sentence.
const SENTENCE_BOUNDARY_PATTERN = /[.;!?](?=\s|$)|\n/g;

function sentenceAt(text: string, index: number): string {
  let start = 0;
  let end = text.length;
  for (const boundary of text.matchAll(SENTENCE_BOUNDARY_PATTERN)) {
    const at = boundary.index ?? 0;
    if (at < index) {
      start = at + boundary[0].length;
    } else {
      end = at;
      break;
    }
  }
  return text.slice(start, end);
}

export function findCrossProjectAssetClaim(text: string): string | null {
  for (const match of text.matchAll(CROSS_PROJECT_CLAIM_PATTERN)) {
    const index = match.index ?? 0;
    const item = feedbackItemAt(text, index);
    const sentence = sentenceAt(text, index);
    if (
      ASSET_NOUN_PATTERN.test(item) &&
      !ASSET_ID_EVIDENCE_PATTERN.test(sentence) &&
      !WITHDRAWAL_CONTEXT_PATTERN.test(sentence)
    ) {
      return match[1] ?? match[2] ?? match[0];
    }
  }
  return null;
}

function assertNoCrossProjectAssetClaim(field: 'review_feedback' | 'rejection_feedback', value: string | undefined): void {
  if (value === undefined) return;
  const phrase = findCrossProjectAssetClaim(value);
  if (phrase !== null) {
    throw new AirtableClientError(
      'CROSS_PROJECT_ASSET_CLAIM',
      `${field} claims assets come from a "${phrase}" without citing the asset ID prefix. A cdn.prod.website-files.com/<id>/ prefix other than the site ID is usually the site's CMS database ID (the prefix on CMS-bound images, which change per collection item or page), not another project, and re-uploading keeps that prefix. Flag a cross-site dependency only when the prefix matches neither the site ID (data-wf-site) nor the CMS database ID, and cite that 24-hex prefix in the same sentence as the claim. Otherwise drop this item, or if an earlier round sent it, withdraw it explicitly.`,
      400,
      { field, phrase },
    );
  }
}

export interface TemplateReviewQueueItem {
  assetId: string;
  templateName: string;
  latestReviewStatus?: string;
  latestReviewFeedback?: string;
  latestReviewDate?: string;
  qualityRating?: string;
  websiteUrl?: string;
  previewSiteUrl?: string;
  submittedDate?: string;
  marketplaceStatus?: string;
  decisionDate?: string;
  priceString?: string;
  assignableVersionId?: string;
  reviewOwner?: CollaboratorRef | null;
  normalizedStatus?: TemplateReviewQueueStatus | null;
  /**
   * Only for rows whose normalizedStatus is changes_requested: which of the two statuses it is. The filter
   * `changes_requested` returns both; this keeps them apart. response_to_review is the status that follows a
   * creator response (a status the review automation sets), not a time-based fact.
   */
  changesRequestedKind?: 'changes_requested' | 'response_to_review';
  isReadyToReview?: boolean;
  isUnassigned?: boolean;
  canAssign?: boolean;
  canReview?: boolean;
  canPublish?: boolean;
  isAssignedToCurrentReviewer?: boolean;
  isBlockedByOtherReviewer?: boolean;
}

export type TemplateReviewAssetSearchMode = 'contains' | 'exact';

export interface TemplateReviewFeaturedCandidate {
  assetId: string;
  templateName: string;
  websiteUrl?: string;
  /** Public Marketplace listing page, campaign UTM removed so reviewer visits are not attributed to it. */
  listingUrl?: string;
  submittedDate?: string;
  monthsSinceSubmission: number | null;
  qualityScore?: string;
  categories: string[];
  creatorId?: string;
  creatorName?: string;
  creatorTimesFeatured?: number;
  creatorTemplatesInUpcomingBatch?: number;
  reviewerPick: boolean;
  reviewerPickReason?: string;
  reviewerPickReasonAiDraft?: string;
  isFeatured: boolean;
  featuredPeriod?: string;
  votingStateId?: string;
  marketplaceStatus?: string;
  /** False means the notifier will skip this creator until 🎨🔑Creator WF User ID is backfilled. */
  hasCreatorWfUserId: boolean;
  /** Pre-pick checks a reviewer must clear by hand; empty when the candidate is ready. */
  readinessWarnings: string[];
  voteTallies?: {
    up: number;
    down: number;
    net: number;
    inQualifiedPool: boolean;
  };
}

export interface TemplateReviewFeaturedCandidatesQuery {
  monthsBack?: number;
  includeAlreadyFeatured?: boolean;
  /** Default true: only 🚀Marketplace Status = Published (drops archived, delisted and unpublished assets). */
  publishedOnly?: boolean;
  limit?: number;
}

export interface TemplateReviewFeaturedCandidatesResult {
  monthsBackApplied: number;
  includeAlreadyFeaturedApplied: boolean;
  publishedOnlyApplied: boolean;
  summary: {
    templatesAvailable: number;
    creatorsAvailable: number;
    currentMonthCount: number;
    pastMonthsCount: number;
    reviewerPicksMade: number;
    pickReasonsWritten: number;
    /** Candidate count per template category, for balancing the batch across category trends. */
    categoryCounts: Record<string, number>;
    /** Candidates whose creator has no 🎨🔑Creator WF User ID — the featured email would be skipped. */
    missingCreatorWfUserIdCount: number;
  };
  candidates: TemplateReviewFeaturedCandidate[];
}

export interface TemplateFeaturedPickInput {
  reviewer_pick?: boolean;
  pick_reason_draft?: string;
  pick_reason?: string;
}

export interface TemplateFeaturedPickResult {
  candidate: TemplateReviewFeaturedCandidate;
  warnings: string[];
}

export type TemplateFeaturedVoteChoice = keyof typeof FEATURED_VOTE_OPTIONS;

export interface TemplateFeaturedVoteInput {
  vote: TemplateFeaturedVoteChoice;
  note?: string;
}

export interface TemplateFeaturedVoteResult {
  assetId: string;
  templateName: string;
  votingStateId: string;
  voteId: string;
  action: 'created' | 'updated';
  vote: string;
  note?: string;
  tallies: {
    up: number;
    down: number;
    net: number;
    inQualifiedPool: boolean;
  };
}

export interface TemplateFeaturedFlagOptions {
  overrideSelectionChecks?: boolean;
}

export interface TemplateFeaturedFlagResult {
  assetId: string;
  templateName: string;
  isFeatured: boolean;
  featuredPeriod?: string;
  notifiedForPeriod?: string;
  reviewerPickReason?: string;
  overriddenChecks?: string[];
  warnings: string[];
}

export interface TemplateReviewAsset extends TemplateReviewQueueItem {
  /** Creator contact for outbound Zendesk tickets: 👀 Override when set, else the 🎨Creator rollup. */
  creatorEmail?: string;
  creatorName?: string;
  /** Record id of the linked 🎨Creator (first link), for the identity gate. */
  creatorRecordId?: string;
  uid?: string;
  description?: string;
  descriptionShort?: string;
  descriptionLongHtml?: string;
  adminDetailPagePath?: string;
  adminRecommendedType?: string;
  categoryNames?: string[];
  categoryCmsSlugs?: string[];
  categoryGroupDisplayNames?: string[];
  categoryGroupCmsSlugs?: string[];
  mrpId?: string;
  mrpIdOverride?: string;
  /** Linked Tags record ids of the primary tag (🏗️ only). Empty when unset. */
  primaryTagIds?: string[];
  thumbnailImageUrl?: string;
  secondaryThumbnailUrls?: string[];
  carouselImageUrls?: string[];
  marketplaceStatus?: string;
  latestReviewDate?: string;
  rejectionFeedback?: string;
  rejectionFeedbackHtml?: string;
  publishedDate?: string;
  decisionDate?: string;
  templatePriceFilter?: number;
  priceString?: string;
}

export interface TemplateReviewAttachment {
  url: string;
  filename?: string;
  type?: string;
  sizeBytes?: number;
  width?: number;
  height?: number;
}

export interface TemplateReviewAssetThumbnails {
  assetId: string;
  templateName: string;
  thumbnail: TemplateReviewAttachment | null;
  secondaryThumbnails: TemplateReviewAttachment[];
  carouselImages: TemplateReviewAttachment[];
}

export interface TemplateReviewVersion {
  versionId: string;
  assetId?: string;
  releaseId?: string;
  reviewOwner?: CollaboratorRef | null;
  reviewStatus?: string;
  qualityRating?: string;
  improvementAreas?: string[];
  creatorTrustLevel?: number;
  reviewFeedback?: string;
  agentReviewFeedback?: string;
  reviewChecklist?: string;
  publishingChecklist?: string;
  releaseDate?: string;
  decisionDate?: string;
  rejectReason?: string;
  rejectionFeedback?: string;
  mrpIdOverwrite?: string;
  versionNumber?: number;
  createdAt?: string;
  createdBy?: string;
  /** Linked Zendesk ticket (creator-facing review thread), when the intake automation set one. */
  zendeskTicketId?: string;
  zendeskSubject?: string;
  rawFields: Record<string, unknown>;
}

export interface TemplateReviewQueueQuery {
  limit?: number;
  status?: TemplateReviewQueueStatus;
  assigned?: TemplateReviewQueueAssignmentFilter;
  sort?: TemplateReviewQueueSort;
  currentReviewer?: CollaboratorRef | null;
  onlyAssignedToCurrentReviewer?: boolean;
  includeCompleted?: boolean;
}

export interface TemplateReviewContext {
  versionId: string;
  assetId?: string;
  templateName?: string;
  reviewOwner?: CollaboratorRef | null;
  reviewStatus?: string;
  qualityRating?: string;
  improvementAreas?: string[];
  reviewFeedback?: string;
  reviewChecklist?: string;
  publishingChecklist?: string;
  /** Progress counts for both checklist fields, for gating and reporting. */
  checklistProgress: Record<ChecklistKind, ChecklistSummary>;
  canAssign: boolean;
  canReview: boolean;
  canPublish: boolean;
  isAssignedToCurrentReviewer: boolean;
  currentReviewer?: CollaboratorRef | null;
  asset?: TemplateReviewAsset | null;
  version: TemplateReviewVersion;
  /** Identity-pass status line, added by the get_review_context tool. */
  identityVerification?: { status: string; line: string; mode: string; service?: Record<string, unknown> };
}

export interface TemplateReviewMetricsWindow {
  startDate: string;
  endDate: string;
  days: number;
}

export interface TemplateReviewMarketplaceMetrics {
  window: TemplateReviewMetricsWindow;
  totals: {
    templatesScanned: number;
    submissions: number;
    decisions: number;
    approvals: number;
    rejections: number;
    published: number;
  };
  reviewStatusActivity: Record<string, number>;
  backlogSnapshot: {
    ready_to_review: number;
    in_review: number;
    changes_requested: number;
    approved: number;
    published: number;
    unknown: number;
  };
  qualityRatingSnapshot: Record<string, number>;
  turnaround: {
    decidedCount: number;
    averageHours: number | null;
  };
}

export interface TemplateReviewRelease {
  releaseId: string;
  releaseName: string;
  status?: string;
  releaseOwner?: CollaboratorRef | null;
  rawFields: Record<string, unknown>;
}

export interface TemplateReviewVersionSearchResult {
  asset: TemplateReviewAsset;
  versions: TemplateReviewVersion[];
}

export interface CompletePublishingInput {
  release_record_id?: string;
  release_date_local?: string;
  time_zone?: string;
  approve_version?: boolean;
  mrp_id_overwrite?: string;
  review_owner?: unknown;
  /**
   * Opt in to flipping every `🚀Publishing Checklist` item to `[x]`.
   *
   * Defaults to false: publishing must not assert that steps a reviewer never
   * performed were completed, or the checklist loses its audit value.
   */
  mark_all_publishing_items?: boolean;
}

export interface ChecklistFieldSnapshot extends ParsedChecklist {
  kind: ChecklistKind;
  fieldName: string;
  present: boolean;
}

export type TemplateReviewChecklists = Record<ChecklistKind, ChecklistFieldSnapshot>;

export interface VersionChecklistsResult {
  versionId: string;
  assetId?: string;
  templateName?: string;
  checklists: TemplateReviewChecklists;
}

export interface SetChecklistItemsInput {
  checklist: ChecklistKind;
  items: readonly (ChecklistItemUpdate & { expectedText: string })[];
  /** Stale-read guard: reject if the item count changed since the caller read it. */
  expected_total: number;
  review_owner?: unknown;
}

export interface SetChecklistItemsResult {
  versionId: string;
  checklist: ChecklistKind;
  fieldName: string;
  changed: ChecklistItemChange[];
  before: ChecklistSummary;
  after: ChecklistSummary;
  items: ParsedChecklist['items'];
  /** False when every requested state already matched, so no write was issued. */
  written: boolean;
  updatedVersion: TemplateReviewVersion;
}

export interface VersionReviewUpdateInput {
  review_owner?: unknown;
  review_status?: string;
  quality_rating?: string;
  improvement_areas?: string[];
  review_feedback?: string;
  agent_review_feedback?: string;
  /**
   * Full replacement text for a checklist field. Internal-only: reachable via
   * setVersionChecklistItems / completePublishing, which always supply a
   * parser-produced edit of the current value. Not exposed as a tool parameter —
   * an arbitrary caller-supplied value can destroy structured reviewer state.
   */
  review_checklist?: string;
  publishing_checklist?: string;
  release_date?: string;
  release_record_id?: string;
  mrp_id_overwrite?: string;
  reject_reason?: string;
  rejection_feedback?: string;
  /**
   * The text of each creator-facing feedback field before this call, from a fresh read: a string, or null when
   * the field was empty. When the compare finds that Airtable changed the new text, the field is written back to
   * this value and read again. A field that is not listed cannot be restored, and the refusal says so.
   */
  previous_feedback?: { review_feedback?: string | null; rejection_feedback?: string | null };
  /** Opt in per call: leave the changed new text in the field and do not restore. The decision is still refused. */
  keep_changed_feedback?: boolean;
}

export interface AssignReviewerInput {
  review_owner: unknown;
}

export interface TemplateAssetMetadataUpdateInput {
  template_name?: string;
  description?: string;
  description_short?: string;
  description_long_html?: string;
  website_url?: string;
  preview_site_url?: string;
  thumbnail_image_url?: string | null;
  thumbnail_image_secondary_urls?: string[];
  carousel_image_urls?: string[];
  /** A Tags record id that resolvePrimaryTag returned. Never a name: the name is checked first. */
  primary_tag_id?: string;
}

export interface PrimaryTag {
  id: string;
  name: string;
}

export interface TemplateAssetPublishingUpdateInput {
  mrp_id_overwrite?: string;
}

export interface AirtableClientOptions {
  apiKey: string;
  baseId?: string;
  fetchFn?: typeof fetch;
  reviewOwnerReassertionDelayMs?: number;
}

export interface AgentFeedbackQueueQuery {
  limit?: number;
  includeStatuses?: string[];
  includeExistingFeedback?: boolean;
  submittedSince?: string;
  submittedUntil?: string;
  sortDirection?: 'asc' | 'desc';
  viewId?: string;
}

export interface AirtableRecord {
  id: string;
  createdTime?: string;
  fields: Record<string, unknown>;
}

interface NormalizedReviewOwner {
  fieldValue: { id: string } | null;
  id: string | null;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeReviewOwnerInput(value: unknown): NormalizedReviewOwner {
  if (value === null) {
    return { fieldValue: null, id: null };
  }
  if (typeof value === 'string') {
    return { fieldValue: { id: value }, id: value };
  }
  if (value && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'string') {
    const id = (value as { id: string }).id;
    return { fieldValue: { id }, id };
  }
  throw new AirtableClientError('INVALID_REVIEW_OWNER', 'review_owner must be null, a collaborator id string, or an object with an id.', 400);
}

type MetricsAssetSnapshot = Pick<TemplateReviewAsset, 'submittedDate' | 'publishedDate' | 'decisionDate' | 'marketplaceStatus' | 'latestReviewStatus' | 'latestReviewDate' | 'qualityRating'>;

const QUEUE_ASSET_FIELD_NAMES = [
  CONFIRMED_ASSET_FIELDS.type,
  CONFIRMED_ASSET_FIELDS.name,
  CONFIRMED_ASSET_FIELDS.websiteUrl,
  CONFIRMED_ASSET_FIELDS.previewSiteUrl,
  CONFIRMED_ASSET_FIELDS.marketplaceStatus,
  CONFIRMED_ASSET_FIELDS.latestReviewStatus,
  CONFIRMED_ASSET_FIELDS.latestReviewDate,
  CONFIRMED_ASSET_FIELDS.latestReviewFeedback,
  CONFIRMED_ASSET_FIELDS.qualityScore,
  CONFIRMED_ASSET_FIELDS.submittedDate,
  CONFIRMED_ASSET_FIELDS.decisionDate,
  CONFIRMED_ASSET_FIELDS.priceString,
] as const;

const QUEUE_VERSION_FIELD_NAMES = [
  CONFIRMED_VERSION_FIELDS.assetLink,
  CONFIRMED_VERSION_FIELDS.assetRecordId,
  CONFIRMED_VERSION_FIELDS.versionNumber,
  CONFIRMED_VERSION_FIELDS.submissionDatetime,
  CONFIRMED_VERSION_FIELDS.reviewOwner,
  CONFIRMED_VERSION_FIELDS.reviewStatus,
  CONFIRMED_VERSION_FIELDS.decisionDate,
] as const;

const VERSION_QUEUE_STATUS_OPTIONS: Record<Exclude<TemplateReviewQueueStatus, 'published'>, readonly string[]> = {
  ready_to_review: ['🆕Ready for Review'],
  in_review: ['🏃🏾In Review', '👀Admin Feedback Review'],
  changes_requested: ['📤Changes Requested', '🔁Response to Review'],
  approved: ['✅Approved'],
};

const ASSET_QUEUE_STATUS_PATTERNS: Record<TemplateReviewQueueStatus, readonly string[]> = {
  ready_to_review: ['ready'],
  in_review: ['in review'],
  changes_requested: ['changes requested', 'response to review'],
  approved: ['approved'],
  published: ['published', 'live'],
};

const DEFAULT_MY_QUEUE_LIMIT = 25;
const MAX_MY_QUEUE_LIMIT = 100;
const MY_QUEUE_ACTIVE_STATUSES = new Set<TemplateReviewQueueStatus>([
  'ready_to_review',
  'in_review',
  'changes_requested',
]);

function escapeFormulaValue(value: string): string {
  return value.replace(/'/g, "''");
}

function normalizeAirtableDatetime(value: string, label: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new AirtableClientError('INVALID_DATE_FILTER', `${label} must be a valid date or datetime.`, 400, {
      [label]: value,
    });
  }
  return date.toISOString();
}

function submittedSinceFormula(value: string): string {
  const iso = escapeFormulaValue(normalizeAirtableDatetime(value, 'submittedSince'));
  return `IS_AFTER({${CONFIRMED_VERSION_FIELDS.submissionDatetime}}, DATEADD(DATETIME_PARSE('${iso}'), -1, 'seconds'))`;
}

function submittedUntilFormula(value: string): string {
  const iso = escapeFormulaValue(normalizeAirtableDatetime(value, 'submittedUntil'));
  return `IS_BEFORE({${CONFIRMED_VERSION_FIELDS.submissionDatetime}}, DATEADD(DATETIME_PARSE('${iso}'), 1, 'seconds'))`;
}

function escapeFormulaStringValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function firstString(value: unknown): string | undefined {
  if (Array.isArray(value)) return firstString(value[0]);
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object' && typeof (item as { name?: unknown }).name === 'string') {
        return (item as { name: string }).name;
      }
      return undefined;
    })
    .filter((item): item is string => Boolean(item));
}

function attachmentUrls(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item || typeof item !== 'object') return undefined;
      const url = (item as { url?: unknown }).url;
      return typeof url === 'string' ? url : undefined;
    })
    .filter((item): item is string => Boolean(item));
}

function attachmentDetails(value: unknown): TemplateReviewAttachment[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item || typeof item !== 'object') return undefined;
      const raw = item as Record<string, unknown>;
      if (typeof raw.url !== 'string') return undefined;
      return {
        url: raw.url,
        ...(typeof raw.filename === 'string' ? { filename: raw.filename } : {}),
        ...(typeof raw.type === 'string' ? { type: raw.type } : {}),
        ...(typeof raw.size === 'number' && Number.isFinite(raw.size) ? { sizeBytes: raw.size } : {}),
        ...(typeof raw.width === 'number' && Number.isFinite(raw.width) ? { width: raw.width } : {}),
        ...(typeof raw.height === 'number' && Number.isFinite(raw.height) ? { height: raw.height } : {}),
      };
    })
    .filter((item): item is TemplateReviewAttachment => Boolean(item));
}

function numberValue(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return undefined;
}

function firstNumber(value: unknown): number | undefined {
  if (Array.isArray(value)) return firstNumber(value[0]);
  return numberValue(value);
}

/**
 * Complete months elapsed since submission, matching Airtable's
 * DATETIME_DIFF(TODAY(), date, 'months') semantics that the featured-batch
 * interface uses for its "Months since submission" prioritization (0 = current
 * month first, 1 = past-month fallback).
 */
function monthsSinceSubmission(submittedIso: string | undefined, now: Date): number | null {
  if (!submittedIso) return null;
  const submitted = new Date(submittedIso);
  if (Number.isNaN(submitted.getTime())) return null;
  let months = (now.getUTCFullYear() - submitted.getUTCFullYear()) * 12 + (now.getUTCMonth() - submitted.getUTCMonth());
  if (now.getUTCDate() < submitted.getUTCDate()) months -= 1;
  return Math.max(0, months);
}

function withoutQuery(value?: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return undefined;
  }
}

function mapFeaturedCandidate(record: AirtableRecord, now: Date): TemplateReviewFeaturedCandidate {
  const fields = record.fields;
  const submittedDate = firstString(fields[CONFIRMED_ASSET_FIELDS.submittedDate]);
  const marketplaceStatus = firstString(fields[CONFIRMED_ASSET_FIELDS.marketplaceStatus]);
  const hasCreatorWfUserId = stringArray(fields[FEATURED_ASSET_FIELDS.creatorWfUserId]).some((id) => id.trim() !== '');
  const readinessWarnings: string[] = [];
  if (marketplaceStatus !== MARKETPLACE_STATUS_PUBLISHED) {
    readinessWarnings.push(`not_published: 🚀Marketplace Status is ${marketplaceStatus ?? 'empty'} — a featured template must be live on the Marketplace.`);
  }
  if (!hasCreatorWfUserId) {
    readinessWarnings.push('missing_creator_wf_user_id: the creator has no 🎨🔑Creator WF User ID, so the featured notifier will skip them until it is backfilled.');
  }
  return {
    assetId: record.id,
    templateName: firstString(fields[CONFIRMED_ASSET_FIELDS.name]) ?? '',
    websiteUrl: firstString(fields[CONFIRMED_ASSET_FIELDS.websiteUrl]),
    listingUrl: withoutQuery(firstString(fields[FEATURED_ASSET_FIELDS.listingUrlUtm])),
    submittedDate,
    monthsSinceSubmission: monthsSinceSubmission(submittedDate, now),
    qualityScore: firstString(fields[CONFIRMED_ASSET_FIELDS.qualityScore]),
    categories: stringArray(fields[CONFIRMED_ASSET_FIELDS.categoryNames]),
    creatorId: stringArray(fields[FEATURED_ASSET_FIELDS.creatorLink])[0],
    creatorName: firstString(fields[FEATURED_ASSET_FIELDS.creatorName]),
    creatorTimesFeatured: firstNumber(fields[FEATURED_ASSET_FIELDS.creatorTimesFeatured]),
    creatorTemplatesInUpcomingBatch: firstNumber(fields[FEATURED_ASSET_FIELDS.creatorTemplatesInUpcomingBatch]),
    reviewerPick: fields[FEATURED_ASSET_FIELDS.reviewerPick] === true,
    reviewerPickReason: firstString(fields[FEATURED_ASSET_FIELDS.reviewerPickReason]),
    reviewerPickReasonAiDraft: firstString(fields[FEATURED_ASSET_FIELDS.reviewerPickReasonAiDraft]),
    isFeatured: fields[FEATURED_ASSET_FIELDS.isFeatured] === true,
    featuredPeriod: firstString(fields[FEATURED_ASSET_FIELDS.isFeaturedPeriod]),
    votingStateId: stringArray(fields[FEATURED_ASSET_FIELDS.votingStateLink])[0],
    marketplaceStatus,
    hasCreatorWfUserId,
    readinessWarnings,
  };
}

/**
 * The live Pick Reason is quoted VERBATIM in the creator's featured email
 * ("This is how we'll describe your template to buyers") and rendered publicly
 * on the marketplace listing. A raw HTML tag would truncate the Zendesk-parsed
 * email; internal curation shorthand would leak to a creator as-is.
 */
function assertCreatorSafePickReason(value: string): void {
  if (!value.trim()) {
    throw new AirtableClientError(
      'EMPTY_PICK_REASON',
      'pick_reason must be non-empty buyer-facing prose. To clear a reason, edit it in the Airtable interface instead.',
      400,
    );
  }
  const tag = findRawHtmlTag(value);
  if (tag !== null) {
    throw new AirtableClientError(
      'RAW_HTML_IN_PICK_REASON',
      `pick_reason contains a raw HTML tag (${tag}). The reason is quoted verbatim in the creator's featured email and rendered publicly on the marketplace listing — rewrite the reference without angle brackets.`,
      400,
      { tag },
    );
  }
}

function pickReasonStyleWarnings(value: string): string[] {
  const warnings: string[] = [];
  const length = value.trim().length;
  if (length < 250) {
    warnings.push(`pick_reason_short: ${length} chars — house style for buyer-facing reasons runs ~350–450 chars of third-person marketplace prose.`);
  }
  if (length > 600) {
    warnings.push(`pick_reason_long: ${length} chars — house style for buyer-facing reasons runs ~350–450 chars.`);
  }
  if (/main quality signal\s*:/i.test(value)) {
    warnings.push('pick_reason_internal_shorthand: "Main quality signal:" reads as internal curation shorthand and has previously leaked verbatim into creator emails and public listings — rewrite as buyer-facing prose.');
  }
  return warnings;
}

function collaboratorValue(value: unknown): CollaboratorRef | null {
  if (!value) return null;
  if (Array.isArray(value)) return collaboratorValue(value[0]);
  if (typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== 'string') return null;
  return {
    id: raw.id,
    ...(typeof raw.email === 'string' ? { email: raw.email } : {}),
    ...(typeof raw.name === 'string' ? { name: raw.name } : {}),
  };
}

function collaboratorLabel(value: unknown): string | undefined {
  const collaborator = collaboratorValue(value);
  return collaborator?.name ?? collaborator?.email ?? collaborator?.id;
}

/**
 * Read a long-text field without normalizing it.
 *
 * `firstString` trims, which makes read-modify-write lossy (a 3,924-char
 * checklist ending in `\n` comes back as 3,923 chars). Checklist edits must
 * round-trip byte-for-byte, so they read through this instead.
 */
function rawLongText(value: unknown): string | undefined {
  if (Array.isArray(value)) return rawLongText(value[0]);
  return typeof value === 'string' ? value : undefined;
}

function currentLocalDate(timeZone: string): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date());
}

const CHECKLIST_FIELD_BY_KIND: Record<ChecklistKind, string> = {
  review: CONFIRMED_VERSION_FIELDS.reviewChecklist,
  publishing: CONFIRMED_VERSION_FIELDS.publishingChecklist,
};

const CHECKLIST_INPUT_KEY_BY_KIND: Record<ChecklistKind, 'review_checklist' | 'publishing_checklist'> = {
  review: 'review_checklist',
  publishing: 'publishing_checklist',
};

function checklistSnapshot(version: TemplateReviewVersion, kind: ChecklistKind): ChecklistFieldSnapshot {
  const fieldName = CHECKLIST_FIELD_BY_KIND[kind];
  const raw = rawLongText(version.rawFields[fieldName]);
  return { kind, fieldName, present: raw !== undefined && raw.length > 0, ...parseChecklist(raw) };
}

function summarizeVersionChecklists(version: TemplateReviewVersion): Record<ChecklistKind, ChecklistSummary> {
  return {
    review: checklistSnapshot(version, 'review').summary,
    publishing: checklistSnapshot(version, 'publishing').summary,
  };
}

/** Translate a pure-parser failure into the client's error contract. */
function checklistEditError(failure: { code: string; message: string; details?: Record<string, unknown> }, context: Record<string, unknown>): AirtableClientError {
  const status = failure.code === 'CHECKLIST_EMPTY' || failure.code === 'CHECKLIST_NO_ITEMS' ? 409 : 400;
  return new AirtableClientError(failure.code, failure.message, status, { ...context, ...(failure.details ?? {}) });
}

function normalizeTagName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function mapAsset(record: AirtableRecord): TemplateReviewAsset {
  const fields = record.fields;
  return {
    assetId: record.id,
    templateName: firstString(fields[CONFIRMED_ASSET_FIELDS.name]) ?? '',
    uid: firstString(fields[CONFIRMED_ASSET_FIELDS.uid]),
    // Keep legacy API shape stable even though Airtable no longer has a separate plain description field.
    description: firstString(fields[ASSET_COMPATIBILITY_ALIASES.description]),
    descriptionShort: firstString(fields[CONFIRMED_ASSET_FIELDS.descriptionShort]),
    descriptionLongHtml: firstString(fields[CONFIRMED_ASSET_FIELDS.descriptionLongHtml]),
    adminDetailPagePath: firstString(fields[CONFIRMED_ASSET_FIELDS.adminDetailPagePath]),
    adminRecommendedType: firstString(fields[CONFIRMED_ASSET_FIELDS.adminRecommendedType]),
    categoryNames: stringArray(fields[CONFIRMED_ASSET_FIELDS.categoryNames]),
    categoryCmsSlugs: stringArray(fields[CONFIRMED_ASSET_FIELDS.categoryCmsSlugs]),
    categoryGroupDisplayNames: stringArray(fields[CONFIRMED_ASSET_FIELDS.categoryGroupDisplayName]),
    categoryGroupCmsSlugs: stringArray(fields[CONFIRMED_ASSET_FIELDS.categoryGroupCmsSlug]),
    mrpId: firstString(fields[CONFIRMED_ASSET_FIELDS.mrpId]),
    mrpIdOverride: firstString(fields[CONFIRMED_ASSET_FIELDS.mrpIdOverride]),
    primaryTagIds: stringArray(fields[CONFIRMED_ASSET_FIELDS.primaryTag]),
    websiteUrl: firstString(fields[CONFIRMED_ASSET_FIELDS.websiteUrl]),
    previewSiteUrl: firstString(fields[CONFIRMED_ASSET_FIELDS.previewSiteUrl]),
    marketplaceStatus: firstString(fields[CONFIRMED_ASSET_FIELDS.marketplaceStatus]),
    latestReviewStatus: firstString(fields[CONFIRMED_ASSET_FIELDS.latestReviewStatus]),
    latestReviewDate: firstString(fields[CONFIRMED_ASSET_FIELDS.latestReviewDate]),
    latestReviewFeedback: firstString(fields[CONFIRMED_ASSET_FIELDS.latestReviewFeedback]),
    rejectionFeedback: firstString(fields[CONFIRMED_ASSET_FIELDS.rejectionFeedback]),
    // Legacy alias retained for compatibility; Airtable now stores only the text field on the asset.
    rejectionFeedbackHtml: firstString(fields[ASSET_COMPATIBILITY_ALIASES.rejectionFeedbackHtml]),
    qualityRating: firstString(fields[CONFIRMED_ASSET_FIELDS.qualityScore]),
    thumbnailImageUrl: attachmentUrls(fields[CONFIRMED_ASSET_FIELDS.thumbnailImage])[0],
    secondaryThumbnailUrls: attachmentUrls(fields[CONFIRMED_ASSET_FIELDS.thumbnailImageSecondary]),
    carouselImageUrls: attachmentUrls(fields[CONFIRMED_ASSET_FIELDS.carouselImages]),
    submittedDate: firstString(fields[CONFIRMED_ASSET_FIELDS.submittedDate]),
    publishedDate: firstString(fields[CONFIRMED_ASSET_FIELDS.publishedDate]),
    decisionDate: firstString(fields[CONFIRMED_ASSET_FIELDS.decisionDate]),
    templatePriceFilter: numberValue(fields[CONFIRMED_ASSET_FIELDS.templatePriceFilter]),
    priceString: firstString(fields[CONFIRMED_ASSET_FIELDS.priceString]),
    creatorEmail: firstString(fields[CONFIRMED_ASSET_FIELDS.creatorEmailOverride]) ?? firstString(fields[CONFIRMED_ASSET_FIELDS.creatorEmail]),
    creatorName: firstString(fields[CONFIRMED_ASSET_FIELDS.creatorName]),
    creatorRecordId: stringArray(fields[FEATURED_ASSET_FIELDS.creatorLink])[0],
  };
}

export function toQueueItem(asset: TemplateReviewAsset, version?: TemplateReviewVersion | null, query: TemplateReviewQueueQuery = {}): TemplateReviewQueueItem {
  const reviewOwner = version?.reviewOwner ?? null;
  const isAssignedToCurrentReviewer = Boolean(query.currentReviewer?.id && reviewOwner?.id && query.currentReviewer.id === reviewOwner.id);
  const { status: normalizedStatus, source: statusSource } = resolveQueueStatus(asset, version);

  return {
    assetId: asset.assetId,
    templateName: asset.templateName,
    latestReviewStatus: asset.latestReviewStatus,
    latestReviewFeedback: asset.latestReviewFeedback,
    latestReviewDate: asset.latestReviewDate,
    qualityRating: asset.qualityRating,
    websiteUrl: asset.websiteUrl,
    previewSiteUrl: asset.previewSiteUrl,
    submittedDate: asset.submittedDate,
    marketplaceStatus: asset.marketplaceStatus,
    decisionDate: asset.decisionDate,
    priceString: asset.priceString,
    assignableVersionId: version?.versionId,
    reviewOwner,
    normalizedStatus,
    ...(normalizedStatus === 'changes_requested'
      ? { changesRequestedKind: /response to review/i.test(statusSource ?? '') ? ('response_to_review' as const) : ('changes_requested' as const) }
      : {}),
    isReadyToReview: normalizedStatus === 'ready_to_review',
    isUnassigned: !reviewOwner,
    canAssign: Boolean(version?.versionId && query.currentReviewer?.id && !reviewOwner),
    canReview: Boolean(!reviewOwner || isAssignedToCurrentReviewer),
    canPublish: normalizedStatus === 'approved',
    isAssignedToCurrentReviewer,
    isBlockedByOtherReviewer: Boolean(reviewOwner?.id && !isAssignedToCurrentReviewer),
  };
}

function queueItemMatchesQuery(item: TemplateReviewQueueItem, query: TemplateReviewQueueQuery = {}): boolean {
  if (query.status && item.normalizedStatus !== query.status) return false;
  if (query.assigned === 'assigned' && item.isUnassigned) return false;
  if (query.assigned === 'unassigned' && !item.isUnassigned) return false;
  if (query.onlyAssignedToCurrentReviewer && !item.isAssignedToCurrentReviewer) return false;
  return true;
}

function selectQueueVersion(asset: TemplateReviewAsset, versions: TemplateReviewVersion[], query: TemplateReviewQueueQuery = {}): TemplateReviewVersion | null {
  if (versions.length === 0) return null;

  for (const version of versions) {
    if (queueItemMatchesQuery(toQueueItem(asset, version, query), query)) {
      return version;
    }
  }

  return versions[0] ?? null;
}

function normalizeQueueStatus(asset: Pick<TemplateReviewAsset, 'latestReviewStatus' | 'marketplaceStatus'>, version?: TemplateReviewVersion | null): TemplateReviewQueueStatus | null {
  return resolveQueueStatus(asset, version).status;
}

/** The effective queue status and the status text it was read from (the version's review status comes first). */
function resolveQueueStatus(
  asset: Pick<TemplateReviewAsset, 'latestReviewStatus' | 'marketplaceStatus'>,
  version?: TemplateReviewVersion | null,
): { status: TemplateReviewQueueStatus | null; source: string | null } {
  const marketplaceStatus = normalizeQueueStatusLabel(asset.marketplaceStatus);
  if (marketplaceStatus === 'published') return { status: 'published', source: asset.marketplaceStatus ?? null };

  const candidates = [version?.reviewStatus, asset.latestReviewStatus, asset.marketplaceStatus].filter((value): value is string => Boolean(value));

  for (const candidate of candidates) {
    const normalized = normalizeQueueStatusLabel(candidate);
    if (normalized) return { status: normalized, source: candidate };
  }

  return { status: null, source: null };
}

function normalizeQueueStatusLabel(value?: string): TemplateReviewQueueStatus | null {
  if (!value) return null;
  if (/published|live/i.test(value)) return 'published';
  if (/approved/i.test(value)) return 'approved';
  if (/changes requested|response to review/i.test(value)) return 'changes_requested';
  if (/in review/i.test(value)) return 'in_review';
  if (/ready/i.test(value)) return 'ready_to_review';
  return null;
}

function queueSortToAirtableSort(sort: TemplateReviewQueueSort): {
  field: string;
  direction: 'asc' | 'desc';
} {
  switch (sort) {
    case 'submittedDate_asc':
      return { field: CONFIRMED_ASSET_FIELDS.submittedDate, direction: 'asc' };
    case 'submittedDate_desc':
      return { field: CONFIRMED_ASSET_FIELDS.submittedDate, direction: 'desc' };
    case 'decisionDate_asc':
      return { field: CONFIRMED_ASSET_FIELDS.decisionDate, direction: 'asc' };
    case 'decisionDate_desc':
      return { field: CONFIRMED_ASSET_FIELDS.decisionDate, direction: 'desc' };
  }
}

function chunkArray<T>(values: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

function myQueueScanLimit(limit?: number): number {
  const requested = Math.min(Math.max(limit ?? DEFAULT_MY_QUEUE_LIMIT, 1), MAX_MY_QUEUE_LIMIT);
  return Math.min(Math.max(requested * 5, 100), 500);
}

function myQueueResultLimit(limit?: number): number {
  return Math.min(Math.max(limit ?? DEFAULT_MY_QUEUE_LIMIT, 1), MAX_MY_QUEUE_LIMIT);
}

function queueVersionScanLimit(limit?: number): number | undefined {
  if (!limit) return undefined;
  const requested = Math.max(limit, 1);
  return Math.min(Math.max(requested * 5, 100), 1000);
}

function recordIdsFormula(ids: string[]): string {
  if (ids.length === 0) return 'FALSE()';
  const clauses = ids.map((id) => `RECORD_ID() = '${escapeFormulaValue(id)}'`);
  return clauses.length === 1 ? clauses[0] : `OR(${clauses.join(', ')})`;
}

function andFormula(parts: Array<string | null | undefined>): string | undefined {
  const filtered = parts.filter((part): part is string => Boolean(part));
  if (filtered.length === 0) return undefined;
  return filtered.length === 1 ? filtered[0] : `AND(${filtered.join(', ')})`;
}

function containsLowerFormula(fieldName: string, value: string): string {
  return `FIND(LOWER("${escapeFormulaStringValue(value)}"), LOWER({${fieldName}} & "")) > 0`;
}

function assetStatusFormula(status: TemplateReviewQueueStatus): string {
  const clauses = ASSET_QUEUE_STATUS_PATTERNS[status].flatMap((pattern) => [containsLowerFormula(CONFIRMED_ASSET_FIELDS.latestReviewStatus, pattern), containsLowerFormula(CONFIRMED_ASSET_FIELDS.marketplaceStatus, pattern)]);
  return clauses.length === 1 ? clauses[0] : `OR(${clauses.join(', ')})`;
}

function versionStatusFormula(status?: TemplateReviewQueueStatus): string | null {
  if (!status || status === 'published') return null;
  const statuses = VERSION_QUEUE_STATUS_OPTIONS[status];
  const clauses = statuses.map((value) => `{${CONFIRMED_VERSION_FIELDS.reviewStatus}} = '${escapeFormulaValue(value)}'`);
  return clauses.length === 1 ? clauses[0] : `OR(${clauses.join(', ')})`;
}

function versionStatusesFormula(statuses?: Iterable<TemplateReviewQueueStatus>): string | null {
  if (!statuses) return null;
  const clauses = [...statuses]
    .map((status) => versionStatusFormula(status))
    .filter((formula): formula is string => Boolean(formula));
  if (clauses.length === 0) return null;
  return clauses.length === 1 ? clauses[0] : `OR(${clauses.join(', ')})`;
}

function versionAssignmentFormula(query: TemplateReviewQueueQuery): string | null {
  if (query.onlyAssignedToCurrentReviewer && query.currentReviewer) {
    return reviewerLookupFormula(CONFIRMED_VERSION_FIELDS.reviewOwner, query.currentReviewer);
  }

  if (query.assigned === 'assigned') {
    return `LEN(TRIM(ARRAYJOIN({${CONFIRMED_VERSION_FIELDS.reviewOwner}}) & "")) > 0`;
  }

  if (query.assigned === 'unassigned') {
    return `LEN(TRIM(ARRAYJOIN({${CONFIRMED_VERSION_FIELDS.reviewOwner}}) & "")) = 0`;
  }

  return null;
}

function shouldUseVersionFirstQueue(query: TemplateReviewQueueQuery): boolean {
  return Boolean(query.onlyAssignedToCurrentReviewer || (query.assigned && query.assigned !== 'any') || (query.status && query.status !== 'published'));
}

function reviewerLookupFormula(fieldName: string, reviewer: CollaboratorRef): string {
  const identifiers = [...new Set([reviewer.id, reviewer.email, reviewer.name].filter((value): value is string => Boolean(value?.trim())))];
  if (identifiers.length === 0) {
    throw new AirtableClientError('REVIEWER_IDENTITY_UNAVAILABLE', 'Current reviewer identity is not configured for this MCP runtime.', 503);
  }

  const exactClauses = identifiers.map((value) => `{${fieldName}} = '${escapeFormulaValue(value)}'`);
  const searchClauses = identifiers.map((value) => `FIND(LOWER("${escapeFormulaStringValue(value)}"), LOWER(ARRAYJOIN({${fieldName}}))) > 0`);
  return `OR(${[...exactClauses, ...searchClauses].join(', ')})`;
}

function compareIsoDates(a?: string, b?: string): number {
  const left = a ? Date.parse(a) : Number.NaN;
  const right = b ? Date.parse(b) : Number.NaN;
  const leftValue = Number.isFinite(left) ? left : -Infinity;
  const rightValue = Number.isFinite(right) ? right : -Infinity;
  return leftValue - rightValue;
}

function formatIsoDateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function parseDate(value?: string): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isWithinRange(value: string | undefined, startMs: number, endExclusiveMs: number): boolean {
  const parsed = parseDate(value);
  return parsed !== null && parsed >= startMs && parsed < endExclusiveMs;
}

function sortQueueItems(items: TemplateReviewQueueItem[], sort: TemplateReviewQueueSort): TemplateReviewQueueItem[] {
  const cloned = [...items];
  cloned.sort((left, right) => {
    switch (sort) {
      case 'submittedDate_asc':
        return compareIsoDates(left.submittedDate, right.submittedDate);
      case 'submittedDate_desc':
        return compareIsoDates(right.submittedDate, left.submittedDate);
      case 'decisionDate_asc':
        return compareIsoDates(left.decisionDate, right.decisionDate);
      case 'decisionDate_desc':
        return compareIsoDates(right.decisionDate, left.decisionDate);
    }
  });
  return cloned;
}

function mapVersion(record: AirtableRecord): TemplateReviewVersion {
  return {
    versionId: record.id,
    assetId: firstString(record.fields[CONFIRMED_VERSION_FIELDS.assetRecordId]) ?? firstString(record.fields[CONFIRMED_VERSION_FIELDS.assetLink]),
    releaseId: firstString(record.fields[CONFIRMED_VERSION_FIELDS.release]),
    reviewOwner: collaboratorValue(record.fields[CONFIRMED_VERSION_FIELDS.reviewOwner]),
    reviewStatus: firstString(record.fields[CONFIRMED_VERSION_FIELDS.reviewStatus]),
    qualityRating: firstString(record.fields[CONFIRMED_VERSION_FIELDS.qualityRating]),
    improvementAreas: stringArray(record.fields[CONFIRMED_VERSION_FIELDS.improvementAreas]),
    creatorTrustLevel: firstNumber(record.fields[CONFIRMED_VERSION_FIELDS.creatorTrustLevel]),
    reviewFeedback: firstString(record.fields[CONFIRMED_VERSION_FIELDS.reviewFeedback]),
    agentReviewFeedback: firstString(record.fields[CONFIRMED_VERSION_FIELDS.agentReviewFeedback]),
    reviewChecklist: firstString(record.fields[CONFIRMED_VERSION_FIELDS.reviewChecklist]),
    publishingChecklist: firstString(record.fields[CONFIRMED_VERSION_FIELDS.publishingChecklist]),
    releaseDate: firstString(record.fields[CONFIRMED_VERSION_FIELDS.releaseDate]),
    decisionDate: firstString(record.fields[CONFIRMED_VERSION_FIELDS.decisionDate]),
    rejectReason: firstString(record.fields[CONFIRMED_VERSION_FIELDS.rejectReason]),
    rejectionFeedback: firstString(record.fields[CONFIRMED_VERSION_FIELDS.rejectionFeedback]),
    mrpIdOverwrite: firstString(record.fields[CONFIRMED_VERSION_FIELDS.mrpIdOverwrite]),
    versionNumber: numberValue(record.fields[CONFIRMED_VERSION_FIELDS.versionNumber]),
    createdAt: firstString(record.fields[CONFIRMED_VERSION_FIELDS.submissionDatetime]) ?? record.createdTime,
    createdBy: collaboratorLabel(record.fields[CONFIRMED_VERSION_FIELDS.createdBy]),
    zendeskTicketId: firstString(record.fields[CONFIRMED_VERSION_FIELDS.zendeskTicketId]),
    zendeskSubject: firstString(record.fields[CONFIRMED_VERSION_FIELDS.zendeskSubject]),
    rawFields: record.fields,
  };
}

function mapRelease(record: AirtableRecord): TemplateReviewRelease {
  return {
    releaseId: record.id,
    releaseName: firstString(record.fields[CONFIRMED_RELEASE_FIELDS.releaseName]) ?? record.id,
    status: firstString(record.fields[CONFIRMED_RELEASE_FIELDS.status]),
    releaseOwner: collaboratorValue(record.fields[CONFIRMED_RELEASE_FIELDS.releaseOwner]),
    rawFields: record.fields,
  };
}

function mapMetricsAsset(record: AirtableRecord): MetricsAssetSnapshot {
  return {
    submittedDate: firstString(record.fields[METRICS_ASSET_FIELD_IDS.submittedDate]),
    publishedDate: firstString(record.fields[METRICS_ASSET_FIELD_IDS.publishedDate]),
    decisionDate: firstString(record.fields[METRICS_ASSET_FIELD_IDS.decisionDate]),
    marketplaceStatus: firstString(record.fields[METRICS_ASSET_FIELD_IDS.marketplaceStatus]),
    latestReviewStatus: firstString(record.fields[METRICS_ASSET_FIELD_IDS.latestReviewStatus]),
    latestReviewDate: firstString(record.fields[METRICS_ASSET_FIELD_IDS.latestReviewDate]),
    qualityRating: firstString(record.fields[METRICS_ASSET_FIELD_IDS.qualityScore]),
  };
}

export class AirtableClient {
  private apiKey: string;
  private baseId: string;
  private fetchFn: typeof fetch;
  private reviewOwnerReassertionDelayMs: number;

  constructor(options: AirtableClientOptions) {
    this.apiKey = options.apiKey;
    this.baseId = options.baseId ?? DEFAULT_AIRTABLE_BASE_ID;
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.reviewOwnerReassertionDelayMs = options.reviewOwnerReassertionDelayMs ?? 20_000;
  }

  private async request(path: string, init?: RequestInit): Promise<Response> {
    const response = await this.fetchFn(`https://api.airtable.com/v0/${this.baseId}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
    return response;
  }

  /**
   * The select choices of the template tables, read from the base schema (cached ten minutes per isolate).
   * Never throws: a refused or failed read comes back as `unavailable` with the reason, so a caller can go on.
   */
  async readSelectChoices(now: () => number = Date.now): Promise<SelectChoicesResult> {
    const cached = readCachedSelectChoices(this.baseId, now());
    if (cached) return { status: 'ok', read_at: new Date(now()).toISOString(), cached: true, fields: cached };
    try {
      const response = await this.fetchFn(`https://api.airtable.com/v0/meta/bases/${this.baseId}/tables`, {
        headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      });
      if (!response.ok) {
        const detail = readAirtableError(await response.json().catch(() => null), [this.apiKey]);
        if (response.status === 401 || response.status === 403) return refusedSelectChoices(response.status, detail);
        const what = [detail.type, detail.message].filter(Boolean).join(': ');
        return { status: 'unavailable', reason: 'request_failed', message: `The base schema read failed (HTTP ${response.status}${what ? `, ${what}` : ''}), so the select choices are unavailable.`, http_status: response.status, airtable_error: detail };
      }
      const fields = parseSelectChoices(await response.json());
      if (!fields) {
        return { status: 'unavailable', reason: 'unexpected_response', message: 'The base schema answer had no tables list, so the select choices are unavailable.' };
      }
      storeSelectChoices(this.baseId, now(), fields);
      return { status: 'ok', read_at: new Date(now()).toISOString(), cached: false, fields };
    } catch (error) {
      return { status: 'unavailable', reason: 'request_failed', message: `The base schema read failed (${readAirtableError({ error: { message: error instanceof Error ? error.message : String(error) } }, [this.apiKey]).message ?? 'unknown error'}), so the select choices are unavailable.` };
    }
  }

  private async readErrorDetails(response: Response): Promise<unknown> {
    try {
      const text = await response.text();
      if (!text) return undefined;
      try {
        return JSON.parse(text) as unknown;
      } catch {
        return { raw: text };
      }
    } catch {
      return undefined;
    }
  }

  private async listRecords(args: {
    tableId: string;
    fieldNames?: string[];
    fieldIds?: string[];
    limit?: number;
    viewId?: string;
    filterByFormula?: string;
    sortField?: string;
    sortDirection?: 'asc' | 'desc';
    returnFieldsByFieldId?: boolean;
  }): Promise<AirtableRecord[]> {
    const records: AirtableRecord[] = [];
    let offset: string | undefined;

    do {
      const params = new URLSearchParams();
      const remaining = args.limit ? Math.max(args.limit - records.length, 0) : undefined;
      const pageSize = remaining ? Math.min(remaining, 100) : 100;

      if (args.limit) params.set('maxRecords', String(args.limit));
      params.set('pageSize', String(pageSize));
      if (args.viewId) params.set('view', args.viewId);
      if (args.filterByFormula) params.set('filterByFormula', args.filterByFormula);
      for (const field of args.fieldNames ?? []) params.append('fields[]', field);
      for (const fieldId of args.fieldIds ?? []) params.append('fields[]', fieldId);
      if (args.returnFieldsByFieldId) params.set('returnFieldsByFieldId', 'true');
      if (args.sortField) {
        params.set('sort[0][field]', args.sortField);
        params.set('sort[0][direction]', args.sortDirection ?? 'asc');
      }
      if (offset) params.set('offset', offset);

      const response = await this.request(`/${args.tableId}?${params.toString()}`);
      if (!response.ok) {
        const airtable = await this.readErrorDetails(response);
        throw new AirtableClientError('AIRTABLE_LIST_FAILED', 'Failed to list Airtable records.', response.status, {
          tableId: args.tableId,
          ...(args.limit ? { limit: args.limit } : {}),
          ...(args.viewId ? { viewId: args.viewId } : {}),
          ...(args.filterByFormula ? { filterByFormula: args.filterByFormula } : {}),
          ...(args.fieldNames?.length ? { fieldNames: args.fieldNames } : {}),
          ...(args.fieldIds?.length ? { fieldIds: args.fieldIds } : {}),
          ...(args.returnFieldsByFieldId ? { returnFieldsByFieldId: true } : {}),
          ...(args.sortField ? { sortField: args.sortField, sortDirection: args.sortDirection ?? 'asc' } : {}),
          ...(offset ? { offset } : {}),
          ...(airtable === undefined ? {} : { airtable }),
        });
      }

      const json = (await response.json()) as { records?: AirtableRecord[]; offset?: string };
      records.push(...(json.records ?? []));
      offset = json.offset;
    } while (offset && (!args.limit || records.length < args.limit));

    return args.limit ? records.slice(0, args.limit) : records;
  }

  private async getRecord(tableId: string, recordId: string): Promise<AirtableRecord | null> {
    const response = await this.request(`/${tableId}/${recordId}`);
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new AirtableClientError('AIRTABLE_GET_FAILED', 'Failed to fetch Airtable record.', response.status, {
        tableId,
        recordId,
      });
    }
    return (await response.json()) as AirtableRecord;
  }

  private async createRecord(tableId: string, fields: Record<string, unknown>): Promise<AirtableRecord> {
    const response = await this.request(`/${tableId}`, {
      method: 'POST',
      body: JSON.stringify({ fields }),
    });
    if (!response.ok) {
      const airtable = await this.readErrorDetails(response);
      throw new AirtableClientError('AIRTABLE_CREATE_FAILED', 'Failed to create Airtable record.', response.status, {
        tableId,
        ...(airtable === undefined ? {} : { airtable }),
      });
    }
    return (await response.json()) as AirtableRecord;
  }

  private async deleteRecord(tableId: string, recordId: string): Promise<void> {
    const response = await this.request(`/${tableId}/${recordId}`, { method: 'DELETE' });
    if (!response.ok) {
      const airtable = await this.readErrorDetails(response);
      throw new AirtableClientError('AIRTABLE_DELETE_FAILED', 'Failed to delete Airtable record.', response.status, {
        tableId,
        recordId,
        ...(airtable === undefined ? {} : { airtable }),
      });
    }
  }

  private async updateRecord(tableId: string, recordId: string, fields: Record<string, unknown>): Promise<AirtableRecord> {
    const response = await this.request(`/${tableId}/${recordId}`, {
      method: 'PATCH',
      body: JSON.stringify({ fields }),
    });
    if (!response.ok) {
      const airtable = await this.readErrorDetails(response);
      throw new AirtableClientError('AIRTABLE_UPDATE_FAILED', 'Failed to update Airtable record.', response.status, {
        tableId,
        recordId,
        ...(airtable === undefined ? {} : { airtable }),
      });
    }
    return (await response.json()) as AirtableRecord;
  }

  /**
   * Point a template version at a different Zendesk ticket (🧘ZD ID). The Airtable
   * email composer sends decision emails to this ticket, so the write is guarded by a
   * fresh-read precondition: `expectedCurrentTicketId` must match what is stored now
   * (null/undefined for "currently empty"), otherwise nothing is written.
   */
  async setVersionZendeskTicket(
    versionId: string,
    ticketId: string,
    expectedCurrentTicketId: string | null | undefined,
  ): Promise<{ version: TemplateReviewVersion; previousTicketId: string | null }> {
    if (!/^\d+$/.test(ticketId)) {
      throw new AirtableClientError('INVALID_TICKET_ID', 'Zendesk ticket ID must be numeric.', 400, { ticket_id: ticketId });
    }
    const { version } = await this.getScopedVersion(versionId);
    const current = version.zendeskTicketId ?? null;
    if ((expectedCurrentTicketId ?? null) !== current) {
      throw new AirtableClientError(
        'VERSION_TICKET_CONFLICT',
        `Version ${versionId} is linked to ticket ${current ?? '(none)'}, not ${expectedCurrentTicketId ?? '(none)'}. Re-read and confirm again.`,
        409,
        { version_id: versionId, current_ticket_id: current, expected_current_ticket_id: expectedCurrentTicketId ?? null },
      );
    }
    if (current === ticketId) {
      return { version, previousTicketId: current };
    }
    const record = await this.updateRecord(TABLE_IDS.assetVersions, versionId, {
      [CONFIRMED_WRITE_FIELD_IDS.versions.zendeskTicketId]: ticketId,
    });
    return { version: mapVersion(record), previousTicketId: current };
  }

  async healthCheck() {
    const records = await this.listRecords({
      tableId: TABLE_IDS.assets,
      fieldNames: [CONFIRMED_ASSET_FIELDS.type, CONFIRMED_ASSET_FIELDS.name],
      limit: 10,
    });
    const templateSample = records.filter((record) => isTemplateLikeAsset(record.fields));
    return {
      ok: true,
      baseId: this.baseId,
      scope: 'templates-only',
      sampleAssetsRead: records.length,
      templateAssetsMatched: templateSample.length,
      supportedStatusOptions: [...REVIEW_STATUS_OPTIONS],
    };
  }

  async listAssetQueue(
    limit = 100,
    options?: {
      filterByFormula?: string;
      sortField?: string;
      sortDirection?: 'asc' | 'desc';
    },
  ): Promise<TemplateReviewAsset[]> {
    const records = await this.listRecords({
      tableId: TABLE_IDS.assets,
      limit,
      filterByFormula: options?.filterByFormula ?? `{${CONFIRMED_ASSET_FIELDS.type}} = 'Template🏗️'`,
      sortField: options?.sortField,
      sortDirection: options?.sortDirection,
    });
    return records.filter((record) => isTemplateLikeAsset(record.fields)).map((record) => mapAsset(record));
  }

  async listAssetQueueDetailed(query: TemplateReviewQueueQuery = {}): Promise<{
    sortApplied: TemplateReviewQueueSort;
    items: TemplateReviewQueueItem[];
  }> {
    const limit = query.limit ?? 100;
    const sort = query.sort ?? 'submittedDate_desc';
    const airtableSort = queueSortToAirtableSort(sort);

    if (shouldUseVersionFirstQueue(query)) {
      const versions = await this.listQueueVersions(query, queueVersionScanLimit(query.limit));
      const versionsByAsset = new Map<string, TemplateReviewVersion[]>();
      for (const version of versions) {
        if (!version.assetId) continue;
        const assetVersions = versionsByAsset.get(version.assetId) ?? [];
        assetVersions.push(version);
        versionsByAsset.set(version.assetId, assetVersions);
      }

      const assetsById = await this.listAssetsByIds([...versionsByAsset.keys()]);
      const items: TemplateReviewQueueItem[] = [];

      for (const [assetId, versionsForAsset] of versionsByAsset) {
        const asset = assetsById.get(assetId);
        if (!asset) continue;

        const selectedVersion = selectQueueVersion(asset, versionsForAsset, query);
        const item = toQueueItem(asset, selectedVersion, query);
        if (queueItemMatchesQuery(item, query)) {
          items.push(item);
        }
      }

      const sorted = sortQueueItems(items, sort);
      return {
        sortApplied: sort,
        items: query.limit ? sorted.slice(0, query.limit) : sorted,
      };
    }

    const filterByFormula = andFormula([`{${CONFIRMED_ASSET_FIELDS.type}} = 'Template🏗️'`, query.status ? assetStatusFormula(query.status) : null]);
    const assets = await this.listAssetQueue(limit, {
      filterByFormula,
      sortField: airtableSort.field,
      sortDirection: airtableSort.direction,
    });
    const items = await Promise.all(
      assets.map(async (asset) => {
        const versions = await this.listVersionsForAsset(asset.assetId, 25);
        const selectedVersion = selectQueueVersion(asset, versions, query);
        return toQueueItem(asset, selectedVersion, query);
      }),
    );

    const filtered = items.filter((item) => queueItemMatchesQuery(item, query));

    return {
      sortApplied: sort,
      items: sortQueueItems(filtered, sort),
    };
  }

  /**
   * Templates eligible for the upcoming Featured batch. Mirrors the
   * "Remaining templates eligible" definition on the ⭐Featured templates
   * review interface: Exceptional quality (via the Airtable eligibility
   * formula, which also caps how often an asset can be re-featured), not
   * already featured, and submitted within the current month or up to
   * `monthsBack` months earlier. Verified against the live interface
   * 2026-08-26 (monthsBack=1 → 39 templates / 33 creators). Unlike the
   * interface stat, it also drops assets that are not Published by default
   * (archived assets keep a passing eligibility formula).
   */
  async listFeaturedCandidates(query: TemplateReviewFeaturedCandidatesQuery = {}): Promise<TemplateReviewFeaturedCandidatesResult> {
    const monthsBack = query.monthsBack ?? 1;
    const includeAlreadyFeatured = query.includeAlreadyFeatured ?? false;
    const publishedOnly = query.publishedOnly ?? true;
    const records = await this.listRecords({
      tableId: TABLE_IDS.assets,
      fieldNames: [
        CONFIRMED_ASSET_FIELDS.name,
        CONFIRMED_ASSET_FIELDS.websiteUrl,
        CONFIRMED_ASSET_FIELDS.submittedDate,
        CONFIRMED_ASSET_FIELDS.qualityScore,
        CONFIRMED_ASSET_FIELDS.categoryNames,
        CONFIRMED_ASSET_FIELDS.marketplaceStatus,
        ...Object.values(FEATURED_ASSET_FIELDS),
      ],
      filterByFormula: andFormula([
        `{${CONFIRMED_ASSET_FIELDS.type}} = 'Template🏗️'`,
        `{${FEATURED_ASSET_FIELDS.isEligibleForUpcomingFeatured}} = 1`,
        `DATETIME_DIFF(TODAY(), {${CONFIRMED_ASSET_FIELDS.submittedDate}}, 'months') <= ${monthsBack}`,
        includeAlreadyFeatured ? null : `NOT({${FEATURED_ASSET_FIELDS.isFeatured}})`,
        publishedOnly ? `{${CONFIRMED_ASSET_FIELDS.marketplaceStatus}} = '${MARKETPLACE_STATUS_PUBLISHED}'` : null,
      ]),
      sortField: CONFIRMED_ASSET_FIELDS.submittedDate,
      sortDirection: 'desc',
      limit: query.limit ?? 200,
    });

    const now = new Date();
    const candidates = records
      .map((record) => mapFeaturedCandidate(record, now))
      .sort((a, b) => {
        const monthsA = a.monthsSinceSubmission ?? Number.MAX_SAFE_INTEGER;
        const monthsB = b.monthsSinceSubmission ?? Number.MAX_SAFE_INTEGER;
        if (monthsA !== monthsB) return monthsA - monthsB;
        return (b.submittedDate ?? '').localeCompare(a.submittedDate ?? '');
      });

    // Join read-only vote state so the coordinator can see whether votes have
    // settled and which candidates qualify WITHOUT mutating anything first.
    const stateIds = [...new Set(candidates.map((candidate) => candidate.votingStateId).filter((id): id is string => Boolean(id)))];
    const statesById = new Map<string, AirtableRecord>();
    for (let index = 0; index < stateIds.length; index += 40) {
      const chunk = stateIds.slice(index, index + 40);
      const stateRecords = await this.listRecords({
        tableId: TABLE_IDS.assetVotingState,
        fieldNames: [
          FEATURED_VOTING_STATE_FIELDS.upCount,
          FEATURED_VOTING_STATE_FIELDS.downCount,
          FEATURED_VOTING_STATE_FIELDS.netVotes,
          FEATURED_VOTING_STATE_FIELDS.inQualifiedPool,
        ],
        filterByFormula: recordIdsFormula(chunk),
      });
      for (const record of stateRecords) statesById.set(record.id, record);
    }
    for (const candidate of candidates) {
      const state = candidate.votingStateId ? statesById.get(candidate.votingStateId) : undefined;
      if (!state) continue;
      candidate.voteTallies = {
        up: firstNumber(state.fields[FEATURED_VOTING_STATE_FIELDS.upCount]) ?? 0,
        down: firstNumber(state.fields[FEATURED_VOTING_STATE_FIELDS.downCount]) ?? 0,
        net: firstNumber(state.fields[FEATURED_VOTING_STATE_FIELDS.netVotes]) ?? 0,
        inQualifiedPool: firstNumber(state.fields[FEATURED_VOTING_STATE_FIELDS.inQualifiedPool]) === 1,
      };
    }

    const creatorIds = new Set(candidates.map((candidate) => candidate.creatorId).filter((id): id is string => Boolean(id)));
    const categoryCounts: Record<string, number> = {};
    for (const candidate of candidates) {
      for (const category of candidate.categories) {
        categoryCounts[category] = (categoryCounts[category] ?? 0) + 1;
      }
    }

    return {
      monthsBackApplied: monthsBack,
      includeAlreadyFeaturedApplied: includeAlreadyFeatured,
      publishedOnlyApplied: publishedOnly,
      summary: {
        templatesAvailable: candidates.length,
        creatorsAvailable: creatorIds.size,
        currentMonthCount: candidates.filter((candidate) => candidate.monthsSinceSubmission === 0).length,
        pastMonthsCount: candidates.filter((candidate) => (candidate.monthsSinceSubmission ?? 0) > 0).length,
        reviewerPicksMade: candidates.filter((candidate) => candidate.reviewerPick).length,
        pickReasonsWritten: candidates.filter((candidate) => Boolean(candidate.reviewerPickReason)).length,
        categoryCounts,
        missingCreatorWfUserIdCount: candidates.filter((candidate) => !candidate.hasCreatorWfUserId).length,
      },
      candidates,
    };
  }

  private async getScopedAssetRecord(assetId: string): Promise<AirtableRecord> {
    const record = await this.getRecord(TABLE_IDS.assets, assetId);
    if (!record || !isTemplateLikeAsset(record.fields)) {
      throw new AirtableClientError('ASSET_NOT_FOUND_OR_OUT_OF_SCOPE', 'Template asset not found in template-review scope.', 404, {
        asset_id: assetId,
      });
    }
    return record;
  }

  /**
   * Star/unstar a template as a Reviewer pick for the upcoming Featured batch
   * and stage or publish its Pick Reason. Agent-authored copy should land in
   * pick_reason_draft; pick_reason writes the LIVE field that is quoted
   * verbatim to the creator and rendered publicly (guarded upstream by an
   * explicit creator-safe confirmation in the tool layer).
   */
  async setFeaturedPick(assetId: string, input: TemplateFeaturedPickInput): Promise<TemplateFeaturedPickResult> {
    const fields: Record<string, unknown> = {};
    if (input.reviewer_pick !== undefined) fields[FEATURED_ASSET_FIELD_IDS.reviewerPick] = input.reviewer_pick;
    if (input.pick_reason_draft !== undefined) fields[FEATURED_ASSET_FIELD_IDS.reviewerPickReasonAiDraft] = input.pick_reason_draft;
    if (input.pick_reason !== undefined) {
      assertCreatorSafePickReason(input.pick_reason);
      fields[FEATURED_ASSET_FIELD_IDS.reviewerPickReason] = input.pick_reason;
    }
    if (Object.keys(fields).length === 0) {
      throw new AirtableClientError('NO_MUTATION_FIELDS', 'No featured pick fields were provided.', 400);
    }

    await this.getScopedAssetRecord(assetId);
    const updated = await this.updateRecord(TABLE_IDS.assets, assetId, fields);
    const candidate = mapFeaturedCandidate(updated, new Date());

    const warnings: string[] = [];
    if (firstNumber(updated.fields[FEATURED_ASSET_FIELDS.isEligibleForUpcomingFeatured]) !== 1) {
      warnings.push('not_currently_eligible: this asset does not satisfy the upcoming-featured eligibility formula (Exceptional quality + re-feature cap).');
    }
    if (candidate.isFeatured) {
      warnings.push('already_featured: ℹ️Is Featured? is checked on this asset — it belongs to a current/previous batch.');
    }
    for (const reason of [input.pick_reason, input.pick_reason_draft]) {
      if (reason !== undefined) warnings.push(...pickReasonStyleWarnings(reason));
    }
    if (input.reviewer_pick === true && !candidate.reviewerPickReason) {
      warnings.push('pick_without_live_reason: the pick is starred but ⭐Reviewer Pick Reason is still empty — every pick needs a buyer-safe reason before the batch is finalized.');
    }

    return { candidate, warnings };
  }

  /**
   * Resolve the single voting-state record for an asset, creating it when
   * missing. Two reviewers casting an asset's first votes concurrently can
   * both observe no linked state and create one each, splitting the rollups —
   * so after any create (and whenever duplicates are linked) all writers
   * deterministically keep the lowest-record-id state, re-link duplicate
   * states' votes onto it, and delete the empties BEFORE the vote is written.
   */
  private async resolveVotingStateId(assetId: string, templateName: string, linkedStateIds: string[]): Promise<string> {
    let stateIds = [...linkedStateIds];
    if (stateIds.length === 0) {
      const createdState = await this.createRecord(TABLE_IDS.assetVotingState, {
        [FEATURED_VOTING_STATE_FIELDS.name]: templateName,
        [FEATURED_VOTING_STATE_FIELDS.assetLink]: [assetId],
      });
      const refreshedAsset = await this.getRecord(TABLE_IDS.assets, assetId);
      stateIds = stringArray(refreshedAsset?.fields[FEATURED_ASSET_FIELDS.votingStateLink]);
      if (!stateIds.includes(createdState.id)) stateIds.push(createdState.id);
    }

    const sorted = [...stateIds].sort();
    const keeperId = sorted[0];
    if (!keeperId) {
      throw new AirtableClientError('VOTING_STATE_UNRESOLVED', 'Could not resolve a voting-state record for this asset.', 500, { asset_id: assetId });
    }

    for (const duplicateId of sorted.slice(1)) {
      const duplicate = await this.getRecord(TABLE_IDS.assetVotingState, duplicateId);
      for (const voteId of stringArray(duplicate?.fields[FEATURED_VOTING_STATE_FIELDS.votesLink])) {
        await this.updateRecord(TABLE_IDS.reviewerVotes, voteId, { [FEATURED_VOTE_FIELDS.votingStateLink]: [keeperId] });
      }
      await this.deleteRecord(TABLE_IDS.assetVotingState, duplicateId);
    }

    return keeperId;
  }

  /**
   * Cast or update the current reviewer's vote on a featured candidate.
   * One vote per reviewer per asset: an existing vote is updated in place so
   * the 👍/👎 rollups never double-count. Vote notes are internal-only.
   */
  async castFeaturedVote(assetId: string, input: TemplateFeaturedVoteInput, currentReviewer?: CollaboratorRef | null): Promise<TemplateFeaturedVoteResult> {
    if (!currentReviewer?.id) {
      throw new AirtableClientError('REVIEWER_IDENTITY_UNAVAILABLE', 'Current reviewer identity is not configured for this MCP runtime.', 503);
    }

    const asset = await this.getScopedAssetRecord(assetId);
    const templateName = firstString(asset.fields[CONFIRMED_ASSET_FIELDS.name]) ?? assetId;

    const votingStateId = await this.resolveVotingStateId(
      assetId,
      templateName,
      stringArray(asset.fields[FEATURED_ASSET_FIELDS.votingStateLink]),
    );

    const stateRecord = await this.getRecord(TABLE_IDS.assetVotingState, votingStateId);
    const voteIds = stringArray(stateRecord?.fields[FEATURED_VOTING_STATE_FIELDS.votesLink]);
    const existingVotes = voteIds.length
      ? await this.listRecords({ tableId: TABLE_IDS.reviewerVotes, filterByFormula: recordIdsFormula(voteIds) })
      : [];
    const ownVote = existingVotes.find((record) => collaboratorValue(record.fields[FEATURED_VOTE_FIELDS.reviewer])?.id === currentReviewer.id);

    const voteFields: Record<string, unknown> = {
      [FEATURED_VOTE_FIELDS.vote]: FEATURED_VOTE_OPTIONS[input.vote],
      ...(input.note !== undefined ? { [FEATURED_VOTE_FIELDS.note]: input.note } : {}),
    };

    let voteRecord: AirtableRecord;
    let action: 'created' | 'updated';
    if (ownVote) {
      voteRecord = await this.updateRecord(TABLE_IDS.reviewerVotes, ownVote.id, voteFields);
      action = 'updated';
    } else {
      voteRecord = await this.createRecord(TABLE_IDS.reviewerVotes, {
        [FEATURED_VOTE_FIELDS.votingStateLink]: [votingStateId],
        [FEATURED_VOTE_FIELDS.reviewer]: { id: currentReviewer.id },
        ...voteFields,
      });
      action = 'created';
    }

    // Airtable has no unique constraint, so duplicate same-reviewer votes can
    // exist: overlapping create requests racing the voting-state backlink, or
    // the state-merge above re-linking a duplicate state's votes into the
    // keeper. Reconcile on EVERY cast (the update branch can encounter merged
    // duplicates too): all writers deterministically keep the reviewer's
    // lowest-record-id vote (re-applying this request's fields to it) and
    // delete the rest, so duplicates converge to exactly one record.
    const reconciledState = await this.getRecord(TABLE_IDS.assetVotingState, votingStateId);
    const reconciledVoteIds = stringArray(reconciledState?.fields[FEATURED_VOTING_STATE_FIELDS.votesLink]);
    const reconciledVotes = reconciledVoteIds.length
      ? await this.listRecords({ tableId: TABLE_IDS.reviewerVotes, filterByFormula: recordIdsFormula(reconciledVoteIds) })
      : [];
    const ownVotes = reconciledVotes.filter((record) => collaboratorValue(record.fields[FEATURED_VOTE_FIELDS.reviewer])?.id === currentReviewer.id);
    if (ownVotes.length > 1) {
      const keeper = ownVotes.reduce((lowest, candidate) => (candidate.id < lowest.id ? candidate : lowest));
      if (keeper.id !== voteRecord.id) {
        voteRecord = await this.updateRecord(TABLE_IDS.reviewerVotes, keeper.id, voteFields);
        action = 'updated';
      }
      for (const duplicate of ownVotes.filter((record) => record.id !== keeper.id)) {
        await this.deleteRecord(TABLE_IDS.reviewerVotes, duplicate.id);
      }
    }

    const refreshedState = await this.getRecord(TABLE_IDS.assetVotingState, votingStateId);
    return {
      assetId,
      templateName,
      votingStateId,
      voteId: voteRecord.id,
      action,
      vote: FEATURED_VOTE_OPTIONS[input.vote],
      note: firstString(voteRecord.fields[FEATURED_VOTE_FIELDS.note]),
      tallies: {
        up: firstNumber(refreshedState?.fields[FEATURED_VOTING_STATE_FIELDS.upCount]) ?? 0,
        down: firstNumber(refreshedState?.fields[FEATURED_VOTING_STATE_FIELDS.downCount]) ?? 0,
        net: firstNumber(refreshedState?.fields[FEATURED_VOTING_STATE_FIELDS.netVotes]) ?? 0,
        inQualifiedPool: firstNumber(refreshedState?.fields[FEATURED_VOTING_STATE_FIELDS.inQualifiedPool]) === 1,
      },
    };
  }

  /**
   * Finalize (or revert) one asset's membership in the upcoming Featured
   * batch by setting ℹ️Is Featured?. Checking it makes 📅Is Featured Period
   * resolve to the first of NEXT month, which arms the creator-notification
   * worker for that period; unchecking before the worker's hourly run is the
   * abort path. Featuring is rejected BEFORE the write when the live
   * ⭐Reviewer Pick Reason is empty — the creator email quotes it verbatim, so
   * arming the notification first and warning after would let a degraded
   * email fire. Whalesync does not carry featured fields to the marketplace
   * CMS — the CMS backfill stays manual.
   */
  async setFeaturedFlag(assetId: string, isFeatured: boolean, options: TemplateFeaturedFlagOptions = {}): Promise<TemplateFeaturedFlagResult> {
    const existing = await this.getScopedAssetRecord(assetId);
    if (isFeatured && !firstString(existing.fields[FEATURED_ASSET_FIELDS.reviewerPickReason])) {
      throw new AirtableClientError(
        'MISSING_PICK_REASON',
        'Cannot mark this asset featured: ⭐Reviewer Pick Reason is empty, and checking ℹ️Is Featured? arms the creator-notification worker. Write the buyer-safe reason first via template_review_set_featured_pick (pick_reason + confirm_creator_safe), then finalize.',
        409,
        { asset_id: assetId },
      );
    }

    // Selection-state checks run BEFORE the write: the PATCH arms the
    // creator-notification path, so an agent mistake must not notify a
    // creator for a non-winning template. Unlike the pick-reason rule these
    // are overridable — historically batches have shipped items with the
    // star or votes lagging behind the coordinator's decision — but only by
    // an explicit, per-call override, never silently.
    let overriddenChecks: string[] | undefined;
    if (isFeatured) {
      const unmet: string[] = [];
      if (existing.fields[FEATURED_ASSET_FIELDS.reviewerPick] !== true) {
        unmet.push('reviewer_pick_unset: ⭐Reviewer pick (featured templates) is not starred on this asset.');
      }
      if (firstNumber(existing.fields[FEATURED_ASSET_FIELDS.isEligibleForUpcomingFeatured]) !== 1) {
        unmet.push('not_currently_eligible: the upcoming-featured eligibility formula (Exceptional quality + re-feature cap) is not satisfied.');
      }
      const votingStateId = stringArray(existing.fields[FEATURED_ASSET_FIELDS.votingStateLink])[0];
      const votingState = votingStateId ? await this.getRecord(TABLE_IDS.assetVotingState, votingStateId) : null;
      if (firstNumber(votingState?.fields[FEATURED_VOTING_STATE_FIELDS.inQualifiedPool]) !== 1) {
        unmet.push('votes_not_qualified: the asset is not in the qualified voting pool (needs at least one 👍 vote on its voting state).');
      }
      if (unmet.length > 0) {
        if (!options.overrideSelectionChecks) {
          throw new AirtableClientError(
            'SELECTION_CHECKS_UNMET',
            `Refusing to finalize: ${unmet.length} selection check(s) unmet. Confirm with the coordinator that featuring this asset is a deliberate decision, then resubmit with override_selection_checks: true.`,
            409,
            { asset_id: assetId, unmet },
          );
        }
        overriddenChecks = unmet;
      }
    }

    const updated = await this.updateRecord(TABLE_IDS.assets, assetId, {
      [FEATURED_ASSET_FIELD_IDS.isFeatured]: isFeatured,
    });

    return {
      assetId,
      templateName: firstString(updated.fields[CONFIRMED_ASSET_FIELDS.name]) ?? assetId,
      isFeatured: updated.fields[FEATURED_ASSET_FIELDS.isFeatured] === true,
      featuredPeriod: firstString(updated.fields[FEATURED_ASSET_FIELDS.isFeaturedPeriod]),
      notifiedForPeriod: firstString(updated.fields[FEATURED_ASSET_FIELDS.featuredNotifiedForPeriod]),
      reviewerPickReason: firstString(updated.fields[FEATURED_ASSET_FIELDS.reviewerPickReason]),
      ...(overriddenChecks ? { overriddenChecks } : {}),
      warnings: [],
    };
  }

  private async listQueueVersions(query: TemplateReviewQueueQuery, limit?: number): Promise<TemplateReviewVersion[]> {
    const records = await this.listRecords({
      tableId: TABLE_IDS.assetVersions,
      fieldNames: [...QUEUE_VERSION_FIELD_NAMES],
      limit,
      filterByFormula: andFormula([versionStatusFormula(query.status), versionAssignmentFormula(query)]),
      sortField: CONFIRMED_VERSION_FIELDS.submissionDatetime,
      sortDirection: 'desc',
    });

    return records.map((record) => mapVersion(record));
  }

  private async listAssetsByIds(assetIds: string[]): Promise<Map<string, TemplateReviewAsset>> {
    const uniqueAssetIds = [...new Set(assetIds.filter(Boolean))];
    if (uniqueAssetIds.length === 0) return new Map();

    const recordGroups = await Promise.all(
      chunkArray(uniqueAssetIds, 25).map((chunk) =>
        this.listRecords({
          tableId: TABLE_IDS.assets,
          limit: chunk.length,
          filterByFormula: `AND({${CONFIRMED_ASSET_FIELDS.type}} = 'Template🏗️', ${recordIdsFormula(chunk)})`,
        }),
      ),
    );

    return new Map(
      recordGroups
        .flat()
        .filter((record) => isTemplateLikeAsset(record.fields))
        .map((record) => [record.id, mapAsset(record)]),
    );
  }

  private async listVersionsAssignedToReviewer(
    currentReviewer: CollaboratorRef,
    limit?: number,
    statusFilters?: Iterable<TemplateReviewQueueStatus>,
  ): Promise<TemplateReviewVersion[]> {
    const records = await this.listRecords({
      tableId: TABLE_IDS.assetVersions,
      limit,
      filterByFormula: andFormula([
        reviewerLookupFormula(CONFIRMED_VERSION_FIELDS.reviewOwner, currentReviewer),
        versionStatusesFormula(statusFilters),
      ]),
      sortField: CONFIRMED_VERSION_FIELDS.submissionDatetime,
      sortDirection: 'desc',
    });

    return records.map((record) => mapVersion(record)).filter((version) => version.reviewOwner?.id === currentReviewer.id);
  }

  async listMyQueueDetailed(query: TemplateReviewQueueQuery = {}): Promise<{
    sortApplied: TemplateReviewQueueSort;
    items: TemplateReviewQueueItem[];
  }> {
    const currentReviewer = query.currentReviewer;
    if (!currentReviewer?.id) {
      throw new AirtableClientError('REVIEWER_IDENTITY_UNAVAILABLE', 'Current reviewer identity is not configured for this MCP runtime.', 503);
    }

    const sort = query.sort ?? 'submittedDate_desc';
    const normalizedQuery: TemplateReviewQueueQuery = {
      ...query,
      assigned: 'assigned',
      currentReviewer,
      onlyAssignedToCurrentReviewer: true,
    };
    const resultLimit = myQueueResultLimit(query.limit);
    const activeStatusFilters = query.status
      ? [query.status]
      : query.includeCompleted
        ? undefined
        : MY_QUEUE_ACTIVE_STATUSES;

    // Bound the reviewer-version scan so large historical queues do not time out
    // before we can apply the requested queue limit.
    const assignedVersions = await this.listVersionsAssignedToReviewer(
      currentReviewer,
      myQueueScanLimit(resultLimit),
      activeStatusFilters,
    );
    const versionsByAsset = new Map<string, TemplateReviewVersion[]>();
    for (const version of assignedVersions) {
      if (!version.assetId) continue;
      const assetVersions = versionsByAsset.get(version.assetId) ?? [];
      assetVersions.push(version);
      versionsByAsset.set(version.assetId, assetVersions);
    }

    const assetsById = await this.listAssetsByIds([...versionsByAsset.keys()]);
    const items: TemplateReviewQueueItem[] = [];

    for (const [assetId, versions] of versionsByAsset) {
      const asset = assetsById.get(assetId);
      if (!asset) continue;

      const selectedVersion = selectQueueVersion(asset, versions, normalizedQuery);
      const item = toQueueItem(asset, selectedVersion, normalizedQuery);
      if (queueItemMatchesQuery(item, normalizedQuery)) {
        items.push(item);
      }
    }

    const visibleItems = query.status || query.includeCompleted
      ? items
      : items.filter((item) => item.normalizedStatus && MY_QUEUE_ACTIVE_STATUSES.has(item.normalizedStatus));
    const sorted = sortQueueItems(visibleItems, sort);
    return {
      sortApplied: sort,
      items: sorted.slice(0, resultLimit),
    };
  }

  async getMarketplaceMetrics(options?: { days?: number; end_date?: string }): Promise<TemplateReviewMarketplaceMetrics> {
    const days = Math.min(Math.max(options?.days ?? 7, 1), 90);
    const endBase = options?.end_date ? new Date(`${options.end_date}T00:00:00.000Z`) : new Date();
    const endDay = new Date(Date.UTC(endBase.getUTCFullYear(), endBase.getUTCMonth(), endBase.getUTCDate()));
    const endExclusive = new Date(endDay);
    endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);

    const startDay = new Date(endDay);
    startDay.setUTCDate(startDay.getUTCDate() - (days - 1));

    const records = await this.listRecords({
      tableId: TABLE_IDS.assets,
      fieldIds: [
        METRICS_ASSET_FIELD_IDS.marketplaceStatus,
        METRICS_ASSET_FIELD_IDS.latestReviewStatus,
        METRICS_ASSET_FIELD_IDS.latestReviewDate,
        METRICS_ASSET_FIELD_IDS.qualityScore,
        METRICS_ASSET_FIELD_IDS.submittedDate,
        METRICS_ASSET_FIELD_IDS.publishedDate,
        METRICS_ASSET_FIELD_IDS.decisionDate,
      ],
      filterByFormula: `{${CONFIRMED_ASSET_FIELDS.type}} = 'Template🏗️'`,
      // Metrics reads use field ids so display-name drift does not break the analytics path.
      returnFieldsByFieldId: true,
    });
    const assets = records.map((record) => mapMetricsAsset(record));

    const startMs = startDay.getTime();
    const endExclusiveMs = endExclusive.getTime();

    const reviewStatusActivity = Object.fromEntries(REVIEW_STATUS_OPTIONS.map((status) => [status, 0]));
    const qualityRatingSnapshot = Object.fromEntries(QUALITY_RATING_OPTIONS.map((rating) => [rating, 0]));
    const backlogSnapshot = {
      ready_to_review: 0,
      in_review: 0,
      changes_requested: 0,
      approved: 0,
      published: 0,
      unknown: 0,
    };

    let submissions = 0;
    let decisions = 0;
    let approvals = 0;
    let rejections = 0;
    let published = 0;
    let decidedCount = 0;
    let turnaroundHoursTotal = 0;

    for (const asset of assets) {
      if (isWithinRange(asset.submittedDate, startMs, endExclusiveMs)) submissions += 1;
      if (isWithinRange(asset.publishedDate, startMs, endExclusiveMs)) published += 1;

      if (asset.latestReviewStatus && Object.hasOwn(reviewStatusActivity, asset.latestReviewStatus) && isWithinRange(asset.latestReviewDate, startMs, endExclusiveMs)) {
        reviewStatusActivity[asset.latestReviewStatus] += 1;
      }

      if (asset.qualityRating && Object.hasOwn(qualityRatingSnapshot, asset.qualityRating)) {
        qualityRatingSnapshot[asset.qualityRating] += 1;
      }

      const normalizedStatus = normalizeQueueStatus(asset);
      if (normalizedStatus) backlogSnapshot[normalizedStatus] += 1;
      else backlogSnapshot.unknown += 1;

      if (isWithinRange(asset.decisionDate, startMs, endExclusiveMs)) {
        decisions += 1;
        if (/approved/i.test(asset.latestReviewStatus ?? '')) approvals += 1;
        if (/rejected/i.test(asset.latestReviewStatus ?? '')) rejections += 1;

        const submittedMs = parseDate(asset.submittedDate);
        const decisionMs = parseDate(asset.decisionDate);
        if (submittedMs !== null && decisionMs !== null && decisionMs >= submittedMs) {
          decidedCount += 1;
          turnaroundHoursTotal += (decisionMs - submittedMs) / 36e5;
        }
      }
    }

    return {
      window: {
        startDate: formatIsoDateOnly(startDay),
        endDate: formatIsoDateOnly(endDay),
        days,
      },
      totals: {
        templatesScanned: assets.length,
        submissions,
        decisions,
        approvals,
        rejections,
        published,
      },
      reviewStatusActivity,
      backlogSnapshot,
      qualityRatingSnapshot,
      turnaround: {
        decidedCount,
        averageHours: decidedCount > 0 ? Number((turnaroundHoursTotal / decidedCount).toFixed(2)) : null,
      },
    };
  }

  async searchAssetsByName(query: string, options?: { limit?: number; mode?: TemplateReviewAssetSearchMode }): Promise<TemplateReviewAsset[]> {
    const normalizedQuery = query.trim();
    if (!normalizedQuery) {
      throw new AirtableClientError('INVALID_SEARCH_QUERY', 'query must be a non-empty string.', 400);
    }

    const mode = options?.mode ?? 'contains';
    const exactFormula = `{${CONFIRMED_ASSET_FIELDS.name}} = '${escapeFormulaValue(normalizedQuery)}'`;
    const containsFormula = `FIND(LOWER("${escapeFormulaStringValue(normalizedQuery)}"), LOWER({${CONFIRMED_ASSET_FIELDS.name}})) > 0`;
    const formula = `AND({${CONFIRMED_ASSET_FIELDS.type}} = 'Template🏗️', ${mode === 'exact' ? exactFormula : containsFormula})`;

    const records = await this.listRecords({
      tableId: TABLE_IDS.assets,
      limit: options?.limit ?? 25,
      filterByFormula: formula,
      sortField: CONFIRMED_ASSET_FIELDS.name,
      sortDirection: 'asc',
    });

    return records.filter((record) => isTemplateLikeAsset(record.fields)).map((record) => mapAsset(record));
  }

  async searchVersionsByAssetName(
    query: string,
    options?: {
      mode?: TemplateReviewAssetSearchMode;
      assetLimit?: number;
      versionsPerAssetLimit?: number;
    },
  ): Promise<TemplateReviewVersionSearchResult[]> {
    const assetLimit = options?.assetLimit ?? 10;
    const versionsPerAssetLimit = options?.versionsPerAssetLimit ?? 25;
    const assets = await this.searchAssetsByName(query, {
      mode: options?.mode,
      limit: assetLimit,
    });

    const groupedResults = await Promise.all(
      assets.map(async (asset) => ({
        asset,
        versions: await this.listVersionsForAsset(asset.assetId, versionsPerAssetLimit),
      })),
    );

    return groupedResults.filter((result) => result.versions.length > 0);
  }

  /**
   * The linked creator record for the identity gate: its Airtable createdTime and its primary email.
   * Null when the asset has no creator link or the record is gone.
   */
  async getCreatorRecord(creatorRecordId: string | undefined): Promise<{ createdTime?: string; emails?: string[] } | null> {
    if (!creatorRecordId) return null;
    const record = await this.getRecord(encodeURIComponent(CREATOR_TABLE_NAME), creatorRecordId);
    if (!record) return null;
    // "📧Email" may be one string, a comma-joined string, or an array (rollup). Raw values; the gate normalizes.
    const raw = record.fields[CREATOR_PRIMARY_EMAIL_FIELD];
    const emails = typeof raw === 'string' ? [raw] : stringArray(raw);
    return { createdTime: record.createdTime, emails };
  }

  async getAssetById(assetId: string): Promise<TemplateReviewAsset | null> {
    const record = await this.getRecord(TABLE_IDS.assets, assetId);
    if (!record || !isTemplateLikeAsset(record.fields)) return null;
    return mapAsset(record);
  }

  /**
   * Fetch the asset's image attachments with fresh URLs. Airtable attachment
   * URLs are time-limited, so callers must re-fetch rather than reuse a stale
   * asset payload when they need a working download link.
   */
  async getAssetThumbnails(assetId: string): Promise<TemplateReviewAssetThumbnails | null> {
    const record = await this.getRecord(TABLE_IDS.assets, assetId);
    if (!record || !isTemplateLikeAsset(record.fields)) return null;
    return {
      assetId: record.id,
      templateName: firstString(record.fields[CONFIRMED_ASSET_FIELDS.name]) ?? '',
      thumbnail: attachmentDetails(record.fields[CONFIRMED_ASSET_FIELDS.thumbnailImage])[0] ?? null,
      secondaryThumbnails: attachmentDetails(record.fields[CONFIRMED_ASSET_FIELDS.thumbnailImageSecondary]),
      carouselImages: attachmentDetails(record.fields[CONFIRMED_ASSET_FIELDS.carouselImages]),
    };
  }

  async listVersionsForAsset(assetId: string, limit = 100): Promise<TemplateReviewVersion[]> {
    const formula = `{${CONFIRMED_VERSION_FIELDS.assetRecordId}} = '${escapeFormulaValue(assetId)}'`;
    const records = await this.listRecords({
      tableId: TABLE_IDS.assetVersions,
      limit,
      filterByFormula: formula,
    });
    return records.map((record) => mapVersion(record)).sort((a, b) => (b.versionNumber ?? 0) - (a.versionNumber ?? 0));
  }

  async listVersionsForAgentFeedback(query: AgentFeedbackQueueQuery = {}): Promise<TemplateReviewVersion[]> {
    const statuses = query.includeStatuses?.length ? query.includeStatuses : [REVIEW_STATUS_OPTIONS[0]];
    const statusFormula =
      statuses.length === 1
        ? `{${CONFIRMED_VERSION_FIELDS.reviewStatus}} = '${escapeFormulaValue(statuses[0]!)}'`
        : `OR(${statuses.map((status) => `{${CONFIRMED_VERSION_FIELDS.reviewStatus}} = '${escapeFormulaValue(status)}'`).join(', ')})`;

    const formulaParts = [statusFormula];
    if (!query.includeExistingFeedback) {
      formulaParts.push(`LEN(TRIM({${CONFIRMED_VERSION_FIELDS.agentReviewFeedback}} & "")) = 0`);
    }
    if (query.submittedSince) {
      formulaParts.push(submittedSinceFormula(query.submittedSince));
    }
    if (query.submittedUntil) {
      formulaParts.push(submittedUntilFormula(query.submittedUntil));
    }

    const records = await this.listRecords({
      tableId: TABLE_IDS.assetVersions,
      fieldNames: Object.values(CONFIRMED_VERSION_FIELDS),
      limit: query.limit ?? 50,
      viewId: query.viewId,
      filterByFormula: formulaParts.length === 1 ? formulaParts[0]! : `AND(${formulaParts.join(', ')})`,
      sortField: CONFIRMED_VERSION_FIELDS.submissionDatetime,
      sortDirection: query.sortDirection ?? 'asc',
    });

    return records.map((record) => mapVersion(record));
  }

  async getVersionById(versionId: string): Promise<TemplateReviewVersion | null> {
    const record = await this.getRecord(TABLE_IDS.assetVersions, versionId);
    return record ? mapVersion(record) : null;
  }

  /** Version + its asset, refusing versions whose asset is not a template (shared Asset Versions table also holds apps). */
  async getScopedVersion(versionId: string): Promise<{ version: TemplateReviewVersion; asset: TemplateReviewAsset }> {
    const version = await this.getVersionById(versionId);
    if (!version) {
      throw new AirtableClientError('VERSION_NOT_FOUND', 'Template version not found.', 404, {
        version_id: versionId,
      });
    }
    if (!version.assetId) {
      throw new AirtableClientError('VERSION_ASSET_ID_MISSING', 'Template version is missing its asset linkage.', 500, {
        version_id: versionId,
      });
    }

    const asset = await this.getAssetById(version.assetId);
    if (!asset) {
      throw new AirtableClientError('ASSET_NOT_FOUND_OR_OUT_OF_SCOPE', 'Template asset not found in template-review scope.', 404, {
        asset_id: version.assetId,
        version_id: versionId,
      });
    }

    return { version, asset };
  }

  async listReleases(limit = 100): Promise<TemplateReviewRelease[]> {
    const records = await this.listRecords({
      tableId: TABLE_IDS.assetReleases,
      fieldNames: Object.values(CONFIRMED_RELEASE_FIELDS),
      limit,
      sortField: CONFIRMED_RELEASE_FIELDS.releaseName,
      sortDirection: 'desc',
    });
    return records.map((record) => mapRelease(record));
  }

  async findReleaseByLocalDate(localDate: string): Promise<TemplateReviewRelease> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate)) {
      throw new AirtableClientError('INVALID_LOCAL_DATE', 'release_date_local must use YYYY-MM-DD format.', 400, {
        value: localDate,
      });
    }

    const records = await this.listRecords({
      tableId: TABLE_IDS.assetReleases,
      fieldNames: Object.values(CONFIRMED_RELEASE_FIELDS),
      limit: 5,
      filterByFormula: `LEFT({${CONFIRMED_RELEASE_FIELDS.releaseName}}, 10) = '${escapeFormulaValue(localDate)}'`,
      sortField: CONFIRMED_RELEASE_FIELDS.releaseName,
      sortDirection: 'desc',
    });

    if (records.length === 0) {
      throw new AirtableClientError('RELEASE_NOT_FOUND', 'No Asset Release record matched the requested local date.', 404, {
        release_date_local: localDate,
      });
    }

    if (records.length > 1) {
      throw new AirtableClientError('AMBIGUOUS_RELEASE_DATE', 'Multiple Asset Release records matched the requested local date.', 409, {
        release_date_local: localDate,
        release_ids: records.map((record) => record.id),
      });
    }

    return mapRelease(records[0]);
  }

  async updateVersionReview(versionId: string, input: VersionReviewUpdateInput): Promise<TemplateReviewVersion> {
    const fields: Record<string, unknown> = {};
    let requestedReviewOwner: NormalizedReviewOwner | undefined;

    // Creator-facing feedback only; agent_review_feedback is internal and never emailed.
    assertNoRawHtmlInCreatorFeedback('review_feedback', input.review_feedback);
    assertNoRawHtmlInCreatorFeedback('rejection_feedback', input.rejection_feedback);
    assertNoCrossProjectAssetClaim('review_feedback', input.review_feedback);
    assertNoCrossProjectAssetClaim('rejection_feedback', input.rejection_feedback);

    if (input.release_date !== undefined) {
      throw new AirtableClientError('UNSUPPORTED_WRITE_FIELD', 'release_date is a read-only rollup on template versions. Use release_record_id to link a 🚀Release record instead.', 501, {
        field: 'release_date',
        airtableField: CONFIRMED_VERSION_FIELDS.releaseDate,
        useInstead: 'release_record_id',
        writableField: CONFIRMED_VERSION_FIELDS.release,
        writableFieldId: CONFIRMED_WRITE_FIELD_IDS.versions.release,
      });
    }

    if (input.mrp_id_overwrite !== undefined) {
      throw new AirtableClientError('UNSUPPORTED_WRITE_FIELD', 'mrp_id_overwrite appears to belong to asset-level publishing overrides and is not yet wired for template review mutations.', 501, {
        field: 'mrp_id_overwrite',
        suspectedScope: 'asset',
      });
    }

    if (input.review_owner !== undefined) {
      requestedReviewOwner = normalizeReviewOwnerInput(input.review_owner);
      fields[CONFIRMED_VERSION_FIELDS.reviewOwner] = requestedReviewOwner.fieldValue;
    }

    if (input.review_status !== undefined) {
      if (!(REVIEW_STATUS_OPTIONS as readonly string[]).includes(input.review_status)) {
        throw new AirtableClientError('INVALID_REVIEW_STATUS', 'Unsupported review status.', 400, {
          value: input.review_status,
          allowed: REVIEW_STATUS_OPTIONS,
        });
      }
      fields[CONFIRMED_VERSION_FIELDS.reviewStatus] = input.review_status;
    }

    if (input.quality_rating !== undefined) {
      if (!(QUALITY_RATING_OPTIONS as readonly string[]).includes(input.quality_rating)) {
        throw new AirtableClientError('INVALID_QUALITY_RATING', 'Unsupported quality rating.', 400, {
          value: input.quality_rating,
          allowed: QUALITY_RATING_OPTIONS,
        });
      }
      fields[CONFIRMED_VERSION_FIELDS.qualityRating] = input.quality_rating;
    }

    if (input.improvement_areas !== undefined) {
      const invalidImprovementAreas = input.improvement_areas.filter((area) => !(IMPROVEMENT_AREA_OPTIONS as readonly string[]).includes(area));
      if (invalidImprovementAreas.length > 0) {
        throw new AirtableClientError('INVALID_IMPROVEMENT_AREAS', 'Unsupported improvement areas.', 400, {
          invalid: invalidImprovementAreas,
          allowed: IMPROVEMENT_AREA_OPTIONS,
        });
      }
      fields[CONFIRMED_VERSION_FIELDS.improvementAreas] = input.improvement_areas;
    }
    if (input.review_feedback !== undefined) {
      fields[CONFIRMED_WRITE_FIELD_IDS.versions.reviewFeedback] = input.review_feedback;
    }
    if (input.agent_review_feedback !== undefined) {
      fields[CONFIRMED_WRITE_FIELD_IDS.versions.agentReviewFeedback] = input.agent_review_feedback;
    }
    if (input.review_checklist !== undefined) fields[CONFIRMED_VERSION_FIELDS.reviewChecklist] = input.review_checklist;
    if (input.publishing_checklist !== undefined) {
      fields[CONFIRMED_VERSION_FIELDS.publishingChecklist] = input.publishing_checklist;
    }
    if (input.release_record_id !== undefined) {
      fields[CONFIRMED_WRITE_FIELD_IDS.versions.release] = input.release_record_id ? [input.release_record_id] : [];
    }
    if (input.reject_reason !== undefined) fields[CONFIRMED_VERSION_FIELDS.rejectReason] = input.reject_reason;
    if (input.rejection_feedback !== undefined) fields[CONFIRMED_VERSION_FIELDS.rejectionFeedback] = input.rejection_feedback;

    if (Object.keys(fields).length === 0) {
      throw new AirtableClientError('NO_MUTATION_FIELDS', 'No version review fields were provided.', 400);
    }

    const shouldReassertReviewOwner = requestedReviewOwner !== undefined && Object.keys(fields).some((fieldName) => fieldName !== CONFIRMED_VERSION_FIELDS.reviewOwner);

    // Creator-facing feedback is saved first and compared with what was sent. The other
    // fields (the status change that starts the automation) are written only when it matches.
    const feedbackFields: Record<string, unknown> = {};
    for (const key of [CONFIRMED_WRITE_FIELD_IDS.versions.reviewFeedback, CONFIRMED_VERSION_FIELDS.rejectionFeedback]) {
      if (key in fields) feedbackFields[key] = fields[key];
    }
    const hasFeedback = Object.keys(feedbackFields).length > 0;
    const otherFields = Object.fromEntries(Object.entries(fields).filter(([key]) => !(key in feedbackFields)));
    const hasOther = Object.keys(otherFields).length > 0;

    let updated = await this.updateRecord(TABLE_IDS.assetVersions, versionId, hasFeedback ? feedbackFields : fields);
    if (hasFeedback) {
      const stored = mapVersion(updated);
      await enforceFeedbackStoredAsSent(
        [
          { field: 'review_feedback', sent: input.review_feedback, stored: stored.reviewFeedback, previous: input.previous_feedback?.review_feedback, fieldKey: CONFIRMED_WRITE_FIELD_IDS.versions.reviewFeedback },
          { field: 'rejection_feedback', sent: input.rejection_feedback, stored: stored.rejectionFeedback, previous: input.previous_feedback?.rejection_feedback, fieldKey: CONFIRMED_VERSION_FIELDS.rejectionFeedback },
        ],
        hasOther,
        input.keep_changed_feedback === true,
        async (fieldKey, previous) => {
          await this.updateRecord(TABLE_IDS.assetVersions, versionId, { [fieldKey]: previous });
        },
        async (field) => {
          const again = await this.getVersionById(versionId);
          if (!again) throw new AirtableClientError('VERSION_NOT_FOUND', 'Template version not found.', 404, { version_id: versionId });
          return field === 'review_feedback' ? again.reviewFeedback : again.rejectionFeedback;
        },
      );
      if (hasOther) {
        updated = await this.updateRecord(TABLE_IDS.assetVersions, versionId, otherFields);
        // Two requests leave a short window in which another save can replace the feedback
        // (a draft saved from a second session). It cannot be closed from here, so it is reported:
        // the second answer must still hold the text that was compared.
        const after = mapVersion(updated);
        assertFeedbackUnchangedAfterStatus('review_feedback', input.review_feedback, after.reviewFeedback);
        assertFeedbackUnchangedAfterStatus('rejection_feedback', input.rejection_feedback, after.rejectionFeedback);
      }
    }
    if (shouldReassertReviewOwner && requestedReviewOwner !== undefined) {
      return this.reassertVersionReviewOwner(versionId, requestedReviewOwner);
    }
    return mapVersion(updated);
  }

  private async reassertVersionReviewOwner(versionId: string, reviewOwner: NormalizedReviewOwner): Promise<TemplateReviewVersion> {
    await sleep(this.reviewOwnerReassertionDelayMs);

    const updated = await this.updateRecord(TABLE_IDS.assetVersions, versionId, {
      [CONFIRMED_VERSION_FIELDS.reviewOwner]: reviewOwner.fieldValue,
    });
    const version = mapVersion(updated);
    const actualId = version.reviewOwner?.id ?? null;
    if (actualId !== reviewOwner.id) {
      throw new AirtableClientError('REVIEW_OWNER_REASSERTION_FAILED', 'Airtable did not preserve the expected review owner after the review mutation.', 409, {
        version_id: versionId,
        expected_reviewer_id: reviewOwner.id,
        actual_reviewer_id: actualId,
        reassertion_delay_ms: this.reviewOwnerReassertionDelayMs,
      });
    }
    return version;
  }

  async assignVersionReviewer(versionId: string, input: AssignReviewerInput): Promise<TemplateReviewVersion> {
    return this.updateVersionReview(versionId, { review_owner: input.review_owner });
  }

  async assignSelfToVersion(versionId: string, currentReviewer?: CollaboratorRef | null): Promise<TemplateReviewVersion> {
    if (!currentReviewer?.id) {
      throw new AirtableClientError('REVIEWER_IDENTITY_UNAVAILABLE', 'Current reviewer identity is not configured for this MCP runtime.', 503);
    }

    const { version } = await this.getScopedVersion(versionId);
    if (version.reviewOwner?.id && version.reviewOwner.id !== currentReviewer.id) {
      throw new AirtableClientError('REVIEWER_ASSIGNMENT_CONFLICT', 'Version is already assigned to a different reviewer.', 409, {
        version_id: versionId,
        current_reviewer_id: currentReviewer.id,
        assigned_reviewer_id: version.reviewOwner.id,
      });
    }
    if (version.reviewOwner?.id === currentReviewer.id) {
      return version;
    }

    return this.assignVersionReviewer(versionId, { review_owner: currentReviewer });
  }

  async unassignVersionReviewer(versionId: string, currentReviewer?: CollaboratorRef | null): Promise<TemplateReviewVersion> {
    const { version } = await this.getScopedVersion(versionId);
    if (!currentReviewer?.id) {
      throw new AirtableClientError('REVIEWER_IDENTITY_UNAVAILABLE', 'Current reviewer identity is not configured for this MCP runtime.', 503);
    }
    if (!version.reviewOwner?.id) {
      return version;
    }
    if (version.reviewOwner.id !== currentReviewer.id) {
      throw new AirtableClientError('REVIEWER_ASSIGNMENT_CONFLICT', 'Version is assigned to a different reviewer and cannot be unassigned from this lane.', 409, {
        version_id: versionId,
        current_reviewer_id: currentReviewer.id,
        assigned_reviewer_id: version.reviewOwner.id,
      });
    }
    return this.assignVersionReviewer(versionId, { review_owner: null });
  }

  async requireAssignedVersion(versionId: string, currentReviewer?: CollaboratorRef | null): Promise<TemplateReviewVersion> {
    const { version } = await this.getScopedVersion(versionId);
    if (!currentReviewer?.id) {
      throw new AirtableClientError('REVIEWER_IDENTITY_UNAVAILABLE', 'Current reviewer identity is not configured for this MCP runtime.', 503);
    }
    if (!version.reviewOwner?.id) {
      throw new AirtableClientError('REVIEWER_ASSIGNMENT_REQUIRED', 'Version must be assigned to the authenticated reviewer before this action can run.', 409, {
        version_id: versionId,
        current_reviewer_id: currentReviewer.id,
      });
    }
    if (version.reviewOwner.id !== currentReviewer.id) {
      throw new AirtableClientError('REVIEWER_ASSIGNMENT_CONFLICT', 'Version is assigned to a different reviewer.', 409, {
        version_id: versionId,
        current_reviewer_id: currentReviewer.id,
        assigned_reviewer_id: version.reviewOwner.id,
      });
    }
    return version;
  }

  async getReviewContext(versionId: string, currentReviewer?: CollaboratorRef | null): Promise<TemplateReviewContext> {
    const version = await this.getVersionById(versionId);
    if (!version) {
      throw new AirtableClientError('VERSION_NOT_FOUND', 'Template version not found.', 404, {
        version_id: versionId,
      });
    }

    const asset = version.assetId ? await this.getAssetById(version.assetId) : null;
    const isAssignedToCurrentReviewer = Boolean(currentReviewer?.id && version.reviewOwner?.id && currentReviewer.id === version.reviewOwner.id);

    return {
      versionId: version.versionId,
      assetId: version.assetId,
      templateName: asset?.templateName,
      reviewOwner: version.reviewOwner ?? null,
      reviewStatus: version.reviewStatus,
      qualityRating: version.qualityRating,
      improvementAreas: version.improvementAreas,
      reviewFeedback: version.reviewFeedback,
      reviewChecklist: version.reviewChecklist,
      publishingChecklist: version.publishingChecklist,
      checklistProgress: summarizeVersionChecklists(version),
      canAssign: Boolean(currentReviewer?.id && !version.reviewOwner),
      canReview: !version.reviewOwner || isAssignedToCurrentReviewer,
      canPublish: version.reviewStatus === '✅Approved',
      isAssignedToCurrentReviewer,
      currentReviewer: currentReviewer ?? null,
      asset,
      version,
    };
  }

  /**
   * Structured read of both reviewer checklist fields for a version.
   *
   * Read-only, scope-enforced, and safe before assignment — reviewers need to
   * see remaining steps while triaging.
   */
  async getVersionChecklists(versionId: string): Promise<VersionChecklistsResult> {
    const { version, asset } = await this.getScopedVersion(versionId);
    return {
      versionId: version.versionId,
      assetId: version.assetId,
      templateName: asset.templateName,
      checklists: {
        review: checklistSnapshot(version, 'review'),
        publishing: checklistSnapshot(version, 'publishing'),
      },
    };
  }

  /**
   * Check or uncheck individual checklist items, preserving the rest of the field.
   *
   * Reads the untrimmed raw value, rewrites only the targeted `[ ]`/`[x]`
   * tokens, and skips the Airtable write entirely when nothing changed.
   */
  async setVersionChecklistItems(versionId: string, input: SetChecklistItemsInput): Promise<SetChecklistItemsResult> {
    if (!CHECKLIST_KINDS.includes(input.checklist)) {
      throw new AirtableClientError('INVALID_CHECKLIST_KIND', 'checklist must be "review" or "publishing".', 400, {
        value: input.checklist,
        allowed: CHECKLIST_KINDS,
      });
    }

    const { version } = await this.getScopedVersion(versionId);
    const fieldName = CHECKLIST_FIELD_BY_KIND[input.checklist];
    const raw = rawLongText(version.rawFields[fieldName]);
    const errorContext = { version_id: versionId, checklist: input.checklist, field: fieldName };

    if (raw === undefined || raw.length === 0) {
      throw new AirtableClientError('CHECKLIST_MISSING', `Template version has no ${fieldName} content to update.`, 409, errorContext);
    }

    const current = parseChecklist(raw);
    if (input.expected_total !== current.summary.total) {
      throw new AirtableClientError(
        'CHECKLIST_TOTAL_MISMATCH',
        'Checklist item count changed since it was read; re-read the checklist before applying item updates.',
        409,
        { ...errorContext, expected_total: input.expected_total, actual_total: current.summary.total },
      );
    }

    const edit = setChecklistItemStates(raw, input.items);
    if (!edit.ok) throw checklistEditError(edit, errorContext);

    if (edit.changed.length === 0) {
      return {
        versionId,
        checklist: input.checklist,
        fieldName,
        changed: [],
        before: edit.before.summary,
        after: edit.after.summary,
        items: edit.after.items,
        written: false,
        updatedVersion: version,
      };
    }

    const updatedVersion = await this.updateVersionReview(versionId, {
      review_owner: input.review_owner,
      [CHECKLIST_INPUT_KEY_BY_KIND[input.checklist]]: edit.raw,
    });

    return {
      versionId,
      checklist: input.checklist,
      fieldName,
      changed: edit.changed,
      before: edit.before.summary,
      after: edit.after.summary,
      items: edit.after.items,
      written: true,
      updatedVersion,
    };
  }

  /**
   * Check a reviewer's primary tag choice against the Tags table. Read only. The value is a tag name
   * (case and spacing ignored) or a Tags record id; it must be one Active tag for templates. There is
   * no nearest-match guess: a value that is not a tag is refused with the list of valid names.
   */
  async resolvePrimaryTag(value: string): Promise<PrimaryTag> {
    const records = await this.listRecords({
      tableId: TABLE_IDS.tags,
      fieldIds: [TAG_FIELD_IDS.name, TAG_FIELD_IDS.type, TAG_FIELD_IDS.status],
      returnFieldsByFieldId: true,
    });
    const tags = records
      .filter((record) => (
        String(record.fields[TAG_FIELD_IDS.status] ?? '') === 'Active'
        && [record.fields[TAG_FIELD_IDS.type]].flat().join(' ').includes('Template')
      ))
      .map((record) => ({ id: record.id, name: String(record.fields[TAG_FIELD_IDS.name] ?? '').trim() }))
      .filter((tag) => tag.name);

    const wanted = normalizeTagName(value);
    const match = wanted
      ? tags.find((tag) => tag.id === value.trim() || normalizeTagName(tag.name) === wanted)
      : undefined;
    if (match) return match;

    throw new AirtableClientError(
      'PRIMARY_TAG_UNKNOWN',
      `"${value}" is not an Active template tag in the Airtable Tags table. Nothing was written. Use one of the names in valid_tags.`,
      400,
      { value, valid_tags: tags.map((tag) => tag.name).sort((a, b) => a.localeCompare(b)) },
    );
  }

  async updateAssetMetadata(assetId: string, input: TemplateAssetMetadataUpdateInput): Promise<TemplateReviewAsset> {
    const fields: Record<string, unknown> = {};
    if (input.template_name !== undefined) fields[CONFIRMED_ASSET_FIELDS.name] = input.template_name;
    if (input.description_long_html !== undefined || input.description !== undefined) {
      fields[CONFIRMED_ASSET_FIELDS.descriptionLongHtml] = input.description_long_html ?? input.description;
    }
    if (input.description_short !== undefined) fields[CONFIRMED_ASSET_FIELDS.descriptionShort] = input.description_short;
    if (input.website_url !== undefined) fields[CONFIRMED_ASSET_FIELDS.websiteUrl] = input.website_url;
    if (input.preview_site_url !== undefined) fields[CONFIRMED_ASSET_FIELDS.previewSiteUrl] = input.preview_site_url;
    if (input.thumbnail_image_url !== undefined) {
      fields[CONFIRMED_ASSET_FIELDS.thumbnailImage] = input.thumbnail_image_url ? [{ url: input.thumbnail_image_url }] : [];
    }
    if (input.thumbnail_image_secondary_urls !== undefined) {
      fields[CONFIRMED_ASSET_FIELDS.thumbnailImageSecondary] = input.thumbnail_image_secondary_urls.map((url) => ({ url }));
    }
    if (input.carousel_image_urls !== undefined) {
      fields[CONFIRMED_ASSET_FIELDS.carouselImages] = input.carousel_image_urls.map((url) => ({
        url,
      }));
    }
    if (input.primary_tag_id !== undefined) fields[CONFIRMED_ASSET_FIELDS.primaryTag] = [input.primary_tag_id];

    if (Object.keys(fields).length === 0) {
      throw new AirtableClientError('NO_MUTATION_FIELDS', 'No confirmed asset metadata fields were provided.', 400);
    }

    const updated = await this.updateRecord(TABLE_IDS.assets, assetId, fields);
    if (!isTemplateLikeAsset(updated.fields)) {
      throw new AirtableClientError('OUT_OF_SCOPE_ASSET', 'Updated asset is outside template-review scope.', 403);
    }
    return mapAsset(updated);
  }

  async updateAssetPublishing(assetId: string, input: TemplateAssetPublishingUpdateInput): Promise<TemplateReviewAsset> {
    const fields: Record<string, unknown> = {};
    if (input.mrp_id_overwrite !== undefined) {
      fields[CONFIRMED_WRITE_FIELD_IDS.assets.mrpIdOverride] = input.mrp_id_overwrite;
    }

    if (Object.keys(fields).length === 0) {
      throw new AirtableClientError('NO_MUTATION_FIELDS', 'No confirmed asset publishing fields were provided.', 400);
    }

    const updated = await this.updateRecord(TABLE_IDS.assets, assetId, fields);
    if (!isTemplateLikeAsset(updated.fields)) {
      throw new AirtableClientError('OUT_OF_SCOPE_ASSET', 'Updated asset is outside template-review scope.', 403);
    }
    return mapAsset(updated);
  }

  /** Id-keyed read of one asset for the delist/relist tools. Template scope is enforced. */
  async getDelistAssetFields(assetId: string): Promise<AirtableRecord> {
    const response = await this.request(`/${TABLE_IDS.assets}/${assetId}?returnFieldsByFieldId=true`);
    if (response.status === 404) {
      throw new AirtableClientError('ASSET_NOT_FOUND_OR_OUT_OF_SCOPE', 'Template asset not found in template-review scope.', 404, { asset_id: assetId });
    }
    if (!response.ok) {
      throw new AirtableClientError('AIRTABLE_GET_FAILED', 'Failed to fetch Airtable record.', response.status, { asset_id: assetId });
    }
    const record = (await response.json()) as AirtableRecord;
    const type = record.fields[DELIST_ASSET_FIELD_IDS.type];
    if (typeof type !== 'string' || !type.includes('Template')) {
      throw new AirtableClientError('ASSET_NOT_FOUND_OR_OUT_OF_SCOPE', 'Template asset not found in template-review scope.', 404, { asset_id: assetId });
    }
    return record;
  }

  /** Id-keyed field write for the delist/relist tools (null clears a field). */
  async updateDelistAssetFields(assetId: string, fields: Record<string, unknown>): Promise<AirtableRecord> {
    return this.updateRecord(TABLE_IDS.assets, assetId, fields);
  }

  async addAssetComment(assetId: string, text: string): Promise<{ id: string }> {
    const response = await this.request(`/${TABLE_IDS.assets}/${assetId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
    if (!response.ok) {
      const airtable = await this.readErrorDetails(response);
      throw new AirtableClientError('AIRTABLE_COMMENT_FAILED', 'Failed to write the Airtable record comment.', response.status, {
        asset_id: assetId,
        ...(airtable === undefined ? {} : { airtable }),
      });
    }
    return (await response.json()) as { id: string };
  }

  /** All comments on an asset, newest first (Airtable's order). */
  async listAssetComments(assetId: string): Promise<Array<{ id: string; text: string; createdTime: string }>> {
    const comments: Array<{ id: string; text: string; createdTime: string }> = [];
    let offset: string | undefined;
    do {
      const params = new URLSearchParams({ pageSize: '100' });
      if (offset) params.set('offset', offset);
      const response = await this.request(`/${TABLE_IDS.assets}/${assetId}/comments?${params.toString()}`);
      if (!response.ok) {
        throw new AirtableClientError('AIRTABLE_COMMENT_LIST_FAILED', 'Failed to list Airtable record comments.', response.status, { asset_id: assetId });
      }
      const json = (await response.json()) as { comments?: Array<{ id: string; text: string; createdTime: string }>; offset?: string | null };
      comments.push(...(json.comments ?? []));
      offset = json.offset ?? undefined;
    } while (offset);
    return comments;
  }

  /** Assets marked Delisted that still link a CMS item. The page check, not Whalesync's read-back, decides drift. */
  async listDelistedAssetsWithCmsItems(): Promise<AirtableRecord[]> {
    const f = DELIST_ASSET_FIELD_IDS;
    return this.listRecords({
      tableId: TABLE_IDS.assets,
      filterByFormula: `AND({${f.marketplaceStatus}}='${MARKETPLACE_STATUS_DELISTED}', ARRAYJOIN({${f.cmsItemIds}})!='')`,
      fieldIds: [f.type, f.name, f.detailPagePath, f.cmsItemIds, f.cmsStatusActual],
      returnFieldsByFieldId: true,
    });
  }

  /** Published assets that link any of the given CMS items (an update twin can share its page with a newer listing). */
  async listPublishedAssetsLinkingCmsItems(cmsItemIds: string[]): Promise<AirtableRecord[]> {
    const ids = [...new Set(cmsItemIds.filter((id) => /^[0-9a-f]{24}$/.test(id)))];
    const f = DELIST_ASSET_FIELD_IDS;
    const records = new Map<string, AirtableRecord>();
    // Chunked so the GET formula stays well under Airtable's 16,000-character URL limit.
    for (let index = 0; index < ids.length; index += 50) {
      const matches = ids.slice(index, index + 50).map((id) => `FIND('${id}', ARRAYJOIN({${f.cmsItemIds}}))`).join(', ');
      const chunk = await this.listRecords({
        tableId: TABLE_IDS.assets,
        filterByFormula: `AND({${f.marketplaceStatus}}='${MARKETPLACE_STATUS_PUBLISHED}', OR(${matches}))`,
        fieldIds: [f.name, f.marketplaceStatus, f.cmsItemIds],
        returnFieldsByFieldId: true,
      });
      for (const record of chunk) records.set(record.id, record);
    }
    return [...records.values()];
  }

  async completePublishing(
    versionId: string,
    input: CompletePublishingInput,
  ): Promise<{
    updatedVersion: TemplateReviewVersion;
    updatedAsset: TemplateReviewAsset | null;
    resolvedRelease: TemplateReviewRelease;
    resolvedLocalDate: string;
    publishingChecklist: ChecklistSummary & { markedAllComplete: boolean };
  }> {
    const currentVersion = await this.getVersionById(versionId);
    if (!currentVersion) {
      throw new AirtableClientError('VERSION_NOT_FOUND', 'Template version not found.', 404, {
        version_id: versionId,
      });
    }
    if (!currentVersion.assetId) {
      throw new AirtableClientError('VERSION_ASSET_ID_MISSING', 'Template version is missing its asset linkage.', 500, {
        version_id: versionId,
      });
    }

    const currentAsset = await this.getAssetById(currentVersion.assetId);
    if (!currentAsset) {
      throw new AirtableClientError('ASSET_NOT_FOUND_OR_OUT_OF_SCOPE', 'Template asset not found in template-review scope.', 404, {
        asset_id: currentVersion.assetId,
        version_id: versionId,
      });
    }

    const releaseLocalDate = input.release_date_local ?? currentLocalDate(input.time_zone ?? 'UTC');
    const releaseRecord = input.release_record_id !== undefined ? await this.getRecord(TABLE_IDS.assetReleases, input.release_record_id) : null;

    if (input.release_record_id !== undefined && !releaseRecord) {
      throw new AirtableClientError('RELEASE_NOT_FOUND', 'Asset Release record not found.', 404, {
        release_record_id: input.release_record_id,
      });
    }

    const release = releaseRecord !== null ? mapRelease(releaseRecord) : await this.findReleaseByLocalDate(releaseLocalDate);

    // Bulk-marking is opt-in. Attaching a release must not silently claim that
    // every publishing step was performed; use set_checklist_items for per-item truth.
    let markedPublishingChecklist: string | undefined;
    if (input.mark_all_publishing_items) {
      const rawChecklist = rawLongText(currentVersion.rawFields[CONFIRMED_VERSION_FIELDS.publishingChecklist]);
      if (rawChecklist === undefined || rawChecklist.length === 0) {
        throw new AirtableClientError('PUBLISHING_CHECKLIST_MISSING', 'Template version has no publishing checklist to complete.', 409, {
          version_id: versionId,
        });
      }
      const edit = setAllChecklistItems(rawChecklist, true);
      if (!edit.ok) {
        throw checklistEditError(edit, {
          version_id: versionId,
          checklist: 'publishing',
          field: CONFIRMED_VERSION_FIELDS.publishingChecklist,
        });
      }
      markedPublishingChecklist = edit.raw;
    }

    const updatedVersion = await this.updateVersionReview(versionId, {
      review_owner: input.review_owner,
      ...(markedPublishingChecklist !== undefined ? { publishing_checklist: markedPublishingChecklist } : {}),
      release_record_id: release.releaseId,
      ...(input.approve_version ? { review_status: '✅Approved' } : {}),
    });

    const updatedAsset =
      input.mrp_id_overwrite !== undefined
        ? await this.updateAssetPublishing(currentAsset.assetId, {
            mrp_id_overwrite: input.mrp_id_overwrite,
          })
        : currentAsset;

    return {
      updatedVersion,
      updatedAsset,
      resolvedRelease: release,
      resolvedLocalDate: releaseLocalDate,
      publishingChecklist: {
        ...checklistSnapshot(updatedVersion, 'publishing').summary,
        markedAllComplete: markedPublishingChecklist !== undefined,
      },
    };
  }
}
