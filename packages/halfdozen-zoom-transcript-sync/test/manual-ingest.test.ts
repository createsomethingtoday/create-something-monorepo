import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.ts';
import { initSchema } from '../src/db.ts';
import type { Env } from '../src/types.ts';

// Synthetic inputs only. No provider is contacted except the stubbed Zoom list call.
const VTT = 'WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.000\n<v Speaker One>Synthetic line\n\n';
const SOURCE = 'https://example.test/j/123';

function database() {
  const sql = new DatabaseSync(':memory:');
  const db = { prepare(query: string) {
    let args: any[] = [];
    const stmt = {
      bind(...values: any[]) { args = values; return stmt; },
      async run() { const r = sql.prepare(query).run(...args); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
      async first() { return sql.prepare(query).get(...args) ?? null; },
      async all() { return { results: sql.prepare(query).all(...args) }; },
    }; return stmt;
  } } as unknown as D1Database;
  return { db, sql };
}

function setup() {
  const { db, sql } = database();
  const sent: any[] = [];
  const cutoff = new Date(Date.now() - 60 * 60_000).toISOString();
  const env = { DB: db, INDEXED_INGESTION_NOT_BEFORE: cutoff, SYNC_API_KEY: 'fake', ZOOM_ACCESS_TOKEN: 'fake',
    SYNC_QUEUE: { send: async (message: any) => { sent.push(message); } } } as unknown as Env;
  const start = new Date(Date.now() - 10 * 60_000).toISOString();
  const post = (body: unknown, key: string | null = 'fake') => worker.fetch(new Request('https://worker.test/manual', {
    method: 'POST', headers: key ? { Authorization: `Bearer ${key}` } : {},
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }), env, {} as ExecutionContext);
  const valid = { title: 'Synthetic external meeting', startTime: start, sourceUrl: SOURCE, transcript: VTT };
  return { db, sql, sent, cutoff, env, start, post, valid };
}

test('an accepted manual transcript is stored, admitted, selected and queued once', async () => {
  const { sql, sent, cutoff, start, post, valid } = setup();
  try {
    const response = await post(valid);
    assert.equal(response.status, 202);
    const body = await response.json() as any;
    assert.equal(body.ok, true);
    assert.equal(body.replayPath, `/replay/${encodeURIComponent(body.dedupKey)}`);
    assert.equal(sent.length, 1);
    const [message] = sent;
    assert.equal(message.dedupKey, body.dedupKey);
    assert.ok(message.canonicalMeetingKey.startsWith('manual-meeting:'));
    assert.equal(message.rolloutCutoff, cutoff); assert.equal(message.replay, false);
    assert.equal(message.meetingTitle, valid.title); assert.equal(message.meetingDate, start.slice(0, 10));
    const ledger = sql.prepare('SELECT * FROM transcript_sync_ledger').all() as any[];
    assert.equal(ledger.length, 1);
    assert.equal(ledger[0].status, 'queued'); assert.equal(ledger[0].recording_start_time, start);
    // An occurrence fragment keeps title/date matching from adopting another meeting's page.
    assert.equal(ledger[0].source_url, `${SOURCE}#occurrence=${encodeURIComponent(start)}`);
    const selected = sql.prepare('SELECT selected_key FROM transcript_ingestion').all() as any[];
    assert.deepEqual(selected.map(row => row.selected_key), [body.dedupKey]);
    assert.equal((sql.prepare('SELECT body FROM manual_transcripts WHERE dedup_key = ?').get(body.dedupKey) as any).body, VTT);
  } finally { sql.close(); }
});

test('a repeat post of the same meeting reuses its ledger row and is always delivered', async () => {
  const { sql, sent, post, valid } = setup();
  try {
    const first = await (await post(valid)).json() as any;
    const corrected = VTT.replace('Synthetic line', 'Corrected line');
    const second = await post({ ...valid, title: 'Synthetic external meeting (retitled)', transcript: corrected });
    assert.equal(second.status, 202);
    const body = await second.json() as any;
    assert.equal(body.dedupKey, first.dedupKey);
    // The first delivery may already have read the old body, so the correction gets its own.
    assert.equal(sent.length, 2); assert.equal(sent[1].dedupKey, first.dedupKey);
    assert.equal(sent[1].meetingTitle, 'Synthetic external meeting (retitled)');
    assert.equal((sql.prepare('SELECT COUNT(*) AS n FROM transcript_sync_ledger').get() as any).n, 1);
    assert.equal((sql.prepare('SELECT body FROM manual_transcripts').get() as any).body, corrected);
  } finally { sql.close(); }
});

test('missing or wrong API key is refused before any write', async () => {
  const { sql, sent, post, valid } = setup();
  try {
    assert.equal((await post(valid, null)).status, 401);
    assert.equal((await post(valid, 'wrong')).status, 401);
    assert.equal(sent.length, 0);
    assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE type = 'table'").get()!.n, 0);
  } finally { sql.close(); }
});

test('invalid input fails closed with no ledger row, stored body or queued work', async () => {
  const { db, sql, sent, cutoff, post, valid } = setup();
  await initSchema(db);
  const beforeCutoff = new Date(Date.parse(cutoff) - 1000).toISOString();
  const cases: Array<[string, unknown, number]> = [
    ['not JSON', '{', 400],
    ['not an object', [valid], 400],
    ['missing title', { ...valid, title: '  ' }, 400],
    ['title with a control character', { ...valid, title: 'Synthetic\u0000meeting' }, 400],
    ['overlong title', { ...valid, title: 'x'.repeat(201) }, 400],
    ['date-only start', { ...valid, startTime: valid.startTime.slice(0, 10) }, 400],
    ['start without a zone', { ...valid, startTime: valid.startTime.replace('Z', '') }, 400],
    ['future start', { ...valid, startTime: new Date(Date.now() + 3_600_000).toISOString() }, 400],
    ['start before the rollout cutoff', { ...valid, startTime: beforeCutoff }, 409],
    ['missing source URL', { ...valid, sourceUrl: undefined }, 400],
    ['non-https source URL', { ...valid, sourceUrl: 'http://example.test/j/123' }, 400],
    ['source URL with a passcode', { ...valid, sourceUrl: `${SOURCE}?pwd=synthetic` }, 400],
    ['source URL with credentials', { ...valid, sourceUrl: 'https://user:synthetic@example.test/j/123' }, 400],
    ['overlong source URL', { ...valid, sourceUrl: `${SOURCE}?q=${'x'.repeat(1000)}` }, 400],
    ['empty transcript', { ...valid, transcript: '' }, 400],
    ['speech outside a cue', { ...valid, transcript: `${VTT}Orphan speech\n` }, 400],
    ['long untimestamped text', { ...valid, transcript: 'word '.repeat(2000) }, 400],
    ['oversized transcript', { ...valid, transcript: `${VTT}${'x'.repeat(1024 * 1024)}` }, 400],
  ];
  try {
    for (const [label, body, status] of cases) {
      const response = await post(body);
      assert.equal(response.status, status, label);
      assert.equal((await response.json() as any).ok, false, label);
    }
    assert.equal(sent.length, 0);
    for (const table of ['transcript_sync_ledger', 'transcript_ingestion', 'manual_transcripts']) {
      assert.equal((sql.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as any).n, 0, table);
    }
  } finally { sql.close(); }
});

test('hourly discovery leaves a ready manual item selected and ready', async () => {
  const { sql, sent, env, post, valid } = setup();
  const savedFetch = globalThis.fetch;
  try {
    const { dedupKey } = await (await post(valid)).json() as any;
    sql.prepare("UPDATE transcript_sync_ledger SET status = 'synced', notion_page_id = 'manual-page'").run();
    sql.prepare(`UPDATE transcript_ingestion SET version = 'v1', ready_version = 'v1', page_id = 'manual-page',
      index_block_id = 'index', verified_at = '2026-01-01T00:00:00.000Z'`).run();
    const before = sql.prepare('SELECT * FROM transcript_ingestion').all();
    globalThis.fetch = async input => {
      assert.match(String(input), /^https:\/\/api\.zoom\.us\/v2\//, 'only the Zoom recording list may be read');
      return Response.json({ meetings: [] });
    };
    await worker.scheduled({} as ScheduledEvent, env, {} as ExecutionContext);
    assert.deepEqual(sql.prepare('SELECT * FROM transcript_ingestion').all(), before);
    assert.equal((before[0] as any).selected_key, dedupKey);
    assert.equal(sent.length, 1, 'discovery must not queue manual work');
  } finally { globalThis.fetch = savedFetch; sql.close(); }
});
