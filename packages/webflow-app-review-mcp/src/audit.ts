/**
 * The call record of a bot: one row for each tool call and one for each line a proposal runs. The
 * row is written, and awaited, BEFORE the tool or the line runs, so a bot never acts without a
 * record. The row holds a hash of the arguments, never the arguments. Nothing here reads Airtable.
 */
import { createHash, randomBytes } from 'node:crypto';

import { canonicalJson, type ProposalD1Like } from './proposals.js';

export type AuditOutcome = 'started' | 'ok' | 'error' | 'refused';

export interface AuditRow {
  id: string;
  at: string;
  actor: string;
  profile: string;
  tool: string;
  toolClass: string;
  /** Every version id, asset id and proposal id found in the arguments. */
  versionIds: string[];
  /** SHA-256 of the canonical JSON of the arguments. */
  argsHash: string;
  outcome: AuditOutcome;
  errorCode: string | null;
  /** The person whose approval a proposal line runs under. Null for a plain tool call. */
  approver: string | null;
}

export interface AuditStore {
  /** Rejects when the row was not stored: the caller must not run the tool then. */
  insert(row: AuditRow): Promise<void>;
  setOutcome(id: string, outcome: AuditOutcome, errorCode?: string | null): Promise<void>;
}

export const newAuditId = () => `aud_${randomBytes(12).toString('hex')}`;

export const hashArgs = (args: unknown) => createHash('sha256').update(canonicalJson(args ?? null)).digest('hex');

const ID_KEYS = new Set(['version_id', 'asset_id', 'proposal_id']);
const MAX_IDS = 100;

/** Every `version_id`, `asset_id` and `proposal_id` string anywhere in the arguments, in order, once each. */
export function collectIds(args: unknown): string[] {
  const found = new Set<string>();
  const walk = (value: unknown, depth: number) => {
    if (depth > 8 || found.size >= MAX_IDS || value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const child of value) walk(child, depth + 1);
      return;
    }
    for (const [key, child] of Object.entries(value)) {
      if (ID_KEYS.has(key) && typeof child === 'string' && child) found.add(child);
      else walk(child, depth + 1);
    }
  };
  walk(args, 0);
  return [...found].slice(0, MAX_IDS);
}

export function createMemoryAuditStore(): AuditStore & { rows: AuditRow[] } {
  const rows: AuditRow[] = [];
  return {
    rows,
    async insert(row) {
      rows.push({ ...row, versionIds: [...row.versionIds] });
    },
    async setOutcome(id, outcome, errorCode) {
      const row = rows.find((candidate) => candidate.id === id);
      if (row) Object.assign(row, { outcome, errorCode: errorCode ?? null });
    },
  };
}

const TABLE = 'app_review_bot_audit';

/** The call record lives in the Worker's D1 (the TELEMETRY_DB binding), one row each. */
export function createD1AuditStore(db: ProposalD1Like): AuditStore {
  let ensured = false;
  const ensureTable = async () => {
    if (ensured) return;
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS ${TABLE} (id TEXT PRIMARY KEY, at TEXT NOT NULL, actor TEXT NOT NULL, profile TEXT NOT NULL, tool TEXT NOT NULL, tool_class TEXT NOT NULL, version_ids_json TEXT NOT NULL, args_hash TEXT NOT NULL, outcome TEXT NOT NULL, error_code TEXT, approver TEXT)`,
      )
      .run();
    ensured = true;
  };
  return {
    async insert(row) {
      await ensureTable();
      await db
        .prepare(`INSERT INTO ${TABLE} (id, at, actor, profile, tool, tool_class, version_ids_json, args_hash, outcome, error_code, approver) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(row.id, row.at, row.actor, row.profile, row.tool, row.toolClass, JSON.stringify(row.versionIds), row.argsHash, row.outcome, row.errorCode, row.approver)
        .run();
    },
    async setOutcome(id, outcome, errorCode) {
      await ensureTable();
      await db.prepare(`UPDATE ${TABLE} SET outcome = ?, error_code = ? WHERE id = ?`).bind(outcome, errorCode ?? null, id).run();
    },
  };
}
