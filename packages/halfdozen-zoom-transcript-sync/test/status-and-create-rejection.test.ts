import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import worker, { ingestionTestExports } from '../src/index.ts';
import { initSchema, discoverTranscript, getLedgerByDedupKey } from '../src/db.ts';
import { selectRendition, meetingKey } from '../src/ingestion-state.ts';
import { InlineContinuation } from '../src/inline-transcript.ts';
import { notionTestExports } from '../src/notion.ts';
import { ProviderSimulator, syntheticVtt } from './runtime-support.mjs';
import type { Env, TranscriptCandidate } from '../src/types.ts';

function createSqliteD1() {
  const sql = new DatabaseSync(':memory:');
  const db = {
    prepare(query: string) {
      let args: any[] = [];
      const stmt = {
        bind(...values: any[]) {
          args = values;
          return stmt;
        },
        async run() {
          const r = sql.prepare(query).run(...args);
          return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
        },
        async first() {
          return sql.prepare(query).get(...args) ?? null;
        },
        async all() {
          return { results: sql.prepare(query).all(...args) };
        },
      };
      return stmt;
    },
  } as unknown as D1Database;
  return { db, sql };
}

function makeCandidate(key = 'status-test', start = '2026-12-28T19:00:39.000Z'): TranscriptCandidate {
  return {
    dedupKey: `zoom-meeting-uuid:${key}::file-${key}`,
    canonicalMeetingKey: `zoom-meeting-uuid:${key}`,
    meetingId: '81157437877',
    meetingUuid: key,
    meetingTitle: `Mad Lettuce ${key}`,
    meetingDate: start.slice(0, 10),
    startTime: start,
    sourceUrl: `https://us06web.zoom.us/recording/management/detail?meeting_id=81157437877#occurrence=${key}`,
    originalSourceUrl: null,
    transcriptDownloadUrl: `https://synthetic.invalid/transcript/${key}`,
    transcriptFileId: `file-${key}`,
    transcriptFileType: 'TRANSCRIPT',
    transcriptFileExtension: 'vtt',
    hostId: null,
  };
}

async function setupScenario(key = 'status-test') {
  const { db, sql } = createSqliteD1();
  await initSchema(db);
  const c = makeCandidate(key);
  await discoverTranscript(db, c);
  await db.prepare('UPDATE transcript_sync_ledger SET first_seen_at = ? WHERE dedup_key = ?')
    .bind('2026-12-28T20:00:14.300Z', c.dedupKey)
    .run();
  await selectRendition(db, meetingKey(c), c.dedupKey);

  const provider = new ProviderSimulator();
  provider.addRecording(key, c.startTime, syntheticVtt(12));
  provider.onPageCreate = async (page: any) => {
    page.object = 'page';
    if (!page.parent?.page_id) page.parent = { database_id: 'synthetic-database' };
    page.created_time = '2026-12-28T20:00:25.000Z';
  };

  const savedFetch = globalThis.fetch;
  const env = {
    DB: db,
    SYNC_QUEUE: { async send() {} } as any,
    INDEXED_INGESTION_NOT_BEFORE: '2026-10-23T17:16:35.564Z',
    NOTION_DATABASE_ID: 'synthetic-database',
    NOTION_API_KEY: 'synthetic-key',
    NOTION_WRITE_MODE: 'api',
    NOTION_DEFAULT_STATUS: 'Active',
    NOTION_DEFAULT_SOURCE: 'Zoom',
    NOTION_DEFAULT_TYPE: 'Meeting',
    NOTION_ATTENDEES_PROPERTY: 'Attendees / Source Notes',
    NOTION_TRANSCRIPT_GATE_ENABLED: 'true',
    ZOOM_ACCESS_TOKEN: 'synthetic-zoom',
  } as unknown as Env;

  const payload = {
    ...c,
    rolloutCutoff: env.INDEXED_INGESTION_NOT_BEFORE!,
    replay: false,
    runId: null,
  };

  const deliver = async (replay = false) => {
    for (let i = 0; i < 30; i++) {
      try {
        return await ingestionTestExports.processTranscriptMessage(env, { ...payload, replay });
      } catch (e) {
        if (!(e instanceof InlineContinuation)) throw e;
      }
    }
    throw new Error('continuation cap');
  };

  return {
    db,
    sql,
    c,
    provider,
    env,
    payload,
    deliver,
    setFetch(fn: typeof globalThis.fetch) {
      globalThis.fetch = fn;
    },
    close() {
      globalThis.fetch = savedFetch;
      sql.close();
    },
  };
}

test('createPage strips missing Status on Notion 400 validation_error and never falls back on non-400 or wrong code', async (t) => {
  const env = { NOTION_API_KEY: 'synthetic', NOTION_DATABASE_ID: 'synthetic', NOTION_WRITE_MODE: 'api' } as any;

  const bodies: any[] = [];
  t.mock.method(globalThis, 'fetch', async (_u: any, init: any) => {
    bodies.push(JSON.parse(init.body));
    if (bodies.length === 1) {
      return Response.json(
        { object: 'error', status: 400, code: 'validation_error', message: 'Status is not a property that exists.', request_id: 'req-status-1' },
        { status: 400 },
      );
    }
    return Response.json({ id: 'page-1' });
  });
  const transport = notionTestExports.createNotionTransport(env);
  await transport.createPage({
    Item: { title: [{ text: { content: 'Mad Lettuce' } }] },
    Status: { select: { name: 'Active' } },
    Source: { select: { name: 'Zoom' } },
  });
  assert.equal(bodies.length, 2);
  assert.ok('Status' in bodies[0].properties);
  assert.ok(!('Status' in bodies[1].properties));
  assert.deepEqual(bodies[1].properties.Source, { select: { name: 'Zoom' } });

  for (const status of [500, 503, 429]) {
    let sends = 0;
    t.mock.method(globalThis, 'fetch', async () => {
      sends++;
      return Response.json(
        { object: 'error', status, code: 'service_unavailable', message: 'Status is not a property that exists.', request_id: 'req-bad' },
        { status },
      );
    });
    await assert.rejects(transport.createPage({ Status: { select: { name: 'Active' } } }));
    assert.equal(sends, 1);
  }
});

test('missing Status on Internal LLM succeeds end-to-end on Attempt 1 without burning creation journal', async () => {
  const f = await setupScenario('missing-status');
  try {
    let createCalls = 0;
    f.setFetch(async (input, init) => {
      const req = new Request(input, init);
      if (req.method === 'POST' && new URL(req.url).pathname === '/v1/pages') {
        const body = await req.clone().json() as any;
        if (body.parent?.database_id) {
          createCalls++;
          if ('Status' in (body.properties ?? {})) {
            return Response.json(
              { object: 'error', status: 400, code: 'validation_error', message: 'Status is not a property that exists.', request_id: 'req-status-e2e' },
              { status: 400 },
            );
          }
        }
      }
      return f.provider.handle(req);
    });

    await f.deliver();
    assert.equal(createCalls, 2);
    const ledger = await getLedgerByDedupKey(f.db, f.c.dedupKey);
    assert.equal(ledger?.status, 'synced');
    assert.ok(ledger?.notion_page_id);
    const page = f.provider.pages.get(ledger!.notion_page_id!);
    assert.ok(!('Status' in page.properties));
    assert.equal(page.properties['Transcript Status'].select.name, 'Version Ready');
  } finally {
    f.close();
  }
});

test('definitive Notion 400 validation_error records :rejected:400 receipt, fails queue immediately with real error, and recovers cleanly once fixed', async () => {
  const f = await setupScenario('definitive-400');
  try {
    let rejectSource = true;
    f.setFetch(async (input, init) => {
      const req = new Request(input, init);
      if (req.method === 'POST' && new URL(req.url).pathname === '/v1/pages') {
        const body = await req.clone().json() as any;
        if (body.parent?.database_id && rejectSource) {
          return Response.json(
            { object: 'error', status: 400, code: 'validation_error', message: 'Source is not a property that exists.', request_id: 'req-400-source' },
            { status: 400 },
          );
        }
      }
      return f.provider.handle(req);
    });

    let acked = 0;
    let retried = 0;
    await worker.queue(
      {
        messages: [{
          id: 'msg-1',
          timestamp: new Date(),
          attempts: 1,
          body: f.payload,
          ack() { acked++; },
          retry() { retried++; },
        }],
      } as any,
      f.env,
    );

    assert.equal(acked, 1, 'Definitive 400 must ack immediately without burning queue retries');
    assert.equal(retried, 0, 'Definitive 400 must not schedule queue retries');

    const failedLedger = await getLedgerByDedupKey(f.db, f.c.dedupKey);
    assert.equal(failedLedger?.status, 'failed');
    assert.match(failedLedger?.last_error ?? '', /Source is not a property that exists\./);

    const journalRows = f.sql.prepare('SELECT operation_key FROM transcript_write_journal ORDER BY operation_key').all() as Array<{ operation_key: string }>;
    assert.ok(journalRows.some(r => r.operation_key.includes(':rejected:400:req-400-source')));
    assert.ok(!journalRows.some(r => r.operation_key.includes(':page:')));

    // Now fix the schema and verify retry creates cleanly with a fresh nonce while keeping the historical rejected row.
    rejectSource = false;
    await f.deliver(true);

    const syncedLedger = await getLedgerByDedupKey(f.db, f.c.dedupKey);
    assert.equal(syncedLedger?.status, 'synced');
    assert.ok(syncedLedger?.notion_page_id);
    const afterJournal = f.sql.prepare('SELECT operation_key FROM transcript_write_journal ORDER BY operation_key').all() as Array<{ operation_key: string }>;
    assert.ok(afterJournal.some(r => r.operation_key.includes(':rejected:400:req-400-source')), 'Historical rejection receipt must be preserved');
    assert.ok(afterJournal.some(r => r.operation_key.endsWith(`:page:${syncedLedger!.notion_page_id}`)));
  } finally {
    f.close();
  }
});

for (const kind of ['timeout', 'http503', 'http409', 'proxy400-text', 'json400-no-request-id', 'json400-wrong-code'] as const) {
  test(`ambiguous create failure (${kind}) writes no :rejected receipt and fails closed on retry`, async () => {
    const f = await setupScenario(`ambig-${kind}`);
    try {
      let createCalls = 0;
      f.setFetch(async (input, init) => {
        const req = new Request(input, init);
        if (req.method === 'POST' && new URL(req.url).pathname === '/v1/pages') {
          const body = await req.clone().json() as any;
          if (body.parent?.database_id) {
            createCalls++;
            if (kind === 'timeout') throw new Error('Network timeout');
            if (kind === 'http503') return Response.json({ object: 'error', status: 503, code: 'service_unavailable', message: 'down', request_id: 'req-503' }, { status: 503 });
            if (kind === 'http409') return Response.json({ object: 'error', status: 409, code: 'conflict_error', message: 'conflict', request_id: 'req-409' }, { status: 409 });
            if (kind === 'proxy400-text') return new Response('Bad Request', { status: 400 });
            if (kind === 'json400-no-request-id') return Response.json({ object: 'error', status: 400, code: 'validation_error', message: 'missing req id' }, { status: 400 });
            if (kind === 'json400-wrong-code') return Response.json({ object: 'error', status: 400, code: 'invalid_request', message: 'wrong code', request_id: 'req-400' }, { status: 400 });
          }
        }
        return f.provider.handle(req);
      });

      await assert.rejects(f.deliver());
      assert.equal(createCalls, 1);
      const journalRows = f.sql.prepare('SELECT operation_key FROM transcript_write_journal').all() as Array<{ operation_key: string }>;
      assert.ok(!journalRows.some(r => r.operation_key.includes(':rejected:')), 'No :rejected receipt may be written for ambiguous errors');

      await assert.rejects(f.deliver(), /Uncertain Notion page creation requires reconciliation/);
      assert.equal(createCalls, 1, 'Retry must not resend an uncertain page creation');
    } finally {
      f.close();
    }
  });
}

test('pre-existing burned nonce with :rejected:reconciled allows replay and supports lost-response shell recovery', async () => {
  const f = await setupScenario('reconciled-dec28');
  try {
    const creationKey = `meeting-page:${f.c.canonicalMeetingKey}:${f.c.meetingDate}`;
    const prefix = `meeting-create-v1:${JSON.stringify([creationKey, f.c.sourceUrl])}:nonce:`;
    const oldNonce = '61fc951b-2dfd-4b0c-afe2-2aca4acd1c53';
    f.sql.prepare('INSERT INTO transcript_write_journal VALUES (?, ?)').run(creationKey, '2026-12-28T20:00:24.535Z');
    f.sql.prepare('INSERT INTO transcript_write_journal VALUES (?, ?)').run(prefix + oldNonce, '2026-12-28T20:00:24.874Z');

    // Without :rejected:reconciled, it must still fail closed.
    f.setFetch(async (input, init) => f.provider.handle(new Request(input, init)));
    await assert.rejects(f.deliver(true), /Uncertain Notion page creation requires reconciliation/);

    // Append the operator-reconciled receipt (preserving both old rows).
    f.sql.prepare('INSERT INTO transcript_write_journal VALUES (?, ?)').run(
      `${prefix}${oldNonce}:rejected:reconciled:deadbeef12345678`,
      '2026-12-29T19:30:00.000Z',
    );

    // Even if the new creation's response is lost, recoverCreationShell must ignore the rejected nonce and adopt the active one!
    let loseOnce = true;
    f.provider.onPageCreate = async (page: any) => {
      page.object = 'page';
      if (!page.parent?.page_id) {
        page.parent = { database_id: 'synthetic-database' };
        page.created_time = '2026-12-29T19:31:00.000Z';
        if (loseOnce) {
          loseOnce = false;
          throw new Error('Synthetic lost response on new creation after reconciled rejection');
        }
      }
    };
    await assert.rejects(f.deliver(true), /lost response on new creation/);
    await f.deliver(true);

    const ledger = await getLedgerByDedupKey(f.db, f.c.dedupKey);
    assert.equal(ledger?.status, 'synced');
    assert.ok(ledger?.notion_page_id);
    assert.equal([...f.provider.pages.values()].filter((p: any) => p.parent?.database_id).length, 1);
  } finally {
    f.close();
  }
});

test('legacy flat meeting-page reservation without nonce rows still fails closed', async () => {
  const f = await setupScenario('legacy-flat');
  try {
    const creationKey = `meeting-page:${f.c.canonicalMeetingKey}:${f.c.meetingDate}`;
    f.sql.prepare('INSERT INTO transcript_write_journal VALUES (?, ?)').run(creationKey, '2026-11-01T00:00:00.000Z');
    f.setFetch(async (input, init) => f.provider.handle(new Request(input, init)));
    await assert.rejects(f.deliver(true), /Uncertain Notion page creation requires reconciliation/);
    assert.equal(f.provider.mutations, 0);
  } finally {
    f.close();
  }
});

test('rejected creation cap stops infinite loops after 5 rejections', async () => {
  const f = await setupScenario('reject-cap');
  try {
    const creationKey = `meeting-page:${f.c.canonicalMeetingKey}:${f.c.meetingDate}`;
    const prefix = `meeting-create-v1:${JSON.stringify([creationKey, f.c.sourceUrl])}:nonce:`;
    f.sql.prepare('INSERT INTO transcript_write_journal VALUES (?, ?)').run(creationKey, '2026-12-28T20:00:00.000Z');
    for (let i = 1; i <= 5; i++) {
      const nonce = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
      f.sql.prepare('INSERT INTO transcript_write_journal VALUES (?, ?)').run(prefix + nonce, `2026-12-28T20:00:0${i}.000Z`);
      f.sql.prepare('INSERT INTO transcript_write_journal VALUES (?, ?)').run(`${prefix}${nonce}:rejected:400:req-${i}`, `2026-12-28T20:00:0${i}.500Z`);
    }
    let createCalls = 0;
    f.setFetch(async (input, init) => {
      const req = new Request(input, init);
      if (req.method === 'POST' && new URL(req.url).pathname === '/v1/pages') createCalls++;
      return f.provider.handle(req);
    });
    await assert.rejects(f.deliver(true), /Too many rejected Notion page creations/);
    assert.equal(createCalls, 0);
  } finally {
    f.close();
  }
});

test('Status fallback parses pretty-printed top-level JSON and rejects nested message or missing request_id', async (t) => {
  const env = { NOTION_API_KEY: 'synthetic', NOTION_DATABASE_ID: 'synthetic', NOTION_WRITE_MODE: 'api' } as any;
  const transport = notionTestExports.createNotionTransport(env);

  // Pretty-printed valid Notion error succeeds on stripped resend.
  const bodies: any[] = [];
  t.mock.method(globalThis, 'fetch', async (_u: any, init: any) => {
    bodies.push(JSON.parse(init.body));
    if (bodies.length === 1) {
      return new Response(
        JSON.stringify({
          object: 'error',
          status: 400,
          code: 'validation_error',
          message: 'Status is not a property that exists.',
          request_id: 'req-pretty-1',
        }, null, 2),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return Response.json({ id: 'page-pretty' });
  });
  await transport.createPage({ Status: { select: { name: 'Active' } }, Item: { title: [] } });
  assert.equal(bodies.length, 2);
  assert.ok(!('Status' in bodies[1].properties));

  // Nested message or missing request_id / object:'error' must NOT resend Status.
  const ambiguousPayloads = [
    { object: 'error', status: 400, code: 'validation_error', message: 'outer', details: { message: 'Status is not a property that exists.' }, request_id: 'req-nested' },
    { object: 'error', status: 400, code: 'validation_error', message: 'Status is not a property that exists.' },
    { status: 400, code: 'validation_error', message: 'Status is not a property that exists.', request_id: 'req-no-object' },
  ];
  for (const payload of ambiguousPayloads) {
    let sends = 0;
    t.mock.method(globalThis, 'fetch', async () => {
      sends++;
      return Response.json(payload, { status: 400 });
    });
    await assert.rejects(transport.createPage({ Status: { select: { name: 'Active' } }, Item: { title: [] } }));
    assert.equal(sends, 1, `Ambiguous 400 payload must not resend: ${JSON.stringify(payload)}`);
  }
});

test('stale owner after lease handoff cannot append :rejected:400 receipt', async () => {
  const f = await setupScenario('stale-owner-reject');
  try {
    f.setFetch(async (input, init) => {
      const req = new Request(input, init);
      if (req.method === 'POST' && new URL(req.url).pathname === '/v1/pages') {
        const body = await req.clone().json() as any;
        if (body.parent?.database_id) {
          // Simulate a successor taking over the lease while createPage was in flight.
          f.sql.prepare("UPDATE transcript_ingestion SET owner = 'successor-owner', expires_at = '2099-01-01T00:00:00.000Z'").run();
          return Response.json(
            { object: 'error', status: 400, code: 'validation_error', message: 'Source is not a property that exists.', request_id: 'req-stale-owner' },
            { status: 400 },
          );
        }
      }
      return f.provider.handle(req);
    });

    await assert.rejects(f.deliver(), /Source is not a property that exists\./);
    const journalRows = f.sql.prepare('SELECT operation_key FROM transcript_write_journal').all() as Array<{ operation_key: string }>;
    assert.ok(!journalRows.some(r => r.operation_key.includes(':rejected:')), 'Stale owner must never append :rejected:400 after lease handoff');
  } finally {
    f.close();
  }
});

for (const malformed of [':rejected:400:', ':rejected:400:bad id', ':rejected:reconciled:', ':rejected:reconciled:nothex', ':rejected:garbage'] as const) {
  test(`malformed stored rejection receipt (${malformed}) fails closed without dispatching create`, async () => {
    const f = await setupScenario(`malformed-${malformed.replace(/[^a-z0-9]/gi, '-')}`);
    try {
      const creationKey = `meeting-page:${f.c.canonicalMeetingKey}:${f.c.meetingDate}`;
      const prefix = `meeting-create-v1:${JSON.stringify([creationKey, f.c.sourceUrl])}:nonce:`;
      const oldNonce = '61fc951b-2dfd-4b0c-afe2-2aca4acd1c53';
      f.sql.prepare('INSERT INTO transcript_write_journal VALUES (?, ?)').run(creationKey, '2026-12-28T20:00:24.535Z');
      f.sql.prepare('INSERT INTO transcript_write_journal VALUES (?, ?)').run(prefix + oldNonce, '2026-12-28T20:00:24.874Z');
      f.sql.prepare('INSERT INTO transcript_write_journal VALUES (?, ?)').run(`${prefix}${oldNonce}${malformed}`, '2026-12-29T19:30:00.000Z');

      let createCalls = 0;
      f.setFetch(async (input, init) => {
        const req = new Request(input, init);
        if (req.method === 'POST' && new URL(req.url).pathname === '/v1/pages') createCalls++;
        return f.provider.handle(req);
      });

      await assert.rejects(f.deliver(true), /Uncertain Notion page creation requires reconciliation/);
      assert.equal(createCalls, 0);
    } finally {
      f.close();
    }
  });
}

test('definitive 400 during managed body append on attempt 1 projects Needs Attention before early queue ack', async () => {
  const f = await setupScenario('body-400-attempt1');
  try {
    f.setFetch(async (input, init) => {
      const req = new Request(input, init);
      if (req.method === 'PATCH' && /^\/v1\/blocks\/[^/]+\/children$/.test(new URL(req.url).pathname)) {
        return Response.json(
          { object: 'error', status: 400, code: 'validation_error', message: 'body failed validation', request_id: 'req-body-400' },
          { status: 400 },
        );
      }
      return f.provider.handle(req);
    });

    let acked = 0;
    let retried = 0;
    await worker.queue(
      {
        messages: [{
          id: 'msg-body-400',
          timestamp: new Date(),
          attempts: 1,
          body: f.payload,
          ack() { acked++; },
          retry() { retried++; },
        }],
      } as any,
      f.env,
    );

    assert.equal(acked, 1);
    assert.equal(retried, 0);
    const ledger = await getLedgerByDedupKey(f.db, f.c.dedupKey);
    assert.equal(ledger?.status, 'failed');
    assert.match(ledger?.last_error ?? '', /body failed validation/);

    const page = [...f.provider.pages.values()].find((p: any) => p.parent?.database_id);
    assert.ok(page, 'Managed page should exist');
    assert.equal(page.properties['Transcript Status'].select?.name, 'Needs Attention');
    assert.match(
      (page.properties['Transcript Status Reason']?.rich_text ?? []).map((x: any) => x.text?.content ?? '').join(''),
      /Review the sync failure ledger/,
    );
  } finally {
    f.close();
  }
});

test('stale delivery receiving definitive 400 after successor completes cannot overwrite synced ledger entry', async () => {
  const f = await setupScenario('stale-400-ledger-race');
  try {
    let firstQueryPaused = true;
    let releaseFirstQuery!: () => void;
    const firstQueryReady = new Promise<void>(resolve => { releaseFirstQuery = resolve; });
    let firstQueryEntered!: () => void;
    const waitFirstQuery = new Promise<void>(resolve => { firstQueryEntered = resolve; });

    f.setFetch(async (input, init) => {
      const req = new Request(input, init);
      if (firstQueryPaused && req.method === 'POST' && new URL(req.url).pathname.endsWith('/query')) {
        firstQueryPaused = false;
        firstQueryEntered();
        await firstQueryReady;
        return Response.json(
          { object: 'error', status: 400, code: 'validation_error', message: 'stale query validation error', request_id: 'req-stale-400' },
          { status: 400 },
        );
      }
      return f.provider.handle(req);
    });

    let staleAcked = 0;
    let staleRetried = 0;
    const staleDelivery = worker.queue(
      {
        messages: [{
          id: 'msg-stale',
          timestamp: new Date(),
          attempts: 1,
          body: f.payload,
          ack() { staleAcked++; },
          retry() { staleRetried++; },
        }],
      } as any,
      f.env,
    );

    await waitFirstQuery;
    // Expire the stale delivery's lease and let a successor complete the sync cleanly.
    f.sql.prepare("UPDATE transcript_ingestion SET expires_at = '2000-01-01T00:00:00.000Z'").run();
    await f.deliver();
    const afterSuccessor = await getLedgerByDedupKey(f.db, f.c.dedupKey);
    assert.equal(afterSuccessor?.status, 'synced');
    assert.equal(afterSuccessor?.last_error, null);

    // Now unblock the stale delivery so it receives the definitive 400.
    releaseFirstQuery();
    await staleDelivery;

    assert.equal(staleAcked, 1);
    assert.equal(staleRetried, 0);
    const finalLedger = await getLedgerByDedupKey(f.db, f.c.dedupKey);
    assert.equal(finalLedger?.status, 'synced', 'Stale delivery must not overwrite successor synced ledger status');
    assert.equal(finalLedger?.last_error, null, 'Stale delivery must not overwrite successor null last_error');
  } finally {
    f.close();
  }
});
