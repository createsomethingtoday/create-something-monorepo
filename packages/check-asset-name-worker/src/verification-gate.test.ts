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

function run(env: Record<string, string>, answer: Answer, createdTime: string | null = AFTER) {
  const svc = service(answer);
  const logs: string[] = [];
  const deps = { fetch: svc.fetchFn, log: (m: string) => void logs.push(m) };
  const decision = evaluateVerificationGate(
    { ...baseEnv, ...env },
    { createdTime: createdTime ?? undefined, email: 'creator@example.com', creatorRecordId: 'recTEST000000001' },
    deps
  );
  return { decision, svc, logs };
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

test('a 5xx or a network error is retried once; a 4xx is not', async () => {
  const net = run({}, 'down');
  await net.decision;
  assert.equal(net.svc.calls.length, 2);
  const server = run({}, 'error500');
  await server.decision;
  assert.equal(server.svc.calls.length, 2);
  let calls = 0;
  const decision = await evaluateVerificationGate(
    { ...baseEnv, VERIFICATION_SHADOW: 'false' },
    { createdTime: AFTER, email: 'creator@example.com', creatorRecordId: 'recTEST000000001' },
    {
      fetch: async () => {
        calls += 1;
        return new Response('{}', { status: 401 });
      },
      log: () => {}
    }
  );
  assert.equal(calls, 1);
  assert.deepEqual(decision, { action: 'allow', reason: 'outage-allowed' });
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
    { createdTime: AFTER, email: 'creator@example.com', creatorRecordId: 'recTEST000000001' },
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
