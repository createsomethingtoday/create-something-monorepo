import assert from 'node:assert/strict';
import test from 'node:test';

import { evaluateVerificationGate } from './verification-gate.ts';
import { workerTestExports } from './worker.ts';

const START = '2026-12-15T00:00:00.000Z';
const AFTER = '2026-12-20T10:00:00.000Z';
const BEFORE = '2026-11-01T10:00:00.000Z';

const baseEnv = {
  VERIFICATION_START_DATE: START,
  VERIFICATION_SERVICE_URL: 'https://verification.example.test/',
  CREATOR_VERIFICATION_KEY: 'test-key'
};

type Answer = { enforced?: boolean; pass?: boolean } | 'down' | 'error500' | 'timeout' | 'garbage';

function service(answer: Answer) {
  const calls: { url: string; body: unknown; auth: string | null }[] = [];
  const fetchFn = async (input: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({ url: input, body: JSON.parse(String(init?.body)), auth: headers.get('Authorization') });
    if (answer === 'down') throw new TypeError('network');
    if (answer === 'timeout') throw Object.assign(new Error('timeout'), { name: 'TimeoutError' });
    if (answer === 'error500') return new Response('{}', { status: 503 });
    if (answer === 'garbage') return new Response('<html>', { status: 200 });
    return Response.json({ status: 'none', mode: 'live', enforced: true, pass: false, ...answer });
  };
  return { fetchFn, calls };
}

function run(
  env: Record<string, string>,
  answer: Answer,
  createdTime: string | null = AFTER,
  emails: unknown = 'creator@example.com'
) {
  const svc = service(answer);
  const logs: string[] = [];
  const errors: string[] = [];
  const deps = {
    fetch: svc.fetchFn,
    log: (m: string) => void logs.push(m),
    logError: (m: string) => void errors.push(m)
  };
  const decision = evaluateVerificationGate(
    { ...baseEnv, ...env },
    { createdTime: createdTime ?? undefined, emails: 'creator@example.com', creatorRecordId: 'recTEST000000001' },
    deps
  );
  return { decision, svc, logs, errors };
}

test('shadow (default): no pass is logged as would refuse and nothing is refused', async () => {
  const { decision, svc, logs } = run({}, { pass: false });
  assert.deepEqual(await decision, { action: 'allow', reason: 'shadow-would-refuse' });
  assert.deepEqual(logs, ['would refuse']);
  assert.equal(svc.calls[0].url, 'https://verification.example.test/v1/status');
  assert.deepEqual(svc.calls[0].body, { email: 'creator@example.com' });
  assert.equal(svc.calls[0].auth, 'Bearer test-key');
});

test('shadow on: a pass is allowed, nothing is logged', async () => {
  const { decision, logs } = run({}, { pass: true });
  assert.deepEqual(await decision, { action: 'allow', reason: 'pass' });
  assert.deepEqual(logs, []);
});

test('enforce (shadow off): no pass is refused', async () => {
  const { decision } = run({ VERIFICATION_SHADOW: 'false' }, { pass: false });
  assert.deepEqual(await decision, { action: 'refuse', reason: 'no-pass' });
});

test('enforce: a pass is allowed', async () => {
  const { decision } = run({ VERIFICATION_SHADOW: 'false' }, { pass: true });
  assert.deepEqual(await decision, { action: 'allow', reason: 'pass' });
});

test('the service says not enforced (switch off, or test mode and not on the allowlist): allowed', async () => {
  const { decision } = run({ VERIFICATION_SHADOW: 'false' }, { enforced: false, pass: false });
  assert.deepEqual(await decision, { action: 'allow', reason: 'not-enforced' });
});

test('a profile made before the start date is not gated and the service is not called', async () => {
  const { decision, svc } = run({ VERIFICATION_SHADOW: 'false' }, { pass: false }, BEFORE);
  assert.deepEqual(await decision, { action: 'allow', reason: 'before-start-date' });
  assert.equal(svc.calls.length, 0);
});

test('a profile made exactly at the start date is gated', async () => {
  const { decision } = run({ VERIFICATION_SHADOW: 'false' }, { pass: false }, START);
  assert.deepEqual(await decision, { action: 'refuse', reason: 'no-pass' });
});

test('no start date: the layer is off; a bad date is off too', async () => {
  for (const value of ['', 'not a date']) {
    const { decision, svc } = run({ VERIFICATION_SHADOW: 'false', VERIFICATION_START_DATE: value }, { pass: false });
    assert.deepEqual(await decision, { action: 'allow', reason: 'off' });
    assert.equal(svc.calls.length, 0);
  }
});

test('no createdTime: not gated (cannot date the profile), logged', async () => {
  const { decision, svc, logs } = run({ VERIFICATION_SHADOW: 'false' }, { pass: false }, null);
  assert.deepEqual(await decision, { action: 'allow', reason: 'no-created-time' });
  assert.equal(svc.calls.length, 0);
  assert.deepEqual(logs, ['no created time']);
});

for (const failure of ['down', 'error500', 'timeout', 'garbage'] as const) {
  test(`outage (${failure}), default allow_and_log: allowed and logged, also when enforcing`, async () => {
    const { decision, logs } = run({ VERIFICATION_SHADOW: 'false' }, failure);
    assert.deepEqual(await decision, { action: 'allow', reason: 'outage-allowed' });
    assert.deepEqual(logs, ['service down']);
  });

  test(`outage (${failure}), refuse + enforce: refused`, async () => {
    const { decision } = run({ VERIFICATION_SHADOW: 'false', VERIFICATION_OUTAGE_MODE: 'refuse' }, failure);
    assert.deepEqual(await decision, { action: 'refuse', reason: 'outage-refused' });
  });

  test(`outage (${failure}), refuse + shadow: logs would refuse, allows`, async () => {
    const { decision, logs } = run({ VERIFICATION_OUTAGE_MODE: 'refuse' }, failure);
    assert.deepEqual(await decision, { action: 'allow', reason: 'shadow-would-refuse' });
    assert.deepEqual(logs, ['service down', 'would refuse']);
  });
}

test('a 5xx or a network error is retried once', async () => {
  const net = run({}, 'down');
  await net.decision;
  assert.equal(net.svc.calls.length, 2);
  const server = run({}, 'error500');
  await server.decision;
  assert.equal(server.svc.calls.length, 2);
});

test('a timeout is not retried: service down at once', async () => {
  const t = run({ VERIFICATION_SHADOW: 'false' }, 'timeout');
  assert.deepEqual(await t.decision, { action: 'allow', reason: 'outage-allowed' });
  assert.equal(t.svc.calls.length, 1);
  assert.deepEqual(t.logs, ['service down']);
});

test('a 4xx is not retried: service down, logged at error level', async () => {
  let calls = 0;
  const logs: string[] = [];
  const errors: string[] = [];
  const decision = await evaluateVerificationGate(
    { ...baseEnv, VERIFICATION_SHADOW: 'false', VERIFICATION_OUTAGE_MODE: 'refuse' },
    { createdTime: AFTER, emails: 'creator@example.com', creatorRecordId: 'recTEST000000001' },
    {
      fetch: async () => {
        calls += 1;
        return new Response('{}', { status: 401 });
      },
      log: (m) => void logs.push(m),
      logError: (m) => void errors.push(m)
    }
  );
  assert.equal(calls, 1);
  assert.deepEqual(decision, { action: 'refuse', reason: 'outage-refused' });
  assert.deepEqual(errors, ['service down']);
  assert.deepEqual(logs, []);
});

// ---- More than one email on the creator record ----

function multi(answers: Record<string, Answer>, emails: unknown, env: Record<string, string> = {}) {
  const calls: string[] = [];
  const logs: string[] = [];
  const fetchFn = async (_url: string, init?: RequestInit) => {
    const email = JSON.parse(String(init?.body)).email as string;
    calls.push(email);
    const a = answers[email] ?? { pass: false };
    if (a === 'down') throw new TypeError('network');
    if (a === 'timeout') throw Object.assign(new Error('t'), { name: 'TimeoutError' });
    if (typeof a === 'string') return new Response('{}', { status: 503 });
    return Response.json({ status: 'none', mode: 'live', enforced: true, pass: false, ...a });
  };
  const decision = evaluateVerificationGate(
    { ...baseEnv, VERIFICATION_SHADOW: 'false', ...env },
    { createdTime: AFTER, emails, creatorRecordId: 'recTEST000000001' },
    { fetch: fetchFn, log: (m) => void logs.push(m), logError: (m) => void logs.push(m) }
  );
  return { decision, calls, logs };
}

test('emails: an array or comma-joined value is lowercased, de-duplicated and capped at 5; each is asked one by one', async () => {
  const r = multi({}, ['A@Example.com, b@example.com', 'a@example.com', 'c@example.com', 'd@example.com', 'e@example.com', 'f@example.com']);
  assert.deepEqual(await r.decision, { action: 'refuse', reason: 'no-pass' });
  assert.deepEqual(r.calls, ['a@example.com', 'b@example.com', 'c@example.com', 'd@example.com', 'e@example.com']);
});

test('emails: a pass on any email passes (and stops asking)', async () => {
  const r = multi({ 'b@example.com': { pass: true } }, 'a@example.com,b@example.com,c@example.com');
  assert.deepEqual(await r.decision, { action: 'allow', reason: 'pass' });
  assert.deepEqual(r.calls, ['a@example.com', 'b@example.com']);
});

test('emails: enforced if any answer is enforced', async () => {
  const one = multi({ 'a@example.com': { enforced: false }, 'b@example.com': { enforced: true } }, ['a@example.com', 'b@example.com']);
  assert.deepEqual(await one.decision, { action: 'refuse', reason: 'no-pass' });
  const none = multi({ 'a@example.com': { enforced: false }, 'b@example.com': { enforced: false } }, ['a@example.com', 'b@example.com']);
  assert.deepEqual(await none.decision, { action: 'allow', reason: 'not-enforced' });
});

test('emails: one call down and no pass applies the outage mode, even when another answered no pass', async () => {
  const answers = { 'a@example.com': 'timeout' as const, 'b@example.com': { pass: false } };
  const allowed = multi(answers, ['a@example.com', 'b@example.com']);
  assert.deepEqual(await allowed.decision, { action: 'allow', reason: 'outage-allowed' });
  const refused = multi(answers, ['a@example.com', 'b@example.com'], { VERIFICATION_OUTAGE_MODE: 'refuse' });
  assert.deepEqual(await refused.decision, { action: 'refuse', reason: 'outage-refused' });
});

test('emails: a pass wins over a call that is down', async () => {
  const r = multi({ 'a@example.com': 'down', 'b@example.com': { pass: true } }, ['a@example.com', 'b@example.com'], { VERIFICATION_OUTAGE_MODE: 'refuse' });
  assert.deepEqual(await r.decision, { action: 'allow', reason: 'pass' });
});

test('emails: an empty value is no-primary-email; shadow logs would refuse (with the fix text) and refuses nothing', async () => {
  const fix = 'link a Primary 📧Emails record that belongs to this creator only';
  for (const empty of ['', '  ,, ', [], undefined, null]) {
    const enforce = multi({}, empty);
    assert.deepEqual(await enforce.decision, { action: 'refuse', reason: 'no-primary-email' });
    assert.equal(enforce.calls.length, 0);
    assert.deepEqual(enforce.logs, [`refused: ${fix}`]);
    const shadow = multi({}, empty, { VERIFICATION_SHADOW: 'true' });
    assert.deepEqual(await shadow.decision, { action: 'allow', reason: 'shadow-would-refuse' });
    assert.deepEqual(shadow.logs, [`would refuse: ${fix}`]);
  }
});

test('emails: an empty value is not changed by the outage mode (nothing to ask about)', async () => {
  for (const mode of ['allow_and_log', 'refuse']) {
    const r = multi({}, [], { VERIFICATION_OUTAGE_MODE: mode });
    assert.deepEqual(await r.decision, { action: 'refuse', reason: 'no-primary-email' });
    assert.equal(r.calls.length, 0);
  }
});

test('emails: an empty value on a profile before the start date is not gated', async () => {
  const calls: string[] = [];
  const d = await evaluateVerificationGate(
    { ...baseEnv, VERIFICATION_SHADOW: 'false' },
    { createdTime: BEFORE, emails: [], creatorRecordId: 'recTEST000000001' },
    { fetch: async (u) => (calls.push(u), new Response('{}')), log: () => {}, logError: () => {} }
  );
  assert.deepEqual(d, { action: 'allow', reason: 'before-start-date' });
  assert.equal(calls.length, 0);
});

test('one deadline covers all emails and retries (not 5 s for each call)', async () => {
  let calls = 0;
  const sleepOrAbort = (ms: number, signal?: AbortSignal | null) =>
    new Promise<void>((resolve, reject) => {
      const t = setTimeout(resolve, ms);
      signal?.addEventListener('abort', () => {
        clearTimeout(t);
        reject(Object.assign(new Error('aborted'), { name: 'TimeoutError' }));
      });
    });
  const started = Date.now();
  const d = await evaluateVerificationGate(
    { ...baseEnv, VERIFICATION_SHADOW: 'false' },
    { createdTime: AFTER, emails: ['a@example.com', 'b@example.com', 'c@example.com'], creatorRecordId: 'recTEST000000001' },
    {
      timeoutMs: 150,
      fetch: async (_u, init) => {
        calls += 1;
        await sleepOrAbort(100, init?.signal);
        return new Response('{}', { status: 503 });
      },
      log: () => {},
      logError: () => {}
    }
  );
  assert.deepEqual(d, { action: 'allow', reason: 'outage-allowed' });
  assert.ok(Date.now() - started < 400, 'finished near the deadline, not after 3 x 2 x timeout');
  assert.ok(calls <= 3);
});

test('a missing service URL or key counts as the service being down', async () => {
  const { decision } = run({ VERIFICATION_SERVICE_URL: '', VERIFICATION_SHADOW: 'false', VERIFICATION_OUTAGE_MODE: 'refuse' }, { pass: true });
  assert.deepEqual(await decision, { action: 'refuse', reason: 'outage-refused' });
});

test('the log has no email', async () => {
  const logs: Record<string, unknown>[] = [];
  const svc = service({ pass: false });
  await evaluateVerificationGate(
    baseEnv,
    { createdTime: AFTER, emails: 'creator@example.com', creatorRecordId: 'recTEST000000001' },
    { fetch: svc.fetchFn, log: (_m, detail) => void logs.push(detail) }
  );
  assert.ok(logs.length > 0);
  assert.ok(!JSON.stringify(logs).includes('creator@example.com'));
});

// ---- In the submit eligibility path (handleCheckTemplateuser) ----

const airtableEnv = {
  AIRTABLE_API_KEY: 'test-airtable-key',
  AIRTABLE_BASE_ID: 'appTEST',
  AIRTABLE_ASSETS_TABLE_ID: 'tblAssets',
  AIRTABLE_CREATORS_TABLE_ID: 'tblCreators',
  ALLOWED_ORIGINS: ''
};

async function eligibility(createdTime: string, extra: Record<string, string>, answer: Answer) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('/tblCreators')) {
      return Response.json({
        records: [
          {
            id: 'recTEST000000001',
            createdTime,
            fields: { Name: 'Test Creator', '📧Email': 'creator@example.com' }
          }
        ]
      });
    }
    return Response.json({ records: [] });
  }) as typeof fetch;
  const svc = service(answer);
  try {
    const res = await workerTestExports.handleCheckTemplateuser(
      { email: 'creator@example.com' },
      { ...airtableEnv, ...baseEnv, ...extra } as never,
      {},
      { fetch: svc.fetchFn, log: () => {} }
    );
    return { body: (await res.json()) as Record<string, unknown>, calls: svc.calls.length };
  } finally {
    globalThis.fetch = realFetch;
  }
}

test('eligibility path, enforce: a profile after the start date with no pass cannot submit', async () => {
  const { body } = await eligibility(AFTER, { VERIFICATION_SHADOW: 'false' }, { pass: false });
  assert.equal(body.hasError, true);
  assert.equal(body.verificationRequired, true);
  assert.equal(body.message, 'Your identity check is not complete. Finish it in the Become a Creator step, or contact Support.');
});

test('eligibility path, shadow: the same profile can submit', async () => {
  const { body } = await eligibility(AFTER, {}, { pass: false });
  assert.equal(body.hasError, false);
  assert.equal(body.verificationRequired, undefined);
});

test('eligibility path, enforce: a pre-start-date profile is not gated and the service is not called', async () => {
  const { body, calls } = await eligibility(BEFORE, { VERIFICATION_SHADOW: 'false' }, { pass: false });
  assert.equal(body.hasError, false);
  assert.equal(calls, 0);
});

test('eligibility path, enforce, service down: allowed by default; refused with refuse', async () => {
  const allowed = await eligibility(AFTER, { VERIFICATION_SHADOW: 'false' }, 'down');
  assert.equal(allowed.body.hasError, false);
  const refused = await eligibility(AFTER, { VERIFICATION_SHADOW: 'false', VERIFICATION_OUTAGE_MODE: 'refuse' }, 'down');
  assert.equal(refused.body.hasError, true);
});

test('eligibility path, enforce: an empty 📧Email on a profile after the start date is refused with the fix text', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) =>
    Response.json({
      records: String(input).includes('/tblCreators')
        ? [{ id: 'recTEST000000001', createdTime: AFTER, fields: { Name: 'Test Creator', '📧WF Account Email': 'creator@example.com' } }]
        : []
    })) as typeof fetch;
  const svc = service({ pass: true });
  try {
    const res = await workerTestExports.handleCheckTemplateuser(
      { email: 'creator@example.com' },
      { ...airtableEnv, ...baseEnv, VERIFICATION_SHADOW: 'false' } as never,
      {},
      { fetch: svc.fetchFn, log: () => {}, logError: () => {} }
    );
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.hasError, true);
    assert.equal(body.message, 'Your identity check is not complete. Finish it in the Become a Creator step, or contact Support.');
    assert.equal(body.reason, undefined, 'the staff reason is in the log only');
    assert.ok(!JSON.stringify(body).includes('Primary'));
    assert.equal(svc.calls.length, 0);
  } finally {
    globalThis.fetch = realFetch;
  }
});
