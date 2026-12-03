/**
 * Decision proposals: a bot stores a list of decisions, a person approves chosen lines of it, and
 * the bot may then run exactly those lines, once. A line is a decision on a version or the one listing
 * step in LISTING_STEP_ACTION. This file holds the record, the stores and the rules; the tools in
 * tools.ts call it. Nothing here writes to Airtable, Zendesk or a listing.
 */
import { createHash, randomBytes } from 'node:crypto';

/** The one listing change a proposal line can hold: the live listing of a version in review goes to APPROVED and PRIVATE. */
export const LISTING_STEP_ACTION = 'app_review_set_listing_private_approved';

export const PROPOSAL_ACTIONS = [
  'app_review_approve_version',
  'app_review_request_changes',
  'app_review_reject_version',
  LISTING_STEP_ACTION,
] as const;
export type ProposalAction = (typeof PROPOSAL_ACTIONS)[number];

export const MAX_PROPOSAL_ITEMS = 25;
/**
 * A listing line costs one call of the listing route when it is stored and two when it runs (three when the route
 * does not confirm the write); the route allows 30 calls a minute.
 */
export const MAX_LISTING_STEP_ITEMS = 5;
/** The name, the slug and the app name that a listing line stores and shows are cut to this length. */
export const LISTING_TEXT_MAX = 120;
const HOUR_MS = 60 * 60 * 1000;
/** A proposal can be approved for this long after it was created. */
export const APPROVAL_WINDOW_MS = 72 * HOUR_MS;
/** An approval can be executed for this long after it was given. */
export const EXECUTION_WINDOW_MS = 24 * HOUR_MS;
/** A run with no stored results holds the draft lock for a bot for this long after the run started. */
export const RUNNING_LOCK_MS = 30 * 60 * 1000;

/** A feedback draft on the version when the bot proposed the line. The text is what the person approving reads. */
export interface ProposalDraft {
  id: string;
  edited_at: string | null;
  text: string;
  /** SHA-256 of the trimmed text; the line is skipped when a draft's text no longer has this hash. */
  text_hash: string;
}

export interface ProposalItem {
  /** 1-based and unique within the proposal. */
  line: number;
  action: ProposalAction;
  /** The exact arguments of the action's tool, as that tool's schema parsed them. */
  args: Record<string, unknown>;
  /** The review status of the version when the bot prepared the line; the line is skipped if it moved. */
  expected_review_status: string;
  /**
   * Every draft comment on the version when the line was stored, read by the server. They are part of the
   * items hash, so an approval covers exactly the drafts the decision would release. Absent = none were stored.
   */
  drafts?: ProposalDraft[];
  /**
   * The review feedback field of the version when the line was stored, read by the server. It is part of the
   * items hash, so an approval covers the text the decision would send. The line is skipped when it changed.
   */
  current_review_feedback?: { text: string; text_hash: string };
  /**
   * Only on a line of the listing step: the listing the server read when the line was stored. It is part of the
   * items hash, so an approval covers this one listing, and the run writes to no other. Such a line sends no text,
   * so it holds no drafts and no review feedback. The name, the slug and the app name are text of the developer,
   * cut to LISTING_TEXT_MAX; `text_cut` names the ones that were cut. The run refuses when one of them, or the app
   * the listing is for, is no longer what was stored.
   */
  listing?: {
    mrp_id: string;
    status: string | null;
    visibility: string | null;
    resource_type: string | null;
    resource_id: string | null;
    name: string | null;
    slug: string | null;
    asset_id: string | null;
    asset_app_name: string | null;
    text_cut?: string[];
  };
}

export type ProposalStatus = 'proposed' | 'approved' | 'executed' | 'rejected' | 'expired';

/** `write_unconfirmed`: the write of a listing line was sent and the route did not confirm it. The listing can be changed. */
export type LineOutcome = 'ok' | 'error' | 'write_unconfirmed' | 'skipped_stale' | 'skipped_drafts_changed' | 'skipped_feedback_changed' | 'skipped_audit_failed' | 'skipped_run_too_long' | 'not_approved';

export interface LineResult {
  line: number;
  action: ProposalAction;
  version_id: string;
  outcome: LineOutcome;
  error?: { code: string; message: string };
  /** A decision that went through but whose feedback step failed says so here. */
  note?: string;
}

/** The row as stored. `status` is the stored value; use effectiveStatus for the one to show. */
export interface ProposalRecord {
  id: string;
  createdAt: string;
  createdBy: string;
  status: Exclude<ProposalStatus, 'expired'>;
  note: string | null;
  items: ProposalItem[];
  itemsHash: string;
  approvedBy: string | null;
  approvedAt: string | null;
  approvedLines: number[] | null;
  /** True when the approver's account is the account that created the proposal. Null until approved. */
  selfApproved: boolean | null;
  /** The reviewer account a bot acts for (its `onBehalfOf`) when it created the proposal. Null for a person's proposal. */
  createdOnBehalfOf: string | null;
  /** The approver's account id. A bot is shown this and never the approver's email. */
  approvedByAccount: string | null;
  /** True when the approver's account is the `onBehalfOf` account of the bot that created the proposal. Null until approved. */
  approverIsOnBehalfOf: boolean | null;
  /** The reason given when a person rejected the proposal. */
  rejectReason: string | null;
  executedAt: string | null;
  results: LineResult[] | null;
}

/** The account behind an actor string: a bot call is recorded as `<account>#<profile>`. */
export function accountOf(actor: string): string {
  const mark = actor.indexOf('#');
  return mark < 0 ? actor : actor.slice(0, mark);
}

/**
 * Every change of state is a compare-and-set on the stored status, so two callers racing for the
 * same proposal cannot both win. A method that returns false changed nothing.
 */
export interface ProposalStore {
  insert(record: ProposalRecord): Promise<void>;
  get(id: string): Promise<ProposalRecord | null>;
  /** Newest first. `createdByAccount` filters in the query, so the limit counts only that account's proposals. */
  list(limit: number, createdByAccount?: string): Promise<ProposalRecord[]>;
  /**
   * Every proposal whose stored status is proposed or approved (expired ones included; filter with effectiveStatus),
   * and every executed proposal whose results are not stored yet and whose run started less than RUNNING_LOCK_MS before `now`.
   */
  listOpen(now: number): Promise<ProposalRecord[]>;
  approve(
    id: string,
    approval: { approvedBy: string; approvedByAccount: string; approvedAt: string; lines: number[]; selfApproved: boolean; approverIsOnBehalfOf: boolean },
  ): Promise<boolean>;
  /** From proposed or approved only. */
  reject(id: string, reason?: string | null): Promise<boolean>;
  /** approved -> executed. The only way to start a run, and it works once. */
  startExecution(id: string, executedAt: string): Promise<boolean>;
  saveResults(id: string, results: LineResult[]): Promise<void>;
}

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, child]) => child !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function hashItems(items: ProposalItem[]): string {
  return createHash('sha256').update(canonicalJson(items)).digest('hex');
}

export function newProposalId(): string {
  return `prop_${randomBytes(16).toString('hex')}`;
}

export function approvalDeadline(record: ProposalRecord): string {
  return new Date(Date.parse(record.createdAt) + APPROVAL_WINDOW_MS).toISOString();
}

export function executionDeadline(record: ProposalRecord): string | null {
  return record.approvedAt ? new Date(Date.parse(record.approvedAt) + EXECUTION_WINDOW_MS).toISOString() : null;
}

/** The run started (the status is executed), its results are not stored yet, and it started less than RUNNING_LOCK_MS ago. */
export function isRunning(record: ProposalRecord, now: number): boolean {
  return record.status === 'executed' && record.results === null && record.executedAt !== null && now < Date.parse(record.executedAt) + RUNNING_LOCK_MS;
}

/** After a deadline, a proposal that was not approved or an approval that was not run reads as expired. */
export function effectiveStatus(record: ProposalRecord, now: number): ProposalStatus {
  if (record.status === 'proposed' && now > Date.parse(record.createdAt) + APPROVAL_WINDOW_MS) return 'expired';
  if (record.status === 'approved' && (!record.approvedAt || now > Date.parse(record.approvedAt) + EXECUTION_WINDOW_MS)) return 'expired';
  return record.status;
}

export function createMemoryProposalStore(): ProposalStore & { records: Map<string, ProposalRecord> } {
  const records = new Map<string, ProposalRecord>();
  const copy = (record: ProposalRecord): ProposalRecord => structuredClone(record);
  return {
    records,
    async insert(record) {
      records.set(record.id, copy(record));
    },
    async get(id) {
      const record = records.get(id);
      return record ? copy(record) : null;
    },
    async list(limit, createdByAccount) {
      return [...records.values()]
        .filter((record) => createdByAccount === undefined || accountOf(record.createdBy) === createdByAccount)
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
        .slice(0, limit)
        .map(copy);
    },
    async listOpen(now) {
      return [...records.values()].filter((record) => record.status === 'proposed' || record.status === 'approved' || isRunning(record, now)).map(copy);
    },
    async approve(id, approval) {
      const record = records.get(id);
      if (!record || record.status !== 'proposed') return false;
      Object.assign(record, { status: 'approved', approvedBy: approval.approvedBy, approvedAt: approval.approvedAt, approvedLines: [...approval.lines], selfApproved: approval.selfApproved, approvedByAccount: approval.approvedByAccount, approverIsOnBehalfOf: approval.approverIsOnBehalfOf });
      return true;
    },
    async reject(id, reason) {
      const record = records.get(id);
      if (!record || (record.status !== 'proposed' && record.status !== 'approved')) return false;
      Object.assign(record, { status: 'rejected', rejectReason: reason ?? null });
      return true;
    },
    async startExecution(id, executedAt) {
      const record = records.get(id);
      if (!record || record.status !== 'approved') return false;
      Object.assign(record, { status: 'executed', executedAt });
      return true;
    },
    async saveResults(id, results) {
      const record = records.get(id);
      if (record) record.results = structuredClone(results);
    },
  };
}

/** Structural subset of D1Database so src/ stays free of workers-types. */
export interface ProposalD1Like {
  prepare(query: string): {
    bind(...values: unknown[]): {
      first<T = Record<string, unknown>>(): Promise<T | null>;
      run(): Promise<{ meta?: { changes?: number } }>;
      all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
    };
    all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
    run(): Promise<unknown>;
  };
}

const TABLE = 'app_review_decision_proposals';

interface ProposalRow {
  id: string;
  created_at: string;
  created_by: string;
  status: ProposalRecord['status'];
  note: string | null;
  items_json: string;
  items_hash: string;
  approved_by: string | null;
  approved_at: string | null;
  approved_lines_json: string | null;
  self_approved: number | null;
  created_on_behalf_of: string | null;
  approved_by_account: string | null;
  approver_is_on_behalf_of: number | null;
  reject_reason: string | null;
  executed_at: string | null;
  results_json: string | null;
}

function fromRow(row: ProposalRow): ProposalRecord {
  return {
    id: row.id,
    createdAt: row.created_at,
    createdBy: row.created_by,
    status: row.status,
    note: row.note,
    items: JSON.parse(row.items_json) as ProposalItem[],
    itemsHash: row.items_hash,
    approvedBy: row.approved_by,
    approvedAt: row.approved_at,
    approvedLines: row.approved_lines_json ? (JSON.parse(row.approved_lines_json) as number[]) : null,
    selfApproved: row.self_approved === null || row.self_approved === undefined ? null : row.self_approved === 1,
    createdOnBehalfOf: row.created_on_behalf_of ?? null,
    approvedByAccount: row.approved_by_account ?? null,
    approverIsOnBehalfOf: row.approver_is_on_behalf_of === null || row.approver_is_on_behalf_of === undefined ? null : row.approver_is_on_behalf_of === 1,
    rejectReason: row.reject_reason ?? null,
    executedAt: row.executed_at,
    results: row.results_json ? (JSON.parse(row.results_json) as LineResult[]) : null,
  };
}

/** Proposals live in the Worker's D1 (the TELEMETRY_DB binding), one row each, JSON columns as text. */
export function createD1ProposalStore(db: ProposalD1Like): ProposalStore {
  let ensured = false;
  const ensureTable = async () => {
    if (ensured) return;
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS ${TABLE} (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, created_by TEXT NOT NULL, status TEXT NOT NULL, note TEXT, items_json TEXT NOT NULL, items_hash TEXT NOT NULL, approved_by TEXT, approved_at TEXT, approved_lines_json TEXT, self_approved INTEGER, created_on_behalf_of TEXT, approved_by_account TEXT, approver_is_on_behalf_of INTEGER, reject_reason TEXT, executed_at TEXT, results_json TEXT)`,
      )
      .run();
    // A table made before these columns existed keeps working: add what it lacks.
    const { results: columns } = await db.prepare(`PRAGMA table_info(${TABLE})`).all<{ name: string }>();
    for (const [name, type] of [['self_approved', 'INTEGER'], ['reject_reason', 'TEXT'], ['created_on_behalf_of', 'TEXT'], ['approved_by_account', 'TEXT'], ['approver_is_on_behalf_of', 'INTEGER']] as const) {
      if (columns.some((column) => column.name === name)) continue;
      try {
        await db.prepare(`ALTER TABLE ${TABLE} ADD COLUMN ${name} ${type}`).run();
      } catch {
        // Another call added it first.
      }
    }
    ensured = true;
  };
  const changed = (result: { meta?: { changes?: number } }) => (result.meta?.changes ?? 0) > 0;

  return {
    async insert(record) {
      await ensureTable();
      await db
        .prepare(
          `INSERT INTO ${TABLE} (id, created_at, created_by, status, note, items_json, items_hash, created_on_behalf_of) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(record.id, record.createdAt, record.createdBy, record.status, record.note, JSON.stringify(record.items), record.itemsHash, record.createdOnBehalfOf)
        .run();
    },
    async get(id) {
      await ensureTable();
      const row = await db.prepare(`SELECT * FROM ${TABLE} WHERE id = ?`).bind(id).first<ProposalRow>();
      return row ? fromRow(row) : null;
    },
    async list(limit, createdByAccount) {
      await ensureTable();
      const cap = Math.max(1, Math.floor(limit));
      // The creator is `<account>` or `<account>#<profile>`; compared with substr, so no LIKE escape is needed.
      const { results } =
        createdByAccount === undefined
          ? await db.prepare(`SELECT * FROM ${TABLE} ORDER BY created_at DESC LIMIT ${cap}`).all<ProposalRow>()
          : await db
              .prepare(`SELECT * FROM ${TABLE} WHERE (created_by = ? OR substr(created_by, 1, ?) = ?) ORDER BY created_at DESC LIMIT ${cap}`)
              .bind(createdByAccount, createdByAccount.length + 1, `${createdByAccount}#`)
              .all<ProposalRow>();
      return results.map(fromRow);
    },
    async listOpen(now) {
      await ensureTable();
      // executed_at is an ISO string, so the text order is the time order.
      const { results } = await db
        .prepare(`SELECT * FROM ${TABLE} WHERE status IN ('proposed', 'approved') OR (status = 'executed' AND results_json IS NULL AND executed_at > ?)`)
        .bind(new Date(now - RUNNING_LOCK_MS).toISOString())
        .all<ProposalRow>();
      return results.map(fromRow);
    },
    async approve(id, approval) {
      await ensureTable();
      return changed(
        await db
          .prepare(
            `UPDATE ${TABLE} SET status = 'approved', approved_by = ?, approved_at = ?, approved_lines_json = ?, self_approved = ?, approved_by_account = ?, approver_is_on_behalf_of = ? WHERE id = ? AND status = 'proposed'`,
          )
          .bind(approval.approvedBy, approval.approvedAt, JSON.stringify(approval.lines), approval.selfApproved ? 1 : 0, approval.approvedByAccount, approval.approverIsOnBehalfOf ? 1 : 0, id)
          .run(),
      );
    },
    async reject(id, reason) {
      await ensureTable();
      return changed(
        await db.prepare(`UPDATE ${TABLE} SET status = 'rejected', reject_reason = ? WHERE id = ? AND status IN ('proposed', 'approved')`).bind(reason ?? null, id).run(),
      );
    },
    async startExecution(id, executedAt) {
      await ensureTable();
      return changed(
        await db.prepare(`UPDATE ${TABLE} SET status = 'executed', executed_at = ? WHERE id = ? AND status = 'approved'`).bind(executedAt, id).run(),
      );
    },
    async saveResults(id, results) {
      await ensureTable();
      await db.prepare(`UPDATE ${TABLE} SET results_json = ? WHERE id = ?`).bind(JSON.stringify(results), id).run();
    },
  };
}
