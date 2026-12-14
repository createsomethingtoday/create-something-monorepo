import { beforeEach, describe, expect, it } from 'vitest';
import {
  EMAIL,
  KEY,
  NOW,
  call,
  makeEnv,
  signedWebhook,
  stripeEvent,
  stripeMock
} from './test-helpers.ts';
import { handleRequest, type Env } from './worker.ts';

const RETURN_URL = 'https://forms.example.com/done';

let env: Env;
let stripe: ReturnType<typeof stripeMock>;
let clock = NOW;
const send = (req: Request) => handleRequest(req, env, { now: () => clock, fetch: stripe.fetch });
const post = async (path: string, body: unknown, key: string | null = KEY) => {
  const res = await send(call(path, body, key));
  return { res, body: (await res.json()) as Record<string, any> };
};

/** Make a session, then verify it through a signed webhook whose re-read says verified. */
async function verifyEmail(email = EMAIL, first = 'Jane', last = 'Example', eventId = 'evt_test_v1') {
  const { body } = await post('/v1/sessions', { email, return_url: RETURN_URL });
  const id = body.session_id as string;
  stripe.state.sessions[id] = { status: 'verified', first_name: first, last_name: last };
  const res = await send(signedWebhook(stripeEvent(eventId, 'identity.verification_session.verified', id)));
  expect(res.status).toBe(200);
  return id;
}

beforeEach(() => {
  env = makeEnv();
  stripe = stripeMock();
  clock = NOW;
});

describe('auth and input', () => {
  it('401 for a missing or wrong key', async () => {
    expect((await post('/v1/status', { email: EMAIL }, null)).res.status).toBe(401);
    const wrong = await post('/v1/status', { email: EMAIL }, 'wrong-key');
    expect(wrong.res.status).toBe(401);
    expect(wrong.body.error).toBe('unauthorized');
  });
  it('400 for a bad body or email', async () => {
    expect((await post('/v1/status', {})).body.error).toBe('bad_request');
    expect((await post('/v1/status', { email: 'nope' })).res.status).toBe(400);
  });
  it('trims and lowercases the email', async () => {
    await verifyEmail('  Creator@Example.COM ');
    const { body } = await post('/v1/status', { email: EMAIL });
    expect(body.status).toBe('verified');
  });
  it('400 for a return_url that is not https on an allowed host', async () => {
    for (const return_url of ['http://forms.example.com/x', 'https://evil.example.net/x', 'not a url', 'https://user:pw@forms.example.com/x']) {
      expect((await post('/v1/sessions', { email: EMAIL, return_url })).res.status).toBe(400);
    }
  });
});

describe('status', () => {
  it('none for an unknown email', async () => {
    const { res, body } = await post('/v1/status', { email: EMAIL });
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ status: 'none', pass: false, consumed: false, consumed_at: null, attempts_today: 0, attempts_left: 3, mode: 'live', enforced: true });
  });
  it('pass false without legal_name until a pass is consumed', async () => {
    await verifyEmail();
    const before = (await post('/v1/status', { email: EMAIL })).body;
    expect(before).toMatchObject({ status: 'verified', method: 'stripe', name_match: 'not_checked', pass: false });
    await post('/v1/consume', { email: EMAIL, legal_name: 'Jane Example', profile_ref: 'sub-1' });
    const after = (await post('/v1/status', { email: EMAIL })).body;
    expect(after).toMatchObject({ pass: true, consumed: true, profile_ref: 'sub-1' });
    expect(after.consumed_at).toBe(NOW.toISOString());
  });
  it('reads the name from Stripe when legal_name is given, and stores none', async () => {
    await verifyEmail();
    expect((await post('/v1/status', { email: EMAIL, legal_name: 'jane EXAMPLE' })).body).toMatchObject({ name_match: 'match', pass: true });
    expect((await post('/v1/status', { email: EMAIL, legal_name: 'Someone Else' })).body).toMatchObject({ name_match: 'mismatch', pass: false });
  });
  it('unavailable when Stripe gave no name', async () => {
    await verifyEmail(EMAIL, '', '');
    expect((await post('/v1/status', { email: EMAIL, legal_name: 'Jane Example' })).body).toMatchObject({ name_match: 'unavailable', pass: false });
  });
  it('502 when Stripe cannot be read for a name check', async () => {
    await verifyEmail();
    stripe.state.failReads = true;
    const { res, body } = await post('/v1/status', { email: EMAIL, legal_name: 'Jane Example' });
    expect(res.status).toBe(502);
    expect(body.error).toBe('stripe_unavailable');
  });
  it('stores no ID data and no names', async () => {
    await verifyEmail();
    await post('/v1/consume', { email: EMAIL, legal_name: 'Jane Example', profile_ref: 'sub-1' });
    const dump = JSON.stringify(
      await Promise.all(
        ['sessions', 'attempts', 'consumptions', 'manual_approvals', 'stripe_events'].map(async (t) =>
          (await env.DB.prepare(`SELECT * FROM ${t}`).all()).results
        )
      )
    ).toLowerCase();
    expect(dump).not.toContain('jane');
    expect(dump).not.toContain('example"'); // the email domain is stored; the surname is not
    expect(dump).not.toContain('first_name');
  });
});

describe('the switch', () => {
  it('off: not_enforced on sessions, enforced false on status', async () => {
    env = makeEnv({ MODE: 'off' });
    const s = await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL });
    expect(s.res.status).toBe(409);
    expect(s.body.error).toBe('not_enforced');
    expect((await post('/v1/status', { email: EMAIL })).body).toMatchObject({ mode: 'off', enforced: false });
    expect(stripe.state.created).toBe(0);
  });
  it('an unset or unknown MODE is off', async () => {
    env = makeEnv({ MODE: undefined });
    expect((await post('/v1/status', { email: EMAIL })).body.mode).toBe('off');
    env = makeEnv({ MODE: 'LIVE-ish' });
    expect((await post('/v1/status', { email: EMAIL })).body.mode).toBe('off');
  });
  it('test: enforced only for the allowlist', async () => {
    env = makeEnv({ MODE: 'test', TEST_ALLOWLIST: ' Creator@Example.com , other@example.com' });
    expect((await post('/v1/status', { email: EMAIL })).body).toMatchObject({ mode: 'test', enforced: true });
    expect((await post('/v1/status', { email: 'stranger@example.com' })).body).toMatchObject({ mode: 'test', enforced: false });
    const blocked = await post('/v1/sessions', { email: 'stranger@example.com', return_url: RETURN_URL });
    expect(blocked.res.status).toBe(409);
    expect(blocked.body.error).toBe('not_enforced');
    expect((await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL })).res.status).toBe(201);
  });
  it('live: enforced for everyone', async () => {
    expect((await post('/v1/status', { email: 'stranger@example.com' })).body).toMatchObject({ mode: 'live', enforced: true });
  });
});

describe('sessions and the attempt limit', () => {
  it('201 with a Stripe url, document + matching selfie', async () => {
    const { res, body } = await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL });
    expect(res.status).toBe(201);
    expect(body).toMatchObject({ status: 'pending', session_id: 'vs_test_1', attempts_today: 1, attempts_left: 2, mode: 'live', enforced: true });
    expect(body.url).toMatch(/^https:\/\/verify\.stripe\.com\//);
    expect(stripe.calls[0]).toBe('POST /v1/identity/verification_sessions');
  });
  it('the 4th session in a UTC day is 429 with retry_after at the next UTC midnight', async () => {
    for (let i = 1; i <= 3; i++) {
      const { res, body } = await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL });
      expect(res.status).toBe(201);
      expect(body.attempts_left).toBe(3 - i);
    }
    const fourth = await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL });
    expect(fourth.res.status).toBe(429);
    expect(fourth.body).toMatchObject({ error: 'attempt_limit', retry_after: '2026-12-11T00:00:00.000Z' });
    expect(stripe.state.created).toBe(3);
  });
  it('the limit is for each email and resets on the next UTC day', async () => {
    for (let i = 0; i < 3; i++) await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL });
    expect((await post('/v1/sessions', { email: 'other@example.com', return_url: RETURN_URL })).res.status).toBe(201);
    clock = new Date('2026-12-11T00:00:01.000Z');
    expect((await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL })).res.status).toBe(201);
  });
  it('a slot given back by a failed request is used again (a gap does not block the email)', async () => {
    // Slots 2 and 3 are held by other requests; slot 1 was given back after a Stripe failure.
    for (const n of [2, 3]) {
      await env.DB
        .prepare('INSERT INTO attempts (email, day, attempt, created_at) VALUES (?, ?, ?, ?)')
        .bind(EMAIL, '2026-12-10', n, NOW.toISOString())
        .run();
    }
    const ok = await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL });
    expect(ok.res.status).toBe(201);
    expect(ok.body.attempts_today).toBe(3);
    const rows = (await env.DB.prepare('SELECT attempt FROM attempts WHERE email = ? ORDER BY attempt').bind(EMAIL).all()).results;
    expect(rows).toEqual([{ attempt: 1 }, { attempt: 2 }, { attempt: 3 }]);
    expect((await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL })).res.status).toBe(429);
  });
  it('a network failure to Stripe gives the attempt back; a retry uses the same idempotency key', async () => {
    stripe.state.failCreateNetwork = true;
    const failed = await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL });
    expect(failed.res.status).toBe(502);
    expect(failed.body.error).toBe('stripe_unavailable');
    stripe.state.failCreateNetwork = false;
    const ok = await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL });
    expect(ok.body.attempts_today).toBe(1);
    // key derived from email + day + attempt number: two different attempts give two different keys
    await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL });
    expect(new Set(stripe.state.idempotencyKeys).size).toBe(2);
    expect(stripe.state.idempotencyKeys.every((k) => /^[0-9a-f]{64}$/.test(k))).toBe(true);
  });
  it('an error answer from Stripe keeps the slot used, so the same key is not replayed for the whole day', async () => {
    stripe.state.failCreate = true;
    const failed = await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL });
    expect(failed.res.status).toBe(502);
    stripe.state.failCreate = false;
    const ok = await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL });
    expect(ok.res.status).toBe(201);
    expect(ok.body.attempts_today).toBe(2);
    expect(stripe.state.idempotencyKeys.length).toBe(1);
  });
  it('200 with the status body (no new session) when already verified', async () => {
    await verifyEmail();
    const created = stripe.state.created;
    const { res, body } = await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL });
    expect(res.status).toBe(200);
    expect(body.status).toBe('verified');
    expect(stripe.state.created).toBe(created);
  });
});

describe('reason (contract v1.3)', () => {
  async function failWith(status: string, last_error: { code: string; reason?: string } | null) {
    const id = (await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL })).body.session_id;
    stripe.state.sessions[id] = { status, last_error };
    const res = await send(signedWebhook(stripeEvent(`evt_test_${status}_${last_error?.code}`, `identity.verification_session.${status}`, id, status)));
    expect(res.status).toBe(200);
    return (await post('/v1/status', { email: EMAIL })).body;
  }
  it('is null with no session and while pending', async () => {
    expect((await post('/v1/status', { email: EMAIL })).body.reason).toBeNull();
    await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL });
    expect((await post('/v1/status', { email: EMAIL })).body.reason).toBeNull();
  });
  it.each([
    ['document_expired', 'document_expired'],
    ['document_type_not_supported', 'document_type_not_supported'],
    ['document_unverified_other', 'document_unreadable'],
    ['selfie_face_mismatch', 'selfie_mismatch'],
    ['under_supported_age', 'under_supported_age'],
    ['country_not_supported', 'country_not_supported'],
    ['consent_declined', 'consent_declined']
  ])('requires_input with Stripe code %s gives reason %s', async (code, plain) => {
    expect(await failWith('requires_input', { code })).toMatchObject({ status: 'requires_input', reason: plain });
  });
  it('a canceled session with a code gives its reason', async () => {
    expect(await failWith('canceled', { code: 'consent_declined' })).toMatchObject({ status: 'canceled', reason: 'consent_declined' });
  });
  it('an unknown Stripe code, or no last_error, gives "other"', async () => {
    expect((await failWith('requires_input', { code: 'a_new_code_stripe_adds_later' })).reason).toBe('other');
    env = makeEnv();
    expect((await failWith('requires_input', null)).reason).toBe('other');
  });
  it('is null when verified, and a later verified session clears an older reason', async () => {
    await failWith('requires_input', { code: 'document_expired' });
    await verifyEmail(EMAIL, 'Jane', 'Example', 'evt_test_after_fail');
    expect((await post('/v1/status', { email: EMAIL })).body).toMatchObject({ status: 'verified', reason: null });
  });
  it('stores only the plain code, never Stripe text', async () => {
    await failWith('requires_input', { code: 'selfie_face_mismatch', reason: 'The selfie did not match the photo on the ID (Stripe text)' });
    const rows = JSON.stringify((await env.DB.prepare('SELECT * FROM sessions').all()).results);
    expect(rows).toContain('selfie_mismatch');
    expect(rows).not.toContain('Stripe text');
    expect(rows).not.toContain('selfie_face_mismatch');
  });
});

describe('Stripe webhook', () => {
  it('401 for a bad signature or a stale timestamp, and changes nothing', async () => {
    const id = (await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL })).body.session_id;
    stripe.state.sessions[id] = { status: 'verified', first_name: 'Jane', last_name: 'Example' };
    const event = stripeEvent('evt_test_bad', 'identity.verification_session.verified', id);
    expect((await send(signedWebhook(event, { secret: 'whsec_wrong' }))).status).toBe(401);
    const stale = Math.floor(NOW.getTime() / 1000) - 3600;
    expect((await send(signedWebhook(event, { timestamp: stale }))).status).toBe(401);
    const unsigned = new Request('https://creator-verification.example.test/v1/stripe/webhook', { method: 'POST', body: JSON.stringify(event) });
    expect((await send(unsigned)).status).toBe(401);
    expect((await post('/v1/status', { email: EMAIL })).body.status).toBe('pending');
  });
  it('re-reads the session: the event says verified, Stripe says requires_input -> requires_input', async () => {
    const id = (await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL })).body.session_id;
    stripe.state.sessions[id] = { status: 'requires_input' };
    const res = await send(signedWebhook(stripeEvent('evt_test_lie', 'identity.verification_session.verified', id, 'verified')));
    expect(res.status).toBe(200);
    expect(stripe.calls.some((c) => c.startsWith(`GET /v1/identity/verification_sessions/${id}`))).toBe(true);
    const status = (await post('/v1/status', { email: EMAIL })).body;
    expect(status.status).toBe('requires_input');
    expect(status.verified_at).toBeNull();
    expect(status.pass).toBe(false);
  });
  it('a verified session is final: a later write from an older read cannot move it back', async () => {
    const id = await verifyEmail();
    stripe.state.sessions[id] = { status: 'processing' };
    const res = await send(signedWebhook(stripeEvent('evt_test_stale', 'identity.verification_session.processing', id)));
    expect(res.status).toBe(200);
    expect((await post('/v1/status', { email: EMAIL })).body).toMatchObject({ status: 'verified', verified_at: NOW.toISOString() });
    stripe.state.sessions[id] = { status: 'verified', first_name: 'Jane', last_name: 'Example' };
    const consumed = await post('/v1/consume', { email: EMAIL, legal_name: 'Jane Example', profile_ref: 'sub-1' });
    expect(consumed.res.status).toBe(200);
  });
  it('a verified event with a verified re-read stores verified', async () => {
    await verifyEmail();
    expect((await post('/v1/status', { email: EMAIL })).body).toMatchObject({ status: 'verified', verified_at: NOW.toISOString() });
  });
  it('handles each event type from the re-read status', async () => {
    const id = (await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL })).body.session_id;
    for (const [n, status] of ['processing', 'canceled', 'requires_input'].entries()) {
      stripe.state.sessions[id] = { status };
      await send(signedWebhook(stripeEvent(`evt_test_${n}`, `identity.verification_session.${status}`, id, status)));
      expect((await post('/v1/status', { email: EMAIL })).body.status).toBe(status);
    }
  });
  it('one time: a repeat event id is a no-op', async () => {
    const id = (await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL })).body.session_id;
    stripe.state.sessions[id] = { status: 'processing' };
    const event = stripeEvent('evt_test_once', 'identity.verification_session.processing', id);
    expect(await (await send(signedWebhook(event))).json()).toEqual({ received: true });
    const reads = stripe.calls.length;
    // Stripe state changes; the repeat of the old event must not re-apply or re-read
    stripe.state.sessions[id] = { status: 'canceled' };
    expect(await (await send(signedWebhook(event))).json()).toEqual({ received: true, duplicate: true });
    expect(stripe.calls.length).toBe(reads);
    expect((await post('/v1/status', { email: EMAIL })).body.status).toBe('processing');
  });
  it('502 and the event stays open for a retry when Stripe cannot be read', async () => {
    const id = (await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL })).body.session_id;
    stripe.state.sessions[id] = { status: 'verified', first_name: 'Jane', last_name: 'Example' };
    const event = stripeEvent('evt_test_retry', 'identity.verification_session.verified', id);
    stripe.state.failReads = true;
    expect((await send(signedWebhook(event))).status).toBe(502);
    stripe.state.failReads = false;
    expect(await (await send(signedWebhook(event))).json()).toEqual({ received: true });
    expect((await post('/v1/status', { email: EMAIL })).body.status).toBe('verified');
  });
  it('an event that was cut off before the session update is handled again on the retry', async () => {
    const id = (await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL })).body.session_id;
    stripe.state.sessions[id] = { status: 'verified', first_name: 'Jane', last_name: 'Example' };
    const event = stripeEvent('evt_test_cut', 'identity.verification_session.verified', id);
    // The first delivery never gets past the Stripe read (the Worker was stopped there).
    const cutOff = handleRequest(signedWebhook(event), env, { now: () => clock, fetch: () => new Promise<Response>(() => {}) });
    void cutOff;
    await new Promise((resolve) => setTimeout(resolve, 20));
    const stored = async () =>
      (await env.DB.prepare('SELECT event_id FROM stripe_events WHERE event_id = ?').bind('evt_test_cut').first()) !== null;
    expect(await stored()).toBe(false);
    expect((await post('/v1/status', { email: EMAIL })).body.status).toBe('pending');
    // Stripe sends the event again: it is read again and the session is verified.
    expect(await (await send(signedWebhook(event))).json()).toEqual({ received: true });
    expect(stripe.calls.some((c) => c.startsWith(`GET /v1/identity/verification_sessions/${id}`))).toBe(true);
    expect((await post('/v1/status', { email: EMAIL })).body.status).toBe('verified');
    expect(await stored()).toBe(true);
    expect(await (await send(signedWebhook(event))).json()).toEqual({ received: true, duplicate: true });
  });
  it('the event id and the session update are stored together or not at all', async () => {
    const id = (await post('/v1/sessions', { email: EMAIL, return_url: RETURN_URL })).body.session_id;
    stripe.state.sessions[id] = { status: 'verified', first_name: 'Jane', last_name: 'Example' };
    const event = stripeEvent('evt_test_atomic', 'identity.verification_session.verified', id);
    const db = env.DB;
    // The write of the event id fails inside the batch: the session update must roll back too.
    env = {
      ...env,
      DB: {
        ...db,
        prepare: (sql: string) =>
          sql.includes('INTO stripe_events') ? db.prepare('INSERT INTO no_such_table (x) VALUES (?, ?)') : db.prepare(sql)
      } as unknown as D1Database
    };
    expect((await send(signedWebhook(event))).status).toBeGreaterThanOrEqual(500);
    env = { ...env, DB: db };
    expect((await post('/v1/status', { email: EMAIL })).body.status).toBe('pending');
    expect(await (await send(signedWebhook(event))).json()).toEqual({ received: true });
    expect((await post('/v1/status', { email: EMAIL })).body.status).toBe('verified');
  });
  it('ignores other event types and sessions this service did not make', async () => {
    const other = await send(signedWebhook(stripeEvent('evt_test_x', 'charge.succeeded', 'ch_test_1')));
    expect(await other.json()).toMatchObject({ ignored: true });
    stripe.state.sessions.vs_unknown = { status: 'verified' };
    const unknown = await send(signedWebhook(stripeEvent('evt_test_y', 'identity.verification_session.verified', 'vs_unknown')));
    expect(await unknown.json()).toMatchObject({ ignored: true });
  });
});

describe('consume: one pass makes one profile', () => {
  it('409 not_verified without a pass', async () => {
    const { res, body } = await post('/v1/consume', { email: EMAIL, legal_name: 'Jane Example', profile_ref: 'sub-1' });
    expect(res.status).toBe(409);
    expect(body.error).toBe('not_verified');
  });
  it('409 name_mismatch and name_unavailable', async () => {
    await verifyEmail();
    expect((await post('/v1/consume', { email: EMAIL, legal_name: 'Jane', profile_ref: 'sub-1' })).body.error).toBe('name_mismatch');
    const other = 'second@example.com';
    await verifyEmail(other, '', '', 'evt_test_v2');
    expect((await post('/v1/consume', { email: other, legal_name: 'Jane Example', profile_ref: 'sub-1' })).body.error).toBe('name_unavailable');
    expect((await post('/v1/status', { email: EMAIL })).body.consumed).toBe(false);
  });
  it('200 with consumed true; the same profile_ref again is 200', async () => {
    await verifyEmail();
    const first = await post('/v1/consume', { email: EMAIL, legal_name: 'Example, Jane Q.', profile_ref: 'sub-1' });
    expect(first.res.status).toBe(200);
    expect(first.body).toMatchObject({ consumed: true, profile_ref: 'sub-1', pass: true });
    expect((await env.DB.prepare('SELECT method FROM consumptions').first())).toEqual({ method: 'stripe' });
    const again = await post('/v1/consume', { email: EMAIL, legal_name: 'Jane Example', profile_ref: 'sub-1' });
    expect(again.res.status).toBe(200);
    expect(again.body.consumed).toBe(true);
  });
  it('a different profile_ref is 409 already_consumed', async () => {
    await verifyEmail();
    await post('/v1/consume', { email: EMAIL, legal_name: 'Jane Example', profile_ref: 'sub-1' });
    const second = await post('/v1/consume', { email: EMAIL, legal_name: 'Jane Example', profile_ref: 'sub-2' });
    expect(second.res.status).toBe(409);
    expect(second.body.error).toBe('already_consumed');
    expect((await post('/v1/status', { email: EMAIL })).body.profile_ref).toBe('sub-1');
  });
  it('a new primary email has no record and needs a new check', async () => {
    await verifyEmail();
    await post('/v1/consume', { email: EMAIL, legal_name: 'Jane Example', profile_ref: 'sub-1' });
    const { res, body } = await post('/v1/consume', { email: 'new@example.com', legal_name: 'Jane Example', profile_ref: 'sub-2' });
    expect(res.status).toBe(409);
    expect(body.error).toBe('not_verified');
  });
});

describe('manual approval', () => {
  it('a manual row verifies the email, skips the name rule, and can be consumed', async () => {
    await env.DB
      .prepare('INSERT INTO manual_approvals (email, approver, reason) VALUES (?, ?, ?)')
      .bind(EMAIL, 'owner-test', 'script Stripe cannot read')
      .run();
    const status = (await post('/v1/status', { email: EMAIL, legal_name: 'Any Name' })).body;
    expect(status).toMatchObject({ status: 'verified', method: 'manual', pass: true, name_match: 'not_checked' });
    const consumed = await post('/v1/consume', { email: EMAIL, legal_name: 'Any Name', profile_ref: 'sub-9' });
    expect(consumed.res.status).toBe(200);
    expect(await env.DB.prepare('SELECT method FROM consumptions').first()).toEqual({ method: 'manual' });
    expect(stripe.calls).toEqual([]);
  });
});

describe('misc', () => {
  it('health has no auth and no data; unknown routes 404', async () => {
    expect((await send(call('/health', null, null, 'GET'))).status).toBe(200);
    expect((await post('/v1/nothing', {})).res.status).toBe(404);
    expect((await send(call('/v1/status', null, KEY, 'GET'))).status).toBe(404);
  });
});
