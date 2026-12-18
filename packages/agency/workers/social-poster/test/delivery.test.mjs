import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.ts';
function fixture(org = false) {
  const db = new DatabaseSync(':memory:');
  db.exec(
    readFileSync(new URL('../../../migrations/0001_social_posts.sql', import.meta.url), 'utf8')
  );
  const metadata = org ? JSON.stringify({ organizationId: '110433670' }) : null;
  db.prepare(
    "INSERT INTO social_posts(id,platform,content,scheduled_for,created_at,status,metadata) VALUES ('p','linkedin','hello',0,0,'queued',?)"
  ).run(metadata);
  const env = {
    DB: {
      prepare(sql) {
        let args = [];
        return {
          bind(...a) {
            args = a;
            return this;
          },
          async run() {
            const r = db.prepare(sql).run(...args);
            return { meta: { changes: Number(r.changes) } };
          },
          async first() {
            return db.prepare(sql).get(...args) ?? null;
          },
          async all() {
            return { results: db.prepare(sql).all(...args) };
          }
        };
      }
    },
    SESSIONS: {
      async get() {
        return JSON.stringify({ access_token: 'x', expires_at: Date.now() + 100000 });
      }
    },
    RESEND_API_KEY: 'x',
    POSTING_QUEUE: { async send() {} }
  };
  const msg = () => ({
    body: {
      postId: 'p',
      platform: 'linkedin',
      content: 'hello',
      metadata: org ? { organizationId: '110433670' } : undefined
    },
    ack() {},
    retry() {
      this.retried = true;
    }
  });
  return { db, env, msg, row: () => db.prepare('SELECT * FROM social_posts').get() };
}
test('redelivery and concurrent delivery send once', async () => {
  for (const org of [false, true]) {
    const f = fixture(org);
    let sends = 0;
    globalThis.fetch = async (url) => {
      if (url.endsWith('/userinfo')) return Response.json({ sub: 'u' });
      sends++;
      await new Promise((r) => setTimeout(r, 5));
      return Response.json({ id: 'receipt' });
    };
    await Promise.all([
      worker.queue({ messages: [f.msg()] }, f.env),
      worker.queue({ messages: [f.msg()] }, f.env)
    ]);
    await worker.queue({ messages: [f.msg()] }, f.env);
    assert.equal(sends, 1);
  }
});
test('cancelled and stale payloads cannot send', async () => {
  for (const state of ['cancelled', 'stale']) {
    const f = fixture();
    f.db
      .prepare(
        state === 'cancelled'
          ? "UPDATE social_posts SET status='cancelled'"
          : "UPDATE social_posts SET content='edited'"
      )
      .run();
    globalThis.fetch = async () => {
      throw Error('must not send');
    };
    await worker.queue({ messages: [f.msg()] }, f.env);
    assert.equal(f.row().status, state === 'cancelled' ? 'cancelled' : 'queued');
  }
});
test('proven safe preflight errors retry and subsequently succeed', async () => {
  const f = fixture();
  f.env.SESSIONS.get = async () => {
    throw Error('KV unavailable');
  };
  const m = f.msg();
  await worker.queue({ messages: [m] }, f.env);
  assert.equal(m.retried, true);
  assert.equal(f.row().status, 'queued');
  f.env.SESSIONS.get = async () =>
    JSON.stringify({ access_token: 'x', expires_at: Date.now() + 10000 });
  globalThis.fetch = async (url) =>
    Response.json(url.endsWith('/userinfo') ? { sub: 'u' } : { id: 'ok' });
  await worker.queue({ messages: [f.msg()] }, f.env);
  assert.equal(f.row().status, 'posted');
});
test('ambiguous provider outcomes and missing receipts are held without resend', async () => {
  for (const org of [false, true])
    for (const mode of ['timeout', 'server', 'receipt']) {
      const f = fixture(org);
      let sends = 0;
      globalThis.fetch = async (url) => {
        if (url.endsWith('/userinfo')) return Response.json({ sub: 'u' });
        sends++;
        if (mode === 'timeout') throw Error('connection lost');
        if (mode === 'server') return new Response('unknown', { status: 503 });
        return Response.json({});
      };
      await worker.queue({ messages: [f.msg()] }, f.env);
      await worker.queue({ messages: [f.msg()] }, f.env);
      assert.equal(sends, 1);
      assert.equal(f.row().status, 'held');
    }
});
test('lost D1 receipt cannot cause another provider send', async () => {
  for (const org of [false, true]) {
    const f = fixture(org);
    const prepare = f.env.DB.prepare;
    let lost = false;
    f.env.DB.prepare = (sql) => {
      const stmt = prepare(sql);
      if (sql.includes("status = 'posted'") || sql.includes("status = 'reminded'")) {
        stmt.run = async () => {
          lost = true;
          throw Error('receipt write lost');
        };
      }
      return stmt;
    };
    let sends = 0;
    globalThis.fetch = async (url) => {
      if (url.endsWith('/userinfo')) return Response.json({ sub: 'u' });
      sends++;
      return Response.json({ id: 'ok' });
    };
    await worker.queue({ messages: [f.msg()] }, f.env);
    await worker.queue({ messages: [f.msg()] }, f.env);
    assert.equal(lost, true);
    assert.equal(sends, 1);
    assert.equal(f.row().status, 'held');
  }
});
test('concurrent cron publishes one message', async () => {
  const f = fixture();
  f.db.exec("UPDATE social_posts SET status='pending'");
  let queued = 0;
  f.env.POSTING_QUEUE.send = async () => {
    queued++;
    await new Promise((r) => setTimeout(r, 5));
  };
  await Promise.all([worker.scheduled({}, f.env, {}), worker.scheduled({}, f.env, {})]);
  assert.equal(queued, 1);
  assert.equal(f.row().status, 'queued');
});
test('permanent preflight and exhausted safe retries become visibly failed', async () => {
  for (const permanent of [true, false]) {
    const f = fixture(true);
    if (permanent) delete f.env.RESEND_API_KEY;
    else {
      f.env.SESSIONS.get = async () => {
        throw Error('offline');
      };
      f.db.exec('UPDATE social_posts SET metadata=NULL');
    }
    const m = f.msg();
    if (!permanent) m.body.metadata = undefined;
    m.attempts = 3;
    await worker.queue({ messages: [m] }, f.env);
    assert.equal(f.row().status, 'failed');
    assert.equal(m.retried, undefined);
  }
});
test('lost queue publication stays claimed without cron resend', async () => {
  const f = fixture();
  f.db.exec("UPDATE social_posts SET status='pending'");
  let sends = 0;
  f.env.POSTING_QUEUE.send = async () => {
    sends++;
    throw Error('queue receipt lost');
  };
  await assert.rejects(worker.scheduled({}, f.env, {}));
  await worker.scheduled({}, f.env, {});
  assert.equal(sends, 1);
  assert.equal(f.row().status, 'queued');
});

test('a non-LinkedIn row cannot be dispatched to LinkedIn even when the queued platform matches', async () => {
  const f = fixture();
  f.db.exec("UPDATE social_posts SET platform='twitter'");
  const m = f.msg();
  m.body.platform = 'twitter';
  let requests = 0;
  globalThis.fetch = async () => {
    requests++;
    return Response.json({ sub: 'u', id: 'bad' });
  };
  await worker.queue({ messages: [m] }, f.env);
  assert.equal(requests, 0);
});
