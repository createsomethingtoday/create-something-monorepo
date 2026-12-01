/**
 * Name index: a copy of the asset names in D1, so that a name check does not
 * wait for Airtable. Airtable is the record of truth; this module only reads
 * Airtable and only writes the index.
 *
 * - `rebuildNameIndex` reads all assets once and removes rows that Airtable no
 *   longer has (the only path that sees a deleted record).
 * - `syncNameIndexChanges` reads the records created or changed since the last
 *   run (a rename, a status change, a new submission).
 * - `refreshNameIndexRecord` reads one record at once (the form calls it after
 *   an accepted submission).
 * - `lookupNameInIndex` and `nearNameCandidatesFromIndex` are the read path.
 *
 * A check uses the index only while `readNameIndexState` says it is usable. An
 * empty or old index gives "not usable" with a reason, and the caller then
 * reads Airtable as before.
 */

import { airtableCollapse, isNearNameCandidate, sharedLength } from './template-name-rules';

// -----------------------------------------------------------------------------
// The part of the D1 API this module uses (the package has no workers types).
// -----------------------------------------------------------------------------

export interface NameIndexStatement {
  bind(...values: unknown[]): NameIndexStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

export interface NameIndexDatabase {
  prepare(query: string): NameIndexStatement;
  batch<T = Record<string, unknown>>(
    statements: NameIndexStatement[]
  ): Promise<Array<{ results?: T[] }>>;
}

export interface NameIndexEnv {
  NAME_INDEX?: NameIndexDatabase;
  /** "on": the checks read the index. Any other value: the checks read Airtable as before. */
  NAME_INDEX_READS?: string;
  /** "off" stops the scheduled reads of Airtable. The index then goes stale by itself. */
  NAME_INDEX_SYNC?: string;
  /** The index is stale when the last good sync is older than this. Default 1200 (20 minutes). */
  NAME_INDEX_MAX_AGE_SECONDS?: string;
  /** The index is empty when it has fewer rows than this. Default 1000. */
  NAME_INDEX_MIN_ROWS?: string;
  AIRTABLE_API_KEY: string;
  AIRTABLE_BASE_ID: string;
  AIRTABLE_TABLE_ID?: string;
  AIRTABLE_ASSETS_TABLE_ID?: string;
}

// -----------------------------------------------------------------------------
// Settings
// -----------------------------------------------------------------------------

/** Every 5 minutes: the records changed since the last run. */
export const NAME_INDEX_CHANGES_CRON = '*/5 * * * *';
/** Once an hour, at minute 8: a full build when the last one is older than 23 hours. */
export const NAME_INDEX_REBUILD_CRON = '8 * * * *';

const DEFAULT_MAX_AGE_SECONDS = 20 * 60;
const DEFAULT_MIN_ROWS = 1000;
const REBUILD_INTERVAL_MS = 23 * 60 * 60 * 1000;
/** A second full build does not start while one that started less than this ago can still run. */
const REBUILD_LOCK_MS = 15 * 60 * 1000;
/** The changes read starts this long before the last run, so a record written during a run is not lost. */
const CHANGES_OVERLAP_MS = 10 * 60 * 1000;
/** One Airtable request. A slower request ends the run; the next run tries again. */
const AIRTABLE_REQUEST_TIMEOUT_MS = 8_000;
/** Pause between pages of the full build: about 2 requests a second, under half of Airtable's limit for the base. */
const REBUILD_PAGE_PAUSE_MS = 250;
/** A full build that reads fewer rows than this part of the index is taken for a failed read: nothing is removed. */
const REBUILD_MIN_SHARE_OF_INDEX = 0.8;
/** One Airtable page. */
const WRITE_CHUNK = 100;

const NAME_FIELD = 'Name';
const STATUS_FIELD = '🚀Marketplace Status';
const TYPE_FIELD = '⚙️🆎Type (Text)';
/** The field a person edits; `TYPE_FIELD` is its text form, and a computed field has no modified time. */
const TYPE_SOURCE_FIELD = '🆎Type';
const INDEX_FIELDS = [NAME_FIELD, STATUS_FIELD, TYPE_FIELD] as const;
const AIRTABLE_RECORD_ID = /^rec[A-Za-z0-9]{14}$/;

/**
 * The Airtable view that /api/checkTemplatename reads has one filter: the
 * status is not Delisted. The index applies the same filter from the stored
 * status. If the view's filter changes, change this in the same release.
 */
const NOT_IN_FORM_VIEW = 'Delisted';

function numberSetting(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return value && Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function assetsTableId(env: NameIndexEnv): string {
  const tableId = env.AIRTABLE_ASSETS_TABLE_ID || env.AIRTABLE_TABLE_ID;
  if (!tableId) throw new Error('The assets table is not configured.');
  return tableId;
}

// -----------------------------------------------------------------------------
// State: is the index usable, and how old is it
// -----------------------------------------------------------------------------

export type NameIndexUnusableReason = 'off' | 'no-database' | 'empty' | 'stale' | 'error';

export interface NameIndexState {
  /** True when a check can answer from the index. */
  usable: boolean;
  reason?: NameIndexUnusableReason;
  reads: 'on' | 'off';
  rows: number;
  /** The end of the last good sync of any kind. */
  lastSyncAt: string | null;
  /** Seconds since `lastSyncAt`. Null when the index was never filled. */
  ageSeconds: number | null;
  maxAgeSeconds: number;
  lastFullBuildAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
}

type MetaRow = { key: string; value: string };

const META_QUERY = 'SELECT key, value FROM name_index_meta';

function stateFromMeta(env: NameIndexEnv, rows: MetaRow[], now: Date): NameIndexState {
  const meta = new Map(rows.map((row) => [row.key, row.value]));
  const reads = env.NAME_INDEX_READS === 'on' ? 'on' : 'off';
  const maxAgeSeconds = numberSetting(env.NAME_INDEX_MAX_AGE_SECONDS, DEFAULT_MAX_AGE_SECONDS);
  const minRows = numberSetting(env.NAME_INDEX_MIN_ROWS, DEFAULT_MIN_ROWS);
  const rowCount = Number(meta.get('rows') ?? 0) || 0;
  const lastSyncAt = meta.get('last_sync_at') ?? null;
  const lastFullBuildAt = meta.get('last_full_build_at') ?? null;
  const syncedMs = lastSyncAt ? Date.parse(lastSyncAt) : Number.NaN;
  const ageSeconds = Number.isFinite(syncedMs)
    ? Math.max(0, Math.round((now.getTime() - syncedMs) / 1000))
    : null;

  let reason: NameIndexUnusableReason | undefined;
  if (reads !== 'on') reason = 'off';
  else if (!lastFullBuildAt || rowCount < minRows) reason = 'empty';
  else if (ageSeconds === null || ageSeconds > maxAgeSeconds) reason = 'stale';

  return {
    usable: !reason,
    reason,
    reads,
    rows: rowCount,
    lastSyncAt,
    ageSeconds,
    maxAgeSeconds,
    lastFullBuildAt,
    lastError: meta.get('last_error') ?? null,
    lastErrorAt: meta.get('last_error_at') ?? null
  };
}

function unusableState(env: NameIndexEnv, reason: NameIndexUnusableReason): NameIndexState {
  return {
    usable: false,
    reason,
    reads: env.NAME_INDEX_READS === 'on' ? 'on' : 'off',
    rows: 0,
    lastSyncAt: null,
    ageSeconds: null,
    maxAgeSeconds: numberSetting(env.NAME_INDEX_MAX_AGE_SECONDS, DEFAULT_MAX_AGE_SECONDS),
    lastFullBuildAt: null,
    lastError: null,
    lastErrorAt: null
  };
}

/** The age and the row count of the index. It never throws: a failed read is "not usable". */
export async function readNameIndexState(
  env: NameIndexEnv,
  now: Date = new Date()
): Promise<NameIndexState> {
  if (!env.NAME_INDEX) return unusableState(env, 'no-database');
  try {
    const { results } = await env.NAME_INDEX.prepare(META_QUERY).all<MetaRow>();
    return stateFromMeta(env, results, now);
  } catch (error) {
    console.error('[name-index] state read failed', errorText(error));
    return unusableState(env, 'error');
  }
}

// -----------------------------------------------------------------------------
// Read path
// -----------------------------------------------------------------------------

export interface NameIndexLookup {
  state: NameIndexState;
  /** An asset that is not rejected has the same name (case and separators do not count). */
  sameNameReserved: boolean;
  /** Assets of the form's view whose name contains the name, "archived" names left out. */
  containsCount: number;
  /** Assets of the form's view whose name contains "relay", "archived" names left out. */
  relayCount: number;
}

/**
 * The facts for one name in one round trip, with the state of the index.
 * Returns null when the index is not usable; `state.reason` says why.
 */
export async function lookupNameInIndex(
  env: NameIndexEnv,
  name: string,
  now: Date = new Date()
): Promise<{ state: NameIndexState; lookup: NameIndexLookup | null }> {
  const db = env.NAME_INDEX;
  if (!db) return { state: unusableState(env, 'no-database'), lookup: null };
  if (env.NAME_INDEX_READS !== 'on') return { state: unusableState(env, 'off'), lookup: null };

  const lower = name.trim().toLowerCase();
  const inFormView = `instr(status, '${NOT_IN_FORM_VIEW}') = 0 AND instr(name_lower, 'archived') = 0`;

  try {
    const [meta, same, contains, relay] = await db.batch<Record<string, unknown>>([
      db.prepare(META_QUERY),
      db
        .prepare(
          "SELECT 1 AS hit FROM asset_names WHERE name_key = ? AND instr(status, 'Rejected') = 0 LIMIT 1"
        )
        .bind(airtableCollapse(name)),
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM asset_names WHERE instr(name_lower, ?) > 0 AND ${inFormView}`
        )
        .bind(lower),
      db.prepare(
        `SELECT COUNT(*) AS n FROM asset_names WHERE instr(name_lower, 'relay') > 0 AND ${inFormView}`
      )
    ]);

    const state = stateFromMeta(env, (meta.results ?? []) as MetaRow[], now);
    if (!state.usable) return { state, lookup: null };

    return {
      state,
      lookup: {
        state,
        sameNameReserved: (same.results ?? []).length > 0,
        containsCount: Number(contains.results?.[0]?.n ?? 0),
        relayCount: Number(relay.results?.[0]?.n ?? 0)
      }
    };
  } catch (error) {
    console.error('[name-index] lookup failed', errorText(error));
    return { state: unusableState(env, 'error'), lookup: null };
  }
}

/**
 * The live template names that can be one edit away from `name`: the same set
 * `buildNearNameCandidateFormula` asks Airtable for. Call it only when the
 * index is usable.
 */
export async function nearNameCandidatesFromIndex(
  db: NameIndexDatabase,
  name: string
): Promise<string[]> {
  const key = airtableCollapse(name);
  if (!key) return [];

  // One edit leaves the first or the last letters unchanged: the same rule as
  // the Airtable formula. It cuts some thousand names of the same length down
  // to a few.
  const keep = sharedLength(key.length);
  const { results } = await db
    .prepare(
      `SELECT name FROM asset_names
       WHERE (instr(status, 'Published') > 0 OR instr(status, 'Scheduled') > 0)
         AND instr(asset_type, 'Template') > 0
         AND length(name_key) BETWEEN ? AND ?
         AND name_key != ?
         AND (? = 0 OR substr(name_key, 1, ?) = ? OR substr(name_key, -?) = ?)
       ORDER BY name`
    )
    .bind(
      key.length - 1,
      key.length + 1,
      key,
      keep,
      keep,
      key.slice(0, keep),
      keep,
      keep > 0 ? key.slice(-keep) : ''
    )
    .all<{ name: string }>();

  // The exact candidate rule, on the few rows that are left.
  return results.map((row) => row.name).filter((candidate) => isNearNameCandidate(name, candidate));
}

// -----------------------------------------------------------------------------
// Airtable reads
// -----------------------------------------------------------------------------

type AirtableRecord = { id: string; fields: Record<string, unknown> };

function textOf(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map((item) => textOf(item)).join(' ');
  if (value && typeof value === 'object' && 'name' in value) {
    return textOf((value as { name?: unknown }).name);
  }
  return value === undefined || value === null ? '' : String(value);
}

function errorText(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.slice(0, 300);
}

async function airtableFetch(env: NameIndexEnv, pathAndQuery: string): Promise<Response> {
  return fetch(`https://api.airtable.com/v0/${env.AIRTABLE_BASE_ID}/${pathAndQuery}`, {
    headers: { Authorization: `Bearer ${env.AIRTABLE_API_KEY}` },
    signal: AbortSignal.timeout(AIRTABLE_REQUEST_TIMEOUT_MS)
  });
}

async function* airtablePages(
  env: NameIndexEnv,
  options: { formula?: string; pauseMs: number; sleep: (ms: number) => Promise<void> }
): AsyncGenerator<AirtableRecord[]> {
  let offset: string | undefined;
  do {
    const params = new URLSearchParams();
    params.set('pageSize', '100');
    for (const field of INDEX_FIELDS) params.append('fields[]', field);
    if (options.formula) params.set('filterByFormula', options.formula);
    if (offset) params.set('offset', offset);

    const response = await airtableFetch(env, `${assetsTableId(env)}?${params.toString()}`);
    if (!response.ok) {
      throw new Error(`Airtable returned ${response.status}: ${(await response.text()).slice(0, 200)}`);
    }
    const data = (await response.json()) as { records?: AirtableRecord[]; offset?: string };
    yield data.records ?? [];
    offset = data.offset;
    if (offset && options.pauseMs > 0) await options.sleep(options.pauseMs);
  } while (offset);
}

// -----------------------------------------------------------------------------
// Writes to the index
// -----------------------------------------------------------------------------

// One statement for a page of records: the rows travel as one JSON text, so a
// full build makes one D1 query for each Airtable page.
const UPSERT_QUERY = `INSERT INTO asset_names (asset_id, name, name_lower, name_key, status, asset_type, synced_at)
SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'),
       json_extract(value, '$[3]'), json_extract(value, '$[4]'), json_extract(value, '$[5]'), ?
FROM json_each(?)
WHERE true
ON CONFLICT(asset_id) DO UPDATE SET
  name = excluded.name,
  name_lower = excluded.name_lower,
  name_key = excluded.name_key,
  status = excluded.status,
  asset_type = excluded.asset_type,
  synced_at = excluded.synced_at`;

const REMOVE_QUERY = 'DELETE FROM asset_names WHERE asset_id IN (SELECT value FROM json_each(?))';

/** Writes the records. A record with no name is removed from the index. Returns the rows written. */
async function writeRecords(
  db: NameIndexDatabase,
  records: AirtableRecord[],
  syncedAt: string
): Promise<number> {
  let written = 0;
  for (let start = 0; start < records.length; start += WRITE_CHUNK) {
    const rows: string[][] = [];
    const nameless: string[] = [];
    for (const record of records.slice(start, start + WRITE_CHUNK)) {
      const name = textOf(record.fields[NAME_FIELD]).trim();
      if (!name) {
        nameless.push(record.id);
        continue;
      }
      rows.push([
        record.id,
        name,
        name.toLowerCase(),
        airtableCollapse(name),
        textOf(record.fields[STATUS_FIELD]),
        textOf(record.fields[TYPE_FIELD])
      ]);
    }

    const statements: NameIndexStatement[] = [];
    if (rows.length > 0) {
      statements.push(db.prepare(UPSERT_QUERY).bind(syncedAt, JSON.stringify(rows)));
    }
    if (nameless.length > 0) {
      statements.push(db.prepare(REMOVE_QUERY).bind(JSON.stringify(nameless)));
    }
    if (statements.length > 0) await db.batch(statements);
    written += rows.length;
  }
  return written;
}

async function writeMeta(db: NameIndexDatabase, values: Record<string, string>): Promise<void> {
  const entries = Object.entries(values);
  if (entries.length === 0) return;
  await db.batch(
    entries.map(([key, value]) =>
      db
        .prepare(
          'INSERT INTO name_index_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
        )
        .bind(key, value)
    )
  );
}

async function readMeta(db: NameIndexDatabase): Promise<Map<string, string>> {
  const { results } = await db.prepare(META_QUERY).all<MetaRow>();
  return new Map(results.map((row) => [row.key, row.value]));
}

async function countRows(db: NameIndexDatabase): Promise<number> {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM asset_names').first<{ n: number }>();
  return Number(row?.n ?? 0);
}

// -----------------------------------------------------------------------------
// Sync
// -----------------------------------------------------------------------------

export interface NameIndexSyncDeps {
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

export interface NameIndexSyncResult {
  kind: 'rebuild' | 'changes' | 'skipped';
  ok: boolean;
  read: number;
  removed: number;
  rows: number;
  detail?: string;
}

function resolveDeps(deps: NameIndexSyncDeps): Required<NameIndexSyncDeps> {
  return {
    now: deps.now ?? (() => new Date()),
    sleep: deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
  };
}

/**
 * Reads all assets once and writes them, then removes the rows this build did
 * not see (records deleted in Airtable). Nothing is removed when the read
 * fails part-way or returns far fewer rows than the index holds.
 */
export async function rebuildNameIndex(
  env: NameIndexEnv,
  deps: NameIndexSyncDeps = {}
): Promise<NameIndexSyncResult> {
  const db = env.NAME_INDEX;
  if (!db) return { kind: 'skipped', ok: false, read: 0, removed: 0, rows: 0, detail: 'no-database' };
  const { now, sleep } = resolveDeps(deps);
  const startedAt = now().toISOString();
  await writeMeta(db, { rebuild_started_at: startedAt });

  const rowsBefore = await countRows(db);
  let read = 0;
  for await (const page of airtablePages(env, { pauseMs: REBUILD_PAGE_PAUSE_MS, sleep })) {
    read += page.length;
    await writeRecords(db, page, startedAt);
  }

  if (read < rowsBefore * REBUILD_MIN_SHARE_OF_INDEX) {
    throw new Error(
      `Full build read ${read} records and the index holds ${rowsBefore}. Nothing was removed.`
    );
  }

  // Rows that a changes run or a refresh wrote during this build have a later
  // time and stay.
  const rowsBeforeRemoval = await countRows(db);
  await db.prepare('DELETE FROM asset_names WHERE synced_at < ?').bind(startedAt).run();
  const rows = await countRows(db);
  const finishedAt = now().toISOString();
  await writeMeta(db, {
    rows: String(rows),
    last_sync_at: finishedAt,
    last_full_build_at: finishedAt,
    changes_cursor: startedAt
  });

  return { kind: 'rebuild', ok: true, read, removed: rowsBeforeRemoval - rows, rows };
}

/**
 * The Airtable formula for the records created after `since`, or whose name,
 * status or type changed after it. Other fields of the table are written all
 * the time; a change of "any field" would read more than a thousand records
 * on each run. If one of the three
 * fields is renamed, Airtable refuses the formula, the sync fails, the index
 * goes stale and the checks read Airtable: the health answer shows the failure.
 */
export function buildChangedSinceFormula(since: Date): string {
  const stamp = `DATETIME_PARSE('${since.toISOString()}')`;
  const changed = `LAST_MODIFIED_TIME({${NAME_FIELD}}, {${STATUS_FIELD}}, {${TYPE_SOURCE_FIELD}})`;
  return `OR(IS_AFTER(${changed}, ${stamp}), IS_AFTER(CREATED_TIME(), ${stamp}))`;
}

/** Reads the records created or changed since the last good run and writes them. */
export async function syncNameIndexChanges(
  env: NameIndexEnv,
  deps: NameIndexSyncDeps = {}
): Promise<NameIndexSyncResult> {
  const db = env.NAME_INDEX;
  if (!db) return { kind: 'skipped', ok: false, read: 0, removed: 0, rows: 0, detail: 'no-database' };
  const { now, sleep } = resolveDeps(deps);
  const meta = await readMeta(db);
  const cursor = Date.parse(meta.get('changes_cursor') ?? '');
  if (!Number.isFinite(cursor)) {
    return { kind: 'skipped', ok: false, read: 0, removed: 0, rows: 0, detail: 'no-full-build' };
  }

  const startedAt = now().toISOString();
  const formula = buildChangedSinceFormula(new Date(cursor - CHANGES_OVERLAP_MS));
  let read = 0;
  for await (const page of airtablePages(env, { formula, pauseMs: REBUILD_PAGE_PAUSE_MS, sleep })) {
    read += page.length;
    await writeRecords(db, page, startedAt);
  }

  const rows = await countRows(db);
  await writeMeta(db, {
    rows: String(rows),
    last_sync_at: now().toISOString(),
    changes_cursor: startedAt
  });
  return { kind: 'changes', ok: true, read, removed: 0, rows };
}

/**
 * The scheduled entry. The 5-minute schedule reads the changes; the hourly one
 * makes a full build when the last one is older than 23 hours. An index that
 * was never filled gets its full build on the first run of either schedule.
 * A failure is stored for the health answer and the next run tries again; a
 * run does not try again by itself, so a slow Airtable gets no added load.
 */
export async function runNameIndexSync(
  env: NameIndexEnv,
  cron: string,
  deps: NameIndexSyncDeps = {}
): Promise<NameIndexSyncResult> {
  const skipped = (detail: string): NameIndexSyncResult => ({
    kind: 'skipped',
    ok: true,
    read: 0,
    removed: 0,
    rows: 0,
    detail
  });
  const db = env.NAME_INDEX;
  if (!db) return skipped('no-database');
  if (env.NAME_INDEX_SYNC === 'off') return skipped('sync-off');
  const { now } = resolveDeps(deps);

  try {
    const meta = await readMeta(db);
    const lastFull = Date.parse(meta.get('last_full_build_at') ?? '');
    const rebuildStarted = Date.parse(meta.get('rebuild_started_at') ?? '');
    const nowMs = now().getTime();
    const rebuildRunning =
      Number.isFinite(rebuildStarted) &&
      nowMs - rebuildStarted < REBUILD_LOCK_MS &&
      !(Number.isFinite(lastFull) && lastFull >= rebuildStarted);
    const neverBuilt = !Number.isFinite(lastFull);
    const rebuildDue =
      neverBuilt || (cron === NAME_INDEX_REBUILD_CRON && nowMs - lastFull > REBUILD_INTERVAL_MS);

    if (rebuildDue) {
      if (rebuildRunning) return skipped('rebuild-running');
      return await rebuildNameIndex(env, deps);
    }
    if (cron === NAME_INDEX_REBUILD_CRON) return skipped('rebuild-not-due');
    return await syncNameIndexChanges(env, deps);
  } catch (error) {
    const detail = errorText(error);
    console.error('[name-index] sync failed', detail);
    try {
      await writeMeta(db, { last_error: detail, last_error_at: now().toISOString() });
    } catch (metaError) {
      console.error('[name-index] could not store the sync failure', errorText(metaError));
    }
    return { kind: 'skipped', ok: false, read: 0, removed: 0, rows: 0, detail };
  }
}

/**
 * Reads one record from Airtable and writes it to the index at once. The
 * caller gives only the record id; the name and the status come from Airtable,
 * so a caller cannot put a name into the index. A record that Airtable does
 * not have is removed.
 */
export async function refreshNameIndexRecord(
  env: NameIndexEnv,
  assetId: string,
  deps: NameIndexSyncDeps = {}
): Promise<{ ok: boolean; found: boolean; detail?: string }> {
  const db = env.NAME_INDEX;
  if (!db) return { ok: false, found: false, detail: 'no-database' };
  if (env.NAME_INDEX_SYNC === 'off') return { ok: false, found: false, detail: 'sync-off' };
  if (!AIRTABLE_RECORD_ID.test(assetId)) return { ok: false, found: false, detail: 'invalid-id' };
  const { now } = resolveDeps(deps);

  const params = new URLSearchParams();
  for (const field of INDEX_FIELDS) params.append('fields[]', field);
  const response = await airtableFetch(env, `${assetsTableId(env)}/${assetId}?${params.toString()}`);

  if (response.status === 404) {
    await db.prepare('DELETE FROM asset_names WHERE asset_id = ?').bind(assetId).run();
    return { ok: true, found: false };
  }
  if (!response.ok) {
    return { ok: false, found: false, detail: `Airtable returned ${response.status}` };
  }

  const record = (await response.json()) as AirtableRecord;
  await writeRecords(db, [{ id: assetId, fields: record.fields ?? {} }], now().toISOString());
  return { ok: true, found: true };
}
