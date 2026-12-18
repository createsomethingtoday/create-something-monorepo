import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { createHash } from 'node:crypto';

import { prepareAdminTemplateFill, prepareAdminTemplateFillBatch } from './admin-template-fill.js';
import {
  createMrpTemplate,
  mrpRouteCheck,
  readMrp,
  updateMrpTemplate,
  type MrpTemplateUpdateFields,
  type MarketplaceAdminConfig,
  type MrpTemplateCreatePayload,
} from './admin-mrp.js';
import { buildArchiveRequest, buildCreateRequest, buildFingerprintRequest } from './mrp-route-check.js';
import { executeDelist, executeRelist, findDelistDrift, previewDelist, type MarketplaceCmsConfig } from './marketplace-delist.js';
import { DELIST_REASON_VALUES } from './schema.js';
import { filterGuidelines, formatGuidelinesMarkdown, getSubmissionGuidelines } from './submission-guidelines.js';
import {
  buildAdminExecuteBundle,
  buildAdminTemplateCreateExecuteScript,
  buildAdminTemplateUpdateExecuteScript,
  buildAdminTemplateVerifyScript,
  buildAdminThumbnailUploadExecuteScript,
  type AdminTemplateExpectedFields,
  type AdminThumbnailSource,
} from './admin-template-execute.js';
import {
  buildThumbnailProxyUrl,
  pickThumbnailAttachment,
  THUMBNAIL_PROXY_KINDS,
  type ThumbnailProxyKind,
} from './thumbnail-proxy.js';
import type { AirtableClient, TemplateReviewAssetThumbnails, TemplateReviewQueueItem } from './airtable.js';
import { AirtableClientError, findFeedbackTextChange } from './airtable.js';
import { assertIdentityGate, DEFAULT_IDENTITY_GATE_SETTINGS, evaluateIdentityGate, type IdentityGateLogger, type IdentityGateSettings, type IdentityVerifier } from './identity-gate.js';
import { precheckFeedbackText } from './feedback-precheck.js';
import type { DeploymentInfo } from './deployment-info.js';
import { changedFields, compactReviewContext, compactVersion, reviewContextSummary, updatedAssetAnswer, updatedVersionAnswer, validationSummary, versionRow, type VersionField } from './answer-size.js';
import { renderCreatorFacingHtml, ZENDESK_WRITABLE_STATUSES, ZendeskClientError, type ZendeskClient } from './zendesk.js';
import {
  buildDecisionSummary,
  buildReleaseNotice,
  type DecisionSummary,
  type ReviewEvent,
  ReviewCommentsClientError,
  type ReleaseNotice,
  type ReleaseNotification,
  type ReviewComment,
  type ReviewCommentsClient,
  type ReviewOutcome,
  type SummaryInput,
  splitCommentBody,
} from './review-comments.js';
import { observeTemplateHandoff, templateHandoffRequestSchema } from './handoff-observation.js';
import { CHECKLIST_KIND_VALUES, parseChecklist } from './checklist.js';
import { findPrimaryTagGap, findPublishingGap, PRIMARY_TAG_FIELD_NAME, readPostWriteState } from './post-write-state.js';
import {
  COMMUNITY_QUEUE_WRITE_TOOL_NAMES,
  registerCommunityQueueTools,
  type CommunityQueueConfig,
} from './community-queue.js';
import { PLAGIARISM_CASE_WRITE_TOOL_NAMES, registerPlagiarismCaseTools } from './plagiarism-case-tools.js';
import { PLAGIARISM_NOTICE_WRITE_TOOL_NAMES, registerPlagiarismNoticeTools, type PlagiarismCaseStore } from './plagiarism-notices.js';
import type { CreatorBanReader } from './plagiarism-standing.js';
import { COMPREHENSIVE_REVIEW_LANE_IDS, EVIDENCE_LABELS, formatComprehensiveAgentReviewFeedback } from './comprehensive-review-feedback.js';
import { COMPREHENSIVE_REVIEW_CONTRACT } from './comprehensive-review-contract.js';
import { RUBRIC_DIMENSIONS } from './comprehensive-review-contract.js';
import { buildPublishedSiteSandboxBundle } from './published-site-sandbox-bundle.js';
import {
  PublishedSiteSandboxExecutionError,
  runPublishedSiteSandbox,
  type PublishedSiteSandboxExecutionConfig,
} from './published-site-sandbox-execution.js';
import {
  MAX_SEGMENTS_LIMIT,
  normalizePublishedSiteScreenshotInput,
  PublishedSiteScreenshotError,
  SCREENSHOT_VIEWPORT_NAMES,
  type ScreenshotCaptureConfig,
} from './published-site-screenshots.js';
import { runThumbnailOptions, type ThumbnailOptionsConfig } from './thumbnail-options.js';
import {
  fetchPublishedSiteStylesheet,
  MAX_SEARCH_TERMS,
  MAX_STYLESHEET_BYTES,
  MAX_STYLESHEET_MAX_CHARS,
  MIN_STYLESHEET_MAX_CHARS,
  PublishedSiteStylesheetError,
} from './published-site-stylesheet.js';
import { fetchPublishedPageText, MAX_PAGE_HTML_CHARS, MAX_PAGE_TEXT_MAX_CHARS, MAX_SEARCH_PATTERN_CHARS, MIN_PAGE_TEXT_MAX_CHARS } from './published-page-text.js';
import { TEMPLATE_REVIEW_FIELD_MAP } from './schema.js';
import { checkRejectReason, type RejectReasonCheck } from './select-choices.js';
import { REVIEW_WORKFLOW } from './prompts.js';
import type { ReviewerProfile } from './reviewer-directory.js';
import { PUBLISHED_SITE_VALIDATION_CHECKS, previewLinkForValidation, runPublishedSiteValidation, type ValidationToolConfig } from './validation.js';
import { readStoredValidatorRuns, type StoredRunsConfig } from './stored-validator-runs.js';

type ClientFactory = () => AirtableClient;
type ReviewerFactory = () => ReviewerProfile | null;

const REVIEWER_CONTROLLED_STATUS_OPTIONS = ['🏃🏾In Review', '👀Admin Feedback Review', '🔁Response to Review'] as const;

const statusName = (value: string) => value.replace(/^[^\p{L}\p{N}]+/u, '').trim().toLowerCase();

/** Accepts the status with or without its emoji. An unknown name is refused with the allowed list. */
function resolveReviewerControlledStatus(value: string): (typeof REVIEWER_CONTROLLED_STATUS_OPTIONS)[number] {
  const wanted = statusName(value);
  const match = REVIEWER_CONTROLLED_STATUS_OPTIONS.find((option) => option === value.trim() || statusName(option) === wanted);
  if (!match) {
    throw new AirtableClientError('INVALID_REVIEW_STATUS', `"${value}" is not a status this tool can set. Allowed: ${REVIEWER_CONTROLLED_STATUS_OPTIONS.join(', ')} (the name without the emoji is accepted).`, 400, {
      allowed: [...REVIEWER_CONTROLLED_STATUS_OPTIONS],
    });
  }
  return match;
}

const MY_QUEUE_DEFAULT_LIMIT = 25;
const MY_QUEUE_FEEDBACK_PREVIEW_CHARS = 320;
const comprehensiveEvidenceLabelSchema = z.enum(EVIDENCE_LABELS);
const comprehensiveLaneIdSchema = z.enum(COMPREHENSIVE_REVIEW_LANE_IDS);
const rubricDimensionSchema = z.enum(RUBRIC_DIMENSIONS);
const sandboxViewportSchema = z.object({
  name: z.string().min(1),
  width: z.number().int().min(240).max(3840),
  height: z.number().int().min(240).max(3840),
});

/**
 * Advisory warning when a version is approved with 📝Review Checklist items
 * still unchecked. Never blocks: the checklist's own express-review branch says
 * reviewers may intentionally skip items.
 */
function reviewChecklistWarnings(version: { rawFields?: Record<string, unknown> } | null | undefined): string[] {
  const raw = version?.rawFields?.[TEMPLATE_REVIEW_FIELD_MAP.confirmed.versions.reviewChecklist];
  const { summary } = parseChecklist(typeof raw === 'string' ? raw : undefined);
  if (summary.total === 0 || summary.unchecked === 0) return [];
  return [
    `Review checklist has ${summary.unchecked} of ${summary.total} items unchecked. This is advisory: express reviews intentionally skip items. Use template_review_set_checklist_items to record what was actually completed.`,
  ];
}

function jsonContent(value: unknown, isError = false) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

/** Write tools answer with a short confirmation. This flag returns the full record, as before the short form. */
const INCLUDE_RECORD_TEXT = 'Default false: the answer holds a short confirmation (ids, review status, reviewer, the fields this call changed; a long text as its length). true returns the full record with rawFields (about 20 KB).';
const INCLUDE_RECORD = z.boolean().optional().describe(INCLUDE_RECORD_TEXT);
/** For the tools that return post_write_state; the other tools carry INCLUDE_RECORD without that sentence. */
const INCLUDE_RECORD_WITH_STATE = z.boolean().optional().describe(`${INCLUDE_RECORD_TEXT} Read post_write_state for what is stored.`);

/** Appended to the tools that return post_write_state, so a client can see the fields from the tool list. */
const POST_WRITE_STATE_FIELDS =
  ' post_write_state fields: review_status, review_status_before, review_status_changed, asset_marketplace_status, publishing_progress, new_asset (is_new and the signal that decided it), ticket (only when the ticket link changed), and for feedback writes feedback.field_matches_sent, feedback.field_differs_only_by_markdown_escapes (true when the stored text differs from the text sent only by Markdown escapes that Airtable added) with feedback.markdown_escaped_characters, feedback.released_at (when the feedback was released to the creator; null when nothing was released) and feedback.released_snapshot_matches_sent (true or false; not_yet_released when the Airtable automation has not released it yet; not_tracked when the comments service is off; unavailable when the read failed), plus attention (facts to read before you report the result).';

const QUEUE_CHANGES_REQUESTED_NOTE =
  'A row whose status is changes_requested carries changesRequestedKind: "changes_requested" (the version is at Changes Requested) or "response_to_review" (the creator answered and the version is at Response to Review), read from the version\'s review status first. Rows with another status have no changesRequestedKind. The row has no field for when feedback was released or for whether the creator replied since.';
const QUEUE_STATUS_FILTER =
  'Filter by queue status. changes_requested matches both Changes Requested and Response to Review versions; tell them apart with changesRequestedKind on each row (values: changes_requested, response_to_review).';

/** Where the reject_reason choices come from, and what the tools do with them. */
const REJECT_REASON_SOURCE =
  'The choices are the options of the 🚩Rejection Reason single select on the Asset Versions table. They are not kept in this server: template_review_get_field_map reads them from the Airtable base schema at run time (cached for ten minutes) and returns them under select_choices. Before the write, this tool compares reject_reason with those choices and REFUSES an unknown value with INVALID_REJECT_REASON and the list of valid values; nothing is written. If Airtable refuses the base schema read or it fails, get_field_map says select_choices is unavailable and why (reason, and airtable_error with the Airtable error type and message; reason is missing_scope only when Airtable\'s own error says a scope is missing, otherwise it names the Airtable error type), this tool does not refuse the write on that ground, and its result carries reject_reason_check with status unavailable and the same reason; Airtable then refuses a value that is not an option.';
const REJECT_REASON_PARAM = `One of the options of the 🚩Rejection Reason single select, as listed by template_review_get_field_map under select_choices. ${REJECT_REASON_SOURCE}`;

const COMPACT_FORM = z.boolean().optional().describe('Default false: the full answer. true returns the compact form (status, owner, decision, URLs, a short feedback snapshot, release dates) and names what it leaves out. Wins over summary.');
const SUMMARY_FORM = z.boolean().optional().describe('Default false: the full answer. true returns the summary form (several times smaller); the answer names what it leaves out.');

/** Arguments of the version write tools, mapped to the record field that each one changes. */
const VERSION_ARG_FIELDS: Record<string, VersionField> = {
  review_owner: 'reviewOwner',
  review_status: 'reviewStatus',
  quality_rating: 'qualityRating',
  improvement_areas: 'improvementAreas',
  review_feedback: 'reviewFeedback',
  release_record_id: 'releaseId',
  reject_reason: 'rejectReason',
  rejection_feedback: 'rejectionFeedback',
  agent_review_feedback: 'agentReviewFeedback',
  mrp_id_overwrite: 'mrpIdOverwrite',
  mark_all_publishing_items: 'publishingChecklist',
};

function sameStringSet(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  const left = [...new Set(a ?? [])].sort();
  const right = [...new Set(b ?? [])].sort();
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

type ToolAnswer = ReturnType<typeof jsonContent>;

/** The answer for a call that joined an identical call already in progress: the same answer, marked as joined. */
function markJoinedAnswer(answer: ToolAnswer): ToolAnswer {
  try {
    const payload = JSON.parse(answer.content[0]?.text ?? '') as { ok?: boolean; data?: Record<string, unknown> };
    if (payload.ok !== true || !payload.data) return answer;
    return jsonContent({
      ...payload,
      data: {
        joined_identical_call: true,
        joined_note: 'An identical request_changes call was already in progress in this session. This call made no write and no send of its own; the values below are the answer of that call.',
        ...payload.data,
      },
    });
  } catch {
    return answer;
  }
}

function asSuccess(data: unknown) {
  return jsonContent({ ok: true, data });
}

/**
 * Allow-lists of template_review_mrp_route_check. `write` admits every step; `fingerprint` is the accounts that may
 * run the fingerprint step, which includes the write accounts.
 */
function mrpRouteCheckAllowLists(config: ToolRuntimeConfig['mrpRouteCheck']): { fingerprint: string[]; write: string[] } {
  const parse = (value: string | undefined) => (value ?? '').split(',').map((entry) => entry.trim()).filter(Boolean);
  const write = parse(config?.accountIds);
  return { fingerprint: [...new Set([...parse(config?.fingerprintAccountIds), ...write])], write };
}

/** Compares reject_reason with the live choices before a write. Throws on an unknown value; returns the check to report otherwise. */
async function checkRejectReasonBeforeWrite(client: AirtableClient, rejectReason: string): Promise<RejectReasonCheck> {
  const check = checkRejectReason(await client.readSelectChoices(), rejectReason);
  if (check.status === 'invalid') {
    throw new AirtableClientError(
      'INVALID_REJECT_REASON',
      `reject_reason "${rejectReason}" is not one of the Rejection Reason choices. Valid values: ${check.valid_values.map((value) => `"${value}"`).join(', ')}. Nothing was written.`,
      400,
      { valid_values: check.valid_values },
    );
  }
  return check;
}

function asError(error: unknown) {
  if (error instanceof AirtableClientError || error instanceof ZendeskClientError || error instanceof ReviewCommentsClientError) {
    return jsonContent(
      {
        ok: false,
        error: {
          code: error.code,
          message: error.message,
          status: error.status ?? 500,
          details: error.details,
        },
      },
      true,
    );
  }
  if (error instanceof Error) {
    return jsonContent(
      {
        ok: false,
        error: {
          code: 'UNEXPECTED_ERROR',
          message: error.message,
          status: 500,
        },
      },
      true,
    );
  }
  return jsonContent(
    {
      ok: false,
      error: {
        code: 'UNKNOWN_ERROR',
        message: String(error),
        status: 500,
      },
    },
    true,
  );
}

function currentReviewerAsCollaborator(getReviewer: ReviewerFactory) {
  const reviewer = getReviewer();
  if (!reviewer) return null;
  return {
    id: reviewer.airtableCollaboratorId,
    ...(reviewer.email ? { email: reviewer.email } : {}),
    ...(reviewer.name ? { name: reviewer.name } : {}),
  };
}

function requireResolvedReviewer(getReviewer: ReviewerFactory) {
  const reviewer = getReviewer();
  if (!reviewer) {
    throw new AirtableClientError('REVIEWER_IDENTITY_UNAVAILABLE', 'Current reviewer identity is not configured for this MCP runtime.', 503);
  }
  return reviewer;
}

/** Review comments are attributed by email, so the reviewer directory entry must carry one. */
function requireReviewerEmail(getReviewer: ReviewerFactory): string {
  const reviewer = requireResolvedReviewer(getReviewer);
  if (!reviewer.email) {
    throw new AirtableClientError('REVIEWER_EMAIL_UNAVAILABLE', 'The reviewer directory has no email for this reviewer; review comments need one.', 503);
  }
  return reviewer.email;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const commentWindowShape = {
  days: z.number().int().min(1).max(366).optional().describe('The last N days, ending now or at end_date. Ignored when start_date is set.'),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('First day, UTC (YYYY-MM-DD).'),
  end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Last day, UTC, included (YYYY-MM-DD).'),
};

const commentReviewerSchema = z
  .string()
  .min(1)
  .max(254)
  .default('me')
  .describe('"me" (default) for the signed-in reviewer, "all" for every reviewer, or one reviewer\'s email.');

/** The window for the comment service. With no input it is all time. */
export function commentWindow(
  input: { days?: number; start_date?: string; end_date?: string },
  now: Date = new Date(),
): { from?: string; to?: string } {
  const end = input.end_date ? Date.parse(`${input.end_date}T00:00:00Z`) + DAY_MS : undefined;
  const to = end === undefined ? undefined : new Date(end).toISOString();
  if (input.start_date) return { from: `${input.start_date}T00:00:00.000Z`, ...(to ? { to } : {}) };
  if (input.days) return { from: new Date((end ?? now.getTime()) - input.days * DAY_MS).toISOString(), ...(to ? { to } : {}) };
  return to ? { to } : {};
}

/** The author to filter on: undefined for every reviewer. */
function commentAuthor(reviewer: string, actorEmail: string): string | undefined {
  const value = reviewer.trim().toLowerCase();
  if (value === 'me') return actorEmail.toLowerCase();
  if (value === 'all') return undefined;
  if (!EMAIL_SHAPE.test(value)) {
    throw new AirtableClientError('INVALID_REVIEWER', 'reviewer must be "me", "all", or an email address.', 400);
  }
  return value;
}

type CommentKind = 'sent' | 'draft' | 'internal' | 'creator_reply';

function commentKind(comment: ReviewComment): CommentKind {
  if (comment.authorRole === 'creator') return 'creator_reply';
  return comment.visibility === 'released' ? 'sent' : comment.visibility;
}

/** One comment for a list: short keys, no nulls, the body cut to `bodyChars`. */
function compactComment(comment: ReviewComment, bodyChars: number): Record<string, unknown> {
  const cut = comment.body.length > bodyChars;
  return {
    id: comment.id,
    version_id: comment.versionRef,
    asset_id: comment.assetRef,
    author: comment.authorEmail,
    kind: commentKind(comment),
    created_at: comment.createdAt,
    ...(comment.releasedAt && comment.releasedAt !== comment.createdAt ? { sent_at: comment.releasedAt } : {}),
    ...(comment.resolution !== 'open' ? { resolution: comment.resolution } : {}),
    ...(comment.parentId ? { parent_id: comment.parentId } : {}),
    ...(comment.rubricRef ? { rubric_ref: comment.rubricRef } : {}),
    body: cut ? `${comment.body.slice(0, bodyChars).trimEnd()}…` : comment.body,
    ...(cut ? { body_chars: comment.body.length } : {}),
  };
}

/**
 * The creator address is the one review tickets go to today: the override on
 * the asset when set, else the creator's. No usable address means no email.
 */
function templateReleaseNotice(
  asset: { templateName?: string; creatorEmail?: string; creatorName?: string } | undefined,
  versionNumber: number | undefined,
  outcome?: ReviewOutcome,
): ReleaseNotice | undefined {
  return buildReleaseNotice({
    email: asset?.creatorEmail,
    name: asset?.creatorName,
    assetName: asset?.templateName,
    assetType: 'Template',
    versionNumber,
    outcome,
  });
}

/** A decision's summary from the version record after the status write: rating, improvement areas, trust level. */
function templateDecisionSummary(
  version: Parameters<typeof buildDecisionSummary>[0],
  outcome: ReviewOutcome,
): SummaryInput {
  return buildDecisionSummary(version, { assetType: 'Template' }, outcome);
}

/** The outcome a decision review status stands for; "(No Notification)" variants count the same. Other statuses: undefined. */
function outcomeOfReviewStatus(status: string | undefined): ReviewOutcome | undefined {
  const text = (status ?? '').toLowerCase();
  if (text.includes('changes requested')) return 'changes_requested';
  if (text.includes('rejected')) return 'rejected';
  if (text.includes('approved')) return 'approved';
  return undefined;
}

/**
 * The summary "Send to creator" (release_feedback) sends when no decision is made in the same call:
 * - the version's review status is a decision status: that outcome, with the version's rating;
 * - otherwise `changes_requested`, but only when the version has a quality rating;
 * - otherwise none (no rating means nothing to tell the creator).
 */
function releaseFeedbackSummary(version: Parameters<typeof buildDecisionSummary>[0] & { reviewStatus?: string }): SummaryInput | undefined {
  const outcome = outcomeOfReviewStatus(version.reviewStatus);
  if (outcome) return templateDecisionSummary(version, outcome);
  return version.qualityRating?.trim() ? templateDecisionSummary(version, 'changes_requested') : undefined;
}

/** How the "feedback is ready" email went, in the shape every release result carries. */
function emailResult(notification: ReleaseNotification | undefined): Record<string, unknown> {
  return {
    // email_accepted: the email service accepted the message. It is not proof of delivery, and it does not
    // show the comment thread; read the comments to confirm what the creator can see.
    email_accepted: notification?.status === 'sent',
    // Deprecated alias of email_accepted, kept for one release for callers outside this repository. Remove it next release.
    creator_email_sent: notification?.status === 'sent',
    ...(notification ? { notification } : {}),
    ...(notification?.status === 'none' && notification.reason === 'no_recipient'
      ? { email_note: 'No email was sent: the asset record has no usable creator email address.' }
      : {}),
    ...(notification?.status === 'failed'
      ? { email_next_step: 'The feedback is released, but the email did not send. To retry the email, run template_review_release_feedback for this version with expected_drafts set to [].' }
      : {}),
  };
}

/**
 * The "send feedback" step after a decision. Posts the decision's feedback as
 * a reviewer comment (once; a retried decision does not repeat it) and
 * releases every draft on the version. Airtable is already updated when this
 * runs, so a comments failure is reported in the result, never thrown.
 */
async function releaseFeedbackAfterDecision(
  decisionTool: string,
  comments: ReviewCommentsClient,
  versionId: string,
  assetId: string | undefined,
  actorEmail: string,
  feedback?: string,
  notice?: ReleaseNotice,
  summary?: SummaryInput,
): Promise<Record<string, unknown>> {
  try {
    let added = false;
    const body = feedback?.trim();
    if (body) {
      if (!assetId) {
        throw new AirtableClientError('VERSION_ASSET_ID_MISSING', 'Template version is missing its asset linkage.', 500, { version_id: versionId });
      }
      const existing = await comments.listVersion(versionId, actorEmail);
      const author = actorEmail.toLowerCase();
      // An internal note with the same words is not feedback: it never reaches the creator.
      // Feedback over the service limit goes out as several comments, in order. A repeat adds only the missing parts.
      for (const part of splitCommentBody(body)) {
        const alreadyPosted = existing.some(
          (comment) => comment.visibility !== 'internal' && comment.authorEmail === author && comment.body === part,
        );
        if (alreadyPosted) continue;
        await comments.add(versionId, actorEmail, { assetRef: assetId, body: part, visibility: 'draft' });
        added = true;
      }
    }
    const { released, notification } = await (summary ? comments.release(versionId, actorEmail, notice, undefined, summary) : comments.release(versionId, actorEmail, ...(notice ? [notice] : [])));
    return { ok: true, feedback_comment_added: added, released, ...emailResult(notification) };
  } catch (error) {
    const known = error instanceof ReviewCommentsClientError || error instanceof AirtableClientError;
    return {
      ok: false,
      error: {
        code: known ? error.code : 'UNEXPECTED_ERROR',
        message: error instanceof Error ? error.message : String(error),
        status: known ? (error.status ?? 500) : 500,
      },
      next_step: `The review status is saved. To retry, re-run ${decisionTool} with the same input; the feedback is posted only once.`,
    };
  }
}

/**
 * Free-text search syntax that would widen or negate the group scope the tool promises:
 * a `group:` / `-group:` term, or a standalone Boolean `OR` (its right-hand branch is not
 * constrained by the leading group clause).
 */
const ZENDESK_SCOPE_OVERRIDE_TERM = /(^|\s)(-?group:|OR(?=\s|$))/i;

/** Zendesk tag values: letters, digits, underscore, hyphen, dot. Anything else (spaces, colons, OR) is search syntax, not a tag. */
const ZENDESK_TAG_VALUE = /^[A-Za-z0-9_.-]+$/;

function rejectScopeOverride(params: { query?: string; tags?: string[] }, scope: 'marketplace_review' | 'all'): void {
  if (scope === 'all') return;
  if (params.query && ZENDESK_SCOPE_OVERRIDE_TERM.test(params.query)) {
    throw new ZendeskClientError(
      'ZENDESK_SCOPE_OVERRIDE_REJECTED',
      'query must not contain a group: term or a Boolean OR; the Marketplace Review group scope is applied by the tool. Pass scope="all" to search outside it.',
      400,
      { query: params.query },
    );
  }
  const badTag = (params.tags ?? []).find((tag) => !ZENDESK_TAG_VALUE.test(tag));
  if (badTag !== undefined) {
    throw new ZendeskClientError(
      'ZENDESK_SCOPE_OVERRIDE_REJECTED',
      'tags must be plain Zendesk tag values (letters, digits, underscore, hyphen, dot); search syntax is not accepted inside a tag filter.',
      400,
      { tag: badTag },
    );
  }
}

function requireZendesk(runtimeConfig: ToolRuntimeConfig, verb: 'reads' | 'writes'): ZendeskClient {
  const zendesk = runtimeConfig.getZendeskClient?.() ?? null;
  if (!zendesk) {
    throw new ZendeskClientError(
      'ZENDESK_NOT_CONFIGURED',
      `Zendesk ${verb} are not configured on this deployment (ZENDESK_API_TOKEN / ZENDESK_API_EMAIL missing).`,
      503,
    );
  }
  return zendesk;
}

/** Idempotency key for an outbound ticket: same asset + requester + subject + message → same ticket. */
export const OUTBOUND_EXTERNAL_ID_PREFIX = 'template-review-mcp:';
function outboundTicketExternalId(assetId: string, requesterEmail: string, subject: string, message: string): string {
  const digest = createHash('sha256').update(`${requesterEmail.toLowerCase()}\n${subject}\n${message}`).digest('hex').slice(0, 24);
  return `${OUTBOUND_EXTERNAL_ID_PREFIX}${assetId}:${digest}`;
}

function requireLinkedTicket(version: { versionId: string; zendeskTicketId?: string }): string {
  if (!version.zendeskTicketId) {
    throw new ZendeskClientError('NO_ZENDESK_TICKET', 'This template version has no linked Zendesk ticket (🧘ZD ID is empty).', 404, {
      version_id: version.versionId,
    });
  }
  return version.zendeskTicketId;
}

function reviewerPayload(reviewer: ReviewerProfile) {
  return {
    accountId: reviewer.accountId,
    airtableCollaboratorId: reviewer.airtableCollaboratorId,
    email: reviewer.email,
    name: reviewer.name,
    lane: reviewer.lane,
  };
}

function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength - 3).trimEnd()}...`;
}

function compactQueueItem(item: TemplateReviewQueueItem, includeFeedback: boolean): Omit<TemplateReviewQueueItem, 'latestReviewFeedback'> & {
  latestReviewFeedback?: string;
} {
  const { latestReviewFeedback, ...compactItem } = item;
  if (!includeFeedback || !latestReviewFeedback) return compactItem;
  return {
    ...compactItem,
    latestReviewFeedback: truncateText(latestReviewFeedback, MY_QUEUE_FEEDBACK_PREVIEW_CHARS),
  };
}

function reviewOwnerInputId(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'string') {
    return (value as { id: string }).id;
  }
  return undefined;
}

function assertReviewerScopedReviewOwner(value: unknown, reviewer: ReviewerProfile): void {
  const ownerId = reviewOwnerInputId(value);
  if (ownerId === undefined) return;
  if (ownerId === reviewer.airtableCollaboratorId) return;
  throw new AirtableClientError('REVIEWER_WRITE_SCOPE_VIOLATION', 'Reviewer-scoped writes may not assign or clear another reviewer. Use assign_self or unassign_self.', 403, {
    requested_review_owner: ownerId,
    current_reviewer_id: reviewer.airtableCollaboratorId,
  });
}

export interface ToolAccess {
  allowWrites: boolean;
  allowedToolNames?: ReadonlySet<string>;
}

export interface AdminExecuteConfig {
  /** Public origin of this worker, used to mint signed thumbnail-proxy URLs. */
  publicOrigin?: string;
  /** HMAC secret for thumbnail-proxy URL signing (worker-side only). */
  thumbnailProxySecret?: string;
}

export interface ToolRuntimeConfig extends ValidationToolConfig {
  /** Read-only stored Validator runs (validation worker runs route + admin token). */
  storedRuns?: StoredRunsConfig;
  /** The deployed build (Cloudflare version metadata), shown in the health tool result. Absent for a local run. */
  getDeployment?: () => DeploymentInfo;
  sandboxExecution?: PublishedSiteSandboxExecutionConfig;
  adminExecute?: AdminExecuteConfig;
  marketplaceAdmin?: MarketplaceAdminConfig;
  /** Owner-only MRP route check (template_review_mrp_route_check). */
  mrpRouteCheck?: {
    /** Comma-separated reviewer account IDs allowed to run every step (MRP_ROUTE_CHECK_ACCOUNT_IDS). Empty or absent: nobody. */
    accountIds?: string;
    /** Comma-separated reviewer account IDs allowed to run the "fingerprint" step only (MRP_ROUTE_FINGERPRINT_ACCOUNT_IDS). Empty or absent: nobody extra. */
    fingerprintAccountIds?: string;
  };
  screenshotCapture?: ScreenshotCaptureConfig;
  /** Identity-pass approval gate. Absent: mode off, nothing is checked. */
  identityGate?: { settings?: IdentityGateSettings; verifier?: IdentityVerifier | null; logger?: IdentityGateLogger };
  /** Thumbnail options from a published page (read-only reviewer tool). */
  thumbnailOptions?: ThumbnailOptionsConfig;
  /** Timeout for published-site stylesheet fetches (defaults to 20s). */
  stylesheetTimeoutMs?: number;
  /**
   * Zendesk client for the ticket leg (thread read, search, status, follow-up).
   * Returns null when ZENDESK_API_TOKEN / ZENDESK_API_EMAIL are not provisioned;
   * the tools then fail closed with ZENDESK_NOT_CONFIGURED.
   */
  getZendeskClient?: () => ZendeskClient | null;
  /**
   * Review comments service (replaces Zendesk threads for template reviews).
   * Returns null when REVIEW_COMMENTS_URL / REVIEW_COMMENTS_API_KEY are not
   * set; the comment tools then stay unregistered and decisions are unchanged.
   */
  getReviewCommentsClient?: () => ReviewCommentsClient | null;
  /**
   * True when the Airtable automation "Review Status Trigger" posts and
   * releases decision feedback for templates (REVIEW_COMMENTS_DECISIONS=airtable).
   * The decision tools then only write Airtable, so the creator gets one email.
   */
  decisionFeedbackByAutomation?: boolean;
  /** Marketplace Templates CMS access for delist/relist; fails closed without a site token. */
  marketplaceCms?: MarketplaceCmsConfig;
  /** Submission guidelines endpoint (template-search Worker); defaults to production. */
  guidelinesUrl?: string;
  /**
   * Marketplace Creators community response queue (service binding to the
   * creator MCP). The tools fail closed with COMMUNITY_QUEUE_NOT_CONFIGURED
   * when the binding is absent.
   */
  communityQueue?: CommunityQueueConfig;
  /**
   * Plagiarism and copyright cases (Airtable base Asset Operations Scratch,
   * table "DMCA & Plagirism"). Returns null without an Airtable key; the
   * plagiarism tools then fail closed with PLAGIARISM_CASES_NOT_CONFIGURED.
   */
  getPlagiarismCaseStore?: () => PlagiarismCaseStore | null;
  /**
   * The creator ban table of the Marketplace Assets base, for a creator's standing on a plagiarism case.
   * Returns null when no Airtable key is set; a standing then says the bans were not read.
   */
  getCreatorBans?: () => CreatorBanReader | null;
  /** The date the plagiarism repeat rule took effect (YYYY-MM-DD). Unset: a standing informs and starts no action. */
  plagiarismRepeatRuleFrom?: string | null;
}

/**
 * Tools that mutate Airtable review state. Sessions without the
 * template-review:write scope never see these registered.
 */
export const WRITE_TOOL_NAMES: ReadonlySet<string> = new Set([
  'template_review_assign_self',
  'template_review_unassign_self',
  'template_review_assign_reviewer',
  'template_review_request_changes',
  'template_review_set_review_status',
  'template_review_save_agent_feedback',
  'template_review_save_draft_feedback',
  'template_review_set_checklist_items',
  'template_review_complete_publishing',
  'template_review_update_asset_metadata',
  'template_review_update_asset_publishing',
  'template_review_update_version_review',
  'template_review_approve_version',
  'template_review_reject_version',
  // Zendesk writes: a public follow-up reaches the creator; a status change can
  // fire Zendesk's solved-notification email. Read-only sessions never see them.
  'template_review_send_ticket_followup',
  'template_review_update_ticket_status',
  'template_review_create_ticket',
  'template_review_link_version_ticket',
  // Review comments: drafts and releases reach the creator; edits, deletes and
  // resolutions change the review record.
  'template_review_add_comment',
  'template_review_edit_comment',
  'template_review_delete_comment',
  'template_review_release_feedback',
  'template_review_resolve_comment',
  // Featured-batch curation writes: pick star + reason, votes, and the batch
  // finalization flag that arms the creator-notification worker.
  'template_review_set_featured_pick',
  'template_review_cast_featured_vote',
  'template_review_set_featured_flag',
  // Execute-script generators write nothing server-side, but the scripts they
  // hand out submit to Webflow Admin when the reviewer runs them. Read-only
  // sessions must not receive them.
  'template_review_prepare_admin_template_create_execute',
  'template_review_prepare_admin_template_update_execute',
  'template_review_prepare_admin_template_thumbnail_execute',
  // Server-side Webflow writes: create the MRP + Template, complete its fields.
  'template_review_create_admin_template',
  'template_review_complete_admin_template',
  // Owner-only route validation: the create and archive steps write to Webflow Admin.
  'template_review_mrp_route_check',
  // Marketplace listing takedown/restore: writes Airtable and the live
  // Templates CMS (including other templates' related-assets).
  'template_review_delist_template',
  'template_review_relist_template',
  // Community response queue: draft and dismissal are internal; send posts a
  // public reply in the Marketplace Creators space.
  ...COMMUNITY_QUEUE_WRITE_TOOL_NAMES,
  // Plagiarism notice: posts on the creator's thread, emails the creator and updates the case record.
  ...PLAGIARISM_NOTICE_WRITE_TOOL_NAMES,
  // Plagiarism cases: file a case, record the decision, the evaluation and notes. The case record only.
  ...PLAGIARISM_CASE_WRITE_TOOL_NAMES,
]);

/**
 * Next steps after the server-side create. All run through the MCP; nobody
 * needs to open /admin/templates/<id>.
 */
const NEXT_STEPS_AFTER_CREATE = [
  'Run template_review_complete_admin_template to push the thumbnail, Category, Primary Tag, Type, Cost and Detail Page Path and read them back.',
  'Work the 🚀Publishing Checklist with template_review_set_checklist_items.',
  'Approve the version with template_review_approve_version.',
] as const;

/**
 * Fields the route accepts and writes only to the legacy Template. The MRP
 * document that the key-authenticated route reads back does not hold them, so
 * this route cannot verify them. They are reported as sent, and the readback is
 * template_review_prepare_admin_template_verify (reads the Admin record).
 */
const LEGACY_TEMPLATE_ONLY_FIELDS = ['templateMetadata.extCategory', 'templateMetadata.extMainTag'] as const;

type AdminFieldCheck = { field: string; sent: unknown; stored: unknown; status: 'stored' | 'mismatch' | 'unverifiable' | 'sent_template_only' };

function readPath(doc: Record<string, unknown> | null, path: string): unknown {
  return path.split('.').reduce<unknown>((value, key) => (value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined), doc);
}

function compareAdminFields(sent: MrpTemplateUpdateFields, stored: Record<string, unknown> | null): AdminFieldCheck[] {
  const paths: Array<[string, unknown]> = [
    ['name', sent.name],
    ['displayName', sent.displayName],
    ['description', sent.description],
    ['price.value', sent.price?.value],
    ['templateMetadata.type', sent.templateMetadata?.type],
    ['templateMetadata.extDetailPageUrl', sent.templateMetadata?.extDetailPageUrl],
    ['templateMetadata.extCategory', sent.templateMetadata?.extCategory],
    ['templateMetadata.extMainTag', sent.templateMetadata?.extMainTag],
    ['thumbnailImage.url', sent.thumbnailImage?.url],
  ];
  return paths
    .filter(([, value]) => value !== undefined)
    .map(([field, value]) => {
      const storedValue = readPath(stored, field);
      if (stored === null) {
        return { field, sent: value, stored: null, status: 'unverifiable' as const };
      }
      // The read-back holds extCategory as a key with a null value; null is not a stored value.
      if ((LEGACY_TEMPLATE_ONLY_FIELDS as readonly string[]).includes(field) && (storedValue === undefined || storedValue === null)) {
        return { field, sent: value, stored: null, status: 'sent_template_only' as const };
      }
      if (field === 'name') {
        // The route stores MRP.name in lowercase on purpose; the casing lives in displayName and on the legacy Template.
        const ok = typeof storedValue === 'string' && typeof value === 'string' && storedValue.toLowerCase() === value.toLowerCase();
        return { field, sent: value, stored: storedValue ?? null, status: ok ? ('stored' as const) : ('mismatch' as const) };
      }
      if (field === 'thumbnailImage.url') {
        // The route copies the image to the template's CDN path; any stored URL there counts.
        const ok = storedValue === value || (typeof storedValue === 'string' && /\/template-assets\/[0-9a-f]{24}\/thumbnails\//.test(storedValue));
        return { field, sent: value, stored: storedValue ?? null, status: ok ? ('stored' as const) : ('mismatch' as const) };
      }
      return { field, sent: value, stored: storedValue ?? null, status: storedValue === value ? ('stored' as const) : ('mismatch' as const) };
    });
}

/** The tool that fills the Airtable primary tag, so a PRIMARY_TAG_MISSING refusal has a repair path in the MCP. */
const PRIMARY_TAG_REPAIR_TOOL = 'template_review_update_asset_metadata';

type PrimaryTagGuardAsset = Parameters<typeof findPrimaryTagGap>[0] & {
  assetId?: string;
  categoryNames?: string[];
  categoryGroupDisplayNames?: string[];
};

/** Refuse a New Asset whose Airtable primary tag is empty: the listing would publish with empty tag slots. Writes nothing. */
function assertPrimaryTagSet(asset: PrimaryTagGuardAsset, version_id: string): void {
  const gap = findPrimaryTagGap(asset);
  if (!gap.missing) return;
  throw new AirtableClientError(
    'PRIMARY_TAG_MISSING',
    `This New Asset (${gap.new_asset_detection.signal}) has no primary tag. The Airtable asset field "${PRIMARY_TAG_FIELD_NAME}" is empty, so the listing would publish with empty tag slots. Nothing was written. The reviewer must set that field, then retry: ask the reviewer which tag (details.repair shows the category groups of the template, which usually name it), then call ${PRIMARY_TAG_REPAIR_TOOL} with asset_id and primary_tag. The Category field is a different field and does not fill this one.`,
    409,
    {
      version_id,
      airtable_field: PRIMARY_TAG_FIELD_NAME,
      new_asset_detection: gap.new_asset_detection,
      repair: {
        tool: PRIMARY_TAG_REPAIR_TOOL,
        asset_id: asset.assetId ?? null,
        argument: 'primary_tag',
        category_groups: asset.categoryGroupDisplayNames ?? [],
        categories: asset.categoryNames ?? [],
      },
    },
  );
}

export function registerTools(
  mcpServer: McpServer,
  getClient: ClientFactory,
  getReviewer: ReviewerFactory = () => null,
  runtimeConfig: ToolRuntimeConfig = {},
  access: ToolAccess = { allowWrites: true },
): void {
  const registerOnServer = mcpServer.tool.bind(mcpServer) as (...args: unknown[]) => unknown;
  const reviewComments = runtimeConfig.getReviewCommentsClient?.() ?? null;
  const identityGateSettings = runtimeConfig.identityGate?.settings ?? DEFAULT_IDENTITY_GATE_SETTINGS;
  const identityGateInput = (asset: { creatorRecordId?: string } | null | undefined) => ({
    settings: identityGateSettings,
    verifier: runtimeConfig.identityGate?.verifier ?? null,
    getCreator: () => getClient().getCreatorRecord(asset?.creatorRecordId),
  });
  // Reads the thread after a decision write, for post_write_state. It reads even when the Airtable automation
  // releases the feedback, so released_at and the snapshot compare can be filled from the thread.
  const readCommentsAfterWrite = (versionId: string, actorEmail: string | null) =>
    reviewComments && actorEmail
      ? { readComments: () => reviewComments.listVersion(versionId, actorEmail), ...(runtimeConfig.decisionFeedbackByAutomation ? { releasedByAutomation: true } : {}) }
      : {};
  // Two identical request_changes calls that run at the same time (a client retry while the first call still
  // waits) would both read the status before either write, so both would write and both would send. The second
  // call joins the first one here: one write, one send, and both callers get the answer of that one call.
  // The map lives in this server instance, which is one MCP session. Calls from two sessions are not joined.
  const requestChangesInFlight = new Map<string, Promise<ToolAnswer>>();
  const joinIdenticalRequestChanges = <Args extends { version_id: string; review_feedback: string; improvement_areas?: string[] }>(
    args: Args,
    run: (args: Args) => Promise<ToolAnswer>,
  ): Promise<ToolAnswer> => {
    const { version_id, review_feedback, improvement_areas, ...flags } = args;
    const key = JSON.stringify([
      getReviewer()?.airtableCollaboratorId ?? null,
      version_id,
      review_feedback.replace(/\r\n/g, '\n').trim(),
      improvement_areas === undefined ? null : [...new Set(improvement_areas)].sort(),
      Object.entries(flags).filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b)),
    ]);
    const running = requestChangesInFlight.get(key);
    if (running) return running.then(markJoinedAnswer);
    const started = run(args).finally(() => requestChangesInFlight.delete(key));
    requestChangesInFlight.set(key, started);
    return started;
  };
  /** One sender per decision: this MCP, or the Airtable automation when it is switched on. */
  const sendDecisionFeedback: typeof releaseFeedbackAfterDecision = (...args) =>
    runtimeConfig.decisionFeedbackByAutomation
      ? Promise.resolve({
          ok: true,
          handled_by: 'airtable_automation',
          note: 'The review status is saved. The Airtable automation posts the feedback to the review thread, releases the drafts, and emails the creator.',
        })
      : releaseFeedbackAfterDecision(...args);
  const server = {
    registerTool: ((name: string, ...rest: unknown[]) => {
      if (access.allowedToolNames && !access.allowedToolNames.has(name)) return undefined;
      if (!access.allowWrites && WRITE_TOOL_NAMES.has(name)) return undefined;
      return (mcpServer.registerTool.bind(mcpServer) as (...args: unknown[]) => unknown)(name, ...rest);
    }) as McpServer['registerTool'],
    tool: ((name: string, ...rest: unknown[]) => {
      if (access.allowedToolNames && !access.allowedToolNames.has(name)) return undefined;
      if (!access.allowWrites && WRITE_TOOL_NAMES.has(name)) return undefined;
      return registerOnServer(name, ...rest);
    }) as McpServer['tool'],
  };

  /** Zendesk thread (when the version has one) plus the version's review comments. */
  async function readThreadWithComments(
    comments: ReviewCommentsClient,
    versionId: string,
    includeInternal: boolean,
    limit: number,
  ): Promise<Record<string, unknown>> {
    // Private notes and drafts are reviewer-only.
    if (includeInternal) requireResolvedReviewer(getReviewer);
    const { version } = await getClient().getScopedVersion(versionId);
    const zendesk = runtimeConfig.getZendeskClient?.() ?? null;
    const ticketId = version.zendeskTicketId;
    const thread = zendesk && ticketId ? await zendesk.getTicketThread(ticketId, { includeInternalNotes: includeInternal, limit }) : null;

    const reviewerEmail = getReviewer()?.email;
    let reviewComments: ReviewComment[] | null = null;
    let reviewCommentsError: Record<string, unknown> | null = null;
    if (reviewerEmail) {
      try {
        const all = await comments.listVersion(versionId, reviewerEmail);
        reviewComments = includeInternal ? all : all.filter((comment) => comment.visibility === 'released');
      } catch (error) {
        // Keep the Zendesk thread already read; report the comments failure beside it.
        if (!(error instanceof ReviewCommentsClientError)) throw error;
        reviewCommentsError = { code: error.code, message: error.message, status: error.status ?? 500 };
      }
    }

    return {
      version_id: versionId,
      asset_id: version.assetId,
      version_number: version.versionNumber,
      ticket_url: zendesk && ticketId ? zendesk.agentTicketUrl(ticketId) : null,
      thread,
      ...(thread === null
        ? { thread_note: ticketId ? 'Zendesk reads are not configured on this deployment.' : 'This version has no linked Zendesk ticket (🧘ZD ID is empty).' }
        : {}),
      review_comments: reviewComments,
      ...(reviewCommentsError ? { review_comments_error: reviewCommentsError } : {}),
      ...(reviewComments === null && !reviewCommentsError ? { review_comments_note: 'Review comments need a mapped reviewer identity with an email.' } : {}),
      // What an empty part means. An empty part is never the same as "no feedback".
      thread_status: ticketId ? (zendesk ? 'read' : 'zendesk_not_configured') : 'no_ticket_linked',
      review_comments_status: reviewCommentsError ? 'error' : reviewComments === null ? 'no_reviewer_email' : reviewComments.length > 0 ? 'read' : 'read_empty',
      ...(thread === null || reviewComments === null || reviewComments.length === 0 || (thread && Array.isArray((thread as { comments?: unknown[] }).comments) && (thread as { comments: unknown[] }).comments.length === 0)
        ? {
            empty_note:
              'An empty or missing part here is not proof that no feedback was sent. thread_status says whether a ticket is linked and readable (no_ticket_linked: there is no ticket to read; zendesk_not_configured: this deployment cannot read tickets). review_comments_status says whether the comments service was read (read_empty: it was read and holds no visible comment for this version; no_reviewer_email: it was not read; error: the read failed). Feedback can also be in the Review Feedback field of the version (template_review_get_version).',
          }
        : {}),
    };
  }

  if (reviewComments) {
    const commentIdSchema = z.string().min(1).max(64);

    server.tool(
      'template_review_list_comments',
      'Read-only: every review comment on a template version (drafts, internal notes, released feedback, and creator replies), oldest first, plus decision_summary: the quality rating, improvement areas and next-step text the service sends to the creator with the feedback (null when none is set), plus events: what the service told the creator about the review outside the comments, such as review_started (the notice a creator gets the first time the version moves to In Review), each with its time and whether the email was sent. Requires a mapped reviewer identity. An empty comments list means the comments service was read and holds no review comment for this version (an empty_note in the result says so); it does not mean no feedback was sent, because feedback can be in the Review Feedback field (template_review_get_version) or the linked Zendesk ticket (template_review_get_ticket_thread).',
      { version_id: z.string().min(1) },
      async ({ version_id }) => {
        try {
          const actorEmail = requireReviewerEmail(getReviewer);
          const { version } = await getClient().getScopedVersion(version_id);
          const comments = await reviewComments.listVersion(version_id, actorEmail);
          // A failed events read must not hide the comments.
          let events: ReviewEvent[] = [];
          let eventsError: string | undefined;
          try {
            events = await reviewComments.listEvents(version_id, actorEmail);
          } catch (error) {
            eventsError = error instanceof Error ? error.message : String(error);
          }
          let decisionSummary: DecisionSummary | null = null;
          let decisionSummaryError: string | undefined;
          try {
            decisionSummary = await reviewComments.getSummary(version_id, actorEmail);
          } catch (error) {
            decisionSummaryError = error instanceof Error ? error.message : String(error);
          }
          return asSuccess({
            version_id,
            asset_id: version.assetId,
            comments,
            decision_summary: decisionSummary,
            ...(decisionSummaryError ? { decision_summary_error: decisionSummaryError } : {}),
            events,
            ...(eventsError ? { events_error: eventsError } : {}),
            ...(comments.length === 0
              ? {
                  empty_note:
                    'The comments service was read and holds no review comment for this version. That does not mean no feedback was sent: feedback can be in the Review Feedback field of the version (template_review_get_version) or in the linked Zendesk ticket (template_review_get_ticket_thread). A version that was reviewed before the comments service was used has no comments here.',
                }
              : {}),
          });
        } catch (error) {
          return asError(error);
        }
      },
    );

    server.tool(
      'template_review_comment_metrics',
      'Read-only: how many review comments a reviewer wrote and sent to creators, in one call. Use this for "how many comments have I sent"; do not tally template_review_list_comments results. Returns written (created in the window), sent (released to the creator in the window), draft and internal (written in the window, still in that state), and the versions and assets the comments are on. reviewer "all" adds one row per reviewer and the count of creator replies. With no dates the window is all time. Counts cover the review comment threads only: feedback that went through a Zendesk ticket or the Airtable Review Feedback field is not counted. Requires a mapped reviewer identity.',
      { reviewer: commentReviewerSchema, ...commentWindowShape },
      async ({ reviewer, days, start_date, end_date }) => {
        try {
          const actorEmail = requireReviewerEmail(getReviewer);
          const author = commentAuthor(reviewer, actorEmail);
          const metrics = await reviewComments.metrics(actorEmail, { ...commentWindow({ days, start_date, end_date }), ...(author ? { author } : {}) });
          return asSuccess({
            reviewer: author ?? 'all',
            from: metrics.from.startsWith('1970-') ? null : metrics.from,
            to: metrics.to,
            ...metrics.totals,
            ...(author
              ? {}
              : {
                  creator_replies: metrics.creatorReplies,
                  reviewers: metrics.reviewers.map(({ email, ...counts }) => ({ reviewer: email, ...counts })),
                }),
          });
        } catch (error) {
          return asError(error);
        }
      },
    );

    server.tool(
      'template_review_search_comments',
      'Read-only: review comments across template versions, newest first. Use it to read what a reviewer wrote or sent ("show my last comments"), every comment on one asset across its versions (asset_id with reviewer "all"), or creator replies (kind "creator_reply"). Bodies are cut to body_chars; raise it, or call template_review_list_comments with the version_id, to read a comment in full. For counts use template_review_comment_metrics. Pass next_cursor back as cursor for the next page. Requires a mapped reviewer identity.',
      {
        reviewer: commentReviewerSchema,
        kind: z
          .enum(['sent', 'draft', 'internal', 'creator_reply'])
          .optional()
          .describe('sent = released to the creator; draft = waiting for release; internal = reviewer-only note; creator_reply = written by the creator (the reviewer filter then applies only when it is an email).'),
        asset_id: z.string().min(1).max(64).optional().describe('Only comments on this template asset, across its versions.'),
        ...commentWindowShape,
        limit: z.number().int().min(1).max(100).default(20),
        cursor: z.string().min(1).max(120).optional(),
        body_chars: z.number().int().min(40).max(20_000).default(300),
      },
      async ({ reviewer, kind, asset_id, days, start_date, end_date, limit, cursor, body_chars }) => {
        try {
          const actorEmail = requireReviewerEmail(getReviewer);
          const creatorReplies = kind === 'creator_reply';
          const author = creatorReplies && reviewer.trim().toLowerCase() === 'me' ? undefined : commentAuthor(reviewer, actorEmail);
          const page = await reviewComments.search(actorEmail, {
            ...commentWindow({ days, start_date, end_date }),
            ...(author ? { author } : {}),
            ...(asset_id ? { assetRef: asset_id } : {}),
            ...(kind ? { authorRole: creatorReplies ? 'creator' : 'reviewer' } : {}),
            ...(kind && !creatorReplies ? { visibility: kind === 'sent' ? 'released' : kind } : {}),
            limit,
            ...(cursor ? { cursor } : {}),
          });
          return asSuccess({
            count: page.comments.length,
            next_cursor: page.nextCursor,
            comments: page.comments.map((comment) => compactComment(comment, body_chars)),
          });
        } catch (error) {
          return asError(error);
        }
      },
    );

    server.tool(
      'template_review_add_comment',
      'Reviewer write: add a review comment to a template version\'s comment thread. Use this tool when the reviewer asks for a draft, a draft comment, or a note on a version; template_review_save_draft_feedback writes a different place (the Airtable Review Feedback field). "draft" (default) is feedback for the creator; it stays hidden until template_review_release_feedback, request_changes, approve, or reject releases it, and needs you to be the assigned reviewer. "internal" is a reviewer-only note any mapped reviewer may leave; it is never shown to the creator. The asset comes from the version record, not from input.',
      {
        version_id: z.string().min(1),
        body: z.string().min(1).max(20_000),
        visibility: z.enum(['draft', 'internal']).default('draft'),
        parent_id: commentIdSchema.optional().describe('Reply to this comment on the same version.'),
        rubric_ref: commentIdSchema.optional().describe('Rubric or checklist item this comment is about.'),
        request_key: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional().describe('One key for one save (8 to 64 letters, digits, hyphens or underscores). Send the same key when you repeat a save whose answer was lost: the first comment comes back and nothing is written twice.'),
      },
      async ({ version_id, body, visibility, parent_id, rubric_ref, request_key }) => {
        try {
          const actorEmail = requireReviewerEmail(getReviewer);
          const version =
            visibility === 'draft'
              ? await getClient().requireAssignedVersion(version_id, currentReviewerAsCollaborator(getReviewer))
              : (await getClient().getScopedVersion(version_id)).version;
          if (!version.assetId) {
            throw new AirtableClientError('VERSION_ASSET_ID_MISSING', 'Template version is missing its asset linkage.', 500, { version_id });
          }
          const comment = await reviewComments.add(version_id, actorEmail, {
            assetRef: version.assetId,
            body: body.trim(),
            visibility,
            ...(parent_id ? { parentId: parent_id } : {}),
            ...(rubric_ref ? { rubricRef: rubric_ref } : {}),
            ...(request_key ? { requestKey: request_key } : {}),
          });
          return asSuccess({ comment });
        } catch (error) {
          return asError(error);
        }
      },
    );

    server.tool(
      'template_review_edit_comment',
      'Reviewer write: replace the text of your own draft or internal comment. Released comments cannot be edited.',
      { comment_id: commentIdSchema, body: z.string().min(1).max(20_000) },
      async ({ comment_id, body }) => {
        try {
          return asSuccess({ comment: await reviewComments.edit(comment_id, requireReviewerEmail(getReviewer), body.trim()) });
        } catch (error) {
          return asError(error);
        }
      },
    );

    server.tool(
      'template_review_delete_comment',
      'Reviewer write: delete your own draft or internal comment. Released comments and comments with replies cannot be deleted.',
      { comment_id: commentIdSchema },
      async ({ comment_id }) => {
        try {
          return asSuccess(await reviewComments.remove(comment_id, requireReviewerEmail(getReviewer)));
        } catch (error) {
          return asError(error);
        }
      },
    );

    server.tool(
      'template_review_release_feedback',
      'Reviewer write (creator-facing): release every draft comment on a template version to the creator, and email the creator when the release makes new feedback visible and the email is configured. Needs you to be the assigned reviewer. request_changes, approve, and reject already do this; use this tool to send feedback without a status change, or to retry a failed release or a failed email. Does not change the review status. An agent calls this only when the reviewer asked for this exact send in this conversation, after it showed the reviewer the text of every draft that template_review_list_comments returned. A save of a draft or of an internal note is not an approval to send.',
      {
        version_id: z.string().min(1),
        expected_drafts: z
          .array(z.object({ id: commentIdSchema, edited_at: z.string().max(40).nullable() }))
          .max(200)
          .describe('Every draft on the version, as template_review_list_comments returned it just now: id and editedAt (null when never edited). Nothing is released when the drafts on the version are not exactly these. Send [] only to retry a failed email after a release.'),
      },
      async ({ version_id, expected_drafts }) => {
        try {
          const actorEmail = requireReviewerEmail(getReviewer);
          const version = await getClient().requireAssignedVersion(version_id, currentReviewerAsCollaborator(getReviewer));
          const { asset } = await getClient().getScopedVersion(version_id);
          const notice = templateReleaseNotice(asset, version.versionNumber);
          const summary = releaseFeedbackSummary(version);
          const expected = expected_drafts.map((draft) => ({ id: draft.id, editedAt: draft.edited_at }));
          const { released, notification } = await reviewComments.release(version_id, actorEmail, notice, expected, ...(summary ? [summary] : []));
          return asSuccess({ version_id, released, ...emailResult(notification) });
        } catch (error) {
          return asError(error);
        }
      },
    );

    server.tool(
      'template_review_resolve_comment',
      'Reviewer write: mark a review comment open, resolved, or carried_forward (still open on the next version).',
      { comment_id: commentIdSchema, resolution: z.enum(['open', 'resolved', 'carried_forward']) },
      async ({ comment_id, resolution }) => {
        try {
          return asSuccess({ comment: await reviewComments.resolve(comment_id, requireReviewerEmail(getReviewer), resolution) });
        } catch (error) {
          return asError(error);
        }
      },
    );
  }

  registerCommunityQueueTools(server, getReviewer, runtimeConfig.communityQueue ?? {});
  const creatorStandingConfig = { getCreatorBans: runtimeConfig.getCreatorBans, repeatRuleFrom: runtimeConfig.plagiarismRepeatRuleFrom };
  registerPlagiarismNoticeTools(server, getClient, getReviewer, {
    getCaseStore: runtimeConfig.getPlagiarismCaseStore,
    getReviewComments: () => reviewComments,
    ...creatorStandingConfig,
  });
  registerPlagiarismCaseTools(server, getClient, getReviewer, { getCaseStore: runtimeConfig.getPlagiarismCaseStore, ...creatorStandingConfig });

  server.tool('template_review_workflow', 'Reviewer onboarding guide — call this FIRST to learn the complete review workflow, tool sequence, analyzer interpretation, and decision criteria. No parameters needed.', {}, async () => ({
    content: [{ type: 'text' as const, text: REVIEW_WORKFLOW }],
  }));

  server.tool('template_review_health', 'Runtime health check for Webflow Template Review MCP and Airtable connectivity. The result includes deployment: the Cloudflare version id of the running Worker, its deploy tag (the short git commit, with a -dirty suffix for an override deploy from an uncommitted tree; empty when the deploy was made outside `pnpm run deploy`) and its deploy time; it is null-filled with a note when the runtime has no version metadata (a local run). mrp_route_check gives the number of accounts on each allow-list of template_review_mrp_route_check (fingerprint; create and archive), not the accounts: 0 means the step refuses everybody.', {}, async () => {
    try {
      const health = await getClient().healthCheck();
      const routeCheckLists = mrpRouteCheckAllowLists(runtimeConfig.mrpRouteCheck);
      return asSuccess({
        ...health,
        ...(runtimeConfig.getDeployment ? { deployment: runtimeConfig.getDeployment() } : {}),
        mrp_route_check: { fingerprint_allow_list_size: routeCheckLists.fingerprint.length, write_allow_list_size: routeCheckLists.write.length },
        auth: 'Bearer token required at worker boundary.',
      });
    } catch (error) {
      return asError(error);
    }
  });

  server.tool(
    'template_review_check_feedback_text',
    'Read-only pre-check of feedback text before a write. Reports the characters that the Review Feedback rich text field is known to change when it saves text: a list marker like "1)" (stored as "1."), a backslash (dropped or changed), and an underscore that can start emphasis (stored with an added escape). It calls no system and writes nothing; it never reads a record. A text without findings can still be changed in an unknown way, so the write tools still compare the stored text and refuse on a change.',
    {
      text: z.string().min(1).max(50000).describe('The feedback text as you intend to send it.'),
    },
    async ({ text }) => {
      try {
        return asSuccess(precheckFeedbackText(text));
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_get_comprehensive_review_contract',
    'Read-only: return the comprehensive template-review evidence contract, including coverage matrix, rubric dimensions, manual checks, and Agent Review Feedback format.',
    {},
    async () => asSuccess(COMPREHENSIVE_REVIEW_CONTRACT),
  );

  server.tool(
    'template_review_run_published_site_sandbox',
    'Read-only: execute the fixed, bounded E2B published-site evidence runner. Accepts no caller code or credentials, blocks private networks, always attempts sandbox cleanup, performs no Airtable write, and makes no review decision.',
    {
      published_url: z.string().url(),
      run_id: z.string().min(1).optional(),
      policy_snapshot_id: z.string().min(1).optional(),
      max_pages: z.number().int().min(1).max(25).optional(),
      max_network_requests: z.number().int().min(25).max(1000).optional(),
      timeout_ms: z.number().int().min(5_000).max(120_000).optional(),
      viewports: z.array(sandboxViewportSchema).min(1).max(6).optional(),
      allowed_hosts: z.array(z.string().min(1)).max(10).optional(),
      include_screenshots: z.boolean().optional(),
    },
    {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    async (input) => {
      try {
        const executor = runtimeConfig.sandboxExecution?.executor ?? runPublishedSiteSandbox;
        const result = await executor(input, runtimeConfig.sandboxExecution ?? {});
        const screenshots = result.screenshots.map(({ data: _data, ...screenshot }) => screenshot);
        const data = { ...result, screenshots };
        return {
          structuredContent: { ok: true, data },
          content: [
            { type: 'text' as const, text: JSON.stringify({ ok: true, data }, null, 2) },
            ...result.screenshots
              .filter((screenshot) => screenshot.included && screenshot.data)
              .map((screenshot) => ({
                type: 'image' as const,
                data: screenshot.data as string,
                mimeType: screenshot.mime_type,
              })),
          ],
        };
      } catch (error) {
        if (error instanceof PublishedSiteSandboxExecutionError) {
          return jsonContent(
            {
              ok: false,
              error: {
                code: error.code,
                message: error.message,
                status: error.status,
                details: error.details,
              },
            },
            true,
          );
        }
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_capture_published_site_screenshots',
    'Read-only: capture desktop/mobile screenshots of a published *.webflow.io template site with Cloudflare Browser Rendering (real Chromium). This is the sanctioned screenshot path — NEVER capture published sites with a code-execution/sandbox browser: sandbox egress proxies block cdn.prod.website-files.com, so pages render as unstyled bare HTML and are invalid review evidence. Waits for fonts and IX2 intro animations to settle. With full_page, scrolls through the page first (firing IX2 scroll reveals and lazy loads), then captures the ENTIRE page as viewport-height segments (up to 24 per viewport; truncated=true only when the page continues past that). max_segments (1-24, default 5) does NOT limit coverage — it only caps how many segments per viewport are returned inline to the model; every captured segment appears in the gallery. When YOU need to visually review the whole page yourself, request max_segments: 24 to receive every captured segment inline (heavy — use only for a deliberate visual review). IMPORTANT: the human reviewer cannot see the inline images — the result includes a gallery_url (one page rendering every captured segment, valid ~1 hour); always share that link in your reply. Each screenshot entry also has a per-segment view_url; include those only when the reviewer wants individual frames. Performs no Airtable write and makes no review decision.',
    {
      published_url: z.string().url(),
      viewports: z.array(z.enum(SCREENSHOT_VIEWPORT_NAMES)).min(1).max(3).optional(),
      full_page: z.boolean().optional(),
      settle_ms: z.number().int().min(0).max(10_000).optional(),
      max_segments: z.number().int().min(1).max(MAX_SEGMENTS_LIMIT).optional(),
    },
    {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    async (input) => {
      try {
        const executor = runtimeConfig.screenshotCapture?.executor;
        if (!executor) {
          return jsonContent(
            {
              ok: false,
              error: {
                code: 'SCREENSHOTS_NOT_CONFIGURED',
                message: 'Screenshot capture is not configured on this deployment (missing Browser Rendering binding).',
              },
            },
            true,
          );
        }
        const request = normalizePublishedSiteScreenshotInput(input);
        const result = await executor(request);
        const publish = runtimeConfig.screenshotCapture?.publishScreenshot;
        const published = publish
          ? await Promise.all(result.screenshots.map((screenshot) => publish(screenshot).catch(() => null)))
          : result.screenshots.map(() => null);
        const publishGallery = runtimeConfig.screenshotCapture?.publishGallery;
        let galleryUrl: string | null = null;
        if (publishGallery && published.some(Boolean)) {
          galleryUrl = await publishGallery({
            final_url: result.final_url,
            page_title: result.page_title,
            captured_at: new Date().toISOString(),
            screenshots: result.screenshots.flatMap((screenshot, index) => {
              const ref = published[index];
              if (!ref) return [];
              return [
                {
                  id: ref.id,
                  viewport: screenshot.viewport,
                  width: screenshot.width,
                  height: screenshot.height,
                  segment: screenshot.segment,
                  scroll_y: screenshot.scroll_y,
                  page_height_px: screenshot.page_height_px,
                  truncated: screenshot.truncated,
                },
              ];
            }),
          }).catch(() => null);
        }
        // Coverage is decoupled from context cost: every captured segment is
        // stored and shown in the gallery, but only the first max_segments per
        // viewport come back inline as images.
        const inlineBudget = new Map<string, number>();
        const inlineFlags = result.screenshots.map((screenshot) => {
          const used = inlineBudget.get(screenshot.viewport) ?? 0;
          if (used >= request.maxSegments) return false;
          inlineBudget.set(screenshot.viewport, used + 1);
          return true;
        });
        const summary = {
          ...result,
          ...(galleryUrl ? { gallery_url: galleryUrl } : {}),
          screenshots: result.screenshots.map(({ data: _data, ...screenshot }, index) => ({
            ...screenshot,
            inline: inlineFlags[index],
            ...(published[index] ? { view_url: published[index].view_url } : {}),
          })),
          ...(galleryUrl || published.some(Boolean)
            ? {
                view_note: galleryUrl
                  ? 'The human reviewer cannot see the inline images. Share the gallery_url (one page with every captured segment, valid ~1 hour) in your reply; add per-segment view_url links only if the reviewer wants individual frames. Segments with inline=false were captured and appear in the gallery but were not returned as inline images.'
                  : 'The human reviewer cannot see the inline images. Share the view_url links (valid ~1 hour) in your reply so they can open the captures in a browser.',
              }
            : {}),
        };
        return {
          structuredContent: { ok: true, data: summary },
          content: [
            { type: 'text' as const, text: JSON.stringify({ ok: true, data: summary }, null, 2) },
            ...result.screenshots
              .filter((_, index) => inlineFlags[index])
              .map((screenshot) => ({
                type: 'image' as const,
                data: screenshot.data,
                mimeType: screenshot.mime_type,
              })),
          ],
        };
      } catch (error) {
        if (error instanceof PublishedSiteScreenshotError) {
          return jsonContent(
            {
              ok: false,
              error: {
                code: error.code,
                message: error.message,
                status: error.status,
                details: error.details,
              },
            },
            true,
          );
        }
        return asError(error);
      }
    },
  );


  server.tool(
    'template_review_make_thumbnail_options',
    'Read-only: make Marketplace thumbnail options from a published *.webflow.io template page, for a reviewer who wants to show a creator a thumbnail that follows the thumbnail rules (template-listing-information-15 to -17). Captures the page in real Chromium (Cloudflare Browser Rendering) and returns main + hover images in the two layouts that most live thumbnails use: full-bleed (the screenshot fills the image) and framed (the screenshot as a card on a background made from the site colours: a plain tone, the accent colour when the site has one, and a gradient). Every file is WebP, exactly 750 x 995, at most 300 KB (the submission form limits); nothing is added to the screenshot (no label, name, badge, logo or text) and the screenshot is cropped, never stretched. The hover image shows a later section of the same page. Each file has its checks (type, size, weight) and warnings. A PINNED_ELEMENT_REPEATS or PINNED_ELEMENT_POSSIBLE warning means the page pins an element while it scrolls and the joined capture can show it twice: tell the reviewer to look at that file. IMPORTANT: the human reviewer cannot see inline images; always share the gallery_url (one page with every option, valid about 1 hour). Accepts https://<site>.webflow.io only and follows no redirect to another host. It changes no asset, no listing and no review state, and it does not put a thumbnail on a listing. Set inline_images to true only when you must look at the main images yourself.',
    {
      published_url: z.string().url(),
      inline_images: z.boolean().optional(),
    },
    {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    async (input) => {
      try {
        const { summary, inline } = await runThumbnailOptions(input, runtimeConfig.thumbnailOptions ?? {});
        return {
          structuredContent: { ok: true, data: summary },
          content: [
            { type: 'text' as const, text: JSON.stringify({ ok: true, data: summary }, null, 2) },
            ...inline.map((file) => ({ type: 'image' as const, data: file.data, mimeType: file.mime_type })),
          ],
        };
      } catch (error) {
        if (error instanceof PublishedSiteScreenshotError) {
          return jsonContent(
            {
              ok: false,
              error: { code: error.code, message: error.message, status: error.status, details: error.details },
            },
            true,
          );
        }
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_fetch_published_site_stylesheet',
    'Read-only: fetch the compiled CSS of a published *.webflow.io template site. Fetches the published page server-side, resolves its <link rel="stylesheet"> hrefs, and returns each Webflow-hosted stylesheet as text (bounded by max_chars, pageable with offset/next_offset) plus a structural summary (approx rule count, @media queries, font families, @font-face count, !important count, custom properties) and any inline <style> blocks from the page HTML (where Webflow custom-code CSS lives). Use this whenever you need to read a template\'s compiled CSS — the claude.ai code-execution sandbox CANNOT fetch cdn.prod.website-files.com itself (host_not_allowed), so never try to curl or fetch the stylesheet from a sandbox. Prefer search (case-insensitive substrings, up to 10 terms) over paging when you are checking for specific selectors, properties, or fonts; matches return the enclosing rule block. Third-party stylesheets are listed but only fetched with include_third_party=true. Performs no Airtable write and makes no review decision.',
    {
      published_url: z.string().url(),
      include_css: z.boolean().optional(),
      include_third_party: z.boolean().optional(),
      max_chars: z.number().int().min(MIN_STYLESHEET_MAX_CHARS).max(MAX_STYLESHEET_MAX_CHARS).optional(),
      offset: z.number().int().min(0).max(MAX_STYLESHEET_BYTES).optional(),
      search: z.array(z.string().min(2).max(120)).min(1).max(MAX_SEARCH_TERMS).optional(),
    },
    {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    async (input) => {
      try {
        const result = await fetchPublishedSiteStylesheet(input, {
          fetcher: runtimeConfig.fetcher,
          ...(runtimeConfig.stylesheetTimeoutMs !== undefined ? { timeoutMs: runtimeConfig.stylesheetTimeoutMs } : {}),
        });
        return asSuccess(result);
      } catch (error) {
        if (error instanceof PublishedSiteStylesheetError) {
          return jsonContent(
            { ok: false, error: { code: error.code, message: error.message, status: error.status, details: error.details } },
            true,
          );
        }
        return asError(error);
      }
    },
  );
  server.tool(
    'template_review_get_published_page_text',
    'Read-only: read the text of one page of a published *.webflow.io template site. Fetches the page server-side and returns the visible text, one line for each block, with [A:<href>] before the text of each link; the headings in page order; the title and meta tags (description, Open Graph, canonical); and each image with its alt text (alt null = no alt attribute) plus counts of images with no or empty alt text. With search (a regular expression, case-insensitive by default), the answer holds each distinct hit in the visible text with 45 characters of context and each alt text that matches, and leaves the full text out unless include_text=true. Use it for copy checks (placeholder text, spelling, wrong brand name), link targets, heading order, meta tags and alt text, one call for each page. It reads the HTML the server sends and runs no script: text that a script adds is not there and text that CSS hides is there, so use the screenshot or sandbox tool for the rendered page. A <br>, and an inline element that the Webflow stylesheet of the page shows as a block, is a space in a heading and a new line in the text. Only https://<site>.webflow.io addresses are accepted, and a redirect to another host is not followed. Performs no Airtable write and makes no review decision.',
    {
      published_url: z.string().url(),
      search: z.string().min(1).max(MAX_SEARCH_PATTERN_CHARS).optional().describe('Regular expression (JavaScript syntax, a limited set), matched on the visible text and on the alt text. Example: lorem|ipsum|placeholder. Limits: one quantifier (?, *, +, {n}) in each alternative and four in total; | only outside a group; no quantifier on a group; no backreference, lookahead, lookbehind or named group. A pattern with a quantifier runs on each line in pieces of 300 characters; search.notes says so.'),
      case_sensitive: z.boolean().optional(),
      include_text: z.boolean().optional().describe('Default: true without search, false with search.'),
      max_chars: z.number().int().min(MIN_PAGE_TEXT_MAX_CHARS).max(MAX_PAGE_TEXT_MAX_CHARS).optional(),
      offset: z.number().int().min(0).max(MAX_PAGE_HTML_CHARS).optional(),
    },
    {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    async (input) => {
      try {
        return asSuccess(
          await fetchPublishedPageText(input, {
            fetcher: runtimeConfig.fetcher,
            ...(runtimeConfig.stylesheetTimeoutMs !== undefined ? { timeoutMs: runtimeConfig.stylesheetTimeoutMs } : {}),
          }),
        );
      } catch (error) {
        if (error instanceof PublishedSiteStylesheetError) {
          return jsonContent({ ok: false, error: { code: error.code, message: error.message, status: error.status, details: error.details } }, true);
        }
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_format_agent_review_feedback',
    'Read-only: validate lane-shaped comprehensive review evidence and format a schema-checked Agent Review Feedback draft. Does not write to Airtable.',
    {
      intake: z.object({
        template_name: z.string().min(1),
        version_id: z.string().min(1),
        asset_id: z.string().min(1).optional(),
        published_url: z.string().url(),
        review_status: z.string().min(1).optional(),
        submitted_date: z.string().min(1).optional(),
        agent_review_feedback_was_blank_before_write: z.boolean().optional(),
      }),
      coverage_matrix: z
        .array(
          z.object({
            lane_id: comprehensiveLaneIdSchema,
            label: comprehensiveEvidenceLabelSchema,
            summary: z.string().min(1),
            evidence: z.array(z.string().min(1)).optional(),
            gaps: z.array(z.string().min(1)).optional(),
          }),
        )
        .min(COMPREHENSIVE_REVIEW_LANE_IDS.length),
      confirmed_findings: z.array(
        z.object({
          title: z.string().min(1),
          label: comprehensiveEvidenceLabelSchema,
          source: z.enum(['review_context', 'published_site_validator', 'e2b_public_site_pass', 'manual_input', 'other']),
          evidence: z.string().min(1),
          url: z.string().url().optional(),
          rubric_dimension: rubricDimensionSchema.optional(),
          severity: z.enum(['critical', 'warning', 'info']).optional(),
        }),
      ),
      rubric_dimension_matrix: z
        .array(
          z.object({
            dimension: rubricDimensionSchema,
            label: comprehensiveEvidenceLabelSchema,
            evidence_or_reason: z.string().min(1),
          }),
        )
        .min(RUBRIC_DIMENSIONS.length),
      e2b_urls_fetched: z.array(z.string().url()).min(1),
      human_follow_up: z.array(z.string().min(1)).min(1),
      manual_checks_remaining: z.array(z.string().min(1)).min(1),
      validator_summary: z
        .object({
          rubric_coverage: z.string().min(1).optional(),
          crawl_coverage: z.string().min(1).optional(),
          pages_analyzed: z.number().int().min(0).optional(),
          critical_errors: z.number().int().min(0).optional(),
          warnings: z.number().int().min(0).optional(),
        })
        .optional(),
      caveats: z.array(z.string().min(1)).optional(),
      generated_by: z.string().min(1).optional(),
    },
    async (input) => {
      try {
        const formatted = formatComprehensiveAgentReviewFeedback(input);
        if (!formatted.validation.passed) {
          throw new AirtableClientError('COMPREHENSIVE_REVIEW_PACKET_INVALID', 'Comprehensive Agent Review Feedback evidence is incomplete.', 400, formatted.validation);
        }
        return asSuccess(formatted);
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_prepare_published_site_sandbox',
    'Read-only: prepare a bounded published-site sandbox job and self-contained E2B Python runner for comprehensive review evidence. Does not execute E2B or write to Airtable.',
    {
      published_url: z.string().url(),
      run_id: z.string().min(1).optional(),
      policy_snapshot_id: z.string().min(1).optional(),
      sandbox_provider: z.enum(['dify_e2b', 'direct_e2b']).optional(),
      max_pages: z.number().int().min(1).max(25).optional(),
      max_network_requests: z.number().int().min(25).max(1000).optional(),
      timeout_ms: z.number().int().min(5_000).max(120_000).optional(),
      viewports: z.array(sandboxViewportSchema).min(1).max(6).optional(),
      allowed_hosts: z.array(z.string().min(1)).max(10).optional(),
    },
    async (input) => {
      try {
        return asSuccess(buildPublishedSiteSandboxBundle(input));
      } catch (error) {
        if (error instanceof Error) {
          return asError(
            new AirtableClientError('PUBLISHED_SITE_SANDBOX_INPUT_INVALID', error.message, 400, {
              published_url: input.published_url,
            }),
          );
        }
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_list_queue',
    'List compact template review queue summaries using confirmed template Airtable fields. ' + QUEUE_CHANGES_REQUESTED_NOTE,
    {
      status: z.enum(['ready_to_review', 'in_review', 'changes_requested', 'approved', 'published']).optional().describe(QUEUE_STATUS_FILTER),
      assigned: z.enum(['any', 'assigned', 'unassigned']).optional(),
      sort: z.enum(['submittedDate_desc', 'submittedDate_asc', 'decisionDate_desc', 'decisionDate_asc']).optional(),
      limit: z.number().int().min(1).max(500).optional(),
    },
    async ({ limit, status, assigned, sort }) => {
      try {
        const queue = await getClient().listAssetQueueDetailed({
          limit: limit ?? 100,
          status: status ?? 'ready_to_review',
          assigned: assigned ?? 'unassigned',
          sort: sort ?? 'submittedDate_desc',
          currentReviewer: currentReviewerAsCollaborator(getReviewer),
        });
        return asSuccess({
          count: queue.items.length,
          sortApplied: queue.sortApplied,
          statusApplied: status ?? 'ready_to_review',
          assignedApplied: assigned ?? 'unassigned',
          items: queue.items,
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_my_queue',
    'List compact active template review queue summaries currently assigned to the authenticated reviewer. ' + QUEUE_CHANGES_REQUESTED_NOTE,
    {
      status: z.enum(['ready_to_review', 'in_review', 'changes_requested', 'approved', 'published']).optional().describe(QUEUE_STATUS_FILTER),
      sort: z.enum(['submittedDate_desc', 'submittedDate_asc', 'decisionDate_desc', 'decisionDate_asc']).optional(),
      limit: z.number().int().min(1).max(100).optional(),
      include_completed: z.boolean().optional(),
      include_feedback: z.boolean().optional(),
    },
    async ({ limit, status, sort, include_completed, include_feedback }) => {
      try {
        const currentReviewer = currentReviewerAsCollaborator(getReviewer);
        if (!currentReviewer?.id) {
          throw new AirtableClientError('REVIEWER_IDENTITY_UNAVAILABLE', 'Current reviewer identity is not configured for this MCP runtime.', 503);
        }
        const effectiveLimit = limit ?? MY_QUEUE_DEFAULT_LIMIT;
        const includeCompleted = include_completed ?? false;
        const includeFeedback = include_feedback ?? false;
        const queue = await getClient().listMyQueueDetailed({
          status,
          sort: sort ?? 'submittedDate_desc',
          limit: effectiveLimit,
          currentReviewer,
          includeCompleted,
        });
        return asSuccess({
          count: queue.items.length,
          sortApplied: queue.sortApplied,
          statusApplied: status ?? (includeCompleted ? 'all_assigned' : 'active'),
          assignedApplied: 'assigned_to_current_reviewer',
          limitApplied: effectiveLimit,
          feedbackApplied: includeFeedback ? 'preview_truncated' : 'omitted',
          items: queue.items.map((item) => compactQueueItem(item, includeFeedback)),
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_featured_candidates',
    'List templates eligible for the upcoming monthly Featured batch: Exceptional quality, not already featured, submitted within the current month (months_back=0) or up to months_back months earlier (default 1). Mirrors the "Remaining templates eligible" definition on the ⭐Featured templates review Airtable interface, except that only Published assets are returned unless published_only is false. Each candidate carries websiteUrl (the live *.webflow.io site — judge the design there) and listingUrl (the public Marketplace listing); whenever you list candidates for a reviewer, show both as links per template. Each candidate includes readinessWarnings (not_published; missing_creator_wf_user_id = the creator email would be skipped), and template categories and creator featured-counts, and the summary includes per-category counts — reviewers balance the batch across category trends and creator repetition. Companion writes: template_review_set_featured_pick (star + reason), template_review_cast_featured_vote, template_review_set_featured_flag (batch finalization).',
    {
      months_back: z.number().int().min(0).max(3).optional(),
      include_already_featured: z.boolean().optional(),
      published_only: z.boolean().optional(),
      limit: z.number().int().min(1).max(500).optional(),
    },
    async ({ months_back, include_already_featured, published_only, limit }) => {
      try {
        const result = await getClient().listFeaturedCandidates({
          monthsBack: months_back,
          includeAlreadyFeatured: include_already_featured,
          publishedOnly: published_only,
          limit,
        });
        return asSuccess(result);
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_set_featured_pick',
    'Star/unstar a template as a ⭐Reviewer pick for the upcoming Featured batch and write its Pick Reason. Agent-authored copy MUST go to pick_reason_draft (the AI-draft staging field). pick_reason writes the LIVE field — quoted verbatim in the creator\'s featured email and rendered publicly on the listing — and requires confirm_creator_safe: true after a human has read the exact text.',
    {
      asset_id: z.string().min(1),
      reviewer_pick: z.boolean().optional(),
      pick_reason_draft: z.string().optional(),
      pick_reason: z.string().optional(),
      confirm_creator_safe: z.boolean().optional(),
    },
    async ({ asset_id, reviewer_pick, pick_reason_draft, pick_reason, confirm_creator_safe }) => {
      try {
        if (pick_reason !== undefined && confirm_creator_safe !== true) {
          throw new AirtableClientError(
            'CREATOR_SAFE_CONFIRMATION_REQUIRED',
            'pick_reason writes the live ⭐Reviewer Pick Reason, which is quoted verbatim in the creator\'s featured email and rendered publicly on the marketplace listing. Stage the text via pick_reason_draft, have the reviewer read it, then resubmit with confirm_creator_safe: true.',
            400,
            { asset_id },
          );
        }
        const result = await getClient().setFeaturedPick(asset_id, {
          reviewer_pick,
          pick_reason_draft,
          pick_reason,
        });
        return asSuccess({
          ...result,
          support: TEMPLATE_REVIEW_FIELD_MAP.writeSupport.featuredPick,
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_cast_featured_vote',
    'Cast or update the authenticated reviewer\'s vote (up/down/comment) on a featured-batch candidate. One vote per reviewer per asset — recasting updates the existing vote so tallies never double-count. The note is candid INTERNAL rationale (encouraged for down/contested votes) and must never be shown to creators or reused in public copy.',
    {
      asset_id: z.string().min(1),
      vote: z.enum(['up', 'down', 'comment']),
      note: z.string().optional(),
    },
    async ({ asset_id, vote, note }) => {
      try {
        const currentReviewer = currentReviewerAsCollaborator(getReviewer);
        const result = await getClient().castFeaturedVote(asset_id, { vote, note }, currentReviewer);
        return asSuccess({
          ...result,
          support: TEMPLATE_REVIEW_FIELD_MAP.writeSupport.featuredVote,
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_mrp_route_check',
    'OWNER-ONLY validation of the key-authenticated Marketplace MRP route (/admin/api/mrp/airtable) on throwaway "zz" records. NOT a reviewer tool: it is not part of any review, approval or publishing flow. The server holds the route key, so no chat or bot ever sees it. Steps: "fingerprint" sends a create with an invalid category and no thumbnail; a current route answers 400 naming extCategory and writes nothing (a 404 "Site not found" means the old code is still deployed). "create" sends a valid DRAFT, PRIVATE record (WRITES a record) and needs confirm_route_write=true. "archive" first reads the stored record and refuses unless its name starts with "zz" and its visibility is PRIVATE, then sends status ARCHIVED (WRITES) and reads the record back; it needs confirm_route_write=true. Guards, all checked before anything is sent, each with its own error code: (1) the acting account must be on the allow-list of the step: create and archive need MRP_ROUTE_CHECK_ACCOUNT_IDS; fingerprint accepts MRP_ROUTE_FINGERPRINT_ACCOUNT_IDS or MRP_ROUTE_CHECK_ACCOUNT_IDS (a list that is unset or empty admits nobody). A refusal (MRP_ROUTE_CHECK_NOT_ALLOWED) gives, in details, the acting account, the variable names, the number of accounts on the list and the Worker version, so the cause can be read from the answer; (2) name must start with "zz" (case-sensitive), site_slug must start with "zz-", support_email must be an email; (3) create and archive need confirm_route_write=true; (4) archive needs mrp_id and the read-back check. Parameters: step; name, site_slug, support_email (fingerprint and create); mrp_id, 24 hex characters (archive); confirm_route_write (default false). Every HTTP answer, including 400 and 404, comes back as data with http_status and body. The tool cannot read Template-only fields, so a 200 on archive does not prove the Template "Archived?" box: that needs a human Admin read.',
    {
      step: z.enum(['fingerprint', 'create', 'archive']),
      name: z.string().optional().describe('Record name. Must start with "zz". Fingerprint and create.'),
      site_slug: z.string().optional().describe('Site short name. Must start with "zz-". Fingerprint and create.'),
      support_email: z.string().optional().describe('Support email. Fingerprint and create.'),
      mrp_id: z.string().optional().describe('24-hex MRP ID of a zz record. Archive only.'),
      confirm_route_write: z.boolean().optional().describe('Required, true, for create and archive. Default false (refuses).'),
    },
    async ({ step, name, site_slug, support_email, mrp_id, confirm_route_write }) => {
      const refuse = (code: string, message: string, status = 400, details?: Record<string, unknown>) =>
        new AirtableClientError(code, `${message} Nothing was sent.`, status, details);
      try {
        const reviewer = requireResolvedReviewer(getReviewer);
        const lists = mrpRouteCheckAllowLists(runtimeConfig.mrpRouteCheck);
        const allowed = step === 'fingerprint' ? lists.fingerprint : lists.write;
        if (!allowed.includes(reviewer.accountId)) {
          const variables = step === 'fingerprint' ? ['MRP_ROUTE_FINGERPRINT_ACCOUNT_IDS', 'MRP_ROUTE_CHECK_ACCOUNT_IDS'] : ['MRP_ROUTE_CHECK_ACCOUNT_IDS'];
          throw refuse('MRP_ROUTE_CHECK_NOT_ALLOWED', `The "${step}" step is restricted to the owner accounts listed in ${variables.join(' or ')}.`, 403, {
            step,
            acting_account: reviewer.accountId,
            allow_list_variables: variables,
            allow_list_size: allowed.length,
            worker_version: runtimeConfig.getDeployment?.().version_id ?? null,
          });
        }

        let request;
        if (step === 'archive') {
          if (!mrp_id || !/^[0-9a-f]{24}$/i.test(mrp_id)) {
            throw refuse('MRP_ROUTE_CHECK_PARAMS_INVALID', 'archive needs mrp_id, 24 hex characters.');
          }
        } else {
          if (!name?.startsWith('zz')) {
            throw refuse('MRP_ROUTE_CHECK_NAME_REFUSED', 'name must start with "zz" (case-sensitive): this tool only works on throwaway records.');
          }
          if (!site_slug?.startsWith('zz-')) {
            throw refuse('MRP_ROUTE_CHECK_SITE_SLUG_REFUSED', 'site_slug must start with "zz-": this tool only works on throwaway records.');
          }
          if (!support_email || !EMAIL_SHAPE.test(support_email)) {
            throw refuse('MRP_ROUTE_CHECK_EMAIL_INVALID', 'support_email must be an email address.');
          }
        }
        if (step !== 'fingerprint' && confirm_route_write !== true) {
          throw refuse('MRP_ROUTE_CHECK_CONFIRM_REQUIRED', `${step} writes to Webflow Admin. Pass confirm_route_write=true only when the owner asked for this exact step.`);
        }

        const adminConfig = runtimeConfig.marketplaceAdmin ?? {};
        const notes = [
          'fingerprint expects HTTP 400 naming extCategory. A 404 "Site not found" means the old code is still deployed.',
          'A 200 on archive does not prove the Template "Archived?" box: that needs a human Admin read. This tool cannot read Template-only fields.',
        ];

        if (step === 'archive') {
          const id = mrp_id as string;
          const before = await readMrp(adminConfig, id);
          const storedName = typeof before?.name === 'string' ? before.name : '';
          const storedDisplayName = typeof before?.displayName === 'string' ? before.displayName : '';
          if (!storedName.startsWith('zz') && !storedDisplayName.startsWith('zz')) {
            throw refuse('MRP_ROUTE_CHECK_ARCHIVE_TARGET_REFUSED', 'The stored record name does not start with "zz".', 403, { stored_visibility: before?.visibility ?? null });
          }
          if (before?.visibility !== 'PRIVATE') {
            throw refuse('MRP_ROUTE_CHECK_ARCHIVE_TARGET_REFUSED', 'The stored record visibility is not PRIVATE.', 403, { stored_visibility: before?.visibility ?? null });
          }
          request = buildArchiveRequest(id);
          const answer = await mrpRouteCheck(adminConfig, request.method, request.body);
          // The PUT already went out. A failed readback must not hide its answer: report it beside the answer.
          let after: Record<string, unknown> | null = null;
          let readbackAfterError: { code: string; message: string } | null = null;
          try {
            after = await readMrp(adminConfig, id);
          } catch (error) {
            readbackAfterError = {
              code: error instanceof AirtableClientError ? error.code : 'MRP_READBACK_FAILED',
              message: error instanceof Error ? error.message : String(error),
            };
            notes.push('The archive request was sent, but the readback after it failed. Read the record in Admin before sending anything again.');
          }
          return asSuccess({
            ok: true,
            step,
            request_sent: request.body,
            http_status: answer.http_status,
            body: answer.body,
            readback_before: { status: before?.status ?? null, visibility: before?.visibility ?? null },
            readback_after: readbackAfterError ? { error: readbackAfterError } : { status: after?.status ?? null, visibility: after?.visibility ?? null },
            notes,
          });
        }

        const input = { name: name as string, siteSlug: site_slug as string, supportEmail: support_email as string };
        request = step === 'create' ? buildCreateRequest(input) : buildFingerprintRequest(input);
        const answer = await mrpRouteCheck(adminConfig, request.method, request.body);
        return asSuccess({ ok: true, step, request_sent: request.body, http_status: answer.http_status, body: answer.body, notes });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_set_featured_flag',
    'Finalize (or revert) one template\'s membership in the upcoming Featured batch by setting ℹ️Is Featured?. CONSEQUENTIAL: checking it resolves the featured period to the first of next month and arms the creator-notification worker (hourly cron) for that period — the creator receives a congratulations email quoting the live Pick Reason. Restricted to reviewers whose directory entry grants featuredCoordinator (403 otherwise). Requires confirm_creator_notification: true AND a non-empty live ⭐Reviewer Pick Reason (never overridable). Selection-state checks (⭐Reviewer pick starred, eligibility formula, qualified votes) also run before the write and reject with SELECTION_CHECKS_UNMET; pass override_selection_checks: true only when the coordinator confirms featuring the asset is a deliberate decision. CURRENT-MONTH BATCH (selected after the 1st, for this month): write 📅Is Featured Period (Override) = the 1st of this month in Airtable BEFORE calling this, and first check 🔔Featured Notified For Period on any already-ticked winner; ticking first arms a wrong next-month email. The hourly cron never sends for the current month, so the send is a separate admin GET /preview?period=YYYY-MM-01 then POST /run?period=YYYY-MM-01 on the notifier worker (see docs/FEATURED_BATCH_RUNBOOK.md). Unchecking before the worker fires is the abort path. Whalesync then pushes the batch to the marketplace CMS on its own (verify it; no manual backfill), but switching the previous batch off in the CMS is still manual.',
    {
      asset_id: z.string().min(1),
      is_featured: z.boolean(),
      confirm_creator_notification: z.boolean(),
      override_selection_checks: z.boolean().optional(),
    },
    async ({ asset_id, is_featured, confirm_creator_notification, override_selection_checks }) => {
      try {
        const reviewer = getReviewer();
        if (!reviewer?.featuredCoordinator) {
          throw new AirtableClientError(
            'FEATURED_COORDINATOR_REQUIRED',
            'Batch finalization is restricted to featured-batch coordinators: this write arms the external creator-notification path. Reviewers star picks (template_review_set_featured_pick) and vote (template_review_cast_featured_vote); ask the coordinator to finalize, or have your reviewer-directory entry granted featuredCoordinator.',
            403,
            { asset_id },
          );
        }
        if (is_featured && confirm_creator_notification !== true) {
          throw new AirtableClientError(
            'CREATOR_NOTIFICATION_CONFIRMATION_REQUIRED',
            'Checking ℹ️Is Featured? arms the creator-notification worker for the upcoming period. Confirm with the reviewer that this asset is a finalized batch member, then resubmit with confirm_creator_notification: true.',
            400,
            { asset_id },
          );
        }
        const result = await getClient().setFeaturedFlag(asset_id, is_featured, {
          overrideSelectionChecks: override_selection_checks,
        });
        return asSuccess({
          ...result,
          support: TEMPLATE_REVIEW_FIELD_MAP.writeSupport.featuredFlag,
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_get_review_context',
    'Get the normalized review context for one template version, including reviewer-facing fields and capability flags. The identityVerification field gives the creator identity-pass status for the approval gate. The gate checks every distinct email in the creator record Email field (at most 5, lowercased, one call each); a pass on any email is a pass. status is one of: verified, not_verified, not_required (before the start date, or no start date set), service_not_enforcing (the service switch is off, nothing is refused), unknown_service_down (service down or timed out), unknown_config_error (the service answered a 4xx: a caller configuration fault, for example a bad key), unknown_no_creator (the asset has no linked creator record: allowed and logged), no_primary_email_new_creator (creator record made on or after the start date with an empty Email field), no_primary_email_before_start (empty Email field, creator made before the start date: not gated), unknown_creator_lookup_failed (the creator record could not be read), gate_off. line is one sentence for the reviewer and, when the service answered, lists its status, pass, method, verified_at, consumed, consumed_at, the audit profile_ref, and the service mode and enforced flag. mode is off, shadow or enforce. In enforce mode approval is refused for not_verified (no pass on any email, and at least one answer is enforced) and unknown_config_error, for unknown_service_down under the default service-down setting (refuse), for no_primary_email_new_creator (even when the service is down, since no call is made), and for unknown_creator_lookup_failed. unknown_no_creator never refuses. Shadow mode refuses nothing. compact=true returns a small triage form (status, owner, decision, URLs, feedback snapshot, release dates, capability flags).',
    {
      version_id: z.string().min(1),
      summary: SUMMARY_FORM,
      compact: COMPACT_FORM,
    },
    async ({ version_id, summary, compact }) => {
      try {
        const baseContext = await getClient().getReviewContext(version_id, currentReviewerAsCollaborator(getReviewer));
        const identity = await evaluateIdentityGate(identityGateInput(baseContext.asset));
        const identityVerification = { status: identity.status, line: identity.line, mode: identity.mode, ...(identity.service ? { service: identity.service } : {}) };
        const context = { ...baseContext, identityVerification };
        return asSuccess({ context: compact === true ? compactReviewContext(context) : summary === true ? reviewContextSummary(context) : context });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_prepare_admin_template_fill',
    'Read-only: generate Webflow Admin template form data plus a fill-only console script/bookmarklet for https://webflow.com/admin/templates. Does not submit the form, create an MRP, or write Airtable.',
    {
      version_id: z.string().min(1),
      include_script: z.boolean().optional(),
      include_bookmarklet: z.boolean().optional(),
    },
    async ({ version_id, include_script, include_bookmarklet }) => {
      try {
        const context = await getClient().getReviewContext(version_id, currentReviewerAsCollaborator(getReviewer));
        return asSuccess(
          prepareAdminTemplateFill(context, {
            includeScript: include_script ?? true,
            includeBookmarklet: include_bookmarklet ?? true,
          }),
        );
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_prepare_admin_template_fill_batch',
    'Read-only: generate compact Webflow Admin template form data for multiple template versions. Omits console scripts by default so bulk MRP handoffs stay readable.',
    {
      version_ids: z.array(z.string().min(1)).min(1).max(25),
      include_scripts: z.boolean().optional(),
      include_bookmarklets: z.boolean().optional(),
    },
    async ({ version_ids, include_scripts, include_bookmarklets }) => {
      try {
        const uniqueVersionIds = Array.from(new Set(version_ids));
        const contexts = await Promise.all(uniqueVersionIds.map((versionId) => getClient().getReviewContext(versionId, currentReviewerAsCollaborator(getReviewer))));
        return asSuccess(
          prepareAdminTemplateFillBatch(contexts, {
            includeScript: include_scripts ?? false,
            includeBookmarklet: include_bookmarklets ?? false,
          }),
        );
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_get_template_thumbnail',
    'Read-only: return fresh download links for the asset\'s 🖼️Thumbnail Image and secondary thumbnails. Use after creating the template in Webflow Admin to upload the thumbnail there. Airtable attachment URLs are time-limited — re-run this tool if a link has expired.',
    {
      asset_id: z.string().min(1).optional(),
      version_id: z.string().min(1).optional(),
    },
    async ({ asset_id, version_id }) => {
      try {
        if (!asset_id && !version_id) {
          throw new AirtableClientError('MISSING_IDENTIFIER', 'Provide asset_id or version_id.', 400);
        }
        const client = getClient();
        let resolvedAssetId = asset_id;
        if (!resolvedAssetId && version_id) {
          const version = await client.getVersionById(version_id);
          if (!version) {
            throw new AirtableClientError('VERSION_NOT_FOUND', 'Template version not found.', 404, { version_id });
          }
          if (!version.assetId) {
            throw new AirtableClientError('VERSION_ASSET_ID_MISSING', 'Template version is missing its asset linkage.', 500, { version_id });
          }
          resolvedAssetId = version.assetId;
        }
        const thumbnails = await client.getAssetThumbnails(resolvedAssetId!);
        if (!thumbnails) {
          throw new AirtableClientError('ASSET_NOT_FOUND_OR_OUT_OF_SCOPE', 'Template asset not found in template-review scope.', 404, {
            asset_id: resolvedAssetId,
          });
        }
        return asSuccess({
          schema_version: 'webflow_admin_template_thumbnails.v0.1',
          source: {
            asset_id: thumbnails.assetId,
            ...(version_id ? { version_id } : {}),
            template_name: thumbnails.templateName,
          },
          thumbnail: thumbnails.thumbnail,
          secondary_thumbnails: thumbnails.secondaryThumbnails,
          url_expiry_note: 'Airtable attachment URLs are time-limited (roughly 2 hours). Re-run this tool for fresh links instead of reusing saved URLs.',
          next_steps: [
            'Download the primary thumbnail and upload it on the template\'s Admin edit page after the initial create at https://webflow.com/admin/templates.',
            'Copy the new Template ID into 👀ℹ️MRP ID (Override) (template_review_update_asset_publishing) before approving the version.',
          ],
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  const resolveAssetIdForThumbnails = async (assetId?: string, versionId?: string): Promise<string> => {
    if (assetId) return assetId;
    if (!versionId) {
      throw new AirtableClientError('MISSING_IDENTIFIER', 'Provide asset_id or version_id.', 400);
    }
    const version = await getClient().getVersionById(versionId);
    if (!version) {
      throw new AirtableClientError('VERSION_NOT_FOUND', 'Template version not found.', 404, { version_id: versionId });
    }
    if (!version.assetId) {
      throw new AirtableClientError('VERSION_ASSET_ID_MISSING', 'Template version is missing its asset linkage.', 500, {
        version_id: versionId,
      });
    }
    return version.assetId;
  };

  const thumbnailSourceFor = async (
    thumbnails: TemplateReviewAssetThumbnails,
    kind: ThumbnailProxyKind,
    index: number,
  ): Promise<AdminThumbnailSource | null> => {
    const attachment = pickThumbnailAttachment(thumbnails, kind, index);
    if (!attachment?.url) return null;
    const adminExecute = runtimeConfig.adminExecute;
    const proxyUrl =
      adminExecute?.publicOrigin && adminExecute.thumbnailProxySecret
        ? await buildThumbnailProxyUrl({
            origin: adminExecute.publicOrigin,
            secret: adminExecute.thumbnailProxySecret,
            assetId: thumbnails.assetId,
            kind,
            index,
          })
        : undefined;
    return {
      label: kind === 'thumbnail' ? 'primary thumbnail' : `${kind} image #${index + 1}`,
      filename: attachment.filename ?? `${thumbnails.templateName || thumbnails.assetId}-tall-thumbnail.png`,
      direct_url: attachment.url,
      ...(proxyUrl ? { proxy_url: proxyUrl } : {}),
      ...(attachment.width ? { width: attachment.width } : {}),
      ...(attachment.height ? { height: attachment.height } : {}),
      ...(attachment.sizeBytes ? { size_bytes: attachment.sizeBytes } : {}),
    };
  };

  const MONGO_TEMPLATE_ID = z
    .string()
    .regex(/^[0-9a-f]{24}$/i, 'Expected a 24-character hex Webflow Template ID (from /admin/templates/<id>).');

  server.tool(
    'template_review_prepare_admin_template_create_execute',
    'Execute-mode: generate a console script that CREATES the marketplace template on https://webflow.com/admin/templates when the reviewer runs it and confirms — POST create, follow-up field sync, and tall-thumbnail upload in one paste. The MCP performs no Webflow writes itself; auth, CSRF, and the final confirmation stay with the signed-in reviewer.',
    {
      version_id: z.string().min(1),
      include_thumbnail_upload: z.boolean().optional(),
      include_bookmarklet: z.boolean().optional(),
    },
    async ({ version_id, include_thumbnail_upload, include_bookmarklet }) => {
      try {
        const context = await getClient().getReviewContext(version_id, currentReviewerAsCollaborator(getReviewer));
        const fillBundle = prepareAdminTemplateFill(context, { includeScript: false, includeBookmarklet: false });
        if (fillBundle.missing_fields.length > 0) {
          throw new AirtableClientError(
            'ADMIN_FORM_INCOMPLETE',
            'Cannot generate a create-execute script while required Admin form fields are missing.',
            422,
            { missing_fields: fillBundle.missing_fields },
          );
        }

        const warnings: string[] = [...(fillBundle.form_data.admin_form_warnings ?? [])];
        if (!fillBundle.readiness.can_publish) {
          warnings.push(
            'This version is not currently publish-ready according to MCP capability flags. Confirm approval state before running the script.',
          );
        }

        let thumbnail: AdminThumbnailSource | undefined;
        if (include_thumbnail_upload !== false && context.assetId) {
          const thumbnails = await getClient().getAssetThumbnails(context.assetId);
          const source = thumbnails ? await thumbnailSourceFor(thumbnails, 'thumbnail', 0) : null;
          if (source) thumbnail = source;
          else warnings.push('No primary thumbnail attachment found; the script will skip the thumbnail upload step.');
        }

        return asSuccess({
          ...buildAdminExecuteBundle({
            action: 'create',
            consoleScript: buildAdminTemplateCreateExecuteScript({ formData: fillBundle.form_data, thumbnail }),
            extraBoundary: [
              'The script chains POST create → PUT field sync → tall-thumbnail upload, each visible in the console.',
              'After it finishes, record the new Template ID in 👀ℹ️MRP ID (Override) via template_review_update_asset_publishing.',
            ],
            warnings,
            includeBookmarklet: include_bookmarklet === true,
          }),
          source: fillBundle.source,
          form_data: fillBundle.form_data,
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_prepare_admin_template_update_execute',
    'Execute-mode: generate a console script that UPDATES an existing marketplace template via PUT /admin/api/templates/:id when the reviewer runs it and confirms. The script fetches current state first, shows a diff table, and preserves untouched checkbox booleans (starter/archived/tutorial/standard) — the Admin API silently flips omitted booleans to false. The MCP performs no Webflow writes itself.',
    {
      template_id: MONGO_TEMPLATE_ID,
      changes: z
        .object({
          name: z.string().min(1).optional(),
          description: z.string().min(1).optional(),
          extDetailPageUrl: z.string().min(1).optional(),
          extCategory: z.string().min(1).optional(),
          extMainTag: z.string().min(1).optional(),
          type: z.string().min(1).optional(),
          cost: z.number().int().min(0).optional().describe('Price in cents (Admin stores cost in cents).'),
          featured: z.number().int().optional(),
          usedCount: z.number().int().min(0).optional(),
          category: z.string().optional(),
          features: z.array(z.string()).optional(),
          starter: z.boolean().optional(),
          archived: z.boolean().optional(),
          tutorial: z.boolean().optional(),
          standard: z.boolean().optional(),
        })
        .refine((value) => Object.keys(value).length > 0, { message: 'Provide at least one change.' }),
      include_bookmarklet: z.boolean().optional(),
    },
    async ({ template_id, changes, include_bookmarklet }) => {
      try {
        return asSuccess(
          buildAdminExecuteBundle({
            action: 'update',
            consoleScript: buildAdminTemplateUpdateExecuteScript(template_id, changes),
            extraBoundary: [
              'The script GETs current template state, prints a diff table, and only PUTs after the reviewer confirms.',
              'Checkbox booleans not listed in the diff are preserved exactly as they are today.',
            ],
            includeBookmarklet: include_bookmarklet === true,
          }),
        );
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_prepare_admin_template_thumbnail_execute',
    'Execute-mode: generate a console script that uploads the asset\'s Airtable thumbnail as the template\'s tall thumbnail via POST /admin/api/templates/:id/tall-thumbnail when the reviewer runs it and confirms. Bundles a direct Airtable link plus a signed worker proxy link (fresh bytes, CORS-safe) as fallback. The MCP performs no Webflow writes itself.',
    {
      template_id: MONGO_TEMPLATE_ID,
      asset_id: z.string().min(1).optional(),
      version_id: z.string().min(1).optional(),
      image: z.enum(THUMBNAIL_PROXY_KINDS).optional().describe('Which Airtable image to upload (default: thumbnail).'),
      image_index: z.number().int().min(0).optional().describe('Index within secondary images (default: 0).'),
      include_bookmarklet: z.boolean().optional(),
    },
    async ({ template_id, asset_id, version_id, image, image_index, include_bookmarklet }) => {
      try {
        const resolvedAssetId = await resolveAssetIdForThumbnails(asset_id, version_id);
        const thumbnails = await getClient().getAssetThumbnails(resolvedAssetId);
        if (!thumbnails) {
          throw new AirtableClientError('ASSET_NOT_FOUND_OR_OUT_OF_SCOPE', 'Template asset not found in template-review scope.', 404, {
            asset_id: resolvedAssetId,
          });
        }
        const kind: ThumbnailProxyKind = image ?? 'thumbnail';
        const index = image_index ?? 0;
        const source = await thumbnailSourceFor(thumbnails, kind, index);
        if (!source) {
          throw new AirtableClientError('IMAGE_NOT_FOUND', `No ${kind} image at index ${index} for this asset.`, 404, {
            asset_id: resolvedAssetId,
            image: kind,
            image_index: index,
          });
        }
        const warnings: string[] = [];
        if (!source.proxy_url) {
          warnings.push(
            'No signed proxy URL available in this runtime; the script only has the direct Airtable link, which expires in roughly 2 hours and may be CORS-blocked. Prefer running this tool against the deployed worker.',
          );
        }
        return asSuccess({
          ...buildAdminExecuteBundle({
            action: 'upload_thumbnail',
            consoleScript: buildAdminThumbnailUploadExecuteScript(template_id, source),
            extraBoundary: ['The script fetches image bytes, shows size, and only uploads after the reviewer confirms.'],
            warnings,
            includeBookmarklet: include_bookmarklet === true,
          }),
          source: { asset_id: thumbnails.assetId, template_name: thumbnails.templateName, image: kind, image_index: index },
          image_details: source,
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_prepare_admin_template_verify',
    'Read-only: generate a console script that GETs the Admin template record and compares it field-by-field against the Airtable-derived values (name, slug, description, detail path, category, tag, type, cost). Prints a match table; writes nothing. Resolves the Template ID from the asset\'s MRP ID override when template_id is omitted.',
    {
      version_id: z.string().min(1),
      template_id: MONGO_TEMPLATE_ID.optional(),
      include_bookmarklet: z.boolean().optional(),
    },
    async ({ version_id, template_id, include_bookmarklet }) => {
      try {
        const context = await getClient().getReviewContext(version_id, currentReviewerAsCollaborator(getReviewer));
        const resolvedTemplateId = template_id ?? context.asset?.mrpIdOverride ?? context.asset?.mrpId;
        if (!resolvedTemplateId || !/^[0-9a-f]{24}$/i.test(resolvedTemplateId)) {
          throw new AirtableClientError(
            'TEMPLATE_ID_UNRESOLVED',
            'No template_id was provided and the asset has no 24-hex MRP ID (override) to verify against. Create the template in Admin first, or pass template_id.',
            422,
            { version_id, mrp_id_override: context.asset?.mrpIdOverride ?? null, mrp_id: context.asset?.mrpId ?? null },
          );
        }
        const fillBundle = prepareAdminTemplateFill(context, { includeScript: false, includeBookmarklet: false });
        const adminForm = fillBundle.form_data.admin_form;
        const expected: AdminTemplateExpectedFields = {
          ...(adminForm.name !== undefined ? { name: adminForm.name } : {}),
          ...(adminForm.shortName !== undefined ? { shortName: adminForm.shortName } : {}),
          ...(adminForm.description !== undefined ? { description: adminForm.description } : {}),
          ...(adminForm.extDetailPageUrl !== undefined ? { extDetailPageUrl: adminForm.extDetailPageUrl } : {}),
          ...(adminForm.extCategory !== undefined ? { extCategory: adminForm.extCategory } : {}),
          ...(adminForm.extMainTag !== undefined ? { extMainTag: adminForm.extMainTag } : {}),
          ...(adminForm.type !== undefined ? { type: adminForm.type } : {}),
          ...(adminForm.cost !== undefined ? { cost: Number(adminForm.cost) } : {}),
        };
        const consoleScript = buildAdminTemplateVerifyScript(resolvedTemplateId, expected);
        return asSuccess({
          schema_version: 'webflow_admin_template_verify.v0.1',
          source: fillBundle.source,
          template_id: resolvedTemplateId,
          template_id_source: template_id ? 'input' : context.asset?.mrpIdOverride ? 'mrp_id_override' : 'mrp_id',
          expected,
          ...(fillBundle.missing_fields.length ? { expected_gaps: fillBundle.missing_fields } : {}),
          admin_url: `https://webflow.com/admin/templates/${resolvedTemplateId}`,
          safety_boundary: [
            'Read-only on both sides: this tool writes nothing, and the generated script only GETs Admin state and prints a comparison.',
            'Derived category/tag/type values are heuristic — a MISMATCH row can mean the reviewer intentionally chose a different value in Admin.',
          ],
          console_script: consoleScript,
          ...(include_bookmarklet === true ? { bookmarklet: `javascript:${encodeURIComponent(consoleScript.replace(/\s+/g, ' ').trim())}` } : {}),
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_create_admin_template',
    'Server-side Webflow write: create the marketplace template (MRP + Admin record) for a version via the key-authenticated POST /admin/api/mrp/airtable route — no browser session, no console script. Uses the same Airtable-derived fields as prepare_admin_template_fill, records the new Template ID in 👀ℹ️MRP ID (Override), and returns the Admin URL with the items still to finish on that page. Requires the marketplace admin key and an explicit reviewer request; refuses when required fields are missing or the asset already has a Template ID. For a New Asset (never live) it REFUSES with PRIMARY_TAG_MISSING, before any write, when the Airtable asset field \"Tags (Primary; 🏗️ only)\" is empty; the reviewer must set it (template_review_update_asset_metadata with primary_tag, the tag that the reviewer chose), then retry (an asset that has been live is not refused). WARNING: the listing can become public as soon as the MRP ID is recorded (observed: live within seconds, before checklist, release or approval), so the tool refuses without confirm_may_go_live=true, and refuses when the version is not approved (publish-ready) unless confirm_not_approved=true. The result includes post_write_state, read from the record after the write.' + POST_WRITE_STATE_FIELDS,
    {
      version_id: z.string().min(1),
      confirm_may_go_live: z.boolean().optional().describe('Required, true. Set it only after you told the reviewer, in this conversation, that the listing can become public as soon as the MRP ID is recorded (before checklist, release or approval) and they accepted that specific risk. A general approval of the write is not this acceptance: ask first. Default false (refuses).'),
      confirm_not_approved: z.boolean().optional().describe('Opt in per call, only after the reviewer accepted, in this conversation, creating the template before approval. Never set it to get past a refusal on your own. Default false (refuses).'),
      support_email: z.string().email().optional().describe('Support contact; defaults to the first valid creator email on the asset.'),
      support_url: z.string().url().optional(),
      record_mrp_id: z.boolean().optional().describe('Write the new Template ID to 👀ℹ️MRP ID (Override). Defaults to true.'),
    },
    async ({ version_id, support_email, support_url, record_mrp_id, confirm_may_go_live, confirm_not_approved }) => {
      try {
        if (confirm_may_go_live !== true) {
          throw new AirtableClientError(
            'LIVE_CONFIRMATION_REQUIRED',
            'Creating the template can make the listing public as soon as the MRP ID is recorded, before the checklist, release or approval. Nothing was written. Pass confirm_may_go_live=true only after the reviewer has accepted this.',
            400,
            { version_id },
          );
        }
        const reviewer = requireResolvedReviewer(getReviewer);
        const actingReviewer = currentReviewerAsCollaborator(getReviewer);
        await getClient().requireAssignedVersion(version_id, actingReviewer);
        const context = await getClient().getReviewContext(version_id, actingReviewer);
        assertPrimaryTagSet(context.asset ?? {}, version_id);
        const fillBundle = prepareAdminTemplateFill(context, { includeScript: false, includeBookmarklet: false });
        if (!fillBundle.readiness.can_publish && confirm_not_approved !== true) {
          throw new AirtableClientError(
            'NOT_PUBLISH_READY',
            'The version is not publish-ready (not approved, according to the MCP capability flags). Nothing was written. Approve first, or pass confirm_not_approved=true after the reviewer accepts creating the template early.',
            409,
            { version_id, review_status: fillBundle.readiness.review_status ?? null },
          );
        }
        if (fillBundle.missing_fields.length > 0) {
          throw new AirtableClientError(
            'ADMIN_FORM_INCOMPLETE',
            'Cannot create the template while required Admin form fields are missing.',
            422,
            { missing_fields: fillBundle.missing_fields },
          );
        }

        const existingTemplateId = context.asset?.mrpIdOverride ?? context.asset?.mrpId;
        if (existingTemplateId && /^[0-9a-f]{24}$/i.test(existingTemplateId)) {
          throw new AirtableClientError(
            'TEMPLATE_ID_ALREADY_RECORDED',
            'The asset already has a Template ID recorded; creating again would duplicate it. Use the Admin page or clear the override first.',
            409,
            { template_id: existingTemplateId, admin_url: `https://webflow.com/admin/templates/${existingTemplateId}` },
          );
        }

        // Admin's create route rejects a TEMPLATE without support.email or support.url (validateMRPByType),
        // and rejects a malformed email. Multi-creator assets hold comma-joined addresses, so send the first valid one.
        const creatorEmails = (context.asset?.creatorEmail ?? '').split(/[,;\s]+/).filter((value) => z.string().email().safeParse(value).success);
        const supportEmail = support_email ?? creatorEmails[0];
        if (!supportEmail && !support_url) {
          throw new AirtableClientError(
            'SUPPORT_CONTACT_MISSING',
            'The route requires a support email or URL for templates and the asset has no valid creator email. Pass support_email or support_url.',
            422,
          );
        }

        const warnings: string[] = [...(fillBundle.form_data.admin_form_warnings ?? [])];
        if (!support_email && creatorEmails.length > 1) {
          warnings.push(`The asset lists ${creatorEmails.length} creator emails; sent ${supportEmail} as the support email. Pass support_email to choose another.`);
        }
        if (!fillBundle.readiness.can_publish) {
          warnings.push('Created although the version is not publish-ready (confirm_not_approved=true). Confirm approval state before relying on the created template.');
        }
        warnings.push('The listing can become public as soon as the MRP ID is recorded. Check post_write_state.asset_marketplace_status.');

        const form = fillBundle.form_data.admin_form;
        const thumbnailUrl = fillBundle.form_data.thumbnail_image_url;
        const payload: MrpTemplateCreatePayload = {
          name: form.name ?? '',
          displayName: form.name ?? '',
          description: form.description ?? '',
          resourceType: 'TEMPLATE',
          siteSlug: form.shortName ?? '',
          // Admin's cost field and the route's price.value are both cents.
          price: { value: Number(form.cost), unit: 'USD' },
          support: {
            ...(supportEmail ? { email: supportEmail } : {}),
            ...(support_url ? { url: support_url } : {}),
          },
          templateMetadata: {
            type: form.type ?? 'basic',
            ...(form.extDetailPageUrl ? { extDetailPageUrl: form.extDetailPageUrl } : {}),
            ...(form.extCategory ? { extCategory: form.extCategory } : {}),
            ...(form.extMainTag ? { extMainTag: form.extMainTag } : {}),
          },
          ...(thumbnailUrl ? { thumbnailImage: { url: thumbnailUrl, altText: form.name ?? 'Template thumbnail' } } : {}),
        };

        const result = await createMrpTemplate(runtimeConfig.marketplaceAdmin ?? {}, payload);

        let mrpIdRecorded = false;
        if (record_mrp_id !== false && context.assetId) {
          try {
            await getClient().updateAssetPublishing(context.assetId, { mrp_id_overwrite: result.templateId });
            mrpIdRecorded = true;
          } catch (error) {
            warnings.push(
              `The template was created but writing the MRP ID override failed (${error instanceof Error ? error.message : String(error)}). Record ${result.templateId} via template_review_update_asset_publishing.`,
            );
          }
        }

        return asSuccess({
          reviewer: reviewerPayload(reviewer),
          template_id: result.templateId,
          admin_url: result.adminUrl,
          mrp_id_recorded: mrpIdRecorded,
          source: fillBundle.source,
          payload,
          next_steps: mrpIdRecorded
            ? NEXT_STEPS_AFTER_CREATE
            : [`Record ${result.templateId} in 👀ℹ️MRP ID (Override) with template_review_update_asset_publishing (complete_admin_template needs it).`, ...NEXT_STEPS_AFTER_CREATE],
          warnings,
          post_write_state: await readPostWriteState((id) => getClient().getScopedVersion(id), version_id),
          note: mrpIdRecorded
            ? 'Next, run template_review_complete_admin_template for this version. The Admin URL is for reference only.'
            : `The Template ID was not recorded on the asset. Record ${result.templateId} first, then run template_review_complete_admin_template.`,
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_complete_admin_template',
    'Server-side Webflow write: finish a created template\'s Admin fields without opening Admin. Sends the Airtable-derived thumbnail (fresh link), Category, Primary Tag, Type, Cost, Description and Detail Page Path through the key-authenticated PUT /admin/api/mrp/airtable route, then reads the record back and reports each field as stored, mismatch or unverifiable. Category and Primary Tag go only to the legacy Template, which this route cannot read: they are reported as sent_template_only (result field template_only_fields), and template_review_prepare_admin_template_verify is the readback for them. The route keeps MRP.name in lowercase on purpose, so name is compared without case and displayName exactly. The result also includes post_write_state, read from the Airtable record after the write. Writes only to the Template ID recorded on the asset in 👀ℹ️MRP ID (Override), for a version assigned to the calling reviewer. Requires the marketplace admin key and an explicit reviewer request.' + POST_WRITE_STATE_FIELDS,
    {
      version_id: z.string().min(1),
      mrp_id: MONGO_TEMPLATE_ID.optional().describe('Optional check: must equal the Template ID recorded on the asset.'),
    },
    async ({ version_id, mrp_id }) => {
      try {
        const reviewer = requireResolvedReviewer(getReviewer);
        const actingReviewer = currentReviewerAsCollaborator(getReviewer);
        await getClient().requireAssignedVersion(version_id, actingReviewer);
        const context = await getClient().getReviewContext(version_id, actingReviewer);
        const recorded = context.asset?.mrpIdOverride ?? context.asset?.mrpId;
        const templateId = recorded && /^[0-9a-f]{24}$/i.test(recorded) ? recorded : undefined;
        if (!templateId) {
          throw new AirtableClientError(
            'TEMPLATE_ID_MISSING',
            'No Template ID is recorded on the asset. Run template_review_create_admin_template first, or record the ID with template_review_update_asset_publishing.',
            422,
          );
        }
        // Writes are bound to this asset's own Admin record; a different id is never written.
        if (mrp_id && mrp_id.toLowerCase() !== templateId.toLowerCase()) {
          throw new AirtableClientError(
            'TEMPLATE_ID_MISMATCH',
            'mrp_id does not match the Template ID recorded on this asset. Nothing was written.',
            409,
            { mrp_id, recorded_template_id: templateId },
          );
        }

        const fillBundle = prepareAdminTemplateFill(context, { includeScript: false, includeBookmarklet: false });
        const form = fillBundle.form_data.admin_form;
        const thumbnailUrl = fillBundle.form_data.thumbnail_image_url;
        const cost = Number(form.cost);
        const adminConfig = runtimeConfig.marketplaceAdmin ?? {};
        // The route $sets each templateMetadata key on its own ($set['templateMetadata.<key>'], webflow/webflow
        // updateMRPViaAirtable.ts:95-101 at 79bddac9), so a key that is not sent keeps its stored value. Start from what is
        // stored (nulls dropped; the route rejects them) and overlay only the values Airtable has.
        const storedMetadata = readPath(await readMrp(adminConfig, templateId), 'templateMetadata');
        // featured and featuredOn are not sent back. Leaving them out keeps the stored values (per-key $set, see above).
        // Sending them back would not be a no-op: the route sets featuredOn = new Date() whenever featured is true
        // (airtableMRPUtils.ts:57 buildTemplateMetadata), so every call would reset the featured date.
        const existingMetadata = Object.fromEntries(
          Object.entries(storedMetadata && typeof storedMetadata === 'object' ? (storedMetadata as Record<string, unknown>) : {}).filter(
            ([key, value]) => value !== null && value !== undefined && key !== 'featured' && key !== 'featuredOn',
          ),
        );
        const fields: MrpTemplateUpdateFields = {
          ...(form.name ? { name: form.name, displayName: form.name } : {}),
          ...(form.description ? { description: form.description } : {}),
          ...(Number.isFinite(cost) && form.cost !== undefined && form.cost !== '' ? { price: { value: cost, unit: 'USD' as const } } : {}),
          templateMetadata: {
            ...existingMetadata,
            ...(form.type ? { type: form.type } : {}),
            ...(form.extDetailPageUrl ? { extDetailPageUrl: form.extDetailPageUrl } : {}),
            ...(form.extCategory ? { extCategory: form.extCategory } : {}),
            ...(form.extMainTag ? { extMainTag: form.extMainTag } : {}),
          },
          ...(thumbnailUrl ? { thumbnailImage: { url: thumbnailUrl, altText: form.name ?? 'Template thumbnail' } } : {}),
        };

        await updateMrpTemplate(adminConfig, templateId, fields);
        const stored = await readMrp(adminConfig, templateId);
        const checks = compareAdminFields(fields, stored);

        const warnings: string[] = [...(fillBundle.form_data.admin_form_warnings ?? [])];
        if (fillBundle.missing_fields.length > 0) {
          warnings.push(`Not sent because Airtable has no value: ${fillBundle.missing_fields.join(', ')}.`);
        }
        const storedThumb = readPath(stored, 'thumbnailImage.url');
        if (typeof storedThumb === 'string' && /airtable/i.test(storedThumb)) {
          warnings.push('The stored thumbnail is an Airtable link. It expires and Admin cannot display it. The route copies the image to the CDN on each write, so this write did not take. Rerun this tool; if the link stays, check the Admin record.');
        }
        if (checks.some((check) => check.status === 'unverifiable')) {
          warnings.push('The stored record could not be read back, so the fields marked unverifiable are not confirmed.');
        }

        return asSuccess({
          reviewer: reviewerPayload(reviewer),
          template_id: templateId,
          admin_url: `https://webflow.com/admin/templates/${templateId}`,
          fields: checks,
          // Category and Primary Tag are not counted: this route cannot read them (see template_only_fields).
          all_stored: checks.filter((check) => check.status !== 'sent_template_only').every((check) => check.status === 'stored'),
          template_only_fields: {
            fields: checks.filter((check) => check.status === 'sent_template_only').map((check) => check.field),
            status: 'sent, Template only',
            readback: 'template_review_prepare_admin_template_verify',
            note: 'Category and Primary Tag were sent. The route stores them on the legacy Template only, so this result cannot confirm them. Run template_review_prepare_admin_template_verify to read them back from the Admin record.',
          },
          warnings,
          post_write_state: await readPostWriteState((id) => getClient().getScopedVersion(id), version_id),
          next_steps: NEXT_STEPS_AFTER_CREATE.slice(1),
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  const CMS_ITEM_IDS = z.array(z.string().regex(/^[0-9a-f]{24}$/)).min(1).describe('cms_item_ids exactly as returned by the preview.');
  const delistActor = (reviewer: ReviewerProfile) => reviewer.email ?? reviewer.name ?? reviewer.accountId;

  server.tool(
    'template_review_delist_template',
    'Take a published template off the Marketplace: sets 🚀Marketplace Status → Delisted and 🥞CMS Status → Archived in Airtable, then unpublishes the live Webflow Templates CMS item (the Airtable flip alone does NOT take the page down) and archives its staged copy. If other templates list it in related-assets, they are saved to an Airtable comment on the asset and stripped so the unpublish can succeed. Mode "permanent" (creator request, Stripe, policy) also sets the delist reason and renames the asset "{Name} Archived YYYYMMDD"; "temporary" (relist expected after a fix) leaves both alone. Does NOT archive the Webflow Admin template (that strands buyers; do it separately only for permanent removals). Only for Published assets (or Delisted ones whose page is still live); refuses when a CMS item is shared with a published update twin. Call without confirm to preview; then call again with the same mode and reason and confirm: { confirmed: true, expected_cms_item_ids, plan_token } from the preview, only after the reviewer approves. If the Airtable comment that holds the links of other templates to this one cannot be written, the delist still finishes in the CMS and the answer has a warnings entry (DELIST_SNAPSHOT_COMMENT_NOT_WRITTEN) with snapshot_not_saved: tell the reviewer, because a relist cannot put those links back on its own.',
    {
      asset_id: z.string().regex(/^rec[A-Za-z0-9]{14}$/),
      mode: z.enum(['permanent', 'temporary']),
      reason: z.enum(DELIST_REASON_VALUES).optional().describe('Required for permanent.'),
      confirm: z
        .object({
          confirmed: z.literal(true),
          expected_cms_item_ids: CMS_ITEM_IDS,
          plan_token: z.string().regex(/^[0-9a-f]{64}$/).describe('plan_token from the preview; binds the confirm to that mode, reason, and plan.'),
        })
        .optional(),
    },
    async ({ asset_id, mode, reason, confirm }) => {
      try {
        const reviewer = requireResolvedReviewer(getReviewer);
        if (mode === 'permanent' && !reason) {
          throw new AirtableClientError('DELIST_REASON_REQUIRED', 'A permanent delist needs a reason: Creator request, Stripe status, or Policy infringement.', 400);
        }
        const cmsConfig = runtimeConfig.marketplaceCms ?? {};
        if (!confirm) {
          return asSuccess({ preview: true, ...(await previewDelist(getClient(), cmsConfig, { assetId: asset_id, mode, reason })) });
        }
        const result = await executeDelist(getClient(), cmsConfig, {
          assetId: asset_id,
          mode,
          reason,
          expectedCmsItemIds: confirm.expected_cms_item_ids,
          planToken: confirm.plan_token,
          actor: delistActor(reviewer),
        });
        return asSuccess({ reviewer: reviewerPayload(reviewer), ...result });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_relist_template',
    'Undo template_review_delist_template: sets 🚀Marketplace Status → Published and 🥞CMS Status → Active, clears the delist reason, strips any " Archived …" name suffix, un-archives and republishes the Webflow Templates CMS item(s), and adds the item back to every template whose related-assets were stripped (read from the snapshot comment on the asset). Only for assets currently Delisted, never for a Policy infringement delist; re-running after an interrupted relist resumes it. Run template_review_delist_template in preview mode first to get the cms_item_ids, confirm with the reviewer, then pass them here.',
    {
      asset_id: z.string().regex(/^rec[A-Za-z0-9]{14}$/),
      confirm: z.object({ confirmed: z.literal(true), expected_cms_item_ids: CMS_ITEM_IDS }),
    },
    async ({ asset_id, confirm }) => {
      try {
        const reviewer = requireResolvedReviewer(getReviewer);
        const result = await executeRelist(getClient(), runtimeConfig.marketplaceCms ?? {}, {
          assetId: asset_id,
          expectedCmsItemIds: confirm.expected_cms_item_ids,
          actor: delistActor(reviewer),
        });
        return asSuccess({ reviewer: reviewerPayload(reviewer), ...result });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_delist_drift',
    'Read-only: list templates marked Delisted in Airtable whose Marketplace page still serves 200 (the Airtable flip was made but the CMS item was never unpublished). Checks every Delisted asset that links a CMS item; excludes update twins whose page belongs to a published listing. Fix each with template_review_delist_template.',
    {},
    async () => {
      try {
        return asSuccess(await findDelistDrift(getClient(), runtimeConfig.marketplaceCms ?? {}));
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_get_checklists',
    'Read-only: return the 📝Review Checklist and 🚀Publishing Checklist for a version as structured items with 1-based indexes, section headings, checked state, and progress counts. Use the returned indexes with template_review_set_checklist_items.',
    {
      version_id: z.string().min(1),
    },
    async ({ version_id }) => {
      try {
        return asSuccess(await getClient().getVersionChecklists(version_id));
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_get_submission_guidelines',
    'Read-only: the current Template submission guidelines from the Marketplace CMS, for agent context. Returns Markdown (default) or structured JSON; every rule carries a stable id (cite it in feedback), its requirement level when set, and the Webflow Way Validator check ids that enforce it. Filter by section (id such as "required-pages" or the tab name) or by validator_check. Cached here for 24 hours (guidelines change about monthly); the source Worker picks up CMS publishes within about 10 minutes, so pass refresh=true to skip this copy after a recent edit.',
    {
      section: z.string().min(1).optional(),
      validator_check: z.string().min(1).optional(),
      format: z.enum(['markdown', 'json']).optional(),
      refresh: z.boolean().optional(),
    },
    async ({ section, validator_check, format, refresh }) => {
      try {
        const { doc, cache, fetchedAt } = await getSubmissionGuidelines({ url: runtimeConfig.guidelinesUrl, refresh });
        const filtered = filterGuidelines(doc, { section, validatorCheck: validator_check });
        const blockCount = filtered.sections.reduce((n, s) => n + s.blocks.length, 0);
        const base = { version: doc.version, cache, fetchedAt, sectionCount: filtered.sections.length, blockCount };
        return asSuccess(
          format === 'json'
            ? { ...base, sections: filtered.sections }
            : { ...base, markdown: formatGuidelinesMarkdown(filtered) },
        );
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_run_published_site_validation',
    'Read-only: run published-site validators for content, assets, accessibility signals, interactions/IX2, GSAP, and custom-code policy evidence. The result starts with submissionGate: whether the stored Validator pass was run after the site was last published. Pass published_url, never a Preview link. With asset_id, the server reads the preview link on that asset record and the validator also reports the unused styles in the Designer "Clean up" list. Does not write to Airtable.',
    {
      published_url: z.string().url(),
      asset_id: z.string().regex(/^rec[A-Za-z0-9]{14}$/).optional().describe('Airtable asset record ID of this template. Turns on the unused styles check.'),
      page_slugs: z.array(z.string().min(1)).max(100).optional(),
      checks: z.array(z.enum(PUBLISHED_SITE_VALIDATION_CHECKS)).min(1).optional(),
      max_pages: z.number().int().min(1).max(100).optional(),
      include_raw: z.boolean().optional(),
      summary: SUMMARY_FORM,
    },
    async ({ published_url, asset_id, page_slugs, checks, max_pages, include_raw, summary }) => {
      try {
        // A failed asset read does not stop the validation; it runs without
        // the unused styles check.
        const asset = asset_id ? await getClient().getAssetById(asset_id).catch(() => null) : null;
        const validation = await runPublishedSiteValidation(
          {
            published_url,
            page_slugs,
            checks,
            max_pages,
            // The summary form never carries the raw worker answer.
            include_raw: summary === true ? false : include_raw,
            preview_url: previewLinkForValidation(asset, published_url),
          },
          runtimeConfig,
        );
        return asSuccess({ validation: summary === true ? validationSummary(validation as Record<string, unknown>) : validation });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_get_stored_validator_runs',
    'Read-only: the Validator runs already stored for one published site. Starts NO validation run and writes nothing (no Airtable, no worker state, no R2). Pass exactly one of site_id (24-character Webflow site id) or published_url (the site\'s published https URL, never a Preview link). Optional at_or_before (ISO date-time, such as 2026-06-01T12:00:00Z): only runs submitted at or before that time count. Optional run_id (a runId from an earlier answer): returns the detail of that run instead of the default. Optional limit (1 to 25, default 10): the number of runs listed, newest first. Result: site_id; stored_run_count; runs, newest first, each with runId, submittedAt, passed, score, totalErrors, workerVersion (null when the stored object does not record it); run, the detail of the chosen run (run_id, else the latest run at or before at_or_before, else the latest) with runId, submittedAt, payloadHash, correlationId, passed, score, totalErrors, summary, scope, workerVersion, failedCategoryDetails, warningCategoryDetails and issues (every finding of those two lists, each with its category, severity, id, message, howToFix, location and details); notes, for example a run_id that matched nothing or a site with no stored run. A run_id that is in the stored list but whose object cannot be read now is an error (STORED_RUN_UNREADABLE, unavailable, not missing): try again; run is never null for it. Runs since 2026-05-27 are read from stored result objects; an older run is not listed. To run the checks again, use template_review_run_published_site_validation, which starts a new run.',
    {
      site_id: z.string().regex(/^[0-9a-fA-F]{24}$/).optional().describe('Webflow site id (24 hex characters). Pass this or published_url, not both.'),
      published_url: z.string().url().optional().describe('Published https URL of the site, never a Preview link. Pass this or site_id, not both.'),
      at_or_before: z.string().min(1).optional().describe('ISO date-time. Only runs submitted at or before it count; the default run is the latest of them.'),
      run_id: z.string().regex(/^[0-9A-Za-z-]+_[A-Za-z0-9]+$/).optional().describe('A runId from the runs list. Returns the detail of that run; at_or_before does not apply.'),
      limit: z.number().int().min(1).max(25).optional().describe('Runs to list, newest first. Default 10.'),
    },
    async ({ site_id, published_url, at_or_before, run_id, limit }) => {
      try {
        return asSuccess(await readStoredValidatorRuns({ site_id, published_url, at_or_before, run_id, limit }, runtimeConfig.storedRuns));
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_assign_self',
    'Reviewer-safe write: assign the current reviewer to a template Asset Version using runtime reviewer identity mapped from the hub account.',
    {
      version_id: z.string().min(1),
      include_record: INCLUDE_RECORD,
    },
    async ({ version_id, include_record }) => {
      try {
        const reviewer = requireResolvedReviewer(getReviewer);
        const actingReviewer = currentReviewerAsCollaborator(getReviewer);

        return asSuccess({
          reviewer: reviewerPayload(reviewer),
          acting_reviewer: actingReviewer,
          updated_version: updatedVersionAnswer(await getClient().assignSelfToVersion(version_id, actingReviewer), ['reviewOwner'], include_record),
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_unassign_self',
    'Reviewer-safe write: clear the 📝Reviewer field only when the selected template Asset Version is currently assigned to the authenticated reviewer.',
    {
      version_id: z.string().min(1),
      include_record: INCLUDE_RECORD,
    },
    async ({ version_id, include_record }) => {
      try {
        const reviewer = requireResolvedReviewer(getReviewer);
        const actingReviewer = currentReviewerAsCollaborator(getReviewer);

        return asSuccess({
          reviewer: reviewerPayload(reviewer),
          acting_reviewer: actingReviewer,
          updated_version: updatedVersionAnswer(await getClient().unassignVersionReviewer(version_id, actingReviewer), ['reviewOwner'], include_record),
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_request_changes',
    'Reviewer-safe write: set a template version to changes-requested and attach reviewer feedback using the authenticated reviewer identity. The result includes post_write_state, read from the record after the write: the status, whether it changed in this call, and whether the feedback was stored and released as sent. Report that, not the write result. A repeat of a call that was already applied is safe: if the version is already Changes Requested and its Review Feedback field holds the same text (and the same improvement areas, when sent), the call writes nothing, sends nothing, and returns already_applied=true with the state of the record as it is now. If the version is already Changes Requested with a different text the call REFUSES (ALREADY_CHANGES_REQUESTED): no status change means the release automation may not run, so the text would be saved but not sent; pass acknowledge_no_status_change=true only after the reviewer accepts that. Two identical calls that run at the same time are joined inside one server instance, so the write and the send happen once; calls that reach different server instances at the same moment are not joined. If Airtable changes the saved text (FEEDBACK_TEXT_CHANGED), the Review Feedback field is restored to its earlier text and read back; the refusal says whether that is confirmed. keep_changed_feedback=true skips the restore.' + POST_WRITE_STATE_FIELDS,
    {
      version_id: z.string().min(1),
      review_feedback: z.string().min(1),
      improvement_areas: z.array(z.string()).optional(),
      acknowledge_no_status_change: z
        .boolean()
        .optional()
        .describe('Opt in per call, only after the reviewer accepted it: send request_changes although the version is already Changes Requested. The status then does not change, the release automation may not run, and the text may be saved but not sent. Default false (refuses).'),
      keep_changed_feedback: z
        .boolean()
        .optional()
        .describe('Opt in per call, only if the reviewer asks: when Airtable changes the saved feedback text, leave the changed text in the field instead of restoring the earlier text. The decision is still refused. Default false (restores).'),
      include_record: INCLUDE_RECORD_WITH_STATE,
    },
    (args) => joinIdenticalRequestChanges(args, async ({ version_id, review_feedback, improvement_areas, acknowledge_no_status_change, keep_changed_feedback, include_record }) => {
      try {
        const reviewer = requireResolvedReviewer(getReviewer);
        const actorEmail = reviewComments ? requireReviewerEmail(getReviewer) : null;
        const actingReviewer = currentReviewerAsCollaborator(getReviewer);
        const assignedVersion = await getClient().requireAssignedVersion(version_id, actingReviewer);
        if (outcomeOfReviewStatus(assignedVersion.reviewStatus) === 'changes_requested' && acknowledge_no_status_change !== true) {
          // A repeat of a call that was already applied (a retry after a timeout): the record holds this text
          // in this status. Nothing is written and nothing is sent; the answer is the record as it is now.
          const stored = assignedVersion.reviewFeedback;
          const sameText = typeof stored === 'string' && stored.trim().length > 0 && findFeedbackTextChange(review_feedback, stored) === null;
          const sameAreas = improvement_areas === undefined || sameStringSet(improvement_areas, assignedVersion.improvementAreas);
          if (sameText && sameAreas) {
            const state = await readPostWriteState((id) => getClient().getScopedVersion(id), version_id, {
              statusBefore: assignedVersion.reviewStatus ?? null,
              expectStatusChange: false,
              sentFeedback: review_feedback,
              // No write started in this call, so every released comment of the thread is compared.
              startedAt: new Date(0),
              ...readCommentsAfterWrite(version_id, actorEmail),
            });
            return asSuccess({
              reviewer: reviewerPayload(reviewer),
              acting_reviewer: actingReviewer,
              already_applied: true,
              wrote: false,
              sent: false,
              note: `No write and no send in this call: the version is already ${assignedVersion.reviewStatus} and its Review Feedback field holds this text. post_write_state is the record as it is now. feedback.released_snapshot_matches_sent says whether a released comment of the thread holds this text; released_at is the newest release in the thread, not proof of when this text went out.`,
              updated_version: updatedVersionAnswer(assignedVersion, [], include_record),
              post_write_state: state.status === 'ok' ? { ...state, note: 'No write was made in this call. Read from the record as it is now.' } : { ...state, note: 'No write was made in this call. The read of the current record failed; read the version again.' },
            });
          }
          throw new AirtableClientError(
            'ALREADY_CHANGES_REQUESTED',
            `This version is already ${assignedVersion.reviewStatus}. A request_changes call changes no status, so the release automation may not run: the text would be saved in the Review Feedback field but not sent to the creator. Nothing was written. To send feedback on a version that is already in this status, use template_review_release_feedback after the reviewer asked for that send, or pass acknowledge_no_status_change=true after the reviewer accepts that the text may not be sent.`,
            409,
            { version_id, review_status: assignedVersion.reviewStatus ?? null },
          );
        }
        // Read before the write, so the email recipient never costs a saved status.
        const noticeAsset = reviewComments ? (await getClient().getScopedVersion(version_id)).asset : undefined;
        const writeStartedAt = new Date();
        const updatedVersion = await getClient().updateVersionReview(version_id, {
          review_owner: { id: reviewer.airtableCollaboratorId },
          review_status: '📤Changes Requested',
          review_feedback,
          improvement_areas,
          previous_feedback: { review_feedback: assignedVersion.reviewFeedback ?? null },
          ...(keep_changed_feedback === true ? { keep_changed_feedback: true } : {}),
        });
        return asSuccess({
          reviewer: reviewerPayload(reviewer),
          acting_reviewer: actingReviewer,
          updated_version: updatedVersionAnswer(updatedVersion, changedFields({ review_owner: true, review_status: true, review_feedback, improvement_areas }, VERSION_ARG_FIELDS), include_record),
          ...(reviewComments && actorEmail
            ? { review_comments: await sendDecisionFeedback('template_review_request_changes', reviewComments, version_id, assignedVersion.assetId, actorEmail, review_feedback, templateReleaseNotice(noticeAsset, assignedVersion.versionNumber, 'changes_requested'), templateDecisionSummary(updatedVersion, 'changes_requested')) }
            : {}),
          post_write_state: await readPostWriteState((id) => getClient().getScopedVersion(id), version_id, {
            statusBefore: assignedVersion.reviewStatus ?? null,
            sentFeedback: review_feedback,
            startedAt: writeStartedAt,
            ...readCommentsAfterWrite(version_id, actorEmail),
          }),
        });
      } catch (error) {
        return asError(error);
      }
    }),
  );

  server.tool(
    'template_review_set_review_status',
    'Reviewer-safe write: set a reviewer-controlled template review status after ownership has been established through self-assignment. The name may be given without its emoji. The result includes post_write_state, read from the record after the write: review_status, review_status_before and review_status_changed show the status that is stored now, plus asset_marketplace_status, publishing_progress and new_asset. It has no feedback part, because this call sends no feedback. If the read after the write fails, the write was made and post_write_state says unavailable.',
    {
      version_id: z.string().min(1),
      review_status: z
        .string()
        .min(1)
        .describe(`One of ${REVIEWER_CONTROLLED_STATUS_OPTIONS.join(', ')}. The name without its emoji is accepted (for example "In Review"), in any letter case.`),
      include_record: INCLUDE_RECORD_WITH_STATE,
    },
    async ({ version_id, review_status: requestedStatus, include_record }) => {
      try {
        const review_status = resolveReviewerControlledStatus(requestedStatus);
        const reviewer = requireResolvedReviewer(getReviewer);
        const actingReviewer = currentReviewerAsCollaborator(getReviewer);
        const assignedBefore = await getClient().requireAssignedVersion(version_id, actingReviewer);
        const updatedVersion = await getClient().updateVersionReview(version_id, {
          review_owner: { id: reviewer.airtableCollaboratorId },
          review_status,
        });
        return asSuccess({
          reviewer: reviewerPayload(reviewer),
          acting_reviewer: actingReviewer,
          updated_version: updatedVersionAnswer(updatedVersion, ['reviewOwner', 'reviewStatus'], include_record),
          // A status change alone: the block has no feedback part.
          post_write_state: await readPostWriteState((id) => getClient().getScopedVersion(id), version_id, {
            statusBefore: assignedBefore.reviewStatus ?? null,
            statusOnly: true,
          }),
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_save_agent_feedback',
    'Write only supplemental internal agent notes to 📝Agent Review Feedback for a template Asset Version. Call template_review_get_review_context for this version first. For a comprehensive review, format and validate the text with template_review_format_agent_review_feedback, then save the formatted text.',
    {
      version_id: z.string().min(1),
      agent_review_feedback: z.string().min(1),
      include_record: INCLUDE_RECORD,
    },
    async ({ version_id, agent_review_feedback, include_record }) => {
      try {
        const reviewer = getReviewer();
        const actingReviewer = currentReviewerAsCollaborator(getReviewer);

        return asSuccess({
          ...(reviewer
            ? {
                reviewer: reviewerPayload(reviewer),
                acting_reviewer: actingReviewer,
              }
            : {}),
          updated_version: updatedVersionAnswer(await getClient().updateVersionReview(version_id, { agent_review_feedback }), ['agentReviewFeedback'], include_record),
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_save_draft_feedback',
    'Reviewer-safe write: save text to the Airtable Review Feedback field and Improvement Areas of a template version without changing the review status. The result includes post_write_state, read from the record after the write: whether the stored text equals the text sent, and whether it differs only by Markdown escapes. Review Feedback is the decision message that request_changes, approve, or reject sends; it is NOT a review comment and does not show in the version\'s comment thread. When the reviewer asks for a draft, a draft comment, or a note for the creator and template_review_add_comment is present, use template_review_add_comment instead. If Airtable changes the saved text (FEEDBACK_TEXT_CHANGED), the field is restored to its earlier text and read back, and the refusal says whether that is confirmed; keep_changed_feedback=true skips the restore.' + POST_WRITE_STATE_FIELDS,
    {
      version_id: z.string().min(1),
      review_feedback: z.string().min(1).optional(),
      improvement_areas: z.array(z.string()).optional(),
      keep_changed_feedback: z
        .boolean()
        .optional()
        .describe('Opt in per call, only if the reviewer asks: when Airtable changes the saved feedback text, leave the changed text in the field instead of restoring the earlier text. The decision is still refused. Default false (restores).'),
      include_record: INCLUDE_RECORD_WITH_STATE,
    },
    async ({ version_id, review_feedback, improvement_areas, keep_changed_feedback, include_record }) => {
      try {
        if (review_feedback === undefined && improvement_areas === undefined) {
          throw new AirtableClientError('NO_MUTATION_FIELDS', 'Provide review_feedback, improvement_areas, or both.', 400);
        }
        const reviewer = requireResolvedReviewer(getReviewer);
        const actingReviewer = currentReviewerAsCollaborator(getReviewer);
        const assignedBefore = await getClient().requireAssignedVersion(version_id, actingReviewer);
        const updated_version = await getClient().updateVersionReview(version_id, {
          review_owner: { id: reviewer.airtableCollaboratorId },
          review_feedback,
          improvement_areas,
          previous_feedback: { review_feedback: assignedBefore.reviewFeedback ?? null },
          ...(keep_changed_feedback === true ? { keep_changed_feedback: true } : {}),
        });
        return asSuccess({
          reviewer: reviewerPayload(reviewer),
          acting_reviewer: actingReviewer,
          updated_version: updatedVersionAnswer(updated_version, changedFields({ review_owner: true, review_feedback, improvement_areas }, VERSION_ARG_FIELDS), include_record),
          // A draft sends nothing and must not change the status; the block shows what is stored now.
          post_write_state: await readPostWriteState((id) => getClient().getScopedVersion(id), version_id, {
            statusBefore: assignedBefore.reviewStatus ?? null,
            expectStatusChange: false,
            ...(review_feedback !== undefined ? { sentFeedback: review_feedback } : {}),
          }),
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_get_ticket_thread',
    'Read-only: the Zendesk ticket linked to a template version — subject, status, requester, and the conversation (creator replies and review-team messages), oldest to newest — plus the version\'s review comments when the comments service is configured. Resolves the ticket from the version record (🧘ZD ID), never from an arbitrary ticket ID, and only for versions whose asset is a template. A version with no ticket still returns its review comments. Public comments and released review comments only by default; set include_internal_notes=true to also return private agent notes, drafts, and internal review notes (requires a resolved reviewer identity). Call this before drafting any creator-facing message to see what the creator said and what was already sent. An empty result is not proof that no feedback was sent: thread_status says whether a ticket is linked and readable (no_ticket_linked: there is no ticket to read; zendesk_not_configured: this deployment cannot read tickets; read: it was read), review_comments_status says whether the comments service was read (read_empty: read and no visible comment for this version; no_reviewer_email: not read; error: the read failed; read: read), and empty_note explains an empty answer in words.',
    {
      version_id: z.string().min(1),
      include_internal_notes: z.boolean().default(false),
      limit: z.number().int().min(1).max(100).default(20),
    },
    async ({ version_id, include_internal_notes, limit }) => {
      try {
        if (reviewComments) {
          return asSuccess(await readThreadWithComments(reviewComments, version_id, include_internal_notes, limit));
        }
        const zendesk = requireZendesk(runtimeConfig, 'reads');
        // Private agent notes are reviewer-only: admitted-but-unmapped read sessions get public comments.
        if (include_internal_notes) requireResolvedReviewer(getReviewer);
        const { version } = await getClient().getScopedVersion(version_id);
        const ticketId = requireLinkedTicket(version);
        const thread = await zendesk.getTicketThread(ticketId, { includeInternalNotes: include_internal_notes, limit });
        return asSuccess({
          version_id,
          asset_id: version.assetId,
          version_number: version.versionNumber,
          ticket_url: zendesk.agentTicketUrl(ticketId),
          thread,
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_search_tickets',
    'Read-only Zendesk ticket search. Scoped by default to the Marketplace Review Team group (template and app submission tickets); pass scope="all" only when the reviewer explicitly asks to look outside review tickets (requires a resolved reviewer identity). Combine free text with status, tags, requester email, assignee, and created-date filters. Returns ticket IDs and agent URLs; use template_review_get_ticket_thread (via the version) to read a conversation.',
    {
      query: z.string().optional().describe('Free text or Zendesk search syntax, e.g. a template name or subject:"Template submission".'),
      status: z.enum(['new', 'open', 'pending', 'hold', 'solved', 'closed']).optional(),
      tags: z.array(z.string().regex(ZENDESK_TAG_VALUE)).optional().describe('Plain tag values only, e.g. template_review.'),
      requester_email: z.string().email().optional(),
      assignee_id: z.number().int().positive().optional(),
      created_after: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('YYYY-MM-DD'),
      created_before: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('YYYY-MM-DD'),
      sort_by: z.enum(['updated_at', 'created_at', 'priority', 'status']).optional(),
      sort_order: z.enum(['asc', 'desc']).optional(),
      limit: z.number().int().min(1).max(100).default(25),
      scope: z.enum(['marketplace_review', 'all']).default('marketplace_review'),
    },
    async (params) => {
      try {
        const zendesk = requireZendesk(runtimeConfig, 'reads');
        const scope = params.scope ?? 'marketplace_review';
        // Account-wide search is reviewer-only; admitted-but-unmapped read sessions stay in the review group.
        if (scope === 'all') requireResolvedReviewer(getReviewer);
        rejectScopeOverride(params, scope);
        const result = await zendesk.searchTickets({
          query: params.query,
          status: params.status,
          tags: params.tags,
          requesterEmail: params.requester_email,
          assigneeId: params.assignee_id,
          createdAfter: params.created_after,
          createdBefore: params.created_before,
          sortBy: params.sort_by,
          sortOrder: params.sort_order,
          limit: params.limit ?? 25,
          scope,
        });
        return asSuccess({
          ...result,
          tickets: result.tickets.map((ticket) => ({ ...ticket, ticketUrl: zendesk.agentTicketUrl(ticket.ticketId) })),
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_send_ticket_followup',
    'Reviewer-safe write: post a follow-up comment on the Zendesk ticket linked to a template version. CREATOR-FACING when visibility is "public" — use only when the reviewer explicitly asks to send it (correcting a truncated review email, answering a creator question), and pass confirm_public_reply=true to acknowledge that. Requires the reviewer to own the version (assign_self first). The message is delivered verbatim, rendered from Markdown with HTML escaping; the Airtable composer wrapper does NOT apply on this path, so include a greeting and sign-off. Decisions still go through request_changes / approve_version / reject_version, which send the composed review email.',
    {
      version_id: z.string().min(1),
      message: z.string().min(1),
      visibility: z.enum(['public', 'internal']).default('public'),
      confirm_public_reply: z
        .boolean()
        .default(false)
        .describe('Must be true for visibility="public". Set it only after the reviewer has explicitly approved sending this exact message to the creator.'),
    },
    async ({ version_id, message, visibility, confirm_public_reply }) => {
      try {
        if (visibility === 'public' && confirm_public_reply !== true) {
          throw new ZendeskClientError(
            'PUBLIC_REPLY_CONFIRMATION_REQUIRED',
            'A public follow-up reaches the creator. Pass confirm_public_reply=true only after the reviewer has explicitly approved sending this exact message, or use visibility="internal" for a private note.',
            400,
            { version_id, visibility },
          );
        }
        const zendesk = requireZendesk(runtimeConfig, 'writes');
        const reviewer = requireResolvedReviewer(getReviewer);
        const actingReviewer = currentReviewerAsCollaborator(getReviewer);
        const version = await getClient().requireAssignedVersion(version_id, actingReviewer);
        const ticketId = requireLinkedTicket(version);
        const htmlBody = renderCreatorFacingHtml(message);
        const result = await zendesk.addTicketComment(ticketId, { htmlBody, isPublic: visibility === 'public' });
        return asSuccess({
          reviewer: reviewerPayload(reviewer),
          version_id,
          ticket_id: ticketId,
          ticket_url: zendesk.agentTicketUrl(ticketId),
          ticket_subject: version.zendeskSubject,
          visibility,
          audit_id: result.auditId,
          ticket_status: result.ticketStatus,
          html_body: htmlBody,
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_create_ticket',
    'Reviewer-safe write: open a NEW Zendesk ticket to a template creator (outreach not tied to an existing submission thread — policy notices, relist/delist questions, clarifications). CREATOR-FACING: the message is emailed to the creator, so use only when the reviewer explicitly asks to send it and pass confirm_send=true. The requester is resolved from the template asset\'s creator email (Override, else rollup); requester_email may override it. Ticket lands in the Marketplace Review Team group with a private audit note first, then the public message as an agent update (that is what fires the email); the response reports whether Zendesk recorded the creator notification. This does NOT touch the submission ticket linked on the version — use template_review_send_ticket_followup for that.',
    {
      asset_id: z.string().min(1).optional().describe('Template asset record id. Provide this or version_id.'),
      version_id: z.string().min(1).optional().describe('Template version record id; its asset is used. Provide this or asset_id.'),
      subject: z.string().min(1).max(150),
      message: z.string().min(1).describe('Creator-facing Markdown, delivered verbatim (include greeting and sign-off).'),
      internal_note: z.string().min(1).optional().describe('Private first comment for the team; defaults to a provenance note.'),
      tags: z.array(z.string().regex(ZENDESK_TAG_VALUE)).optional(),
      requester_email: z.string().email().optional().describe('Override the creator email resolved from Airtable.'),
      confirm_send: z
        .boolean()
        .default(false)
        .describe('Must be true. Set it only after the reviewer has explicitly approved sending this exact message to this creator.'),
    },
    async ({ asset_id, version_id, subject, message, internal_note, tags, requester_email, confirm_send }) => {
      try {
        if (confirm_send !== true) {
          throw new ZendeskClientError(
            'SEND_CONFIRMATION_REQUIRED',
            'Creating a ticket emails the creator. Pass confirm_send=true only after the reviewer has explicitly approved sending this exact message to this creator.',
            400,
            { asset_id, version_id },
          );
        }
        if ((asset_id ? 1 : 0) + (version_id ? 1 : 0) !== 1) {
          throw new ZendeskClientError('ASSET_REFERENCE_REQUIRED', 'Provide exactly one of asset_id or version_id.', 400, { asset_id, version_id });
        }
        const zendesk = requireZendesk(runtimeConfig, 'writes');
        const reviewer = requireResolvedReviewer(getReviewer);
        let linkedTicketForHint: string | undefined;
        let asset: Awaited<ReturnType<AirtableClient['getAssetById']>>;
        if (version_id) {
          const scoped = await getClient().getScopedVersion(version_id);
          asset = scoped.asset;
          linkedTicketForHint = scoped.version.zendeskTicketId;
        } else {
          asset = await getClient().getAssetById(asset_id!);
        }
        if (!asset) {
          throw new AirtableClientError('ASSET_NOT_FOUND_OR_OUT_OF_SCOPE', 'Template asset not found in template-review scope.', 404, { asset_id });
        }
        const requesterEmail = requester_email ?? asset.creatorEmail;
        if (!requesterEmail) {
          throw new ZendeskClientError(
            'NO_CREATOR_EMAIL',
            'The template asset has no creator email in Airtable (🎨📧 Creator Email / Override). Pass requester_email explicitly.',
            404,
            { asset_id: asset.assetId },
          );
        }
        const provenance =
          internal_note ??
          `Outbound ticket opened via Template Review MCP by ${reviewer.name ?? reviewer.email ?? reviewer.accountId} for template "${asset.templateName}" (${asset.assetId}).`;
        const publicHtml = renderCreatorFacingHtml(message);
        const externalId = outboundTicketExternalId(asset.assetId, requesterEmail, subject, message);
        const result = await zendesk.createOutboundTicket({
          requesterEmail,
          requesterName: asset.creatorName,
          subject,
          publicHtml,
          internalNoteHtml: renderCreatorFacingHtml(provenance),
          tags: ['template_review_mcp_outbound', ...(tags ?? [])],
          externalId,
        });
        return asSuccess({
          reviewer: reviewerPayload(reviewer),
          asset_id: asset.assetId,
          template_name: asset.templateName,
          requester_email: requesterEmail,
          requester_email_source: requester_email ? 'override' : 'airtable',
          ticket_id: result.ticketId,
          ticket_url: zendesk.agentTicketUrl(result.ticketId),
          external_id: externalId,
          status: result.status,
          group_id: result.groupId,
          brand_id: result.brandId,
          requester_notified: result.requesterNotified,
          steps: result.steps,
          html_body: publicHtml,
          next_step: version_id
            ? `Ask the reviewer whether this new ticket should become the version's linked review ticket (🧘ZD ID), replacing ${linkedTicketForHint ?? 'the current empty link'}. If yes, call template_review_link_version_ticket with version_id, ticket_id=${result.ticketId}, expected_current_ticket_id=${linkedTicketForHint ? `"${linkedTicketForHint}"` : 'null'}, confirm_replace=true. Decision emails for this version will then go to the new ticket.`
            : 'This ticket is not linked to any version. To make it a version\'s review ticket, call template_review_link_version_ticket after the reviewer confirms.',
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_link_version_ticket',
    'Reviewer-safe write: make a Zendesk ticket the linked review ticket (🧘ZD ID) of a template version — typically after template_review_create_ticket, when the reviewer wants the new outbound ticket to replace the submission ticket. Decision emails (request changes / approve / reject) for the version are sent to the linked ticket, so this changes where the creator hears from us. Requires the reviewer to own the version, a fresh-read precondition (expected_current_ticket_id from template_review_get_version; null when empty), and confirm_replace=true after the reviewer has explicitly agreed to the replacement.' + POST_WRITE_STATE_FIELDS,
    {
      version_id: z.string().min(1),
      ticket_id: z.string().regex(/^\d+$/),
      expected_current_ticket_id: z.string().regex(/^\d+$/).nullable().describe('The 🧘ZD ID currently on the version from a fresh read; null if empty. Mismatch fails with VERSION_TICKET_CONFLICT.'),
      confirm_replace: z.boolean().default(false),
    },
    async ({ version_id, ticket_id, expected_current_ticket_id, confirm_replace }) => {
      try {
        if (confirm_replace !== true) {
          throw new ZendeskClientError(
            'REPLACE_CONFIRMATION_REQUIRED',
            'Relinking changes which Zendesk ticket receives this version\'s decision emails. Pass confirm_replace=true only after the reviewer has explicitly agreed.',
            400,
            { version_id, ticket_id },
          );
        }
        const zendesk = requireZendesk(runtimeConfig, 'reads');
        const reviewer = requireResolvedReviewer(getReviewer);
        const actingReviewer = currentReviewerAsCollaborator(getReviewer);
        await getClient().requireAssignedVersion(version_id, actingReviewer);
        const { asset } = await getClient().getScopedVersion(version_id);
        // Never repoint decision emails at a ticket we cannot tie to this creator: it must sit in
        // the Marketplace Review group AND either carry this asset's outbound idempotency key or
        // have the asset's creator as requester.
        const summary = await zendesk.getTicketSummary(ticket_id);
        if (summary.groupId !== zendesk.marketplaceGroupId) {
          throw new ZendeskClientError('ZENDESK_TICKET_OUT_OF_SCOPE', `Ticket ${ticket_id} is not in the Marketplace Review group.`, 403, {
            ticket_id, group_id: summary.groupId, marketplace_group_id: zendesk.marketplaceGroupId,
          });
        }
        const createdForAsset = summary.externalId?.startsWith(`${OUTBOUND_EXTERNAL_ID_PREFIX}${asset.assetId}:`) === true;
        const requesterMatches =
          Boolean(summary.requesterEmail && asset.creatorEmail) && summary.requesterEmail!.toLowerCase() === asset.creatorEmail!.toLowerCase();
        if (!createdForAsset && !requesterMatches) {
          throw new ZendeskClientError(
            'TICKET_CREATOR_MISMATCH',
            `Ticket ${ticket_id} was not created for this asset and its requester does not match the asset's creator email; refusing to relink.`,
            409,
            { ticket_id, asset_id: asset.assetId, ticket_requester_email: summary.requesterEmail, asset_creator_email: asset.creatorEmail ?? null, ticket_external_id: summary.externalId },
          );
        }
        const result = await getClient().setVersionZendeskTicket(version_id, ticket_id, expected_current_ticket_id);
        const post_write_state = await readPostWriteState((id) => getClient().getScopedVersion(id), version_id, {
          ticketBefore: result.previousTicketId,
          expectStatusChange: false,
        });
        return asSuccess({
          reviewer: reviewerPayload(reviewer),
          version_id,
          asset_id: asset.assetId,
          ticket_id,
          ticket_url: zendesk.agentTicketUrl(ticket_id),
          ticket_verified_by: createdForAsset ? 'external_id' : 'requester_email',
          previous_ticket_id: result.previousTicketId,
          changed: result.previousTicketId !== ticket_id,
          version: result.version,
          post_write_state,
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_update_ticket_status',
    'Reviewer-safe write: change the status and tags of the Zendesk ticket linked to a template version, optionally with a PRIVATE internal note. Only on explicit reviewer request. The ticket is resolved from the version record (never an arbitrary ticket ID) and the reviewer must own the version (assign_self first). Requires status_change: { confirmed: true, expected_status: "<status from a fresh template_review_get_ticket_thread read>" }; a changed status fails with ZENDESK_STATUS_CONFLICT. Never posts a public reply — use template_review_send_ticket_followup for creator-facing messages. Setting "solved" triggers Zendesk\'s solved-notification email to the creator.',
    {
      version_id: z.string().min(1),
      status: z.enum(ZENDESK_WRITABLE_STATUSES),
      private_note: z.string().min(1).optional(),
      additional_tags: z.array(z.string().min(1)).optional(),
      remove_tags: z.array(z.string().min(1)).optional(),
      status_change: z.object({ confirmed: z.boolean(), expected_status: z.string().min(1) }).optional(),
    },
    async ({ version_id, status, private_note, additional_tags, remove_tags, status_change }) => {
      try {
        if (!status_change || status_change.confirmed !== true) {
          throw new ZendeskClientError(
            'TICKET_STATUS_CONFIRMATION_REQUIRED',
            'Supply status_change.confirmed=true and status_change.expected_status from a fresh template_review_get_ticket_thread read after an explicit reviewer request to change the ticket status.',
            400,
            { version_id },
          );
        }
        const zendesk = requireZendesk(runtimeConfig, 'writes');
        const reviewer = requireResolvedReviewer(getReviewer);
        const actingReviewer = currentReviewerAsCollaborator(getReviewer);
        const version = await getClient().requireAssignedVersion(version_id, actingReviewer);
        const ticketId = requireLinkedTicket(version);
        const result = await zendesk.updateTicketStatus(ticketId, {
          status,
          expectedStatus: status_change.expected_status,
          privateNote: private_note,
          additionalTags: additional_tags,
          removeTags: remove_tags,
        });
        return asSuccess({
          reviewer: reviewerPayload(reviewer),
          version_id,
          ticket_id: result.ticketId,
          ticket_url: zendesk.agentTicketUrl(result.ticketId),
          previous_status: result.previousStatus,
          status: result.status,
          tags: result.tags,
          audit_id: result.auditId,
          private_note_added: Boolean(private_note?.trim()),
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_set_checklist_items',
    'Reviewer-safe write: check or uncheck individual 📝Review Checklist or 🚀Publishing Checklist items by 1-based index. Only the targeted "[ ]"/"[x]" tokens change; all other checklist text is preserved. Call template_review_get_checklists first, then pass expected_total and each item expected_text from that same read as stale-read guards.',
    {
      version_id: z.string().min(1),
      checklist: z.enum(CHECKLIST_KIND_VALUES),
      items: z
        .array(
          z.object({
            index: z.number().int().min(1),
            checked: z.boolean(),
            expected_text: z.string(),
          }),
        )
        .min(1)
        .max(200),
      expected_total: z.number().int().min(0),
    },
    async ({ version_id, checklist, items, expected_total }) => {
      try {
        const reviewer = requireResolvedReviewer(getReviewer);
        const actingReviewer = currentReviewerAsCollaborator(getReviewer);
        await getClient().requireAssignedVersion(version_id, actingReviewer);
        return asSuccess({
          reviewer: reviewerPayload(reviewer),
          acting_reviewer: actingReviewer,
          result: await getClient().setVersionChecklistItems(version_id, {
            checklist,
            items: items.map(({ index, checked, expected_text }) => ({
              index,
              checked,
              expectedText: expected_text,
            })),
            expected_total,
            review_owner: { id: reviewer.airtableCollaboratorId },
          }),
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_search_assets',
    'Search template assets by name so reviewers can find a specific submission without reading a broad queue slice.',
    {
      query: z.string().min(1),
      mode: z.enum(['contains', 'exact']).optional(),
      limit: z.number().int().min(1).max(100).optional(),
    },
    async ({ query, mode, limit }) => {
      try {
        const records = await getClient().searchAssetsByName(query, {
          mode,
          limit: limit ?? 25,
        });
        return asSuccess({
          query,
          mode: mode ?? 'contains',
          count: records.length,
          records,
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_search_versions',
    'Search template Asset Versions by asset name so reviewers can locate review cycles for a specific submission directly.',
    {
      query: z.string().min(1),
      mode: z.enum(['contains', 'exact']).optional(),
      asset_limit: z.number().int().min(1).max(50).optional(),
      versions_per_asset_limit: z.number().int().min(1).max(100).optional(),
    },
    async ({ query, mode, asset_limit, versions_per_asset_limit }) => {
      try {
        return asSuccess({
          query,
          mode: mode ?? 'contains',
          ...(await (async () => {
            const matches = await getClient().searchVersionsByAssetName(query, {
              mode,
              assetLimit: asset_limit ?? 10,
              versionsPerAssetLimit: versions_per_asset_limit ?? 25,
            });
            return {
              asset_count: matches.length,
              version_count: matches.reduce((total, match) => total + match.versions.length, 0),
              matches,
            };
          })()),
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.registerTool(
    'template_review_observe_handoff',
    { description: 'Read one exact linked template asset/version and return minimized status evidence and the next inspection action. Does not prove a webhook, infer a processing deadline, send messages, or change review status. Missing evidence is never permission to resubmit.',
    inputSchema: templateHandoffRequestSchema,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } },
    async (input) => {
      try {
        return asSuccess(await observeTemplateHandoff(getClient(), input, { observedAt: new Date().toISOString() }));
      } catch {
        // Never expose source error details, raw IDs, or authentication material.
        return jsonContent({ ok: false, error: { code: 'HANDOFF_OBSERVATION_UNAVAILABLE' } }, true);
      }
    },
  );

  server.tool(
    'template_review_get_asset',
    'Get one template review payload by asset_id, including version history.',
    {
      asset_id: z.string().min(1),
      versions_limit: z.number().int().min(1).max(500).optional(),
      summary: SUMMARY_FORM,
    },
    async ({ asset_id, versions_limit, summary }) => {
      try {
        const client = getClient();
        const asset = await client.getAssetById(asset_id);
        if (!asset) {
          throw new AirtableClientError('ASSET_NOT_FOUND_OR_OUT_OF_SCOPE', 'Template asset not found in template-review scope.', 404, {
            asset_id,
          });
        }
        const versions = await client.listVersionsForAsset(asset_id, versions_limit ?? 100);
        if (summary === true) {
          return asSuccess({
            asset,
            versions: versions.map(versionRow),
            summary: true,
            note: 'Summary form: each version has no rawFields, and a long text (feedback, checklist) is given as its length (<field>Chars). Use template_review_get_version for one full version.',
          });
        }
        return asSuccess({ asset, versions });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_list_versions',
    'List all versions for a template asset.',
    {
      asset_id: z.string().min(1),
      limit: z.number().int().min(1).max(500).optional(),
    },
    async ({ asset_id, limit }) => {
      try {
        const versions = await getClient().listVersionsForAsset(asset_id, limit ?? 100);
        return asSuccess({ asset_id, count: versions.length, versions });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_get_version',
    'Get one template version record by version_id. compact=true returns a small triage form (status, owner, decision, feedback snapshot, release dates); the default answer is the full record.',
    {
      version_id: z.string().min(1),
      compact: COMPACT_FORM,
    },
    async ({ version_id, compact }) => {
      try {
        const version = await getClient().getVersionById(version_id);
        if (!version) {
          throw new AirtableClientError('VERSION_NOT_FOUND', 'Template version not found.', 404, {
            version_id,
          });
        }
        return asSuccess({ version: compact === true ? compactVersion(version) : version });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_list_releases',
    'List available Asset Release records reviewers can link to approved template versions.',
    {
      limit: z.number().int().min(1).max(500).optional(),
    },
    async ({ limit }) => {
      try {
        const releases = await getClient().listReleases(limit ?? 100);
        return asSuccess({
          count: releases.length,
          releases,
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_get_field_map',
    'Return the template review Airtable field map with confirmed and pending mappings, and select_choices: the options of every single and multiple select field of the Assets, Asset Versions and Asset Releases tables (field name, field id, choices with ids and names), read from the Airtable base schema at run time and cached for ten minutes. That is where the reject_reason choices come from (table versions, field 🚩Rejection Reason). If Airtable refuses the base schema read or the read fails, select_choices is {status: "unavailable", reason, message, airtable_error: {type, message}} and the field map is still returned; reason is missing_scope only when Airtable\'s own error says a scope is missing, otherwise it names the Airtable error type (for example airtable_<error type in lower case>); the choices are not kept in this server.',
    {},
    async () => asSuccess({ ...TEMPLATE_REVIEW_FIELD_MAP, select_choices: await getClient().readSelectChoices() }),
  );

  server.tool(
    'template_review_get_metrics',
    'Return compact marketplace template review metrics for a recent date window: submissions and decisions for the whole team. It has no comment counts and no per-reviewer comment figures; for those use template_review_comment_metrics.',
    {
      days: z.number().int().min(1).max(90).optional(),
      end_date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
    },
    async ({ days, end_date }) => {
      try {
        return asSuccess({
          metrics: await getClient().getMarketplaceMetrics({
            days,
            end_date,
          }),
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_assign_reviewer',
    'Admin/operator write: assign or clear the 📝Reviewer collaborator on a template Asset Version without changing any other review fields.',
    {
      version_id: z.string().min(1),
      review_owner: z.union([z.string().min(1).describe('Airtable collaborator id for the reviewer.'), z.object({ id: z.string().min(1) }), z.null()]),
      include_record: INCLUDE_RECORD,
    },
    async ({ version_id, review_owner, include_record }) => {
      try {
        const reviewer = getReviewer();
        if (reviewer) {
          assertReviewerScopedReviewOwner(review_owner, reviewer);
          const actingReviewer = currentReviewerAsCollaborator(getReviewer);
          const updated = review_owner === null ? await getClient().unassignVersionReviewer(version_id, actingReviewer) : await getClient().assignSelfToVersion(version_id, actingReviewer);
          return asSuccess({
            reviewer: reviewerPayload(reviewer),
            acting_reviewer: actingReviewer,
            updated_version: updatedVersionAnswer(updated, ['reviewOwner'], include_record),
          });
        }

        return asSuccess({
          updated_version: updatedVersionAnswer(await getClient().assignVersionReviewer(version_id, { review_owner }), ['reviewOwner'], include_record),
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_complete_publishing',
    'Attach a release to a template version and optionally approve it. With approve_version=true the identity gate applies exactly as for template_review_approve_version (IDENTITY_PASS_REQUIRED, IDENTITY_SERVICE_DOWN, IDENTITY_SERVICE_CONFIG_ERROR, IDENTITY_NO_PRIMARY_EMAIL, IDENTITY_CREATOR_LOOKUP_FAILED in enforce mode). For a New Asset (never live) it REFUSES with PRIMARY_TAG_MISSING, before any write, when the Airtable asset field \"Tags (Primary; 🏗️ only)\" is empty; the reviewer must set it (template_review_update_asset_metadata with primary_tag, the tag that the reviewer chose), then retry (an asset that has been live is not refused). With approve_version=true, a New Asset (never live) with unfinished publishing steps is REFUSED with PUBLISHING_INCOMPLETE (same rule as template_review_approve_version; this call\'s own release, mark_all_publishing_items and mrp_id_overwrite count as done); pass acknowledge_unfinished_publishing=true only when the reviewer has accepted that gap. The refusal names the signal that decided New Asset. By default the 🚀Publishing Checklist is left untouched — set mark_all_publishing_items only when every publishing step really was completed, or use template_review_set_checklist_items for per-item accuracy.' + POST_WRITE_STATE_FIELDS,
    {
      version_id: z.string().min(1),
      release_record_id: z.string().optional(),
      release_date_local: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
      time_zone: z.string().optional(),
      approve_version: z.boolean().optional(),
      mrp_id_overwrite: z.string().optional(),
      mark_all_publishing_items: z.boolean().optional(),
      acknowledge_unfinished_publishing: z
        .boolean()
        .optional()
        .describe('Only used with approve_version=true. Opt in per call, only after the reviewer accepted, in this conversation, approving with the listed steps open. Never set it to get past a refusal on your own. Default false (refuses).'),
      include_record: INCLUDE_RECORD_WITH_STATE,
    },
    async ({ version_id, release_record_id, release_date_local, time_zone, approve_version, mrp_id_overwrite, mark_all_publishing_items, acknowledge_unfinished_publishing, include_record }) => {
      try {
        if (!release_record_id && !release_date_local && !time_zone) {
          throw new AirtableClientError('MISSING_RELEASE_SELECTOR', 'Provide release_record_id, release_date_local, or time_zone so the publishing workflow can resolve a release.', 400);
        }

        const reviewer = requireResolvedReviewer(getReviewer);
        const actingReviewer = currentReviewerAsCollaborator(getReviewer);
        const client = getClient();
        await client.requireAssignedVersion(version_id, actingReviewer);

        // Same rule as approve_version: a New Asset is not approved with publishing steps open. This call attaches
        // a release itself, and writes the Template ID / checks the items when it is asked to, so those are not gaps.
        const scoped = await client.getScopedVersion(version_id);
        assertPrimaryTagSet(scoped.asset, version_id);
        if (approve_version === true) {
          await assertIdentityGate({ ...identityGateInput(scoped.asset), versionId: version_id, logger: runtimeConfig.identityGate?.logger });
          const publishingGap = findPublishingGap(scoped.version, scoped.asset, release_record_id, {
            release: true,
            templateId: typeof mrp_id_overwrite === 'string' && /^[0-9a-f]{24}$/i.test(mrp_id_overwrite.trim()),
            allChecklistItems: mark_all_publishing_items === true,
          });
          if (publishingGap.missing.length > 0 && acknowledge_unfinished_publishing !== true) {
            throw new AirtableClientError(
              'PUBLISHING_INCOMPLETE',
              `This New Asset (${publishingGap.new_asset_detection.signal}) has unfinished publishing steps. Approving it can trigger an Airtable error status. Nothing was written. Finish the steps, or pass acknowledge_unfinished_publishing=true after the reviewer accepts the gap.`,
              409,
              { version_id, missing: publishingGap.missing, new_asset_detection: publishingGap.new_asset_detection },
            );
          }
        }

        const result = await client.completePublishing(version_id, {
          release_record_id,
          release_date_local,
          time_zone,
          approve_version,
          mrp_id_overwrite,
          mark_all_publishing_items,
          review_owner: { id: reviewer.airtableCollaboratorId },
        });

        return asSuccess({
          reviewer: reviewerPayload(reviewer),
          acting_reviewer: actingReviewer,
          // The release is always attached; the other fields change only when the call asks for them.
          updated_version: updatedVersionAnswer(
            result.updatedVersion,
            changedFields(
              { review_owner: true, release_record_id: true, review_status: approve_version === true ? true : undefined, mrp_id_overwrite, mark_all_publishing_items: mark_all_publishing_items === true ? true : undefined },
              VERSION_ARG_FIELDS,
            ),
            include_record,
          ),
          updated_asset: updatedAssetAnswer(result.updatedAsset, mrp_id_overwrite !== undefined ? ['mrpIdOverride'] : [], include_record),
          resolved_release: result.resolvedRelease,
          resolved_local_date: result.resolvedLocalDate,
          ...(approve_version === true
            ? { post_write_state: await readPostWriteState((id) => getClient().getScopedVersion(id), version_id, {}) }
            : {}),
          support: TEMPLATE_REVIEW_FIELD_MAP.writeSupport.publishingCompletion,
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_update_asset_metadata',
    'Update confirmed writable template asset fields. primary_tag sets the Airtable asset field "Tags (Primary; 🏗️ only)", the field that a PRIMARY_TAG_MISSING refusal names: send a tag name (for example the category group of the template) or a Tags record id. The value is checked against the Tags table before any write; a value that is not an Active template tag is REFUSED with PRIMARY_TAG_UNKNOWN and the list of valid names, and nothing in the call is written. Set primary_tag only when the reviewer named the tag or confirmed your suggestion; a sync job copies it to the public listing.',
    {
      asset_id: z.string().min(1),
      template_name: z.string().optional(),
      description: z.string().optional(),
      description_short: z.string().optional(),
      description_long_html: z.string().optional(),
      website_url: z.string().optional(),
      preview_site_url: z.string().optional(),
      thumbnail_image_url: z.union([z.string().url(), z.null()]).optional(),
      thumbnail_image_secondary_urls: z.array(z.string().url()).optional(),
      carousel_image_urls: z.array(z.string().url()).optional(),
      primary_tag: z
        .string()
        .min(1)
        .optional()
        .describe('Primary tag for the Airtable field "Tags (Primary; 🏗️ only)": a tag name from the Tags table (case ignored) or a Tags record id.'),
    },
    async ({ asset_id, primary_tag, ...input }) => {
      try {
        const client = getClient();
        // The tag check runs before the write, so a refused tag writes none of the other fields.
        const tag = primary_tag === undefined ? undefined : await client.resolvePrimaryTag(primary_tag);
        const updated = await client.updateAssetMetadata(asset_id, tag ? { ...input, primary_tag_id: tag.id } : input);
        return asSuccess({
          updated_asset: updated,
          ...(tag ? { primary_tag: tag } : {}),
          support: TEMPLATE_REVIEW_FIELD_MAP.writeSupport.assetMetadata,
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_update_asset_publishing',
    'Update confirmed asset-side publishing override fields for a template.',
    {
      asset_id: z.string().min(1),
      mrp_id_overwrite: z.string().optional(),
    },
    async ({ asset_id, mrp_id_overwrite }) => {
      try {
        const updated = await getClient().updateAssetPublishing(asset_id, {
          mrp_id_overwrite,
        });
        return asSuccess({
          updated_asset: updated,
          support: TEMPLATE_REVIEW_FIELD_MAP.writeSupport.assetPublishing,
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_update_version_review',
    'Update template version review fields that are confirmed writable in Airtable. reject_reason: ' + REJECT_REASON_SOURCE + ' The result includes post_write_state, read from the record after the write, and only the parts that apply to what this call wrote: the status parts always, the feedback parts only for a feedback field that was sent (a second feedback field gets its own part under post_write_state.rejection_feedback), and the release of feedback only when a status was written. The earlier status is known only when the caller is a mapped reviewer or a feedback field was sent (otherwise review_status_before and review_status_changed are null). If the read after the write fails, the write was made and post_write_state says unavailable. If Airtable changes the saved feedback text (FEEDBACK_TEXT_CHANGED), the field is restored to its earlier text and read back, and the refusal says whether that is confirmed; keep_changed_feedback=true skips the restore. When review_feedback or rejection_feedback is sent, the earlier text is read first; if that read fails the call REFUSES with EARLIER_FEEDBACK_UNREADABLE and writes nothing (an empty field is not a failed read).' + POST_WRITE_STATE_FIELDS,
    {
      version_id: z.string().min(1),
      review_owner: z.unknown().optional(),
      review_status: z.string().optional(),
      quality_rating: z.string().optional(),
      improvement_areas: z.array(z.string()).optional(),
      review_feedback: z.string().optional(),
      release_record_id: z.string().optional(),
      reject_reason: z.string().optional().describe(REJECT_REASON_PARAM),
      rejection_feedback: z.string().optional(),
      agent_review_feedback: z.string().optional(),
      keep_changed_feedback: z
        .boolean()
        .optional()
        .describe('Opt in per call, only if the reviewer asks: when Airtable changes the saved feedback text, leave the changed text in the field instead of restoring the earlier text. The write is still refused. Default false (restores).'),
      include_record: INCLUDE_RECORD_WITH_STATE,
    },
    async ({ version_id, review_owner, review_status, quality_rating, improvement_areas, review_feedback, release_record_id, reject_reason, rejection_feedback, agent_review_feedback, keep_changed_feedback, include_record }) => {
      try {
        const reviewer = getReviewer();
        const actingReviewer = currentReviewerAsCollaborator(getReviewer);
        let assignedBefore: Awaited<ReturnType<AirtableClient['requireAssignedVersion']>> | undefined;
        if (reviewer) {
          assertReviewerScopedReviewOwner(review_owner, reviewer);
          assignedBefore = await getClient().requireAssignedVersion(version_id, actingReviewer);
        }
        const hasReviewerScopedMutation = [review_status, quality_rating, improvement_areas, review_feedback, release_record_id, reject_reason, rejection_feedback, agent_review_feedback].some(
          (value) => value !== undefined,
        );
        const rejectReasonCheck = reject_reason !== undefined ? await checkRejectReasonBeforeWrite(getClient(), reject_reason) : undefined;

        // The earlier text is read before the write, so a changed save can be put back.
        let previousFeedback: Awaited<ReturnType<AirtableClient['getScopedVersion']>>['version'] | undefined;
        if (review_feedback !== undefined || rejection_feedback !== undefined) {
          try {
            previousFeedback = (await getClient().getScopedVersion(version_id)).version;
          } catch (error) {
            // Without the earlier text a changed save cannot be put back, so nothing is written. An empty field is
            // not a failed read: it comes back as a version without text.
            throw new AirtableClientError(
              'EARLIER_FEEDBACK_UNREADABLE',
              `The earlier feedback text of this version could not be read (${error instanceof Error ? error.message : String(error)}), so a restore would not be possible if Airtable changes the saved text. Nothing was written. Try again.`,
              502,
              { version_id },
            );
          }
        }
        const writeStartedAt = new Date();
        const updatedVersion = await getClient().updateVersionReview(version_id, {
          review_owner: reviewer && hasReviewerScopedMutation ? { id: reviewer.airtableCollaboratorId } : review_owner,
          review_status,
          quality_rating,
          improvement_areas,
          review_feedback,
          release_record_id,
          reject_reason,
          rejection_feedback,
          agent_review_feedback,
          ...(previousFeedback
            ? {
                previous_feedback: {
                  ...(review_feedback !== undefined ? { review_feedback: previousFeedback.reviewFeedback ?? null } : {}),
                  ...(rejection_feedback !== undefined ? { rejection_feedback: previousFeedback.rejectionFeedback ?? null } : {}),
                },
              }
            : {}),
          ...(keep_changed_feedback === true ? { keep_changed_feedback: true } : {}),
        });
        // The block holds only what this call wrote: the status part is always read; a feedback part appears only for
        // a feedback field that was sent; the release of feedback is tracked only when a status was written (the
        // automation releases feedback on a decision status). The status before is known only when a version was read first.
        const stateContext = {
          statusBefore: previousFeedback?.reviewStatus ?? assignedBefore?.reviewStatus ?? null,
          startedAt: writeStartedAt,
          expectStatusChange: review_status !== undefined,
          statusOnly: review_feedback === undefined && rejection_feedback === undefined,
          ...(review_status !== undefined ? readCommentsAfterWrite(version_id, reviewer?.email ?? null) : {}),
        };
        const readState = (extra: Parameters<typeof readPostWriteState>[2]) =>
          readPostWriteState((id) => getClient().getScopedVersion(id), version_id, { ...stateContext, ...extra });
        const rejectionOnly = { sentFeedbackField: 'rejection_feedback' as const };
        const post_write_state = await readState(
          review_feedback !== undefined
            ? { sentFeedback: review_feedback }
            : rejection_feedback !== undefined
              ? { sentFeedback: rejection_feedback, ...rejectionOnly }
              : {},
        );
        // Both feedback fields in one call: the block covers review_feedback, and the second field gets its own part.
        const rejectionPart = review_feedback !== undefined && rejection_feedback !== undefined ? await readState({ sentFeedback: rejection_feedback, ...rejectionOnly }) : null;
        return asSuccess({
          ...(reviewer
            ? {
                reviewer: reviewerPayload(reviewer),
                acting_reviewer: actingReviewer,
              }
            : {}),
          updated_version: updatedVersionAnswer(
            updatedVersion,
            changedFields(
              { review_owner: reviewer && hasReviewerScopedMutation ? true : review_owner, review_status, quality_rating, improvement_areas, review_feedback, release_record_id, reject_reason, rejection_feedback, agent_review_feedback },
              VERSION_ARG_FIELDS,
            ),
            include_record,
          ),
          ...(rejectReasonCheck ? { reject_reason_check: rejectReasonCheck } : {}),
          // A failed second read stays visible under rejection_feedback, so a partial check never looks fully successful.
          post_write_state: rejectionPart
            ? { ...post_write_state, rejection_feedback: rejectionPart.status === 'ok' ? rejectionPart.feedback : rejectionPart }
            : post_write_state,
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_approve_version',
    'Approve a template version. When the identity gate is in enforce mode it REFUSES, before any write, with IDENTITY_PASS_REQUIRED when the creator profile was made on or after the gate start date and its email has no identity pass; with IDENTITY_SERVICE_DOWN ("try again later") when the verification service is down or times out (default setting refuse; allow_and_log allows and logs instead); with IDENTITY_SERVICE_CONFIG_ERROR when the service answered a 4xx (configuration problem, always refused); and with IDENTITY_NO_PRIMARY_EMAIL when the creator was made on or after the start date and has no primary email (staff must link a Primary 📧Emails record that belongs to this creator only); and with IDENTITY_CREATOR_LOOKUP_FAILED when the creator record cannot be read. Shadow mode only logs a would-refuse line. Check identityVerification in template_review_get_review_context first. For a New Asset (never live) it REFUSES with PRIMARY_TAG_MISSING, before any write, when the Airtable asset field \"Tags (Primary; 🏗️ only)\" is empty; the reviewer must set it (template_review_update_asset_metadata with primary_tag, the tag that the reviewer chose), then retry (an asset that has been live is not refused). Before you call it for a new template, read template_review_get_checklists and check the 🚀Publishing Checklist. It has no feedback parameter: it emails what is in the Review Feedback field, so save the message with template_review_save_draft_feedback first. Reports unchecked 📝Review Checklist items as a non-blocking warning; use template_review_set_checklist_items to record checklist progress. For a New Asset (never live) it REFUSES with PUBLISHING_INCOMPLETE and lists what is missing (unchecked 🚀Publishing Checklist items, no Template ID, no linked release); pass acknowledge_unfinished_publishing=true only when the reviewer has accepted that gap. An Airtable automation can set an error status when publishing steps are not done, so the result includes post_write_state, read from the record after the write: report that, not the write result.' + POST_WRITE_STATE_FIELDS,
    {
      version_id: z.string().min(1),
      release_record_id: z.string().optional(),
      acknowledge_unfinished_publishing: z
        .boolean()
        .optional()
        .describe('Opt in per call, only after the reviewer accepted, in this conversation, approving with the listed steps open. Never set it to get past a refusal on your own. Default false (refuses).'),
      include_record: INCLUDE_RECORD_WITH_STATE,
    },
    async ({ version_id, release_record_id, acknowledge_unfinished_publishing, include_record }) => {
      try {
        const reviewer = requireResolvedReviewer(getReviewer);
        const actingReviewer = currentReviewerAsCollaborator(getReviewer);
        const actorEmail = reviewComments ? requireReviewerEmail(getReviewer) : null;
        const assignedVersion = await getClient().requireAssignedVersion(version_id, actingReviewer);
        // Read before the write: the email recipient and the publishing guard never cost a saved status.
        const scoped = await getClient().getScopedVersion(version_id);
        const noticeAsset = reviewComments ? scoped.asset : undefined;
        assertPrimaryTagSet(scoped.asset, version_id);
        await assertIdentityGate({ ...identityGateInput(scoped.asset), versionId: version_id, logger: runtimeConfig.identityGate?.logger });
        const publishingGap = findPublishingGap(scoped.version, scoped.asset, release_record_id);
        if (publishingGap.missing.length > 0 && acknowledge_unfinished_publishing !== true) {
          throw new AirtableClientError(
            'PUBLISHING_INCOMPLETE',
            `This New Asset (${publishingGap.new_asset_detection.signal}) has unfinished publishing steps. Approving it can trigger an Airtable error status and sends nothing to the creator. Nothing was written. Finish the steps, or pass acknowledge_unfinished_publishing=true after the reviewer accepts the gap.`,
            409,
            { version_id, missing: publishingGap.missing, new_asset_detection: publishingGap.new_asset_detection },
          );
        }
        const updatedVersion = await getClient().updateVersionReview(version_id, {
          review_owner: { id: reviewer.airtableCollaboratorId },
          review_status: '✅Approved',
          release_record_id,
        });
        return asSuccess({
          reviewer: reviewerPayload(reviewer),
          acting_reviewer: actingReviewer,
          // Advisory only. Express reviews intentionally skip items, so "all checked"
          // is not the correct gate and approval must not be blocked on it.
          warnings: [
            ...reviewChecklistWarnings(assignedVersion),
            ...(publishingGap.missing.length > 0 ? ['Approved with unfinished publishing steps (acknowledge_unfinished_publishing=true): ' + publishingGap.missing.join(' ')] : []),
          ],
          updated_version: updatedVersionAnswer(updatedVersion, changedFields({ review_owner: true, review_status: true, release_record_id }, VERSION_ARG_FIELDS), include_record),
          ...(reviewComments && actorEmail
            ? { review_comments: await sendDecisionFeedback('template_review_approve_version', reviewComments, version_id, assignedVersion.assetId, actorEmail, undefined, templateReleaseNotice(noticeAsset, assignedVersion.versionNumber, 'approved'), templateDecisionSummary(updatedVersion, 'approved')) }
            : {}),
          post_write_state: await readPostWriteState((id) => getClient().getScopedVersion(id), version_id, { statusBefore: scoped.version.reviewStatus ?? null }),
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_reject_version',
    'Reject a template version with reason and reviewer feedback. reject_reason must be one of the Rejection Reason options. ' + REJECT_REASON_SOURCE + ' The result includes post_write_state, read from the record after the write (status, whether it changed, whether the feedback was stored and released as sent): report that, not the write result. If Airtable changes the saved feedback text (FEEDBACK_TEXT_CHANGED), the field is restored to its earlier text and read back, and the refusal says whether that is confirmed; keep_changed_feedback=true skips the restore.' + POST_WRITE_STATE_FIELDS,
    {
      version_id: z.string().min(1),
      reject_reason: z.string().min(1).describe(REJECT_REASON_PARAM),
      rejection_feedback: z.string().min(1),
      keep_changed_feedback: z
        .boolean()
        .optional()
        .describe('Opt in per call, only if the reviewer asks: when Airtable changes the saved feedback text, leave the changed text in the field instead of restoring the earlier text. The decision is still refused. Default false (restores).'),
      include_record: INCLUDE_RECORD_WITH_STATE,
    },
    async ({ version_id, reject_reason, rejection_feedback, keep_changed_feedback, include_record }) => {
      try {
        const reviewer = requireResolvedReviewer(getReviewer);
        const actorEmail = reviewComments ? requireReviewerEmail(getReviewer) : null;
        const actingReviewer = currentReviewerAsCollaborator(getReviewer);
        const assignedVersion = await getClient().requireAssignedVersion(version_id, actingReviewer);
        const rejectReasonCheck = await checkRejectReasonBeforeWrite(getClient(), reject_reason);
        // Read before the write, so the email recipient never costs a saved status.
        const noticeAsset = reviewComments ? (await getClient().getScopedVersion(version_id)).asset : undefined;
        const writeStartedAt = new Date();
        const updatedVersion = await getClient().updateVersionReview(version_id, {
          review_owner: { id: reviewer.airtableCollaboratorId },
          review_status: '❌Rejected',
          reject_reason,
          rejection_feedback,
          previous_feedback: { rejection_feedback: assignedVersion.rejectionFeedback ?? null },
          ...(keep_changed_feedback === true ? { keep_changed_feedback: true } : {}),
        });
        return asSuccess({
          reviewer: reviewerPayload(reviewer),
          acting_reviewer: actingReviewer,
          updated_version: updatedVersionAnswer(updatedVersion, ['reviewOwner', 'reviewStatus', 'rejectReason', 'rejectionFeedback'], include_record),
          reject_reason_check: rejectReasonCheck,
          ...(reviewComments && actorEmail
            ? { review_comments: await sendDecisionFeedback('template_review_reject_version', reviewComments, version_id, assignedVersion.assetId, actorEmail, rejection_feedback, templateReleaseNotice(noticeAsset, assignedVersion.versionNumber, 'rejected'), templateDecisionSummary(updatedVersion, 'rejected')) }
            : {}),
          post_write_state: await readPostWriteState((id) => getClient().getScopedVersion(id), version_id, {
            statusBefore: assignedVersion.reviewStatus ?? null,
            sentFeedback: rejection_feedback,
            sentFeedbackField: 'rejection_feedback',
            startedAt: writeStartedAt,
            ...readCommentsAfterWrite(version_id, actorEmail),
          }),
        });
      } catch (error) {
        return asError(error);
      }
    },
  );
}
