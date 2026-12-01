import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, test } from 'node:test';

import workerModule from './worker.ts';
import * as nameIndexModule from './name-index.ts';

const worker = workerModule.default ?? workerModule;
// tsx gives a TypeScript module to an .mjs file as one default object.
const {
  NAME_INDEX_CHANGES_CRON,
  NAME_INDEX_REBUILD_CRON,
  lookupNameInIndex,
  nearNameCandidatesFromIndex,
  readNameIndexState,
  refreshNameIndexRecord,
  runNameIndexSync
} = nameIndexModule.default ?? nameIndexModule;
const originalFetch = globalThis.fetch;
const MIGRATION = readFileSync(new URL('../migrations/0001_name_index.sql', import.meta.url), 'utf8');

afterEach(() => {
  globalThis.fetch = originalFetch;
});

/** The part of the D1 API the module uses, on an in-memory SQLite with the real migration. */
function createDatabase() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(MIGRATION);
  const isRead = (sql) => /^\s*select/i.test(sql);
  const statement = (sql, params = []) => ({
    sql,
    params,
    bind: (...values) => statement(sql, values),
    first: async () => sqlite.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...params) }),
    run: async () => {
      sqlite.prepare(sql).run(...params);
      return { success: true };
    }
  });
  return {
    sqlite,
    prepare: (sql) => statement(sql),
    batch: async (statements) =>
      statements.map((item) => {
        if (isRead(item.sql)) return { results: sqlite.prepare(item.sql).all(...item.params) };
        sqlite.prepare(item.sql).run(...item.params);
        return { results: [] };
      })
  };
}

function createEnv(overrides = {}) {
  return {
    AIRTABLE_API_KEY: 'test-key',
    AIRTABLE_BASE_ID: 'appTest',
    AIRTABLE_ASSETS_TABLE_ID: 'assets',
    ALLOWED_ORIGINS: 'https://webflow.com',
    NAME_INDEX: createDatabase(),
    NAME_INDEX_READS: 'on',
    NAME_INDEX_MIN_ROWS: '3',
    ...overrides
  };
}

const PUBLISHED = '3️⃣Published🚀';
const SCHEDULED = '2️⃣Scheduled📅';
const UPCOMING = '1️⃣Upcoming🆕';
const DELISTED = '4️⃣Delisted☠️';
const REJECTED = '5️⃣Rejected❌';
const TEMPLATE = 'Template🏗️';

function asset(id, name, status = PUBLISHED, type = TEMPLATE) {
  return {
    id,
    fields: { Name: name, '🚀Marketplace Status': status, '⚙️🆎Type (Text)': type }
  };
}

// Invented names: none is a Marketplace template name.
const ASSETS = [
  asset('rec00000000000001', 'Quorvane'),
  asset('rec00000000000002', 'Quorvane Studio'),
  asset('rec00000000000003', 'Zeltrim', DELISTED),
  asset('rec00000000000004', 'Brimvolt', REJECTED),
  asset('rec00000000000005', 'Ostrelle', UPCOMING),
  asset('rec00000000000006', 'Fenwyck', SCHEDULED),
  asset('rec00000000000007', 'Dunmarrow [ARCHIVED]'),
  asset('rec00000000000008', 'Plixora', PUBLISHED, 'App🖥️')
];

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

/** Airtable list reads in pages of `pageSize`; a read of one record by id. */
function installAirtable(records, { pageSize = 100 } = {}) {
  const calls = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    calls.push(url);
    const recordId = url.pathname.split('/')[4];
    if (recordId) {
      const found = records.find((record) => record.id === recordId);
      return found ? jsonResponse(found) : jsonResponse({ error: 'NOT_FOUND' }, 404);
    }
    const start = Number(url.searchParams.get('offset') ?? 0);
    const page = records.slice(start, start + pageSize);
    const next = start + pageSize < records.length ? String(start + pageSize) : undefined;
    return jsonResponse({ records: page, offset: next });
  };
  return calls;
}

function installNoAirtable() {
  const calls = [];
  globalThis.fetch = async (input) => {
    calls.push(String(input));
    throw new Error('No Airtable read is permitted in this test.');
  };
  return calls;
}

function clock(start) {
  let current = Date.parse(start);
  return {
    now: () => new Date(current),
    advance: (ms) => {
      current += ms;
    },
    sleep: async () => {}
  };
}

async function filledEnv(time = clock('2026-12-01T10:08:00.000Z'), overrides = {}) {
  const env = createEnv(overrides);
  installAirtable(ASSETS);
  const result = await runNameIndexSync(env, NAME_INDEX_REBUILD_CRON, time);
  assert.equal(result.ok, true);
  return env;
}

function names(env) {
  return env.NAME_INDEX.sqlite
    .prepare('SELECT name FROM asset_names ORDER BY asset_id')
    .all()
    .map((row) => row.name);
}

function meta(env, key) {
  return env.NAME_INDEX.sqlite.prepare('SELECT value FROM name_index_meta WHERE key = ?').get(key)
    ?.value;
}

async function post(path, body, env) {
  const response = await worker.fetch(
    new Request(`https://worker.test${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://webflow.com' },
      body: JSON.stringify(body)
    }),
    env
  );
  return { response, payload: await response.json() };
}

// -----------------------------------------------------------------------------
// The fill
// -----------------------------------------------------------------------------

test('fill: the first scheduled run of an empty index reads all pages and stores the names', async () => {
  const env = createEnv();
  const time = clock('2026-12-01T10:05:00.000Z');
  const calls = installAirtable(ASSETS, { pageSize: 3 });

  const result = await runNameIndexSync(env, NAME_INDEX_CHANGES_CRON, time);

  assert.deepEqual(
    { kind: result.kind, ok: result.ok, read: result.read, rows: result.rows },
    { kind: 'rebuild', ok: true, read: 8, rows: 8 }
  );
  assert.equal(calls.length, 3);
  assert.equal(calls[0].searchParams.get('filterByFormula'), null);
  assert.deepEqual(calls[0].searchParams.getAll('fields[]'), [
    'Name',
    '🚀Marketplace Status',
    '⚙️🆎Type (Text)'
  ]);
  assert.equal(meta(env, 'rows'), '8');
  assert.equal(meta(env, 'last_full_build_at'), '2026-12-01T10:05:00.000Z');
  const row = env.NAME_INDEX.sqlite
    .prepare('SELECT * FROM asset_names WHERE asset_id = ?')
    .get('rec00000000000002');
  assert.deepEqual(
    { ...row },
    {
      asset_id: 'rec00000000000002',
      name: 'Quorvane Studio',
      name_lower: 'quorvane studio',
      name_key: 'quorvanestudio',
      status: PUBLISHED,
      asset_type: TEMPLATE,
      synced_at: '2026-12-01T10:05:00.000Z'
    }
  );
});

test('fill: a full build removes a record that Airtable no longer has', async () => {
  const time = clock('2026-12-01T10:08:00.000Z');
  const env = await filledEnv(time);
  time.advance(24 * 60 * 60 * 1000);
  installAirtable(ASSETS.filter((record) => record.id !== 'rec00000000000005'));

  const result = await runNameIndexSync(env, NAME_INDEX_REBUILD_CRON, time);

  assert.equal(result.kind, 'rebuild');
  assert.equal(result.removed, 1);
  assert.equal(names(env).includes('Ostrelle'), false);
  assert.equal(meta(env, 'rows'), '7');
});

test('fill: a full build that reads far fewer records removes nothing and stores the failure', async () => {
  const time = clock('2026-12-01T10:08:00.000Z');
  const env = await filledEnv(time);
  time.advance(24 * 60 * 60 * 1000);
  installAirtable(ASSETS.slice(0, 2));

  const result = await runNameIndexSync(env, NAME_INDEX_REBUILD_CRON, time);

  assert.equal(result.ok, false);
  assert.equal(names(env).length, 8);
  assert.match(meta(env, 'last_error'), /read 2 records and the index holds 8/);
  assert.equal(meta(env, 'last_full_build_at'), '2026-12-01T10:08:00.000Z');
});

test('fill: the hourly schedule makes a full build only when the last one is older than 23 hours', async () => {
  const time = clock('2026-12-01T10:08:00.000Z');
  const env = await filledEnv(time);
  time.advance(60 * 60 * 1000);
  const calls = installAirtable(ASSETS);

  const result = await runNameIndexSync(env, NAME_INDEX_REBUILD_CRON, time);

  assert.equal(result.detail, 'rebuild-not-due');
  assert.equal(calls.length, 0);
});

test('fill: a record with no name is not stored, and a record that lost its name is removed', async () => {
  const time = clock('2026-12-01T10:08:00.000Z');
  const env = createEnv();
  installAirtable([...ASSETS, { id: 'rec00000000000009', fields: {} }]);

  await runNameIndexSync(env, NAME_INDEX_REBUILD_CRON, time);
  assert.equal(names(env).length, 8);

  time.advance(2 * 60 * 1000);
  installAirtable([{ id: 'rec00000000000001', fields: { '🚀Marketplace Status': PUBLISHED } }]);
  await runNameIndexSync(env, NAME_INDEX_CHANGES_CRON, time);
  assert.equal(names(env).includes('Quorvane'), false);
  assert.equal(names(env).length, 7);
});

test('fill: a name with a quote, an accent or an emoji is stored as it is', async () => {
  const env = createEnv();
  const odd = ["O'Brimley \"Two\"", 'Café Zeltrïm', 'Plix 🚀 Ora'];
  installAirtable(odd.map((name, index) => asset(`rec0000000000010${index}`, name)));

  await runNameIndexSync(env, NAME_INDEX_REBUILD_CRON, clock('2026-12-01T10:08:00.000Z'));

  assert.deepEqual(names(env), odd);
  const row = env.NAME_INDEX.sqlite
    .prepare('SELECT name_lower, name_key FROM asset_names WHERE asset_id = ?')
    .get('rec00000000000101');
  assert.deepEqual({ ...row }, { name_lower: 'café zeltrïm', name_key: 'cafézeltrïm' });
});

// -----------------------------------------------------------------------------
// The scheduled read of changes
// -----------------------------------------------------------------------------

test('changes: a rename, a delist and a new record reach the index; the read asks only for changed records', async () => {
  const time = clock('2026-12-01T10:08:00.000Z');
  const env = await filledEnv(time);
  time.advance(2 * 60 * 1000);
  const calls = installAirtable([
    asset('rec00000000000001', 'Quorvane Two'),
    asset('rec00000000000006', 'Fenwyck', DELISTED),
    asset('rec00000000000010', 'Halvimer', UPCOMING)
  ]);

  const result = await runNameIndexSync(env, NAME_INDEX_CHANGES_CRON, time);

  assert.deepEqual(
    { kind: result.kind, ok: result.ok, read: result.read, rows: result.rows },
    { kind: 'changes', ok: true, read: 3, rows: 9 }
  );
  // The read starts 10 minutes before the last run.
  assert.equal(
    calls[0].searchParams.get('filterByFormula'),
    "OR(IS_AFTER(LAST_MODIFIED_TIME({Name}, {🚀Marketplace Status}, {🆎Type}), DATETIME_PARSE('2026-12-01T09:58:00.000Z')), IS_AFTER(CREATED_TIME(), DATETIME_PARSE('2026-12-01T09:58:00.000Z')))"
  );
  assert.equal(names(env)[0], 'Quorvane Two');
  const fenwyck = env.NAME_INDEX.sqlite
    .prepare('SELECT status FROM asset_names WHERE asset_id = ?')
    .get('rec00000000000006');
  assert.equal(fenwyck.status, DELISTED);
  assert.equal(names(env).includes('Halvimer'), true);
  assert.equal(meta(env, 'changes_cursor'), '2026-12-01T10:10:00.000Z');
  assert.equal(meta(env, 'last_sync_at'), '2026-12-01T10:10:00.000Z');
});

test('changes: a slow Airtable ends the run with one request; the cursor does not move and the failure is stored', async () => {
  const time = clock('2026-12-01T10:08:00.000Z');
  const env = await filledEnv(time);
  time.advance(2 * 60 * 1000);
  let requests = 0;
  globalThis.fetch = async () => {
    requests++;
    throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
  };

  const result = await runNameIndexSync(env, NAME_INDEX_CHANGES_CRON, time);

  assert.equal(result.ok, false);
  assert.equal(requests, 1);
  assert.equal(meta(env, 'changes_cursor'), '2026-12-01T10:08:00.000Z');
  assert.equal(meta(env, 'last_sync_at'), '2026-12-01T10:08:00.000Z');
  assert.match(meta(env, 'last_error'), /timeout/);
  assert.equal(meta(env, 'last_error_at'), '2026-12-01T10:10:00.000Z');
});

test('changes: the schedule does nothing with no database or with the sync off', async () => {
  const calls = installAirtable(ASSETS);

  const noDatabase = await runNameIndexSync(
    createEnv({ NAME_INDEX: undefined }),
    NAME_INDEX_CHANGES_CRON
  );
  const syncOff = await runNameIndexSync(
    createEnv({ NAME_INDEX_SYNC: 'off' }),
    NAME_INDEX_CHANGES_CRON
  );

  assert.equal(noDatabase.detail, 'no-database');
  assert.equal(syncOff.detail, 'sync-off');
  assert.equal(calls.length, 0);
});

// -----------------------------------------------------------------------------
// The read path
// -----------------------------------------------------------------------------

test('read: the same name is reserved by any asset that is not rejected; case and separators do not count', async () => {
  const time = clock('2026-12-01T10:08:00.000Z');
  const env = await filledEnv(time);
  const reserved = async (name) =>
    (await lookupNameInIndex(env, name, time.now())).lookup.sameNameReserved;

  assert.equal(await reserved('Quorvane'), true);
  assert.equal(await reserved('quor-vane'), true);
  assert.equal(await reserved('QUORVANE STUDIO'), true);
  // Delisted and upcoming names stay reserved; an app name is reserved also.
  assert.equal(await reserved('Zeltrim'), true);
  assert.equal(await reserved('Ostrelle'), true);
  assert.equal(await reserved('Plixora'), true);
  // A rejected name is free, and so is a part of a name.
  assert.equal(await reserved('Brimvolt'), false);
  assert.equal(await reserved('Quorvan'), false);
});

test('read: "contains" counts the names of the form view (not delisted, not archived)', async () => {
  const time = clock('2026-12-01T10:08:00.000Z');
  const env = await filledEnv(time);
  const contains = async (name) =>
    (await lookupNameInIndex(env, name, time.now())).lookup.containsCount;

  assert.equal(await contains('Quorvane'), 2);
  assert.equal(await contains('vane st'), 1);
  assert.equal(await contains('Brimvolt'), 1);
  assert.equal(await contains('Zeltrim'), 0);
  assert.equal(await contains('Dunmarrow'), 0);
  assert.equal(await contains('Nothinglikeit'), 0);
});

test('read: near-name candidates are live templates only', async () => {
  const env = await filledEnv();
  const db = env.NAME_INDEX;

  assert.deepEqual(await nearNameCandidatesFromIndex(db, 'Quorvnae'), ['Quorvane']);
  assert.deepEqual(await nearNameCandidatesFromIndex(db, 'Fenwyk'), ['Fenwyck']);
  // Not live (delisted, rejected, upcoming) and not a template (an app).
  assert.deepEqual(await nearNameCandidatesFromIndex(db, 'Zeltrin'), []);
  assert.deepEqual(await nearNameCandidatesFromIndex(db, 'Brimvalt'), []);
  assert.deepEqual(await nearNameCandidatesFromIndex(db, 'Ostrele'), []);
  assert.deepEqual(await nearNameCandidatesFromIndex(db, 'Plixara'), []);
  // The name itself is not its own candidate.
  assert.deepEqual(await nearNameCandidatesFromIndex(db, 'quorvane'), []);
});

// -----------------------------------------------------------------------------
// The stale rule
// -----------------------------------------------------------------------------

test('stale: the index is usable for 20 minutes after the last good sync, then it is not', async () => {
  const time = clock('2026-12-01T10:08:00.000Z');
  const env = await filledEnv(time);

  time.advance(20 * 60 * 1000);
  const atLimit = await readNameIndexState(env, time.now());
  assert.deepEqual(
    { usable: atLimit.usable, reason: atLimit.reason, ageSeconds: atLimit.ageSeconds },
    { usable: true, reason: undefined, ageSeconds: 1200 }
  );

  time.advance(1000);
  const pastLimit = await lookupNameInIndex(env, 'Quorvane', time.now());
  assert.equal(pastLimit.lookup, null);
  assert.deepEqual(
    { usable: pastLimit.state.usable, reason: pastLimit.state.reason, rows: pastLimit.state.rows },
    { usable: false, reason: 'stale', rows: 8 }
  );
});

test('stale: an index that was never filled, or has too few rows, is "empty"', async () => {
  const never = await lookupNameInIndex(createEnv(), 'Quorvane');
  assert.equal(never.lookup, null);
  assert.equal(never.state.reason, 'empty');

  const time = clock('2026-12-01T10:08:00.000Z');
  const env = await filledEnv(time, { NAME_INDEX_MIN_ROWS: '9' });
  const tooFew = await lookupNameInIndex(env, 'Quorvane', time.now());
  assert.equal(tooFew.lookup, null);
  assert.equal(tooFew.state.reason, 'empty');
});

test('stale: the reads setting and a missing database turn the index off', async () => {
  const time = clock('2026-12-01T10:08:00.000Z');
  const env = await filledEnv(time);

  const off = await lookupNameInIndex({ ...env, NAME_INDEX_READS: 'off' }, 'Quorvane', time.now());
  assert.equal(off.lookup, null);
  assert.equal(off.state.reason, 'off');

  const unset = await readNameIndexState({ ...env, NAME_INDEX_READS: undefined }, time.now());
  assert.equal(unset.usable, false);
  assert.equal(unset.reason, 'off');

  const noDatabase = await lookupNameInIndex({ ...env, NAME_INDEX: undefined }, 'Quorvane');
  assert.equal(noDatabase.state.reason, 'no-database');
});

test('stale: a database that fails is "error", not an answer', async () => {
  const env = createEnv({
    NAME_INDEX: {
      prepare: () => ({ bind() { return this; }, all: async () => { throw new Error('D1 is down'); } }),
      batch: async () => {
        throw new Error('D1 is down');
      }
    }
  });

  assert.equal((await readNameIndexState(env)).reason, 'error');
  const { lookup, state } = await lookupNameInIndex(env, 'Quorvane');
  assert.equal(lookup, null);
  assert.equal(state.reason, 'error');
});

// -----------------------------------------------------------------------------
// The routes
// -----------------------------------------------------------------------------

test('route: the indexed check answers with no Airtable read', async () => {
  const env = await filledEnv(clock(new Date().toISOString()));
  const calls = installNoAirtable();

  const taken = await post('/api/checkTemplateNameIndexed', { templatename: 'Quorvane' }, env);
  const free = await post(
    '/api/checkTemplateNameIndexed',
    { templatename: 'Nothinglikeit', labels: ['Agency'] },
    env
  );
  const near = await post('/api/checkTemplateNameIndexed', { templatename: 'Quorvnae' }, env);
  const delisted = await post('/api/checkTemplateNameIndexed', { templatename: 'Zeltrim' }, env);

  assert.equal(calls.length, 0);
  assert.equal(taken.response.status, 200);
  assert.deepEqual(
    { indexed: taken.payload.indexed, reserved: taken.payload.reserved, taken: taken.payload.taken },
    { indexed: true, reserved: true, taken: true }
  );
  assert.deepEqual(
    {
      indexed: free.payload.indexed,
      reserved: free.payload.reserved,
      taken: free.payload.taken,
      findings: free.payload.findings,
      checked: free.payload.checked
    },
    {
      indexed: true,
      reserved: false,
      taken: false,
      findings: [],
      checked: { categoryWord: true, nearName: true }
    }
  );
  assert.deepEqual(near.payload.findings, [{ rule: 'near-name', kind: 'swap', name: 'Quorvane' }]);
  assert.equal(near.payload.checked.categoryWord, false);
  // Delisted: reserved by the form's rule, not in the view of the "contains" rule.
  assert.deepEqual(
    { reserved: delisted.payload.reserved, taken: delisted.payload.taken },
    { reserved: true, taken: false }
  );
  assert.equal(free.payload.index.rows, 8);
  assert.equal(typeof free.payload.index.ageSeconds, 'number');
});

test('route: the indexed check keeps the exceptions of the name route ("relay", the fixed names)', async () => {
  const env = createEnv();
  installAirtable([...ASSETS, asset('rec00000000000011', 'Relay Dunes'), asset('rec00000000000012', 'Sanavolde')]);
  await runNameIndexSync(env, NAME_INDEX_REBUILD_CRON, clock(new Date().toISOString()));
  installNoAirtable();

  const oneRelay = await post('/api/checkTemplateNameIndexed', { templatename: 'Relay Dunes' }, env);
  // "sana" is one of the fixed names of the name route: it is not "taken" by a
  // name that contains it. Another part of the same name is.
  const exception = await post('/api/checkTemplateNameIndexed', { templatename: 'Sana' }, env);
  const noException = await post('/api/checkTemplateNameIndexed', { templatename: 'Sanav' }, env);

  // One "relay" name exists: a second one is permitted by the name route. The
  // form's own rule still reserves the exact name.
  assert.deepEqual(
    { reserved: oneRelay.payload.reserved, taken: oneRelay.payload.taken },
    { reserved: true, taken: false }
  );
  assert.equal(exception.payload.taken, false);
  assert.equal(noException.payload.taken, true);
});

test('route: the indexed check refuses "agent" and "AI" names with the answer of the name route', async () => {
  const env = await filledEnv(clock(new Date().toISOString()));
  const calls = installNoAirtable();

  for (const templatename of ['Agent Studio', 'AI Studio', 'Ag3nt Hub', 'Quorvane AI']) {
    const indexed = await post('/api/checkTemplateNameIndexed', { templatename }, env);
    const legacy = await post('/api/checkTemplatename', { templatename }, env);
    assert.equal(indexed.response.status, 400, templatename);
    assert.deepEqual(indexed.payload, legacy.payload, templatename);
    assert.equal('taken' in indexed.payload, false);
  }
  // "Air" is not "AI": the name goes to the index.
  const air = await post('/api/checkTemplateNameIndexed', { templatename: 'Air Quorvane' }, env);
  assert.equal(air.response.status, 200);
  assert.equal(air.payload.indexed, true);
  assert.equal(calls.length, 0);
});

test('route: a stale, empty or off index says "not indexed" with the reason and no verdict', async () => {
  // The routes use the real clock: a sync of long ago is stale.
  const stale = await filledEnv(clock('2026-01-01T10:08:00.000Z'));
  installNoAirtable();

  const staleAnswer = await post('/api/checkTemplateNameIndexed', { templatename: 'Quorvane' }, stale);
  const emptyAnswer = await post('/api/checkTemplateNameIndexed', { templatename: 'Quorvane' }, createEnv());
  const offAnswer = await post(
    '/api/checkTemplateNameIndexed',
    { templatename: 'Quorvane' },
    { ...stale, NAME_INDEX_READS: 'off' }
  );
  const noDatabase = await post(
    '/api/checkTemplateNameIndexed',
    { templatename: 'Quorvane' },
    createEnv({ NAME_INDEX: undefined })
  );

  for (const [answer, reason] of [
    [staleAnswer, 'stale'],
    [emptyAnswer, 'empty'],
    [offAnswer, 'off'],
    [noDatabase, 'no-database']
  ]) {
    assert.equal(answer.response.status, 200);
    assert.equal(answer.payload.indexed, false);
    assert.equal(answer.payload.reason, reason);
    assert.equal('taken' in answer.payload, false);
    assert.equal('reserved' in answer.payload, false);
    assert.equal('findings' in answer.payload, false);
  }
  assert.equal(staleAnswer.payload.index.rows, 8);

  const noName = await post('/api/checkTemplateNameIndexed', {}, stale);
  assert.equal(noName.response.status, 400);
});

test('route: the name rules read the index first, and Airtable when the index is stale', async () => {
  const fresh = await filledEnv(clock(new Date().toISOString()));
  const noCalls = installNoAirtable();
  const fromIndex = await post(
    '/api/checkTemplateNameRules',
    { templatename: 'Quorvnae', labels: ['Agency'] },
    fresh
  );

  assert.equal(noCalls.length, 0);
  assert.deepEqual(fromIndex.payload, {
    findings: [{ rule: 'near-name', kind: 'swap', name: 'Quorvane' }],
    checked: { categoryWord: true, nearName: true },
    source: 'index'
  });

  const stale = await filledEnv(clock('2026-01-01T10:08:00.000Z'));
  const calls = installAirtable([asset('rec00000000000001', 'Quorvane')]);
  const fromAirtable = await post(
    '/api/checkTemplateNameRules',
    { templatename: 'Quorvnae', labels: ['Agency'] },
    stale
  );

  assert.equal(calls.length, 1);
  assert.match(calls[0].searchParams.get('filterByFormula'), /FIND\('Published'/);
  assert.deepEqual(fromAirtable.payload, {
    findings: [{ rule: 'near-name', kind: 'swap', name: 'Quorvane' }],
    checked: { categoryWord: true, nearName: true }
  });
});

test('route: while Airtable does not answer, the indexed check and the name rules still answer', async () => {
  const env = await filledEnv(clock(new Date().toISOString()));
  // A request that never ends, as in the stall of the base.
  globalThis.fetch = () => new Promise(() => {});

  const started = Date.now();
  const check = await post('/api/checkTemplateNameIndexed', { templatename: 'Quorvnae' }, env);
  const rules = await post('/api/checkTemplateNameRules', { templatename: 'Quorvnae' }, env);

  assert.equal(check.payload.indexed, true);
  assert.equal(check.payload.findings.length, 1);
  assert.equal(rules.payload.source, 'index');
  assert.ok(Date.now() - started < 1000);
});

test('route: the health answer has the age and the size of the index, and no name', async () => {
  const env = await filledEnv(clock(new Date().toISOString()));
  const response = await worker.fetch(new Request('https://worker.test/health'), env);
  const payload = await response.json();

  assert.deepEqual(Object.keys(payload.nameIndex).sort(), [
    'ageSeconds',
    'lastErrorAt',
    'lastFullBuildAt',
    'lastSyncAt',
    'maxAgeSeconds',
    'reads',
    'reason',
    'rows',
    'usable'
  ]);
  assert.equal(payload.nameIndex.usable, true);
  assert.equal(payload.nameIndex.rows, 8);
  assert.equal(payload.nameIndex.maxAgeSeconds, 1200);
  assert.equal(JSON.stringify(payload).includes('Quorvane'), false);

  const without = await worker.fetch(
    new Request('https://worker.test/health'),
    createEnv({ NAME_INDEX: undefined })
  );
  assert.equal((await without.json()).nameIndex.reason, 'no-database');
});

// -----------------------------------------------------------------------------
// The write at an accepted submission
// -----------------------------------------------------------------------------

test('refresh: one record is copied from Airtable at once; the caller cannot give the name', async () => {
  const time = clock('2026-12-01T10:08:00.000Z');
  const env = await filledEnv(time);
  time.advance(60 * 1000);
  const calls = installAirtable([asset('rec00000000000020', 'Halvimer', UPCOMING)]);

  const { response, payload } = await post(
    '/api/refreshTemplateNameIndex',
    { assetId: 'rec00000000000020', name: 'A name from the caller' },
    env
  );

  assert.equal(response.status, 200);
  assert.deepEqual(payload, { ok: true, found: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].pathname, '/v0/appTest/assets/rec00000000000020');
  assert.equal(names(env).includes('Halvimer'), true);
  assert.equal(names(env).includes('A name from the caller'), false);
  const { lookup } = await lookupNameInIndex(env, 'Halvimer', time.now());
  assert.equal(lookup.sameNameReserved, true);
});

test('refresh: a record that Airtable does not have is removed; an invalid id is refused with no read', async () => {
  const time = clock('2026-12-01T10:08:00.000Z');
  const env = await filledEnv(time);
  const calls = installAirtable([]);

  const removed = await refreshNameIndexRecord(env, 'rec00000000000001', time);
  assert.deepEqual(removed, { ok: true, found: false });
  assert.equal(names(env).includes('Quorvane'), false);

  const invalid = await post('/api/refreshTemplateNameIndex', { assetId: "x' OR 1=1" }, env);
  assert.equal(invalid.response.status, 400);
  assert.equal(invalid.payload.detail, 'invalid-id');
  assert.equal(calls.length, 1);
});

test('refresh: a slow Airtable gives "not ok" and leaves the index as it was', async () => {
  const env = await filledEnv();
  globalThis.fetch = async () => {
    throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
  };

  const { response, payload } = await post(
    '/api/refreshTemplateNameIndex',
    { assetId: 'rec00000000000001' },
    env
  );

  assert.equal(response.status, 200);
  assert.deepEqual(payload, { ok: false, found: false, detail: 'read-failed' });
  assert.equal(names(env).length, 8);
});
