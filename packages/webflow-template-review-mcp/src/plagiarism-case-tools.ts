// Filing and updating plagiarism and copyright cases.
//
// The case table ("DMCA & Plagirism", see plagiarism-notices.ts) was filled by
// the public report form and by hand. A report that arrives in Slack or in the
// creator community had no row until someone made one in Airtable, and the
// review team's decision, its evaluation and its notes were typed there too.
//
// These two tools let a reviewer do both from a review session. They write the
// case record only: nothing here reaches a creator or a reporter, and nothing
// changes a listing.

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import type { AirtableClient } from './airtable.js';
import {
  asError,
  describeCase,
  jsonContent,
  PlagiarismNoticeError,
  requireReviewer,
  requireStore,
  sameName,
  type PlagiarismCase,
  type PlagiarismCaseStore,
  type PlagiarismCaseWrite,
} from './plagiarism-notices.js';
import { creatorStanding, readCreatorBans, REPEAT_RULE, standingOptions, type CreatorStandingConfig } from './plagiarism-standing.js';
import type { ReviewerProfile } from './reviewer-directory.js';

/** Tools that change a case record. Neither reaches a creator. */
export const PLAGIARISM_CASE_WRITE_TOOL_NAMES = ['template_review_file_plagiarism_case', 'template_review_update_plagiarism_case'] as const;

const VIOLATION_TYPES = ['Plagiarism', 'DMCA'] as const;
const DECISIONS = ['Major violation', 'Minor violation', 'No violation', 'Defer to DMCA'] as const;
const OUTCOMES = ['Delisted template', 'Notified Creator(s)', 'Banned creator'] as const;
/** The choice names as Airtable holds them. One ends in a space, so a caller picks a key, not the text. */
const REASONS = {
  copied_work: "Template is copying my, or another template creator's work",
  asset_licensing: 'Assets within a template violating copyright / licensing ',
  other: 'Other',
} as const;
// The choices of the four evaluation fields, as the table held them in December 2026.
const EXTENTS = ['Minimal', 'Moderate', 'Extensive', 'Substantial'] as const;
const TRANSFORMATIONS = ['None', 'Low', 'Minimal', 'Moderate', 'High', 'Extensive'] as const;
const IMPORTANCES = ['Peripheral', 'Minor', 'Significant', 'Major'] as const;
const IMPACTS = ['Little/no harm', 'Moderate harm', 'Significant harm', 'Commercial harm or deceptive intent'] as const;

const MAX_TEXT_CHARS = 20_000;

export interface PlagiarismCaseToolsConfig extends CreatorStandingConfig {
  /** Returns null when no Airtable key is set; the tools then fail closed. */
  getCaseStore?: () => PlagiarismCaseStore | null;
  /** The clock, for the date of a filed case and of a note. */
  now?: () => Date;
}

type AssetReader = Pick<AirtableClient, 'getAssetById'>;

/**
 * What a reviewer must see when a case gets the Decision "Major violation": where each creator of the case stands
 * and what the repeat rule asks for. Nothing here acts on a creator.
 */
async function majorDecisionStanding(store: PlagiarismCaseStore, config: CreatorStandingConfig, entry: PlagiarismCase) {
  if (entry.decision !== 'Major violation') return {};
  let cases: PlagiarismCase[];
  let bans: Awaited<ReturnType<typeof readCreatorBans>>;
  try {
    [cases, bans] = await Promise.all([store.list(), readCreatorBans(config)]);
  } catch {
    // The case write is done. A failed read here must not make it look failed.
    return {
      creator_standing: null,
      creator_standing_warning:
        'The case record was written. The creator standing was not read, because the case list did not answer. Read it with template_review_plagiarism_cases (case_id) before the next step.',
    };
  }
  const standing = entry.violatingCreators.map((name) => creatorStanding(name, cases, standingOptions(config, bans)));
  return {
    creator_standing: standing,
    repeat_rule_next_steps: standing.map((item) =>
      item.repeat_rule.action_due
        ? `${item.creator}: action due. ${REPEAT_RULE.second_major} Show the review lead this standing first; each step needs the review lead's approval.`
        : item.repeat_rule.step === 'second_major'
          ? `${item.creator}: second major violation, and no action is due from the rule. ${item.repeat_rule.notes.join(' ')}`
          : `${item.creator}: ${REPEAT_RULE.first_major}`,
    ),
  };
}

/** True when the text holds the block as a whole paragraph: at the start or after a blank line, and up to the end or a blank line. */
export function hasParagraph(text: string, block: string): boolean {
  for (let at = text.indexOf(block); at !== -1; at = text.indexOf(block, at + 1)) {
    const end = at + block.length;
    const startsClean = at === 0 || text.slice(0, at).endsWith('\n\n');
    const endsClean = end === text.length || text.startsWith('\n\n', end);
    if (startsClean && endsClean) return true;
  }
  return false;
}

function reviewerLabel(reviewer: ReviewerProfile): string {
  return reviewer.name ?? reviewer.email ?? reviewer.accountId;
}

const evaluationShape = {
  protectable: z.boolean().optional().describe('The copied material can be protected (it is original expression, not a common pattern).'),
  extent: z.enum(EXTENTS).optional().describe('How much was copied.'),
  transformation: z.enum(TRANSFORMATIONS).optional().describe('How much the copy changed the original.'),
  importance: z.enum(IMPORTANCES).optional().describe('How central the copied parts are to the original work.'),
  impact: z.enum(IMPACTS).optional().describe('Harm to the original creator, and intent.'),
};

export function registerPlagiarismCaseTools(
  server: Pick<McpServer, 'tool'>,
  getClient: () => AssetReader,
  getReviewer: () => ReviewerProfile | null,
  config: PlagiarismCaseToolsConfig = {},
): void {
  const recordIdSchema = z.string().regex(/^rec[A-Za-z0-9]{14}$/);
  const today = () => (config.now?.() ?? new Date()).toISOString().slice(0, 10);

  server.tool(
    'template_review_file_plagiarism_case',
    'Reviewer write (case record only): file a plagiarism or copyright report about a Marketplace template as a new case in the help-desk table "DMCA & Plagirism". Use it for a report that arrived outside the public report form (Slack, the creator community, a support ticket), after template_review_plagiarism_cases shows no open case for that template. Nothing reaches the creator or the reporter, and the listing is not changed. The case links the template through the synced template table, found by the name of the asset; a new template can be missing there until the sync runs. It refuses when an open case already links the template (allow_duplicate=true files one more), and when several synced rows have the name (pass template_row_id from the refusal). Write offense as what was reported and where, with links; do not write a judgment the review team has not made. Set decision, outcome or the evaluation only when the reviewer states them. One case is for one template: file one case for each reported template.',
    {
      asset_id: recordIdSchema.describe('Template asset record id of the reported template (template_review_search_assets).'),
      offense: z.string().min(1).max(MAX_TEXT_CHARS).describe('What was reported, by which channel, with links to the report and the evidence.'),
      type_of_violation: z.enum(VIOLATION_TYPES).default('Plagiarism'),
      reason: z.enum(['copied_work', 'asset_licensing', 'other']).optional().describe('copied_work: the template copies another creator\'s work. asset_licensing: assets in the template break a copyright or a license.'),
      offended_reference: z.string().min(1).max(MAX_TEXT_CHARS).optional().describe('The original work: its name and URL.'),
      offending_url: z.string().url().optional().describe('Default: the published site of the asset.'),
      reporter_email: z.string().email().optional(),
      reporter_response_link: z.string().url().optional().describe('Where the reporter was answered.'),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Date of the report (YYYY-MM-DD). Default: today, UTC.'),
      decision: z.enum(DECISIONS).optional(),
      outcome: z.enum(OUTCOMES).optional().describe('An action that was taken, for example "Delisted template".'),
      ...evaluationShape,
      template_row_id: recordIdSchema.optional().describe('Only after a TEMPLATE_ROW_AMBIGUOUS refusal: the synced row to link.'),
      allow_duplicate: z.boolean().default(false).describe('File although an open case already links this template.'),
    },
    async (input) => {
      try {
        const reviewer = requireReviewer(getReviewer);
        const store = requireStore(config);
        const asset = await getClient().getAssetById(input.asset_id);
        if (!asset?.templateName) {
          throw new PlagiarismNoticeError('ASSET_NOT_FOUND_OR_OUT_OF_SCOPE', 'Template asset not found in template-review scope.', 404, { asset_id: input.asset_id });
        }

        const rows = await store.findTemplateRows(asset.templateName);
        if (!rows.length) {
          throw new PlagiarismNoticeError(
            'TEMPLATE_ROW_NOT_FOUND',
            `The synced template table has no row named "${asset.templateName}", so the case cannot link the template. A new or renamed template is missing there until the sync runs. Try again later, or file the case in Airtable.`,
            404,
            { asset_id: input.asset_id, template_name: asset.templateName },
          );
        }
        const row = input.template_row_id ? rows.find((candidate) => candidate.id === input.template_row_id) : rows.length === 1 ? rows[0] : undefined;
        if (!row) {
          throw new PlagiarismNoticeError(
            'TEMPLATE_ROW_AMBIGUOUS',
            input.template_row_id
              ? 'template_row_id is not one of the synced rows with this template name.'
              : `${rows.length} synced rows are named "${asset.templateName}". Pick the row of this template by its creator and listing, then call again with template_row_id.`,
            409,
            { asset: { creator: asset.creatorName ?? null, published_site: asset.websiteUrl ?? null }, rows },
          );
        }

        const open = (await store.list()).filter((entry) => !entry.resolved && entry.templateNames.some((name) => sameName(name, asset.templateName ?? '')));
        if (open.length && !input.allow_duplicate) {
          throw new PlagiarismNoticeError(
            'PLAGIARISM_CASE_EXISTS',
            'An open case already links this template. Add to it with template_review_update_plagiarism_case, or pass allow_duplicate=true for a separate report.',
            409,
            { open_cases: open.map((entry) => ({ case_id: entry.caseId, date: entry.date, decision: entry.decision, outcome: entry.outcome, url: store.caseUrl(entry.caseId) })) },
          );
        }

        const date = input.date ?? today();
        const created = await store.create({
          templateLinks: [row.id],
          typeOfViolation: input.type_of_violation,
          date,
          offense: `${input.offense.trim()}\n\nFiled ${today()} by ${reviewerLabel(reviewer)} (Template Review MCP).`,
          ...(input.reason ? { reasonForComplaint: REASONS[input.reason] } : {}),
          ...(input.offended_reference ? { offendedReference: input.offended_reference.trim() } : {}),
          ...((input.offending_url ?? asset.websiteUrl) ? { offendingUrl: input.offending_url ?? asset.websiteUrl } : {}),
          ...(input.reporter_email ? { reporterEmail: input.reporter_email } : {}),
          ...(input.reporter_response_link ? { reporterResponseLink: input.reporter_response_link } : {}),
          ...(input.decision ? { decision: input.decision } : {}),
          ...(input.outcome ? { outcome: input.outcome } : {}),
          ...(input.protectable === undefined ? {} : { protectable: input.protectable }),
          ...(input.extent ? { extent: input.extent } : {}),
          ...(input.transformation ? { transformation: input.transformation } : {}),
          ...(input.importance ? { importance: input.importance } : {}),
          ...(input.impact ? { impact: input.impact } : {}),
        });

        return jsonContent({
          ok: true,
          filed: true,
          case_url: store.caseUrl(created.caseId),
          asset_id: asset.assetId,
          linked_template_row: row,
          case: describeCase(created, { full: true }),
          ...(await majorDecisionStanding(store, config, created)),
          next_steps: [
            'Screenshots and a video are attachments: add them on the case in Airtable.',
            'Record the decision, the evaluation and notes with template_review_update_plagiarism_case.',
            'Tell the creator of the reported template with template_review_send_plagiarism_notice, after the reviewer approves the text.',
          ],
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_update_plagiarism_case',
    'Reviewer write (case record only): record the review team\'s work on a plagiarism or copyright case in "DMCA & Plagirism": the Decision, the Outcome, the evaluation (protectable, extent, transformation, importance, impact), a dated note, the links to the messages, and resolved. Nothing reaches the creator or the reporter, and the listing is not changed. A note is added to the end of the "Offense" text with the date and the reviewer; the text that is there is kept, and the same note is not added twice. Only the fields you pass are written. A Decision or an Outcome that is already on the case is replaced only with confirm_overwrite=true; null clears one. Set the Decision and the evaluation only when the reviewer states them: do not infer a decision from the evidence. Read the case first with template_review_plagiarism_cases (case_id): its creator_standing shows the other cases and the bans of the creator. When the Decision becomes "Major violation", the answer gives creator_standing and repeat_rule_next_steps: a first major violation needs a notice that warns of the second step; a second one, under the repeat rule, costs the creator every template and their submissions. This tool takes none of those steps.',
    {
      case_id: recordIdSchema.describe('Record id of the case (template_review_plagiarism_cases).'),
      note: z.string().min(1).max(MAX_TEXT_CHARS).optional().describe('A finding, a step that was taken, or what is open. Plain text.'),
      decision: z.enum(DECISIONS).nullable().optional(),
      outcome: z.enum(OUTCOMES).nullable().optional().describe('An action that was taken, for example "Delisted template".'),
      ...evaluationShape,
      offender_message_link: z.string().url().optional().describe('Where the creator of the reported template was told, when that was not done with template_review_send_plagiarism_notice.'),
      reporter_response_link: z.string().url().optional().describe('Where the reporter was answered.'),
      resolved: z.boolean().optional().describe('true when both sides are answered and nothing is open.'),
      confirm_overwrite: z.boolean().default(false).describe('Replace a Decision or an Outcome that is already on the case. Only when the reviewer said so.'),
    },
    async (input) => {
      try {
        const reviewer = requireReviewer(getReviewer);
        const store = requireStore(config);
        const entry = await store.get(input.case_id);
        if (!entry) throw new PlagiarismNoticeError('PLAGIARISM_CASE_NOT_FOUND', 'No plagiarism case has this record id.', 404, { case_id: input.case_id });

        const replaced = (['decision', 'outcome'] as const).filter((field) => input[field] !== undefined && entry[field] !== null && input[field] !== entry[field]);
        if (replaced.length && !input.confirm_overwrite) {
          throw new PlagiarismNoticeError(
            'CASE_VALUE_ALREADY_SET',
            `The case already has ${replaced.map((field) => `${field === 'decision' ? 'the Decision' : 'the Outcome'} "${entry[field]}"`).join(' and ')}. Show the reviewer the current value. To replace it, call again with confirm_overwrite=true. Nothing was written.`,
            409,
            { current: { decision: entry.decision, outcome: entry.outcome } },
          );
        }

        const noteBlock = input.note ? `Review note ${today()}, ${reviewerLabel(reviewer)}: ${input.note.trim()}` : null;
        // The same note from the same reviewer on the same day: a repeated call, so it is not added again.
        const noteIsThere = noteBlock !== null && hasParagraph(entry.offense ?? '', noteBlock);

        const write: PlagiarismCaseWrite = {
          ...(noteBlock && !noteIsThere ? { offense: entry.offense ? `${entry.offense}\n\n${noteBlock}` : noteBlock } : {}),
          ...(input.decision !== undefined && input.decision !== entry.decision ? { decision: input.decision } : {}),
          ...(input.outcome !== undefined && input.outcome !== entry.outcome ? { outcome: input.outcome } : {}),
          ...(input.protectable !== undefined && input.protectable !== entry.evaluation.protectable ? { protectable: input.protectable } : {}),
          ...(input.extent && input.extent !== entry.evaluation.extent ? { extent: input.extent } : {}),
          ...(input.transformation && input.transformation !== entry.evaluation.transformation ? { transformation: input.transformation } : {}),
          ...(input.importance && input.importance !== entry.evaluation.importance ? { importance: input.importance } : {}),
          ...(input.impact && input.impact !== entry.evaluation.impact ? { impact: input.impact } : {}),
          ...(input.offender_message_link && input.offender_message_link !== entry.offenderMessageLink ? { offenderMessageLink: input.offender_message_link } : {}),
          ...(input.reporter_response_link && input.reporter_response_link !== entry.reporterResponseLink ? { reporterResponseLink: input.reporter_response_link } : {}),
          ...(input.resolved !== undefined && input.resolved !== entry.resolved ? { resolved: input.resolved } : {}),
        };
        const changed = Object.keys(write);
        if (!changed.length) {
          return jsonContent({
            ok: true,
            updated: false,
            note: noteIsThere ? 'This note is on the case already, and no other value differs. Nothing was written.' : 'The case already holds these values. Nothing was written.',
            case_url: store.caseUrl(entry.caseId),
            case: describeCase(entry, { full: true }),
            // A repeated call after a standing that was not read still gets the standing.
            ...(input.decision ? await majorDecisionStanding(store, config, entry) : {}),
          });
        }

        const updated = await store.update(input.case_id, write);
        return jsonContent({
          ok: true,
          updated: true,
          changed_fields: changed.map((field) => (field === 'offense' ? 'note' : field)),
          ...(noteIsThere ? { note_already_present: true } : {}),
          before: { decision: entry.decision, outcome: entry.outcome, resolved: entry.resolved, evaluation: entry.evaluation },
          case_url: store.caseUrl(updated.caseId),
          case: describeCase(updated, { full: true }),
          ...(write.decision ? await majorDecisionStanding(store, config, updated) : {}),
        });
      } catch (error) {
        return asError(error);
      }
    },
  );
}
