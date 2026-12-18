// Plagiarism and copyright notices to the creator of a reported template.
//
// Reports arrive in another Airtable base: Asset Operations Scratch, table
// "DMCA & Plagirism". The public report form and the help-desk triage write
// there, and the review team records its decision on the case row.
//
// These tools read that queue and send the creator of the reported template a
// notice on the template's review comment thread. That is the thread review
// feedback uses, so the creator gets the email, reads the notice in the Asset
// Dashboard (Timeline tab) and answers there. No Zendesk ticket is opened.
//
// A notice is one released comment on a version of the asset. A release makes
// every draft on that version visible, so the send refuses while another draft
// waits on the thread, and it releases only the notice it wrote.

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { AirtableClientError, type AirtableClient } from './airtable.js';
import {
  buildReleaseNotice,
  MAX_COMMENT_CHARS,
  ReviewCommentsClientError,
  type ReleaseNotification,
  type ReviewComment,
  type ReviewCommentsClient,
} from './review-comments.js';
import {
  creatorStanding,
  readCreatorBans,
  repeatCreators,
  reporterAnswerState,
  sameName,
  standingOptions,
  type CreatorStandingConfig,
} from './plagiarism-standing.js';
import type { ReviewerProfile } from './reviewer-directory.js';
import { DEFAULT_AIRTABLE_BASE_ID, TABLE_IDS } from './schema.js';

/** Asset Operations Scratch. */
export const DEFAULT_PLAGIARISM_CASES_BASE_ID = 'appr9Ws3qU2ivrGbC';
/** "DMCA & Plagirism" (the table name is spelled this way in Airtable). */
export const DEFAULT_PLAGIARISM_CASES_TABLE_ID = 'tblKcOdBV5c7L2sro';

/** "🏗️Templates Sync": the synced copy of the template assets that a case links. */
export const DEFAULT_PLAGIARISM_TEMPLATES_TABLE_ID = 'tbleZGhA3X6lEroXW';

/** Field IDs of the synced template table. */
export const TEMPLATE_SYNC_FIELDS = {
  name: 'fld893IWBM0E2Jg5d',
  creator: 'fldcoBKBRlS76hzQz',
  marketplaceStatus: 'fldMR5XQd84HTeL0z',
  listingUrl: 'fld6JrHh0F8essfSq',
} as const;
/** An Airtable formula names a field by its name, not its id. */
const TEMPLATE_SYNC_NAME_FIELD = 'Name';

/** Field IDs of the case table, so a renamed column does not break the read. */
export const PLAGIARISM_CASE_FIELDS = {
  /** Formula: the names of the linked templates, joined by ", ". */
  templateNames: 'flduWXLYIcx8jUz2v',
  /** Links to the synced template table. Only the count is used: the record ids are not asset ids. */
  templateLinks: 'fldPgahoYFcGkxm5x',
  typeOfViolation: 'fldpNB22eG6OY0oXp',
  date: 'fldJiyhLCvJ6UdSFa',
  outcome: 'fldsdiESGRnYTCF0y',
  offenderMessageLink: 'fldMWSKBfhaonDmH2',
  reporterEmail: 'fldwb85RJ9CiEA3oF',
  reasonForComplaint: 'fldkALqJire0YHXD2',
  offendingUrl: 'fldKrxWVAHwu6ftSl',
  offendedReference: 'fld59fKBitXFFAk73',
  offense: 'fldCpzyj8yzc13bld',
  createdTime: 'fldbP65zESfoPayWV',
  decision: 'fld1FttYxGR2M6M4I',
  violatingCreators: 'fldSwUYwibVMsV0Sn',
  owner: 'fldVBr7yWGvdB8zHD',
  resolved: 'fld5rPx4YcfX4BmLW',
  reporterResponseLink: 'fld71AymnbXb7JkeN',
  protectable: 'fldGSObr4TgAmU9VC',
  extent: 'fldoy08FXblik5jYI',
  transformation: 'fld2LgembQ3XsgUnt',
  importance: 'fldl5zia5yarswl9x',
  impact: 'fldR6ZoUEzlJPKH82',
} as const;

/** The Outcome choice this tool sets when the case has no outcome yet. */
export const NOTIFIED_OUTCOME = 'Notified Creator(s)';
/** Decisions that mean the creator of the reported template must hear from the review team. */
const VIOLATION_DECISIONS: ReadonlySet<string> = new Set(['Major violation', 'Minor violation']);
/**
 * Outcomes that are an action against the template or the creator. The creator must hear about one, also
 * before the final Decision: a template can be delisted while the team looks into a report.
 */
const ACTION_OUTCOMES: ReadonlySet<string> = new Set(['Delisted template', 'Banned creator']);

/** Tools that reach a creator or change the case record. */
export const PLAGIARISM_NOTICE_WRITE_TOOL_NAMES = ['template_review_send_plagiarism_notice'] as const;

export interface PlagiarismCase {
  caseId: string;
  createdAt: string | null;
  date: string | null;
  typeOfViolation: string | null;
  reasonForComplaint: string | null;
  decision: string | null;
  outcome: string | null;
  resolved: boolean;
  /** Names of the linked templates, as the case row shows them. */
  templateNames: string[];
  /** How many templates the case links. A case records one message link, so a notice is tracked for one template. */
  templateCount: number;
  violatingCreators: string[];
  offendingUrl: string | null;
  offendedReference: string | null;
  offense: string | null;
  reporterEmail: string | null;
  offenderMessageLink: string | null;
  reporterResponseLink: string | null;
  owner: string | null;
  evaluation: {
    protectable: boolean;
    extent: string | null;
    transformation: string | null;
    importance: string | null;
    impact: string | null;
  };
}

/**
 * sent: a message link is on the case. needed: no link is recorded, and a violation was decided or an action
 * was taken (the template was delisted, the creator was banned).
 */
export type OffenderNoticeState = 'sent' | 'needed' | 'awaiting_decision' | 'not_required';

export function offenderNoticeState(entry: Pick<PlagiarismCase, 'offenderMessageLink' | 'decision' | 'outcome'>): OffenderNoticeState {
  if (entry.offenderMessageLink) return 'sent';
  const violation = entry.decision !== null && VIOLATION_DECISIONS.has(entry.decision);
  const actionTaken = entry.outcome !== null && ACTION_OUTCOMES.has(entry.outcome);
  if (violation || actionTaken) return 'needed';
  return entry.decision ? 'not_required' : 'awaiting_decision';
}

export interface PlagiarismCaseStore {
  /** Every case, newest first. */
  list(): Promise<PlagiarismCase[]>;
  get(caseId: string): Promise<PlagiarismCase | null>;
  /** Writes only the fields given. */
  recordOffenderNotice(caseId: string, fields: { messageLink?: string; outcome?: string }): Promise<PlagiarismCase>;
  /** The rows of the synced template table with exactly this name. A case links one of them, not the asset record. */
  findTemplateRows(name: string): Promise<TemplateSyncRow[]>;
  create(fields: PlagiarismCaseWrite): Promise<PlagiarismCase>;
  /** Writes only the fields given. */
  update(caseId: string, fields: PlagiarismCaseWrite): Promise<PlagiarismCase>;
  /** Where a person opens the case. */
  caseUrl(caseId: string): string;
}

/** What a write may set on a case. A field that is left out stays as it is; null clears a choice. */
export interface PlagiarismCaseWrite {
  /** Record ids of the synced template table. */
  templateLinks?: string[];
  typeOfViolation?: string;
  date?: string;
  reasonForComplaint?: string;
  offendingUrl?: string;
  offendedReference?: string;
  offense?: string;
  reporterEmail?: string;
  reporterResponseLink?: string;
  offenderMessageLink?: string;
  decision?: string | null;
  outcome?: string | null;
  resolved?: boolean;
  protectable?: boolean;
  extent?: string | null;
  transformation?: string | null;
  importance?: string | null;
  impact?: string | null;
}

export interface TemplateSyncRow {
  id: string;
  name: string;
  creator: string | null;
  marketplaceStatus: string | null;
  listingUrl: string | null;
}

/** The Airtable fields of a write, keyed by field id. Only the keys that are set. */
export function caseWriteFields(write: PlagiarismCaseWrite): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(write) as Array<[keyof PlagiarismCaseWrite, unknown]>) {
    if (value !== undefined) fields[PLAGIARISM_CASE_FIELDS[key]] = value;
  }
  return fields;
}

export class PlagiarismNoticeError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function textList(value: unknown): string[] {
  return Array.isArray(value) ? value.map(text).filter((entry): entry is string => entry !== null) : [];
}

/** One case from an Airtable record read with `returnFieldsByFieldId`. */
export function mapPlagiarismCase(record: { id: string; createdTime?: string; fields?: Record<string, unknown> }): PlagiarismCase {
  const fields = record.fields ?? {};
  const field = (name: keyof typeof PLAGIARISM_CASE_FIELDS) => fields[PLAGIARISM_CASE_FIELDS[name]];
  const owner = field('owner') as { name?: unknown; email?: unknown } | undefined;
  const links = field('templateLinks');
  const templateCount = Array.isArray(links) ? links.length : 0;
  const joinedNames = text(field('templateNames')) ?? '';
  return {
    caseId: record.id,
    createdAt: text(field('createdTime')) ?? text(record.createdTime),
    date: text(field('date')),
    typeOfViolation: text(field('typeOfViolation')),
    reasonForComplaint: text(field('reasonForComplaint')),
    decision: text(field('decision')),
    outcome: text(field('outcome')),
    resolved: field('resolved') === true,
    // One link: the whole text is the name, so a name that holds ", " stays whole.
    templateNames: templateCount > 1 ? joinedNames.split(', ').map((name) => name.trim()).filter(Boolean) : joinedNames ? [joinedNames] : [],
    templateCount,
    violatingCreators: textList(field('violatingCreators')),
    offendingUrl: text(field('offendingUrl')),
    offendedReference: text(field('offendedReference')),
    offense: text(field('offense')),
    reporterEmail: text(field('reporterEmail')),
    offenderMessageLink: text(field('offenderMessageLink')),
    reporterResponseLink: text(field('reporterResponseLink')),
    owner: text(owner?.name) ?? text(owner?.email),
    evaluation: {
      protectable: field('protectable') === true,
      extent: text(field('extent')),
      transformation: text(field('transformation')),
      importance: text(field('importance')),
      impact: text(field('impact')),
    },
  };
}

const CASE_PAGE_SIZE = 100;
/** 1,000 cases. The table held 53 in December 2026. */
const CASE_MAX_PAGES = 10;
const CASE_TIMEOUT_MS = 15_000;

export interface AirtablePlagiarismCaseStoreOptions {
  apiKey: string;
  baseId?: string;
  tableId?: string;
  /** The synced template table in the same base. */
  templatesTableId?: string;
  fetch?: typeof fetch;
}

/** The case table over the Airtable REST API. The token is the one that buildPlagiarismCaseStore selects. */
export class AirtablePlagiarismCaseStore implements PlagiarismCaseStore {
  private readonly tableUrl: string;
  private readonly templatesUrl: string;
  private readonly recordUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: AirtablePlagiarismCaseStoreOptions) {
    const baseId = options.baseId?.trim() || DEFAULT_PLAGIARISM_CASES_BASE_ID;
    const tableId = options.tableId?.trim() || DEFAULT_PLAGIARISM_CASES_TABLE_ID;
    const templatesTableId = options.templatesTableId?.trim() || DEFAULT_PLAGIARISM_TEMPLATES_TABLE_ID;
    this.tableUrl = `https://api.airtable.com/v0/${baseId}/${tableId}`;
    this.templatesUrl = `https://api.airtable.com/v0/${baseId}/${templatesTableId}`;
    this.recordUrl = `https://airtable.com/${baseId}/${tableId}`;
    // A bare `fetch` stored on an object loses its `this` on Cloudflare Workers ("Illegal invocation").
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
  }

  async list(): Promise<PlagiarismCase[]> {
    const cases: PlagiarismCase[] = [];
    let offset: string | undefined;
    for (let page = 0; page < CASE_MAX_PAGES; page += 1) {
      const params = new URLSearchParams({
        returnFieldsByFieldId: 'true',
        pageSize: String(CASE_PAGE_SIZE),
        'sort[0][field]': PLAGIARISM_CASE_FIELDS.createdTime,
        'sort[0][direction]': 'desc',
      });
      if (offset) params.set('offset', offset);
      const body = (await this.request('GET', `?${params.toString()}`)) as { records?: unknown[]; offset?: string };
      for (const record of body.records ?? []) cases.push(mapPlagiarismCase(record as { id: string }));
      offset = body.offset;
      if (!offset) break;
    }
    return cases;
  }

  async get(caseId: string): Promise<PlagiarismCase | null> {
    const record = await this.request('GET', `/${encodeURIComponent(caseId)}?returnFieldsByFieldId=true`, undefined, true);
    return record ? mapPlagiarismCase(record as { id: string }) : null;
  }

  recordOffenderNotice(caseId: string, fields: { messageLink?: string; outcome?: string }): Promise<PlagiarismCase> {
    return this.update(caseId, {
      ...(fields.messageLink ? { offenderMessageLink: fields.messageLink } : {}),
      ...(fields.outcome ? { outcome: fields.outcome } : {}),
    });
  }

  async findTemplateRows(name: string): Promise<TemplateSyncRow[]> {
    const wanted = name.trim();
    const params = new URLSearchParams({
      returnFieldsByFieldId: 'true',
      maxRecords: '10',
      filterByFormula: `{${TEMPLATE_SYNC_NAME_FIELD}} = "${wanted.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`,
    });
    const body = (await this.request('GET', `?${params.toString()}`, undefined, false, this.templatesUrl)) as {
      records?: Array<{ id: string; fields?: Record<string, unknown> }>;
    };
    return (body.records ?? [])
      .map((record) => ({
        id: record.id,
        name: text(record.fields?.[TEMPLATE_SYNC_FIELDS.name]) ?? '',
        creator: text(record.fields?.[TEMPLATE_SYNC_FIELDS.creator]),
        marketplaceStatus: text(record.fields?.[TEMPLATE_SYNC_FIELDS.marketplaceStatus]),
        listingUrl: text(record.fields?.[TEMPLATE_SYNC_FIELDS.listingUrl]),
      }))
      // The formula is a first cut; the name is compared again here.
      .filter((row) => row.name.toLowerCase() === wanted.toLowerCase());
  }

  async create(fields: PlagiarismCaseWrite): Promise<PlagiarismCase> {
    const record = await this.request('POST', '', { returnFieldsByFieldId: true, fields: caseWriteFields(fields) });
    return mapPlagiarismCase(record as { id: string });
  }

  async update(caseId: string, fields: PlagiarismCaseWrite): Promise<PlagiarismCase> {
    const record = await this.request('PATCH', `/${encodeURIComponent(caseId)}`, { returnFieldsByFieldId: true, fields: caseWriteFields(fields) });
    return mapPlagiarismCase(record as { id: string });
  }

  caseUrl(caseId: string): string {
    return `${this.recordUrl}/${caseId}`;
  }

  private async request(method: string, path: string, body?: unknown, notFoundIsNull = false, tableUrl = this.tableUrl): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${tableUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.options.apiKey}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(CASE_TIMEOUT_MS),
      });
    } catch (error) {
      throw new PlagiarismNoticeError(
        'PLAGIARISM_CASES_UNREACHABLE',
        `Airtable did not answer for the plagiarism case table: ${error instanceof Error ? error.message : String(error)}`,
        503,
      );
    }
    if (response.status === 404 && notFoundIsNull) return null;
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { error?: { type?: string; message?: string } | string } | null;
      const airtableError = typeof payload?.error === 'string' ? { type: payload.error } : (payload?.error ?? {});
      throw new PlagiarismNoticeError(
        'PLAGIARISM_CASES_REQUEST_FAILED',
        response.status === 403 || response.status === 404
          ? 'Airtable refused the plagiarism case table (Asset Operations Scratch, DMCA & Plagirism). The Airtable token of these tools needs read and write access to that base. That token is PLAGIARISM_CASES_API_KEY when it is set, and AIRTABLE_API_KEY when it is not.'
          : `Airtable returned HTTP ${response.status} for the plagiarism case table.`,
        response.status,
        { airtable_error: airtableError },
      );
    }
    return response.json();
  }
}

export interface PlagiarismCaseStoreBuildOptions extends Partial<AirtablePlagiarismCaseStoreOptions> {
  /**
   * A token for the case base only (PLAGIARISM_CASES_API_KEY). When it is set, the case store sends it
   * and not `apiKey`, so the token of the Marketplace Assets base does not need access to the case base.
   */
  casesApiKey?: string;
}

/** Null without an Airtable key; the tools then fail closed. */
export function buildPlagiarismCaseStore(options: PlagiarismCaseStoreBuildOptions): PlagiarismCaseStore | null {
  const { casesApiKey, ...storeOptions } = options;
  const apiKey = casesApiKey?.trim() || storeOptions.apiKey?.trim();
  return apiKey ? new AirtablePlagiarismCaseStore({ ...storeOptions, apiKey }) : null;
}

export interface PlagiarismNoticeConfig extends CreatorStandingConfig {
  /** Returns null when no Airtable key is set; the tools then fail closed. */
  getCaseStore?: () => PlagiarismCaseStore | null;
  /** Returns null when the review comments service is not configured; the send then fails closed. */
  getReviewComments?: () => ReviewCommentsClient | null;
  /** The link written to "Message link (Offender)". Default: the version record in the Marketplace Assets base. */
  noticeLink?: (ref: { assetId: string; versionId: string }) => string;
}

type AssetReader = Pick<AirtableClient, 'getAssetById' | 'listVersionsForAsset'>;

export function jsonContent(value: unknown, isError = false) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

export function asError(error: unknown) {
  if (error instanceof PlagiarismNoticeError || error instanceof AirtableClientError || error instanceof ReviewCommentsClientError) {
    return jsonContent(
      { ok: false, error: { code: error.code, message: error.message, status: error.status ?? 500, ...(error.details ? { details: error.details } : {}) } },
      true,
    );
  }
  const message = error instanceof Error ? error.message : String(error);
  return jsonContent({ ok: false, error: { code: 'UNEXPECTED_ERROR', message, status: 500 } }, true);
}

export function requireStore(config: Pick<PlagiarismNoticeConfig, 'getCaseStore'>): PlagiarismCaseStore {
  const store = config.getCaseStore?.() ?? null;
  if (!store) {
    throw new PlagiarismNoticeError('PLAGIARISM_CASES_NOT_CONFIGURED', 'The plagiarism case table is not connected on this deployment (no Airtable key).', 503);
  }
  return store;
}

/** Cases hold a reporter's address and unproven claims about a creator, so a read needs a known reviewer. */
export function requireReviewer(getReviewer: () => ReviewerProfile | null): ReviewerProfile {
  const reviewer = getReviewer();
  if (!reviewer) {
    throw new PlagiarismNoticeError('REVIEWER_IDENTITY_UNAVAILABLE', 'Plagiarism cases need a mapped reviewer identity.', 503);
  }
  return reviewer;
}

function cut(value: string | null, max: number): string | null {
  if (value === null || value.length <= max) return value;
  return `${value.slice(0, max).trimEnd()}…`;
}

/** A case as a tool answer. The reporter's address is given only for one case read in full. */
export function describeCase(entry: PlagiarismCase, options: { full?: boolean; textChars?: number } = {}) {
  const max = options.full ? Number.MAX_SAFE_INTEGER : (options.textChars ?? 400);
  return {
    case_id: entry.caseId,
    created_at: entry.createdAt,
    date: entry.date,
    type_of_violation: entry.typeOfViolation,
    reason_for_complaint: entry.reasonForComplaint,
    template_names: entry.templateNames,
    ...(entry.templateCount > 1
      ? { case_note: 'This case links several templates. A case records one message link, so offender_notice cannot say which creator was told. Make one case for each reported template.' }
      : {}),
    violating_creators: entry.violatingCreators,
    decision: entry.decision,
    outcome: entry.outcome,
    resolved: entry.resolved,
    offender_notice: offenderNoticeState(entry),
    offender_message_link: entry.offenderMessageLink,
    reporter_answer: reporterAnswerState(entry),
    reporter_response_link: entry.reporterResponseLink,
    owner: entry.owner,
    offending_url: entry.offendingUrl,
    offended_reference: cut(entry.offendedReference, max),
    offense: cut(entry.offense, max),
    evaluation: entry.evaluation,
    ...(options.full ? { reporter_email: entry.reporterEmail } : {}),
  };
}

export { sameName };

/** The dashboard hides a round in a "(No Notification)" status, so a notice there would reach nobody. */
function isSilentStatus(status: string | undefined): boolean {
  return (status ?? '').trim().endsWith('(No Notification)');
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * The reference a notice comment carries: it names the case and the number of
 * the notice (1 for the first, which has no suffix). A repeated call finds its
 * own notice by it, so the same text for another case, or the same text in
 * ordinary review feedback, is never taken for this notice.
 */
export function noticeRef(caseId: string, number = 1): string {
  return number > 1 ? `plagiarism-case-${caseId}-${number}` : `plagiarism-case-${caseId}`;
}

/** The number of the notice a reference names for this case, or null when it names no notice of this case. */
export function noticeNumber(ref: string | null, caseId: string): number | null {
  const first = noticeRef(caseId);
  if (ref === first) return 1;
  const match = ref?.startsWith(`${first}-`) ? /^[1-9]\d{0,3}$/.exec(ref.slice(first.length + 1)) : null;
  return match ? Number(match[0]) : null;
}

function defaultNoticeLink(ref: { versionId: string }): string {
  return `https://airtable.com/${DEFAULT_AIRTABLE_BASE_ID}/${TABLE_IDS.assetVersions}/${ref.versionId}`;
}

function emailResult(notification: ReleaseNotification | undefined): Record<string, unknown> {
  return {
    // The email service accepted the message. That is not proof of delivery.
    email_accepted: notification?.status === 'sent',
    ...(notification ? { notification } : {}),
    ...(notification?.status === 'failed'
      ? { email_next_step: 'The notice is on the thread, but the email did not send. Call this tool again with the same arguments and plan_token: nothing is posted twice and the email is sent again.' }
      : {}),
  };
}

export function registerPlagiarismNoticeTools(
  server: Pick<McpServer, 'tool'>,
  getClient: () => AssetReader,
  getReviewer: () => ReviewerProfile | null,
  config: PlagiarismNoticeConfig = {},
): void {
  const recordIdSchema = z.string().regex(/^rec[A-Za-z0-9]{14}$/);

  server.tool(
    'template_review_plagiarism_cases',
    'Read-only: plagiarism and copyright reports about Marketplace templates, newest first, from the help-desk Airtable table "DMCA & Plagirism" (base Asset Operations Scratch; the public report form and the help-desk triage write there). Each case gives the reported template, the creator, the review team\'s decision and outcome, offender_notice: needed (no message to the creator is recorded, and a violation is decided or the template was delisted or the creator banned), sent, awaiting_decision, or not_required, and reporter_answer: needed (the team decided or acted, the case holds the reporter\'s address, and no answer to the reporter is recorded), sent, awaiting_decision, or no_address. state "needs_notice" lists open cases that wait for a notice; "needs_reporter_answer" lists every case, resolved or not, whose reporter has no recorded answer; "open" (default) lists cases not marked resolved; "all" lists every case. state "repeat_creators" lists creators, not cases: each creator with two or more major incidents, three or more minor violations, or a ban, with the step of the repeat rule and action_due. creator limits a case list to one creator and adds that creator\'s standing. Pass case_id to read one case in full, with the reporter\'s address and creator_standing for each creator of the case: the creator\'s other cases, their bans (from the ban table of the Marketplace Assets base, which the submission form enforces) and the step of the repeat rule. Read creator_standing before a Decision is recorded. A standing reads only: action_due says what the rule asks for, and a person takes each action. Never give a reporter\'s address or the text of a report to the reported creator. To file a report that is not in the table yet, use template_review_file_plagiarism_case; to record the decision, the evaluation or a note, use template_review_update_plagiarism_case; to notify the creator, use template_review_send_plagiarism_notice. Requires a mapped reviewer identity.',
    {
      case_id: recordIdSchema.optional().describe('One case, read in full.'),
      state: z.enum(['needs_notice', 'needs_reporter_answer', 'repeat_creators', 'open', 'all']).default('open'),
      creator: z.string().min(1).max(200).optional().describe('A creator name as the case holds it. Limits a case list to this creator, in every state but "repeat_creators".'),
      limit: z.number().int().min(1).max(100).default(25),
      text_chars: z.number().int().min(80).max(20_000).default(400).describe('Longest offense or reference text in a list answer.'),
    },
    async ({ case_id, state, creator, limit, text_chars }) => {
      try {
        requireReviewer(getReviewer);
        const store = requireStore(config);
        if (case_id) {
          const entry = await store.get(case_id);
          if (!entry) throw new PlagiarismNoticeError('PLAGIARISM_CASE_NOT_FOUND', 'No plagiarism case has this record id.', 404, { case_id });
          const [cases, bans] = await Promise.all([store.list(), readCreatorBans(config)]);
          return jsonContent({
            ok: true,
            data: {
              ...describeCase(entry, { full: true }),
              creator_standing: entry.violatingCreators.map((name) => creatorStanding(name, cases, standingOptions(config, bans))),
            },
          });
        }
        const all = await store.list();
        const open = all.filter((entry) => !entry.resolved);
        const needsNotice = open.filter((entry) => offenderNoticeState(entry) === 'needed');
        const needsReporterAnswer = all.filter((entry) => reporterAnswerState(entry) === 'needed');
        const totals = {
          all: all.length,
          open: open.length,
          needs_notice: needsNotice.length,
          needs_reporter_answer: needsReporterAnswer.length,
          awaiting_decision: open.filter((entry) => offenderNoticeState(entry) === 'awaiting_decision').length,
        };
        if (state === 'repeat_creators' || creator) {
          const options = standingOptions(config, await readCreatorBans(config));
          if (state === 'repeat_creators') {
            const standings = repeatCreators(all, options);
            return jsonContent({
              ok: true,
              state,
              count: standings.length,
              returned: Math.min(standings.length, limit),
              totals: { ...totals, repeat_creators: standings.length, creator_action_due: standings.filter((standing) => standing.repeat_rule.action_due).length },
              data: standings.slice(0, limit),
            });
          }
          const name = creator as string;
          const pool = state === 'all' ? all : state === 'needs_notice' ? needsNotice : state === 'needs_reporter_answer' ? needsReporterAnswer : open;
          const selected = pool.filter((entry) => entry.violatingCreators.some((other) => sameName(other, name)));
          return jsonContent({
            ok: true,
            state,
            creator: name,
            count: selected.length,
            returned: Math.min(selected.length, limit),
            totals,
            creator_standing: creatorStanding(name, all, options),
            data: selected.slice(0, limit).map((entry) => describeCase(entry, { textChars: text_chars })),
          });
        }
        const selected = state === 'all' ? all : state === 'needs_notice' ? needsNotice : state === 'needs_reporter_answer' ? needsReporterAnswer : open;
        return jsonContent({
          ok: true,
          state,
          count: selected.length,
          returned: Math.min(selected.length, limit),
          totals,
          data: selected.slice(0, limit).map((entry) => describeCase(entry, { textChars: text_chars })),
        });
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.tool(
    'template_review_send_plagiarism_notice',
    'CREATOR-FACING: send the creator of a reported template a plagiarism or copyright notice on the template\'s review comment thread, and record it on the case. The creator gets an email, reads the notice in the Asset Dashboard (Timeline tab of the template) and can answer there; no Zendesk ticket is opened. It works for a template that was reviewed before comment threads were in use. Call without confirm_send for a preview: recipient, version, thread state, the exact text, blockers, and a plan_token; nothing is written. Send only when the reviewer approved this exact text for this creator: call again with the same arguments, confirm_send=true and the plan_token. The case must hold a Decision or an Outcome (what the review team decided or did; a first contact can come before the final Decision, for example for a template that is delisted while the team looks into a report) and must link the template of asset_id. The send refuses when the version is in a "(No Notification)" status (the dashboard hides that thread; use template_review_create_ticket), when another draft waits on the thread (a release would send it too), when the asset has no creator email, when the case links more than one template (make one case for each template), or when the case already records a message to the creator. allow_repeat=true plans one more notice: run a new preview for it; the plan_token of a send that was made never posts again, it only sends an email that is still owed. The message is shown as written, with no greeting or sign-off added; **bold**, *italic*, links as [text](https://…) and lists are formatted. Do not name the reporter or quote the report unless the reviewer says to. On success the case gets "Message link (Offender)" and, when it has none, the Outcome "Notified Creator(s)"; a decided outcome such as "Delisted template" is kept. This tool does not delist (template_review_delist_template), does not answer the reporter, and does not mark the case resolved (template_review_update_plagiarism_case does that).',
    {
      case_id: recordIdSchema.describe('Record id of the case in "DMCA & Plagirism" (template_review_plagiarism_cases).'),
      asset_id: recordIdSchema.describe('Template asset record id of the reported template (template_review_search_assets).'),
      message: z.string().min(1).max(MAX_COMMENT_CHARS).describe('The notice, as the creator will read it.'),
      version_id: recordIdSchema.optional().describe('Version whose thread gets the notice. Default: the newest version of the asset.'),
      allow_repeat: z.boolean().default(false).describe('Plan one more notice although the case already records a message to the creator.'),
      confirm_send: z.boolean().default(false),
      plan_token: z.string().regex(/^[0-9a-f]{64}$/).optional().describe('From the preview; binds the send to that text, recipient and version.'),
    },
    async ({ case_id, asset_id, message, version_id, allow_repeat, confirm_send, plan_token }) => {
      try {
        const reviewer = requireReviewer(getReviewer);
        if (!reviewer.email) {
          throw new PlagiarismNoticeError('REVIEWER_EMAIL_UNAVAILABLE', 'The reviewer directory has no email for this reviewer; review comments need one.', 503);
        }
        const actorEmail = reviewer.email;
        const store = requireStore(config);
        const comments = config.getReviewComments?.() ?? null;
        if (!comments) {
          throw new PlagiarismNoticeError(
            'REVIEW_COMMENTS_NOT_CONFIGURED',
            'The review comments service is not connected on this deployment, so a notice cannot go on a comment thread. Use template_review_create_ticket.',
            503,
          );
        }
        const body = message.trim();
        if (!body) throw new PlagiarismNoticeError('NOTICE_TEXT_REQUIRED', 'The notice has no text.', 400);

        const entry = await store.get(case_id);
        if (!entry) throw new PlagiarismNoticeError('PLAGIARISM_CASE_NOT_FOUND', 'No plagiarism case has this record id.', 404, { case_id });
        const asset = await getClient().getAssetById(asset_id);
        if (!asset) {
          throw new PlagiarismNoticeError('ASSET_NOT_FOUND_OR_OUT_OF_SCOPE', 'Template asset not found in template-review scope.', 404, { asset_id });
        }
        if (!entry.templateNames.some((name) => sameName(name, asset.templateName ?? ''))) {
          throw new PlagiarismNoticeError(
            'PLAGIARISM_CASE_TEMPLATE_MISMATCH',
            entry.templateNames.length
              ? 'The case does not link this template. Check asset_id, or correct the Template link on the case.'
              : 'The case links no template. Link the reported template on the case in Airtable first.',
            409,
            { case_template_names: entry.templateNames, asset_template_name: asset.templateName ?? null },
          );
        }

        const versions = await getClient().listVersionsForAsset(asset_id);
        const version = version_id ? versions.find((candidate) => candidate.versionId === version_id) : versions[0];
        if (!version) {
          throw new PlagiarismNoticeError(
            'VERSION_NOT_FOUND',
            version_id ? 'This version does not belong to the asset.' : 'The asset has no version, so it has no comment thread.',
            404,
            { asset_id, ...(version_id ? { version_id } : {}) },
          );
        }

        const thread = await comments.listVersion(version.versionId, actorEmail);
        // The notices of this case on the thread, each with its number.
        const caseNotices = thread.flatMap((comment) => {
          const number = comment.visibility === 'internal' ? null : noticeNumber(comment.rubricRef, case_id);
          return number === null ? [] : [{ comment, number }];
        });
        const mine = (candidate: { comment: ReviewComment }) =>
          candidate.comment.authorEmail.toLowerCase() === actorEmail.toLowerCase() && candidate.comment.body === body;
        const sentNotices = caseNotices.filter((candidate) => candidate.comment.visibility === 'released');
        const lastNumber = Math.max(0, ...sentNotices.map((candidate) => candidate.number));
        // The sent notices with this text from this reviewer, newest first. A call with the plan_token of one of
        // those sends is a retry of it.
        const sentByMe = sentNotices.filter(mine).sort((a, b) => b.number - a.number);
        const sentBefore = sentByMe[0] ?? null;
        // The number a new notice gets. Without allow_repeat a case has one notice, so after the first there is no new one.
        const nextNumber = allow_repeat ? lastNumber + 1 : lastNumber === 0 ? 1 : null;
        // A draft of that notice that an earlier call saved and could not release.
        const pending =
          nextNumber === null
            ? null
            : (caseNotices.find((candidate) => candidate.comment.visibility === 'draft' && candidate.number === nextNumber && mine(candidate)) ?? null);
        const otherDrafts = thread.filter((comment) => comment.visibility === 'draft' && comment.id !== pending?.comment.id);
        const notice = buildReleaseNotice({
          email: asset.creatorEmail,
          name: asset.creatorName,
          assetName: asset.templateName,
          assetType: 'Template',
          versionNumber: version.versionNumber,
          kind: 'policy_notice',
        });

        const blockers: Array<{ code: string; message: string }> = [];
        if (entry.templateCount > 1) {
          blockers.push({
            code: 'CASE_LINKS_SEVERAL_TEMPLATES',
            message: `The case links ${entry.templateCount} templates. A case records one message link, so a notice is tracked for one template. Make one case for each reported template (template_review_file_plagiarism_case), then send from the case of this template.`,
          });
        }
        // A first contact can come before the final Decision, for example when a template is delisted while the
        // team looks into a report. The case must then show what was done.
        if (!entry.decision && !entry.outcome) {
          blockers.push({
            code: 'CASE_HAS_NO_DECISION_OR_OUTCOME',
            message: 'The case has no Decision and no Outcome. Record on the case what the review team decided or did (for example the Outcome "Delisted template") with template_review_update_plagiarism_case before the creator is notified.',
          });
        }
        if (isSilentStatus(version.reviewStatus)) {
          blockers.push({
            code: 'THREAD_HIDDEN_FROM_CREATOR',
            message: `The version is in the status "${version.reviewStatus}". The Asset Dashboard hides that thread, so the creator would not see the notice. Use template_review_create_ticket, or pass version_id for another version of this asset.`,
          });
        }
        if (otherDrafts.length) {
          blockers.push({
            code: 'OTHER_DRAFTS_ON_THREAD',
            message: `${otherDrafts.length} draft comment(s) wait on this version. A release would send them with the notice. Release or delete them first (template_review_list_comments shows them).`,
          });
        }
        if (!notice) {
          blockers.push({ code: 'NO_CREATOR_EMAIL', message: 'The asset record has no usable creator email, so nobody would be told about the notice. Correct the creator email on the asset, or use template_review_create_ticket with requester_email.' });
        }
        if (!allow_repeat && !sentBefore && (lastNumber > 0 || entry.offenderMessageLink)) {
          blockers.push({
            code: 'CASE_ALREADY_NOTIFIED',
            message: `${lastNumber > 0 ? 'This thread already holds a notice of this case.' : 'The case already records a message to the creator.'} Read it first. To send one more notice, pass allow_repeat=true.`,
          });
        }

        // One token for one notice: the number is part of it. The same token never posts twice;
        // a new preview with allow_repeat gives the token of the next notice.
        const tokenFor = (number: number) =>
          sha256Hex(JSON.stringify([case_id, asset_id, version.versionId, notice?.recipientEmail ?? null, body, actorEmail.toLowerCase(), number]));
        const newToken = nextNumber === null ? null : await tokenFor(nextNumber);
        const retryTokens = await Promise.all(sentByMe.map(async (candidate) => ({ candidate, token: await tokenFor(candidate.number) })));
        const retryToken = retryTokens[0]?.token ?? null;
        const plan = {
          case: { case_id, template_names: entry.templateNames, decision: entry.decision, outcome: entry.outcome, resolved: entry.resolved, offender_message_link: entry.offenderMessageLink },
          asset: { asset_id, template_name: asset.templateName ?? null, marketplace_status: asset.marketplaceStatus ?? null },
          version: { version_id: version.versionId, version_number: version.versionNumber ?? null, review_status: version.reviewStatus ?? null },
          recipient: notice ? { email: notice.recipientEmail, name: notice.recipientName ?? null } : null,
          thread: {
            comments: thread.length,
            released: thread.filter((comment) => comment.visibility === 'released').length,
            other_drafts: otherDrafts.length,
            notices_of_this_case: sentNotices.length,
            this_text_already_sent: sentBefore ? { comment_id: sentBefore.comment.id, notice_number: sentBefore.number } : false,
          },
          notice_number: nextNumber ?? sentBefore?.number ?? null,
          message: body,
          message_chars: body.length,
        };

        if (blockers.length) {
          return jsonContent({ ok: !confirm_send, sent: false, can_send: false, blockers, ...plan }, confirm_send);
        }
        if (!confirm_send) {
          return jsonContent({
            ok: true,
            sent: false,
            can_send: true,
            preview: true,
            ...plan,
            on_send: [
              nextNumber === null
                ? 'This notice is on the thread already. Nothing is posted again; an email that is still owed is sent.'
                : `The text is posted as one comment on the thread of this version and released to the creator.${sentBefore ? ` The same text is on the thread already (notice ${sentBefore.number}); this send posts it again as notice ${nextNumber}.` : ''}`,
              `An email goes to ${notice!.recipientEmail} with a link to the Asset Dashboard; the email does not hold the text.`,
              'The creator can answer on the thread (template_review_list_comments shows the answer).',
              entry.offenderMessageLink
                ? 'The case keeps the message link it has.'
                : `The case gets "Message link (Offender)"${entry.outcome ? '' : ` and the Outcome "${NOTIFIED_OUTCOME}"`}.`,
            ],
            plan_token: newToken ?? retryToken,
            next_step: 'Show the reviewer the recipient and the text. When the reviewer approves this exact send, call again with the same arguments, confirm_send=true and this plan_token.',
          });
        }
        const retryOf = retryTokens.find((entry) => entry.token === plan_token)?.candidate ?? null;
        if (!retryOf && (newToken === null || plan_token !== newToken)) {
          throw new PlagiarismNoticeError(
            'PLAN_TOKEN_MISMATCH',
            'plan_token does not match this text, recipient and version. Run the preview again (without confirm_send), show it to the reviewer, then send with the new plan_token. Nothing was written.',
            409,
          );
        }

        // One key for one notice, so a repeated call can never post the text twice.
        const posted: ReviewComment = retryOf
          ? retryOf.comment
          : (pending?.comment ??
            (await comments.add(version.versionId, actorEmail, {
              assetRef: asset.assetId,
              body,
              visibility: 'draft',
              rubricRef: noticeRef(case_id, nextNumber!),
              requestKey: `plg-${newToken!.slice(0, 48)}`,
            })));
        const alreadyReleased = posted.visibility === 'released';
        // With the draft named, the service releases nothing if any other draft appeared since the read above.
        // An empty list releases nothing and sends an email that is still owed from an earlier call.
        const { released, notification } = await comments.release(
          version.versionId,
          actorEmail,
          notice,
          alreadyReleased ? [] : [{ id: posted.id, editedAt: posted.editedAt }],
        );

        const link = (config.noticeLink ?? defaultNoticeLink)({ assetId: asset.assetId, versionId: version.versionId });
        const caseFields = {
          ...(entry.offenderMessageLink ? {} : { messageLink: link }),
          ...(entry.outcome ? {} : { outcome: NOTIFIED_OUTCOME }),
        };
        let caseUpdate: Record<string, unknown> = { ok: true, written: {}, note: 'The case already had a message link and an outcome; nothing was written.' };
        if (Object.keys(caseFields).length) {
          try {
            const updated = await store.recordOffenderNotice(case_id, caseFields);
            caseUpdate = { ok: true, written: caseFields, offender_message_link: updated.offenderMessageLink, outcome: updated.outcome };
          } catch (error) {
            // The creator has the notice. A failed record must not read as a failed send.
            caseUpdate = {
              ok: false,
              error: error instanceof Error ? error.message : String(error),
              set_by_hand: caseFields,
              note: 'The notice was sent, but the case was not updated. Set these values on the case in Airtable. Do not send again.',
            };
          }
        }

        return jsonContent({
          ok: true,
          sent: true,
          ...(alreadyReleased ? { already_released: true, note: 'This notice was on the thread before this call. Nothing was posted again.' } : {}),
          reviewer: { email: actorEmail, ...(reviewer.name ? { name: reviewer.name } : {}) },
          case_id,
          asset_id: asset.assetId,
          template_name: asset.templateName ?? null,
          version_id: version.versionId,
          comment_id: posted.id,
          notice_number: noticeNumber(posted.rubricRef, case_id),
          released,
          recipient_email: notice!.recipientEmail,
          ...emailResult(notification),
          notice_link: link,
          case_update: caseUpdate,
          next_steps: [
            'The creator reads and answers in the Asset Dashboard. Read an answer with template_review_list_comments for this version, or template_review_search_comments with kind "creator_reply".',
            'Answer the reporter on the channel the report came from, and put that link in "Response link (Reporter)" on the case.',
            'Mark the case resolved in Airtable when both sides are answered.',
          ],
        });
      } catch (error) {
        return asError(error);
      }
    },
  );
}
