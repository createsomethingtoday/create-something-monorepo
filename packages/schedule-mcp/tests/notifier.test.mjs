import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../workers/notifier/src/index.ts';
function fixture() {
  const sql = new DatabaseSync(':memory:');
  for (const file of ['0001_initial_schema.sql', '0002_notifications.sql'])
    sql.exec(readFileSync(new URL('../migrations/' + file, import.meta.url), 'utf8'));
  sql.exec(
    "INSERT INTO members(id,name,email) VALUES ('m','M','m@example.com'); INSERT INTO notification_log(id,member_id,trigger_type,phone,message,status) VALUES ('n','m','manual','','Hello','queued')"
  );
  const DB = {
    prepare(query) {
      let args = [];
      return {
        bind(...a) {
          args = a;
          return this;
        },
        async run() {
          const r = sql.prepare(query).run(...args);
          return { meta: { changes: Number(r.changes) } };
        },
        async first() {
          return sql.prepare(query).get(...args) ?? null;
        },
        async all() {
          return { results: sql.prepare(query).all(...args) };
        }
      };
    }
  };
  const env = {
    DB,
    RESEND_API_KEY: 'test',
    NOTIFICATION_QUEUE: { async send() {}, async sendBatch() {} }
  };
  const msg = () => ({
    attempts: 1,
    body: {
      member_id: 'm',
      trigger_type: 'manual',
      notification_id: 'n',
      email: 'm@example.com',
      message: 'Hello'
    },
    ack() {
      this.acked = true;
    },
    retry() {
      this.retried = true;
    }
  });
  return { sql, env, msg };
}
test('redelivery and concurrent delivery send one email', async () => {
  const f = fixture();
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response('{"id":"provider-id"}');
  };
  await Promise.all([
    worker.queue({ messages: [f.msg()] }, f.env),
    worker.queue({ messages: [f.msg()] }, f.env)
  ]);
  await worker.queue({ messages: [f.msg()] }, f.env);
  assert.equal(calls, 1);
});
test('429 rejection retries with stable provider key then succeeds', async () => {
  const f = fixture();
  const keys = [];
  globalThis.fetch = async (url, init) => {
    keys.push(init.headers['Idempotency-Key']);
    return new Response('{"id":"provider-id"}', { status: keys.length === 1 ? 429 : 200 });
  };
  const first = f.msg();
  await worker.queue({ messages: [first] }, f.env);
  assert.equal(first.retried, true);
  await worker.queue({ messages: [f.msg()] }, f.env);
  assert.deepEqual(keys, ['schedule-notification/n', 'schedule-notification/n']);
  assert.equal(f.sql.prepare('SELECT status FROM notification_log').get().status, 'sent');
});
for (const outcome of ['timeout', '503', '400'])
  test(`${outcome} is held without automatic resend`, async () => {
    const f = fixture();
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      if (outcome === 'timeout') throw Error('network timeout');
      return new Response('{}', { status: Number(outcome) });
    };
    const m = f.msg();
    await worker.queue({ messages: [m] }, f.env);
    await worker.queue({ messages: [f.msg()] }, f.env);
    assert.equal(calls, 1);
    assert.equal(m.retried, undefined);
    assert.match(
      f.sql.prepare('SELECT error_message FROM notification_log').get().error_message,
      /delivery:held:/
    );
  });
test('receipt write failure preserves claim and prevents resend', async () => {
  const f = fixture();
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    f.sql.exec(
      "CREATE TRIGGER receipt_failure BEFORE UPDATE OF sent_at ON notification_log BEGIN SELECT RAISE(ABORT,'receipt unavailable'); END"
    );
    return new Response('{"id":"provider-id"}');
  };
  await assert.rejects(worker.queue({ messages: [f.msg()] }, f.env), /receipt unavailable/);
  await worker.queue({ messages: [f.msg()] }, f.env);
  assert.equal(calls, 1);
  assert.match(
    f.sql.prepare('SELECT error_message FROM notification_log').get().error_message,
    /held:claim_without_receipt/
  );
});
test('concurrent pending scans enqueue once', async () => {
  const f = fixture();
  f.sql.exec("UPDATE notification_log SET status='pending'");
  let queued = 0;
  f.env.NOTIFICATION_QUEUE.sendBatch = async (messages) => {
    queued += messages.length;
  };
  const waits = [];
  const ctx = {
    waitUntil(p) {
      waits.push(p);
    }
  };
  await Promise.all([worker.scheduled({}, f.env, ctx), worker.scheduled({}, f.env, ctx)]);
  await Promise.all(waits);
  assert.equal(queued, 1);
});
test('concurrent reminder scans create one logical row and queue it once', async () => {
  const f = fixture();
  f.sql.exec(
    "DELETE FROM notification_log; INSERT INTO calendars(id,name,owner_id) VALUES ('c','C','m'); INSERT INTO notification_preferences(id,member_id,reminder_minutes_1,reminder_minutes_2,reminder_minutes_3) VALUES ('p','m',15,0,0)"
  );
  f.sql
    .prepare(
      "INSERT INTO events(id,calendar_id,title,start_time,end_time) VALUES ('e','c','Event',?,?)"
    )
    .run(Math.floor(Date.now() / 1000) + 900, Math.floor(Date.now() / 1000) + 1000);
  let queued = 0;
  f.env.NOTIFICATION_QUEUE.sendBatch = async (messages) => {
    queued += messages.length;
  };
  const waits = [];
  const ctx = {
    waitUntil(p) {
      waits.push(p);
    }
  };
  await Promise.all([worker.scheduled({}, f.env, ctx), worker.scheduled({}, f.env, ctx)]);
  await Promise.all(waits);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM notification_log').get().n, 1);
  assert.equal(queued, 1);
});
test('429 exhaustion is held visibly', async () => {
  const f = fixture();
  globalThis.fetch = async () => new Response('{}', { status: 429 });
  const m = f.msg();
  m.attempts = 4;
  await worker.queue({ messages: [m] }, f.env);
  assert.equal(m.acked, true);
  assert.equal(m.retried, undefined);
  assert.equal(f.sql.prepare('SELECT status FROM notification_log').get().status, 'failed');
});
test('invalid provider receipt is held', async () => {
  const f = fixture();
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response('{}');
  };
  await worker.queue({ messages: [f.msg()] }, f.env);
  await worker.queue({ messages: [f.msg()] }, f.env);
  assert.equal(calls, 1);
  assert.match(
    f.sql.prepare('SELECT error_message FROM notification_log').get().error_message,
    /provider_receipt_invalid/
  );
});
test('queue content and recipient must match persisted intent', async () => {
  const f = fixture();
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response('{"id":"x"}');
  };
  const m = f.msg();
  m.body.email = 'other@example.com';
  await worker.queue({ messages: [m] }, f.env);
  const changed = f.msg();
  changed.body.message = 'Different';
  await worker.queue({ messages: [changed] }, f.env);
  assert.equal(calls, 0);
});
test('ambiguous enqueue failure is held and not automatically enqueued again', async () => {
  const f = fixture();
  f.sql.exec("UPDATE notification_log SET status='pending'");
  let calls = 0;
  f.env.NOTIFICATION_QUEUE.sendBatch = async () => {
    calls++;
    throw Error('ambiguous queue failure');
  };
  let pending;
  const ctx = {
    waitUntil(p) {
      pending = p;
    }
  };
  await worker.scheduled({}, f.env, ctx);
  await assert.rejects(pending, /ambiguous/);
  await worker.scheduled({}, f.env, ctx);
  await pending;
  assert.equal(calls, 1);
  assert.equal(
    f.sql.prepare('SELECT error_message FROM notification_log').get().error_message,
    'enqueue:claimed'
  );
});
function attachReminder(f) {
  const start = Math.floor(Date.now() / 1000) + 900;
  f.sql.exec(
    "INSERT INTO calendars(id,name,owner_id) VALUES ('c','C','m'); INSERT INTO notification_preferences(id,member_id) VALUES ('p','m')"
  );
  f.sql
    .prepare(
      "INSERT INTO events(id,calendar_id,title,start_time,end_time) VALUES ('e','c','Event',?,?)"
    )
    .run(start, start + 100);
  f.sql
    .prepare("UPDATE notification_log SET event_id='e',dedup_key=?")
    .run('reminder:m:e:15:' + start);
}
test('historical duplicate reminder rows cannot send twice', async () => {
  const f = fixture();
  f.sql.exec(
    "UPDATE notification_log SET trigger_type='reminder',dedup_key='same'; INSERT INTO notification_log(id,member_id,trigger_type,phone,message,status,dedup_key) VALUES ('n2','m','reminder','','Hello','queued','same')"
  );
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response('{"id":"p"}');
  };
  attachReminder(f);
  const a = f.msg();
  const b = f.msg();
  a.body.trigger_type = 'reminder';
  b.body.trigger_type = 'reminder';
  b.body.notification_id = 'n2';
  await Promise.all([
    worker.queue({ messages: [b] }, f.env),
    worker.queue({ messages: [a] }, f.env)
  ]);
  assert.equal(calls, 1);
});

test('a later historical sent or uncertain reminder blocks an older queued copy', async () => {
  for (const state of ['sent', 'failed', 'queued']) {
    const f = fixture();
    f.sql.exec("UPDATE notification_log SET trigger_type='reminder',dedup_key='same',created_at=1");
    f.sql
      .prepare(
        "INSERT INTO notification_log(id,member_id,trigger_type,phone,message,status,dedup_key,created_at,error_message) VALUES ('n2','m','reminder','','Hello',?,'same',2,'delivery:held:claim_without_receipt')"
      )
      .run(state);
    attachReminder(f);
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      return Response.json({ id: 'unexpected' });
    };
    const m = f.msg();
    m.body.trigger_type = 'reminder';
    await worker.queue({ messages: [m] }, f.env);
    assert.equal(calls, 0);
  }
});

test('queued reminders respect the current event and recipient at dispatch', async () => {
  for (const mutation of [
    '',
    "UPDATE events SET status='cancelled'",
    'UPDATE events SET start_time=start_time+86400',
    'UPDATE notification_preferences SET reminders_enabled=0',
    "UPDATE members SET email='changed@example.invalid'",
    'UPDATE notification_log SET scheduled_for=unixepoch()+3600'
  ]) {
    const f = fixture();
    f.sql.exec(
      "DELETE FROM notification_log; INSERT INTO calendars(id,name,owner_id) VALUES ('c','C','m'); INSERT INTO notification_preferences(id,member_id,reminder_minutes_1,reminder_minutes_2,reminder_minutes_3) VALUES ('p','m',15,0,0); INSERT INTO events(id,calendar_id,title,start_time,end_time) VALUES ('e','c','Test',unixepoch()+900,unixepoch()+1200)"
    );
    let queued;
    f.env.NOTIFICATION_QUEUE.sendBatch = async (messages) => {
      queued = messages[0].body;
    };
    let pending;
    await worker.scheduled({}, f.env, {
      waitUntil(p) {
        pending = p;
      }
    });
    await pending;
    assert.ok(queued);
    if (mutation) f.sql.exec(mutation);
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      return Response.json({ id: 'fixture' });
    };
    await worker.queue({ messages: [{ ...f.msg(), body: queued }] }, f.env);
    assert.equal(calls, mutation ? 0 : 1, mutation);
  }
});
