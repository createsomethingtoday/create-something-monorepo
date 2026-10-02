import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, afterEach, expect, it } from 'vitest';
import { creatorDraftGet, creatorDraftPost } from '../src/lib/server/creator-drafts';
let sqlite: DatabaseSync;
function statement(sql: string, values: unknown[] = []): any {
  return {
    bind: (...v: unknown[]) => statement(sql, v),
    first: async () => sqlite.prepare(sql).get(...(values as any[])),
    run: async () => ({ meta: { changes: sqlite.prepare(sql).run(...(values as any[])).changes } })
  };
}
const db = { prepare: statement } as any;
const owner = {
  identity: { role: 'admin', subject: 'owner', email: 'owner@example.com' },
  network: { id: 'default', owner_id: 'owner', status: 'active', kind: 'creator' }
} as App.Locals;
const payload = {
  outcome: 'Synthetic outcome',
  prerequisites: '',
  tools: '',
  transcript: 'Synthetic transcript',
  practice: '',
  release_id: ''
};
const prepare = (request_id = 'request_001', base_revision = 0, extra = {}) =>
  creatorDraftPost(db, owner, 'prepare', {
    request_id,
    kind: 'lesson',
    target_id: 'lesson',
    base_revision,
    payload,
    ...extra
  });
const approve = (draft: any) =>
  creatorDraftPost(db, owner, 'approve', {
    id: draft.id,
    approval_token: draft.approval_token,
    confirm: true
  });
beforeEach(() => {
  sqlite = new DatabaseSync(':memory:');
  for (const migration of [
    '0001_private_pcn',
    '0002_network_ownership',
    '0006_builder_assets',
    '0014_lesson_material',
    '0015_guided_learning',
    '0027_chatgpt_creator_drafts'
  ]) {
    sqlite.exec(readFileSync(new URL(`../migrations/${migration}.sql`, import.meta.url), 'utf8'));
  }
  sqlite
    .prepare(
      "INSERT INTO videos(id,stream_uid,title,network_id,visibility,ingest_status,access) VALUES('lesson','synthetic','Synthetic','default','published','ready','members')"
    )
    .run();
});
afterEach(() => sqlite.close());
it('keeps preparation private, retries exactly, and saves only the approved immutable draft once', async () => {
  const { draft } = await (await prepare()).json();
  expect(sqlite.prepare('SELECT * FROM lesson_material').get()).toBeUndefined();
  expect((await (await prepare()).json()).draft.id).toBe(draft.id);
  expect(
    (await prepare('request_001', 0, { payload: { ...payload, outcome: 'Changed' } })).status
  ).toBe(409);
  expect(
    (await creatorDraftPost(db, owner, 'approve', { id: draft.id, confirm: true })).status
  ).toBe(409);
  expect((await approve(draft)).status).toBe(200);
  expect((await approve(draft)).status).toBe(200);
  expect(sqlite.prepare('SELECT outcome,revision FROM lesson_material').get()).toMatchObject({
    outcome: payload.outcome,
    revision: 1
  });
  expect(sqlite.prepare('SELECT COUNT(*) count FROM receipts').get()).toMatchObject({ count: 1 });
});
it('guards live revision changes including legacy saves and rolls back stale approvals', async () => {
  const { draft } = await (await prepare()).json();
  sqlite
    .prepare(
      "INSERT INTO lesson_material(video_id,network_id,outcome) VALUES('lesson','default','Live')"
    )
    .run();
  expect((await approve(draft)).status).toBe(409);
  const current = await (await prepare('request_002', 1)).json();
  sqlite.prepare("UPDATE lesson_material SET outcome='Concurrent' WHERE video_id='lesson'").run();
  expect(sqlite.prepare('SELECT revision FROM lesson_material').get()).toMatchObject({
    revision: 2
  });
  expect((await approve(current.draft)).status).toBe(409);
  expect(sqlite.prepare('SELECT COUNT(*) count FROM receipts').get()).toMatchObject({ count: 0 });
});
it('cancels idempotently and refuses approval after cancellation', async () => {
  const { draft } = await (await prepare()).json();
  for (let i = 0; i < 2; i++)
    expect((await creatorDraftPost(db, owner, 'cancel', { id: draft.id })).status).toBe(200);
  expect((await approve(draft)).status).toBe(409);
  expect(sqlite.prepare('SELECT * FROM lesson_material').get()).toBeUndefined();
});
it('isolates owner, tenant, support, impersonation and expired authentication', async () => {
  const { draft } = await (await prepare()).json();
  for (const locals of [
    { ...owner, identity: null },
    { ...owner, identity: { ...owner.identity!, role: 'member' } },
    {
      ...owner,
      impersonation: { email: 'member@example.com', expiresAt: 9999999999, invalid: false }
    },
    { ...owner, network: { ...owner.network!, kind: 'support' } },
    { ...owner, network: { ...owner.network!, id: 'other', owner_id: 'someone-else' } }
  ]) {
    expect((await creatorDraftGet(db, locals as App.Locals, draft.id)).status).toBe(403);
  }
  expect(
    (await creatorDraftGet(db, { ...owner, network: { ...owner.network!, id: 'other' } }, draft.id))
      .status
  ).toBe(404);
});
it('previews paths without publishing and rejects unavailable lessons at approval time', async () => {
  const response = await prepare('path_request', 0, {
    kind: 'path',
    target_id: 'path',
    payload: {
      title: 'Synthetic path',
      outcome: 'Practice',
      prerequisites: '',
      estimated_minutes: 15,
      lesson_ids: ['lesson'],
      visibility: 'published'
    }
  });
  const { draft } = await response.json();
  expect(sqlite.prepare('SELECT * FROM learning_paths').get()).toBeUndefined();
  sqlite.prepare("UPDATE videos SET visibility='archived' WHERE id='lesson'").run();
  expect((await approve(draft)).status).toBe(409);
});
it('creates and updates paths with atomic revision guards', async () => {
  const proposal = {
    kind: 'path',
    target_id: 'path',
    payload: {
      title: 'Synthetic path',
      outcome: 'Practice',
      prerequisites: '',
      estimated_minutes: 15,
      lesson_ids: ['lesson'],
      visibility: 'draft'
    }
  };
  const { draft } = await (await prepare('path_request', 0, proposal)).json();
  expect((await approve(draft)).status).toBe(200);
  const next = await (await prepare('path_request2', 1, proposal)).json();
  expect((await approve(next.draft)).status).toBe(200);
  expect(sqlite.prepare('SELECT revision FROM learning_paths').get()).toMatchObject({
    revision: 2
  });
});

it('rejects a foreign path ID at preparation and atomically rejects a collision after preparation', async () => {
  sqlite
    .prepare(
      "INSERT INTO networks(id,slug,owner_id,name) VALUES('other','other','other-owner','Other')"
    )
    .run();
  const proposal = {
    kind: 'path',
    target_id: 'path',
    payload: {
      title: 'Synthetic path',
      outcome: 'Practice',
      prerequisites: '',
      estimated_minutes: 15,
      lesson_ids: ['lesson'],
      visibility: 'draft'
    }
  };
  const { draft } = await (await prepare('cross_tenant_path', 0, proposal)).json();
  sqlite
    .prepare(
      `INSERT INTO learning_paths(id,network_id,title,outcome,estimated_minutes,lesson_ids,visibility) VALUES('path','other','Other tenant','Private',10,'["lesson"]','draft')`
    )
    .run();
  expect((await prepare('cross_tenant_path2', 0, proposal)).status).toBe(404);
  expect((await approve(draft)).status).toBe(409);
  expect(
    sqlite.prepare("SELECT title,network_id FROM learning_paths WHERE id='path'").get()
  ).toMatchObject({ title: 'Other tenant', network_id: 'other' });
});
