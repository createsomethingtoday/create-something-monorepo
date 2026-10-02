import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, afterEach, it, expect } from 'vitest';
import { mcpPost } from '../src/lib/server/chatgpt-mcp';
import type { RequestEvent } from '@sveltejs/kit';
let sqlite: DatabaseSync;
function statement(sql: string, values: unknown[] = []): any {
  return {
    bind: (...v: unknown[]) => statement(sql, v),
    first: async () => sqlite.prepare(sql).get(...(values as any[])),
    all: async () => ({ results: sqlite.prepare(sql).all(...(values as any[])) }),
    run: async () => ({ meta: { changes: sqlite.prepare(sql).run(...(values as any[])).changes } })
  };
}
let active = true,
  subject = 'learner',
  email = 'learner@example.test',
  audience = 'https://pcn.example.test/mcp';
function event(name: string, args: Record<string, unknown> = {}) {
  return {
    request: new Request(audience, {
      method: 'POST',
      headers: { Authorization: 'Bearer synthetic' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: { network_slug: 'create-something', ...args } }
      })
    }),
    platform: {
      env: { DB: { prepare: statement }, PCN_MCP_RESOURCE: 'https://pcn.example.test/mcp' }
    },
    fetch: async () =>
      active
        ? Response.json({
            sub: subject,
            email,
            email_verified: true,
            resource: audience,
            scope: 'mcp'
          })
        : Response.json({ error: 'expired' }, { status: 401 })
  } as unknown as RequestEvent;
}
const call = async (name: string, args: Record<string, unknown> = {}) =>
  (await mcpPost(event(name, args))).json();
beforeEach(() => {
  sqlite = new DatabaseSync(':memory:');
  active = true;
  subject = 'learner';
  email = 'learner@example.test';
  audience = 'https://pcn.example.test/mcp';
  for (const migration of [
    '0001_private_pcn',
    '0002_network_ownership',
    '0006_builder_assets',
    '0014_lesson_material',
    '0015_guided_learning',
    '0027_chatgpt_creator_drafts'
  ])
    sqlite.exec(readFileSync(new URL(`../migrations/${migration}.sql`, import.meta.url), 'utf8'));
  sqlite.exec(
    "UPDATE networks SET owner_id='owner' WHERE id='default'; INSERT INTO members(network_id,email,active) VALUES('default','learner@example.test',1); INSERT INTO networks(id,slug,name,status,owner_id) VALUES('other','other','Other','active','other-owner'); INSERT INTO videos(id,stream_uid,title,network_id,visibility,ingest_status,access,duration) VALUES('lesson','synthetic','Synthetic','default','published','ready','members',120),('secret','other','Private other lesson','other','published','ready','members',120); INSERT INTO lesson_material(video_id,network_id,outcome,transcript,practice) VALUES('lesson','default','Synthetic outcome','Permitted synthetic source','Synthetic practice');"
  );
});
afterEach(() => sqlite.close());
it('actual MCP SQL returns only authorized tenant content and durable own progress', async () => {
  expect((await call('pcn_browse')).result.structuredContent.videos.map((v: any) => v.id)).toEqual([
    'lesson'
  ]);
  expect((await call('pcn_lesson', { id: 'secret' })).result.isError).toBe(true);
  const lesson = (await call('pcn_lesson', { id: 'lesson' })).result.structuredContent;
  expect(lesson.lesson.transcript).toBe('Permitted synthetic source');
  expect(lesson.context.timestamped).toBe(false);
  expect(
    (await call('pcn_progress', { id: 'lesson', action: 'position', position: 42 })).result
      .structuredContent.progress.position
  ).toBe(42);
  expect(sqlite.prepare('SELECT subject,network_id,position FROM lesson_progress').get()).toEqual({
    subject: 'learner',
    network_id: 'default',
    position: 42
  });
  expect((await call('pcn_resume')).result.structuredContent.lessons[0].position).toBe(42);
});
it('revoked membership, other tenant and expired grant fail closed immediately', async () => {
  expect((await call('pcn_browse', { network_slug: 'other' })).result.isError).toBe(true);
  sqlite.exec('UPDATE members SET active=0');
  const revoked = (await call('pcn_browse')).result;
  expect(revoked.isError).toBe(true);
  expect(revoked._meta.status).toBe(403);
  active = false;
  expect((await mcpPost(event('pcn_browse'))).status).toBe(401);
});
it('member cannot prepare creator changes and resource substitution fails before SQL', async () => {
  expect(
    (
      await call('pcn_prepare_draft', {
        request_id: 'synthetic_001',
        kind: 'lesson',
        target_id: 'lesson',
        base_revision: 1,
        payload: { outcome: 'New' }
      })
    ).result.isError
  ).toBe(true);
  audience = 'https://other.example.test/mcp';
  expect((await mcpPost(event('pcn_browse'))).status).toBe(401);
});
it('rejects foreign browser origins and accepts exact same-origin or server clients', async () => {
  const foreign = event('pcn_browse');
  foreign.request.headers.set('origin', 'https://attacker.example.test');
  expect((await mcpPost(foreign)).status).toBe(403);
  const trusted = event('pcn_browse');
  trusted.request.headers.set('origin', 'https://pcn.example.test');
  expect((await mcpPost(trusted)).status).toBe(200);
});
