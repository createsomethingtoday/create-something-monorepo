// Creator standing for plagiarism cases.
//
// A case row holds one report about one template. What the review team does
// about a creator (a pause or a ban on submissions) is recorded in another
// table of the Marketplace Assets base, which the submission form reads to
// refuse a submission. Until December 2026 nothing joined the two, so a
// reviewer who decided a case did not see the creator's earlier cases or bans,
// and a repeat was handled differently each time.
//
// This module joins them for one creator and says which step of the repeat
// rule the creator is at. It reads only. It never delists, bans or notifies.

import type { PlagiarismCase } from './plagiarism-notices.js';
import { DEFAULT_AIRTABLE_BASE_ID } from './schema.js';

/** The ban table of the Marketplace Assets base (the creator field "❌Banned Instance" links it). */
export const DEFAULT_CREATOR_BANS_TABLE_ID = 'tblEaBjs3Y6f4YmlR';
/** 🎨Creators in the Marketplace Assets base. */
export const DEFAULT_CREATORS_TABLE_ID = 'tbljt0plqxdMARZXb';

/** Field IDs of the ban table, so a renamed column does not break the read. */
export const CREATOR_BAN_FIELDS = {
  reason: 'fldccxrINZTdo3IQf',
  type: 'fldtPrRHu9QCdiopa',
  creators: 'fldiWhTkXATmC28al',
  startDate: 'fld4EOCD3gXVlURPu',
  endDate: 'fldYGH9I7jWyrY8sc',
  /** Formula: "Active" from the start date to the end date, "Lifted" after it. */
  status: 'fldIvMlWqF6LZeLeW',
} as const;
/** The creators table is read by field name, as the submission worker reads it. */
const CREATOR_NAME_FIELD = 'Name';

const MAJOR = 'Major violation';
const MINOR = 'Minor violation';
/** Minor violations at which the review lead looks at the pattern. A review, not an action. */
const MINOR_PATTERN_CASES = 3;

/**
 * The repeat rule, in one place. It is the stricter rule the review lead chose in December 2026:
 * a second major violation costs the creator every template and their submissions.
 */
export const REPEAT_RULE = {
  first_major:
    'First major violation: delist the template and send the creator a notice. The notice must say that a second major violation removes all of the creator\'s templates from the Marketplace and ends their submissions.',
  second_major:
    'Second major violation: delist all of the creator\'s templates and end their submissions. To end submissions, add a Permanent record for the creator in the ban table of the Marketplace Assets base (the creator field "❌Banned Instance"); the submission form reads it. Tell the creator in the notice, with the appeal route: a reply on the notice thread within 14 days, decided by the review lead. Then record the Outcome "Banned creator" on the case.',
  minor_pattern: `${MINOR_PATTERN_CASES} or more minor violations: the review lead looks at the pattern and decides if it is a major violation. No action follows from the count alone.`,
  incident:
    'A major incident is one or more major violations with the same report date. Reports made on one day count once, because the creator had no notice between them. Minor violations are counted by case.',
} as const;

export interface CreatorBan {
  banId: string;
  /** Names of the linked creator records. */
  creators: string[];
  reason: string | null;
  /** "Temporary" or "Permanent". */
  type: string | null;
  startDate: string | null;
  endDate: string | null;
  /** "Active" or "Lifted", as the table computes it. */
  status: string | null;
}

export interface CreatorBanReader {
  /** Every ban record, with the names of the creators it links. */
  list(): Promise<CreatorBan[]>;
}

export interface AirtableCreatorBanReaderOptions {
  apiKey: string;
  baseId?: string;
  bansTableId?: string;
  creatorsTableId?: string;
  fetch?: typeof fetch;
}

const BAN_TIMEOUT_MS = 15_000;
/** The table held 8 records in December 2026. */
const BAN_MAX_RECORDS = 500;
/** Airtable limits the length of a formula in a URL; 40 record ids stay well under it. */
const CREATOR_ID_CHUNK = 40;

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** The ban table over the Airtable REST API, with the token of the Marketplace Assets base. */
export class AirtableCreatorBanReader implements CreatorBanReader {
  private readonly bansUrl: string;
  private readonly creatorsUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: AirtableCreatorBanReaderOptions) {
    const baseId = options.baseId?.trim() || DEFAULT_AIRTABLE_BASE_ID;
    this.bansUrl = `https://api.airtable.com/v0/${baseId}/${options.bansTableId?.trim() || DEFAULT_CREATOR_BANS_TABLE_ID}`;
    this.creatorsUrl = `https://api.airtable.com/v0/${baseId}/${options.creatorsTableId?.trim() || DEFAULT_CREATORS_TABLE_ID}`;
    // A bare `fetch` stored on an object loses its `this` on Cloudflare Workers ("Illegal invocation").
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
  }

  async list(): Promise<CreatorBan[]> {
    const params = new URLSearchParams({ returnFieldsByFieldId: 'true', maxRecords: String(BAN_MAX_RECORDS) });
    const records = await this.pages(this.bansUrl, params);
    const linked = records.map((record) => {
      const links = record.fields?.[CREATOR_BAN_FIELDS.creators];
      return Array.isArray(links) ? links.filter((id): id is string => typeof id === 'string') : [];
    });
    const names = await this.creatorNames([...new Set(linked.flat())]);
    return records.map((record, index) => ({
      banId: record.id,
      creators: linked[index].map((id) => names.get(id)).filter((name): name is string => Boolean(name)),
      reason: text(record.fields?.[CREATOR_BAN_FIELDS.reason]),
      type: text(record.fields?.[CREATOR_BAN_FIELDS.type]),
      startDate: text(record.fields?.[CREATOR_BAN_FIELDS.startDate]),
      endDate: text(record.fields?.[CREATOR_BAN_FIELDS.endDate]),
      status: text(record.fields?.[CREATOR_BAN_FIELDS.status]),
    }));
  }

  /** A link holds a record id, so the names come from the creators table. */
  private async creatorNames(ids: string[]): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    for (let at = 0; at < ids.length; at += CREATOR_ID_CHUNK) {
      const chunk = ids.slice(at, at + CREATOR_ID_CHUNK).filter((id) => /^rec[A-Za-z0-9]{14}$/.test(id));
      if (!chunk.length) continue;
      const params = new URLSearchParams({ filterByFormula: `OR(${chunk.map((id) => `RECORD_ID()='${id}'`).join(',')})` });
      params.append('fields[]', CREATOR_NAME_FIELD);
      for (const record of await this.pages(this.creatorsUrl, params)) {
        const name = text(record.fields?.[CREATOR_NAME_FIELD]);
        if (name) names.set(record.id, name);
      }
    }
    return names;
  }

  private async pages(url: string, params: URLSearchParams): Promise<Array<{ id: string; fields?: Record<string, unknown> }>> {
    const records: Array<{ id: string; fields?: Record<string, unknown> }> = [];
    let offset: string | undefined;
    for (let page = 0; page < 10; page += 1) {
      if (offset) params.set('offset', offset);
      const response = await this.fetchImpl(`${url}?${params.toString()}`, {
        headers: { Authorization: `Bearer ${this.options.apiKey}` },
        signal: AbortSignal.timeout(BAN_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`Airtable returned HTTP ${response.status} for the creator ban table.`);
      const body = (await response.json()) as { records?: Array<{ id: string; fields?: Record<string, unknown> }>; offset?: string };
      records.push(...(body.records ?? []));
      offset = body.offset;
      if (!offset) break;
    }
    return records;
  }
}

/** Null without an Airtable key; a standing then shows the cases and says the bans were not read. */
export function buildCreatorBanReader(options: Partial<AirtableCreatorBanReaderOptions>): CreatorBanReader | null {
  const apiKey = options.apiKey?.trim();
  return apiKey ? new AirtableCreatorBanReader({ ...options, apiKey }) : null;
}

/** A date the repeat rule starts on, or null when the value is not a date (the rule is then not in effect). */
export function parseRuleDate(value: string | undefined | null): string | null {
  const trimmed = value?.trim() ?? '';
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

/** Creator and template names are compared without case and outer spaces. */
export function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function reportDate(entry: Pick<PlagiarismCase, 'date' | 'createdAt'>): string | null {
  return entry.date ?? entry.createdAt?.slice(0, 10) ?? null;
}

/** The report dates of the major violations, oldest first, each date once. A case with no date counts as its own incident. */
function majorIncidentDates(cases: PlagiarismCase[]): string[] {
  const dated = new Set<string>();
  let undated = 0;
  for (const entry of cases) {
    if (entry.decision !== MAJOR) continue;
    const date = reportDate(entry);
    if (date) dated.add(date);
    else undated += 1;
  }
  return [...[...dated].sort(), ...Array.from({ length: undated }, () => '')];
}

export type RepeatRuleStep = 'no_major' | 'first_major' | 'second_major';
/**
 * sent: a link to the answer is on the case. needed: the team decided or acted, the case holds the reporter's address,
 * and no answer is recorded. no_address: the report came with no address (for example from the creator community).
 */
export type ReporterAnswerState = 'sent' | 'needed' | 'awaiting_decision' | 'no_address';

export function reporterAnswerState(entry: Pick<PlagiarismCase, 'reporterResponseLink' | 'reporterEmail' | 'decision' | 'outcome'>): ReporterAnswerState {
  if (entry.reporterResponseLink) return 'sent';
  if (!entry.decision && !entry.outcome) return 'awaiting_decision';
  return entry.reporterEmail ? 'needed' : 'no_address';
}

export interface CreatorStandingOptions {
  /** null: the ban table was not read. */
  bans: CreatorBan[] | null;
  /** The date the repeat rule took effect (YYYY-MM-DD). null: the rule is not in effect, and the standing only informs. */
  ruleFrom: string | null;
}

export interface CreatorStanding {
  creator: string;
  major_incidents: number;
  /** Cases, not incidents: a minor violation starts no step of the rule, so each one counts. */
  minor_cases: number;
  /** The creator's cases, newest first. */
  cases: Array<{ case_id: string; date: string | null; template_names: string[]; decision: string | null; outcome: string | null; resolved: boolean }>;
  /** null: the ban table was not read, so a ban can exist that this answer does not show. */
  bans: Array<{ type: string | null; start_date: string | null; end_date: string | null; status: string | null; reason: string | null }> | null;
  active_ban: boolean | null;
  repeat_rule: {
    in_effect: boolean;
    from: string | null;
    step: RepeatRuleStep;
    /** True only when the rule is in effect, the latest major incident is on or after its start, and no permanent ban is active. */
    action_due: boolean;
    rule: string | null;
    notes: string[];
  };
}

/** What the review team decided about one creator, the creator's bans, and the step of the repeat rule. */
export function creatorStanding(creator: string, allCases: PlagiarismCase[], options: CreatorStandingOptions): CreatorStanding {
  const cases = allCases.filter((entry) => entry.violatingCreators.some((name) => sameName(name, creator)));
  const majors = majorIncidentDates(cases);
  const minorCases = cases.filter((entry) => entry.decision === MINOR).length;
  const bans = options.bans?.filter((ban) => ban.creators.some((name) => sameName(name, creator))) ?? null;
  const activeBans = bans?.filter((ban) => ban.status === 'Active') ?? null;
  const permanentBanActive = activeBans?.some((ban) => ban.type === 'Permanent') ?? false;

  const step: RepeatRuleStep = majors.length === 0 ? 'no_major' : majors.length === 1 ? 'first_major' : 'second_major';
  const latestMajor = majors.filter(Boolean).at(-1) ?? null;
  const inEffect = options.ruleFrom !== null;
  // A major incident before the rule start was decided when no rule was published, so it starts no action by itself.
  const underRule = inEffect && latestMajor !== null && latestMajor >= (options.ruleFrom as string);
  const actionDue = step === 'second_major' && underRule && !permanentBanActive;

  const notes: string[] = [];
  if (!inEffect) notes.push('The repeat rule is not in effect on this deployment (no start date is set). This standing informs the reviewer; it starts no action.');
  if (step === 'second_major' && inEffect && !underRule) {
    notes.push(`The latest major incident (${latestMajor ?? 'no date'}) is before the rule start (${options.ruleFrom}). The review lead decides what to do about this creator.`);
  }
  if (step === 'second_major' && permanentBanActive) notes.push('A permanent ban is active for this creator.');
  if (bans === null) notes.push('The ban table was not read, so a ban can exist that this answer does not show. Check the creator record before an action.');
  if (activeBans?.length && !permanentBanActive) notes.push('A temporary ban is active for this creator.');
  if (minorCases >= MINOR_PATTERN_CASES) notes.push(REPEAT_RULE.minor_pattern);
  if (majors.length > 1) notes.push(REPEAT_RULE.incident);

  return {
    creator,
    major_incidents: majors.length,
    minor_cases: minorCases,
    cases: cases
      .slice()
      .sort((a, b) => (reportDate(b) ?? '').localeCompare(reportDate(a) ?? ''))
      .map((entry) => ({
        case_id: entry.caseId,
        date: reportDate(entry),
        template_names: entry.templateNames,
        decision: entry.decision,
        outcome: entry.outcome,
        resolved: entry.resolved,
      })),
    bans:
      bans?.map((ban) => ({ type: ban.type, start_date: ban.startDate, end_date: ban.endDate, status: ban.status, reason: ban.reason })) ?? null,
    active_ban: activeBans ? activeBans.length > 0 : null,
    repeat_rule: {
      in_effect: inEffect,
      from: options.ruleFrom,
      step,
      action_due: actionDue,
      rule: step === 'no_major' ? null : REPEAT_RULE[step],
      notes,
    },
  };
}

/** Every creator with two or more major incidents, three or more minor violations, or a ban; the creators with an action due first. */
export function repeatCreators(allCases: PlagiarismCase[], options: CreatorStandingOptions): CreatorStanding[] {
  const names = new Map<string, string>();
  for (const entry of allCases) for (const name of entry.violatingCreators) names.set(name.trim().toLowerCase(), name.trim());
  for (const ban of options.bans ?? []) for (const name of ban.creators) if (!names.has(name.trim().toLowerCase())) names.set(name.trim().toLowerCase(), name.trim());
  return [...names.values()]
    .map((name) => creatorStanding(name, allCases, options))
    .filter((standing) => standing.major_incidents >= 2 || standing.minor_cases >= MINOR_PATTERN_CASES || (standing.bans?.length ?? 0) > 0)
    .sort(
      (a, b) =>
        Number(b.repeat_rule.action_due) - Number(a.repeat_rule.action_due) ||
        b.major_incidents - a.major_incidents ||
        b.minor_cases - a.minor_cases ||
        a.creator.localeCompare(b.creator),
    );
}

export interface CreatorStandingConfig {
  /** Returns null when no Airtable key is set; a standing then says the bans were not read. */
  getCreatorBans?: () => CreatorBanReader | null;
  /** PLAGIARISM_REPEAT_RULE_FROM: the date the repeat rule took effect (YYYY-MM-DD). Unset: the rule is not in effect. */
  repeatRuleFrom?: string | null;
}

/** The bans, or null when the table cannot be read. A standing must not fail because the ban table did not answer. */
export async function readCreatorBans(config: CreatorStandingConfig): Promise<CreatorBan[] | null> {
  const reader = config.getCreatorBans?.() ?? null;
  if (!reader) return null;
  try {
    return await reader.list();
  } catch {
    return null;
  }
}

export function standingOptions(config: CreatorStandingConfig, bans: CreatorBan[] | null): CreatorStandingOptions {
  return { bans, ruleFrom: parseRuleDate(config.repeatRuleFrom) };
}
