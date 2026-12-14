/**
 * Short answers for write tools and the summary form of the large read tools.
 *
 * A version record carries `rawFields`: every Airtable field of the record, with the long texts a second time.
 * A write tool that returns the record sends about 20 KB that the caller did not ask for. The write tools
 * return a short confirmation (ids, status, the fields the call changed); `include_record: true` returns the
 * record as before. The read tools keep their full form unless the caller passes `summary: true`.
 */

import type { TemplateReviewAsset, TemplateReviewContext, TemplateReviewVersion } from './airtable.js';

export type VersionField = Exclude<keyof TemplateReviewVersion, 'rawFields'>;

/** Text fields that can hold several kilobytes. A summary gives their length, not their text. */
const LONG_VERSION_TEXT: readonly VersionField[] = ['reviewFeedback', 'rejectionFeedback', 'agentReviewFeedback', 'reviewChecklist', 'publishingChecklist'];

const ALWAYS_IN_VERSION_SUMMARY: readonly VersionField[] = ['versionId', 'assetId', 'versionNumber', 'reviewStatus', 'reviewOwner'];

const INCLUDE_RECORD_HINT = 'Short confirmation. Pass include_record=true for the full record.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function putField(target: Record<string, unknown>, source: Record<string, unknown>, field: string, longText: boolean): void {
  const value = source[field];
  if (value === undefined) return;
  if (longText && typeof value === 'string') {
    target[`${field}Chars`] = value.length;
    return;
  }
  target[field] = value;
}

/**
 * The `updated_version` value of a write tool: the ids, the status, the reviewer, and the fields that the call
 * changed. Field names are the names of the full record, so a caller that reads `updated_version.reviewStatus`
 * or `updated_version.reviewOwner` reads the same path in both forms.
 */
export function updatedVersionAnswer(version: unknown, changed: readonly VersionField[], includeRecord: boolean | undefined): unknown {
  if (includeRecord === true || !isRecord(version)) return version;
  const answer: Record<string, unknown> = {};
  for (const field of ALWAYS_IN_VERSION_SUMMARY) putField(answer, version, field, false);
  for (const field of changed) {
    if (field in answer) continue;
    putField(answer, version, field, LONG_VERSION_TEXT.includes(field));
  }
  answer.changed_fields = [...changed];
  answer.record_included = false;
  answer.note = INCLUDE_RECORD_HINT;
  return answer;
}

export type AssetField = keyof TemplateReviewAsset;

const ALWAYS_IN_ASSET_SUMMARY: readonly AssetField[] = ['assetId', 'templateName', 'marketplaceStatus', 'mrpId', 'mrpIdOverride'];
const LONG_ASSET_TEXT: readonly AssetField[] = ['description', 'descriptionShort', 'descriptionLongHtml', 'rejectionFeedback', 'rejectionFeedbackHtml', 'latestReviewFeedback'];

/** The `updated_asset` value of a write tool, in the same two forms as `updatedVersionAnswer`. */
export function updatedAssetAnswer(asset: unknown, changed: readonly AssetField[], includeRecord: boolean | undefined): unknown {
  if (includeRecord === true || !isRecord(asset)) return asset;
  const answer: Record<string, unknown> = {};
  for (const field of ALWAYS_IN_ASSET_SUMMARY) putField(answer, asset, field, false);
  for (const field of changed) {
    if (field in answer) continue;
    putField(answer, asset, field, LONG_ASSET_TEXT.includes(field));
  }
  answer.changed_fields = [...changed];
  answer.record_included = false;
  answer.note = INCLUDE_RECORD_HINT;
  return answer;
}

/** The names of the arguments that the caller sent, mapped to record fields. Order follows the map. */
export function changedFields<Field extends string>(sent: Record<string, unknown>, map: Record<string, Field>): Field[] {
  return [...new Set(Object.entries(map).filter(([arg]) => sent[arg] !== undefined).map(([, field]) => field))];
}

/** One version as a row: no `rawFields`, and the length of each long text in place of the text. */
export function versionRow(version: TemplateReviewVersion): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(version)) {
    if (field === 'rawFields' || value === undefined) continue;
    if (LONG_VERSION_TEXT.includes(field as VersionField) && typeof value === 'string') {
      row[`${field}Chars`] = value.length;
      continue;
    }
    row[field] = value;
  }
  return row;
}

/**
 * The summary form of the review context. It keeps every top-level value (the capability flags, the status,
 * the feedback text, both checklists) and the asset. In `version` it drops `rawFields` and the texts that the
 * top level already holds.
 */
export function reviewContextSummary(context: TemplateReviewContext): Record<string, unknown> {
  const { version, ...top } = context;
  const { rawFields: _rawFields, reviewFeedback: _reviewFeedback, reviewChecklist: _reviewChecklist, publishingChecklist: _publishingChecklist, ...versionRest } = version ?? ({} as TemplateReviewVersion);
  return {
    ...top,
    version: versionRest,
    summary: true,
    omitted: ['version.rawFields', 'version.reviewFeedback', 'version.reviewChecklist', 'version.publishingChecklist'],
    note: 'Summary form. The three version texts are at the top level of the context. Call again without summary for rawFields.',
  };
}

const SUMMARY_SAMPLE_ISSUES = 5;
const SUMMARY_PAGES = 10;
const SUMMARY_FLAGGED_PER_PAGE = 3;

/**
 * The summary form of a published-site validation. It keeps the gate, the caveats, each count and each page
 * that did not pass. It cuts the lists: 5 sample issues for each category, 10 pages, 3 code samples for each page.
 * A cut is always stated with the number that was left out.
 */
export function validationSummary(validation: Record<string, unknown>): Record<string, unknown> {
  const results = isRecord(validation.results) ? validation.results : {};
  const cut: string[] = [];
  const shortResults: Record<string, unknown> = {};
  for (const [check, value] of Object.entries(results)) {
    if (!isRecord(value)) {
      shortResults[check] = value;
      continue;
    }
    const result: Record<string, unknown> = { ...value };
    delete result.raw;
    if (Array.isArray(value.categories)) {
      result.categories = value.categories.map((category) => {
        if (!isRecord(category) || !Array.isArray(category.sampleIssues)) return category;
        const left = category.sampleIssues.length - SUMMARY_SAMPLE_ISSUES;
        if (left > 0) cut.push(`${check}.${String(category.key)}: ${left} sample issue(s) left out`);
        return { ...category, sampleIssues: category.sampleIssues.slice(0, SUMMARY_SAMPLE_ISSUES) };
      });
    }
    if (Array.isArray(value.pages)) {
      const notPassed = value.pages.filter((page) => isRecord(page) && (page.success === false || page.passed !== true));
      const passed = value.pages.length - notPassed.length;
      if (passed > 0) cut.push(`${check}: ${passed} page(s) that passed are left out`);
      if (notPassed.length > SUMMARY_PAGES) cut.push(`${check}: ${notPassed.length - SUMMARY_PAGES} page(s) that did not pass are left out`);
      result.pages = notPassed.slice(0, SUMMARY_PAGES).map((page) => {
        const entry: Record<string, unknown> = { ...(page as Record<string, unknown>) };
        for (const list of ['flaggedCode', 'securityRisks']) {
          const items = entry[list];
          if (!Array.isArray(items) || items.length <= SUMMARY_FLAGGED_PER_PAGE) continue;
          cut.push(`${check} ${String(entry.url ?? '')}: ${items.length - SUMMARY_FLAGGED_PER_PAGE} ${list} item(s) left out`);
          entry[list] = items.slice(0, SUMMARY_FLAGGED_PER_PAGE);
        }
        return entry;
      });
    }
    shortResults[check] = result;
  }
  return {
    ...validation,
    results: shortResults,
    summary: true,
    left_out: cut,
    note: 'Summary form. Every count is for the full result. Call again without summary for each sample issue and each page.',
  };
}

const COMPACT_FEEDBACK_PREVIEW_CHARS = 280;

function feedbackSnapshot(text: string | undefined): { chars: number; preview: string | null; truncated: boolean } {
  const value = text ?? '';
  return {
    chars: value.length,
    preview: value ? value.slice(0, COMPACT_FEEDBACK_PREVIEW_CHARS) : null,
    truncated: value.length > COMPACT_FEEDBACK_PREVIEW_CHARS,
  };
}

/**
 * The compact form of a version: the fields a triage read needs (status, owner, decision, links, a short
 * feedback snapshot, the dates that are on the record) and nothing else. It is opt-in; the default answer
 * of the tool is unchanged. `omitted` says what a full read would add.
 */
export function compactVersion(version: TemplateReviewVersion, asset?: { websiteUrl?: string; previewSiteUrl?: string } | null): Record<string, unknown> {
  return {
    compact: true,
    version_id: version.versionId,
    asset_id: version.assetId ?? null,
    version_number: version.versionNumber ?? null,
    review_status: version.reviewStatus ?? null,
    review_owner: version.reviewOwner ?? null,
    quality_rating: version.qualityRating ?? null,
    decision: { reject_reason: version.rejectReason ?? null, decision_date: version.decisionDate ?? null },
    urls: { website_url: asset?.websiteUrl ?? null, preview_site_url: asset?.previewSiteUrl ?? null },
    release: { release_id: version.releaseId ?? null, release_date: version.releaseDate ?? null },
    zendesk_ticket_id: version.zendeskTicketId ?? null,
    feedback: {
      review_feedback: feedbackSnapshot(version.reviewFeedback),
      rejection_feedback: feedbackSnapshot(version.rejectionFeedback),
    },
    omitted: ['rawFields', 'full feedback texts', 'both checklists', 'agentReviewFeedback', 'improvementAreas', 'created fields'],
    note: 'Compact form. Call again without compact for the full record. The time at which feedback was released to the creator is not on this record; it is in the review comments (post_write_state.feedback.released_at after a write).',
  };
}

/** The compact form of the review context: the capability flags and checklist progress, with the compact version. */
export function compactReviewContext(context: TemplateReviewContext): Record<string, unknown> {
  return {
    ...compactVersion(context.version ?? ({ versionId: context.versionId } as TemplateReviewVersion), context.asset ?? null),
    template_name: context.templateName ?? null,
    canAssign: context.canAssign,
    canReview: context.canReview,
    canPublish: context.canPublish,
    isAssignedToCurrentReviewer: context.isAssignedToCurrentReviewer,
    checklistProgress: context.checklistProgress,
    ...(context.identityVerification ? { identityVerification: context.identityVerification } : {}),
  };
}
