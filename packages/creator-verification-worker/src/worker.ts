/**
 * Creator Verification Worker (contract v1.1)
 *
 * Stripe Identity check for template creators at submission. Only our servers call it.
 *
 * Routes:
 *   POST /v1/status          — Is this email verified?
 *   POST /v1/sessions        — Make a Stripe Identity session
 *   POST /v1/consume         — Bind a pass to a profile (one pass, one profile)
 *   POST /v1/stripe/webhook  — Stripe events (signature checked; the session is re-read from Stripe)
 *   GET  /health             — Liveness, no data
 *
 * Stored: email, status, dates, Stripe session id, attempt count, profile_ref,
 * manual approvals, processed Stripe event ids. No ID data, no names.
 */

import { matchLegalName, type NameMatch } from './name-match.ts';
import { mapStripeReason, plainReason, type Reason } from './reason.ts';
import {
  StripeError,
  createVerificationSession,
  readVerificationSession,
  safeEqual,
  sha256Hex,
  verifyStripeSignature,
  type FetchFn
} from './stripe.ts';

export interface Env {
  DB: D1Database;
  STRIPE_SECRET_KEY: string;
  STRIPE_WEBHOOK_SECRET: string;
  CREATOR_VERIFICATION_KEY: string;
  MODE?: string;
  TEST_ALLOWLIST?: string;
  RETURN_URL_HOSTS?: string;
}

export interface Deps {
  now: () => Date;
  fetch: FetchFn;
}

export const MAX_ATTEMPTS_PER_DAY = 3;

type Mode = 'off' | 'test' | 'live';
type Status = 'none' | 'pending' | 'processing' | 'requires_input' | 'canceled' | 'verified';
type Method = 'stripe' | 'manual';

const SESSION_STATUSES = new Set(['pending', 'processing', 'requires_input', 'canceled', 'verified']);
const STRIPE_EVENT_STATUS: Record<string, Status> = {
  'identity.verification_session.verified': 'verified',
  'identity.verification_session.requires_input': 'requires_input',
  'identity.verification_session.processing': 'processing',
  'identity.verification_session.canceled': 'canceled'
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: Record<string, unknown> = {}
  ) {
    super(message);
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });
}

function errorResponse(error: HttpError): Response {
  return json({ error: error.code, message: error.message, ...error.extra }, error.status);
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

function normalizeEmail(value: unknown): string {
  if (typeof value !== 'string') throw new HttpError(400, 'bad_request', 'email is required');
  const email = value.trim().toLowerCase();
  if (email.length < 3 || email.length > 254 || !email.includes('@')) {
    throw new HttpError(400, 'bad_request', 'email is not valid');
  }
  return email;
}

function requireString(value: unknown, field: string, max = 300): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new HttpError(400, 'bad_request', `${field} is required`);
  }
  return value;
}

function csv(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
}

function getMode(env: Env): Mode {
  const mode = (env.MODE ?? '').trim().toLowerCase();
  return mode === 'live' || mode === 'test' ? mode : 'off';
}

function isEnforced(env: Env, email: string): boolean {
  const mode = getMode(env);
  return mode === 'live' || (mode === 'test' && csv(env.TEST_ALLOWLIST).includes(email));
}

function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

function nextUtcMidnight(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();
}

function validReturnUrl(value: unknown, env: Env): string {
  const raw = requireString(value, 'return_url', 2000);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError(400, 'bad_request', 'return_url is not valid');
  }
  if (url.protocol !== 'https:' || url.username || url.password || !csv(env.RETURN_URL_HOSTS).includes(url.hostname)) {
    throw new HttpError(400, 'bad_request', 'return_url must be https on an allowed host');
  }
  return url.toString();
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

interface State {
  status: Status;
  method: Method | null;
  verifiedAt: string | null;
  /** Stripe session to read the verified name from (null for manual approval or no pass). */
  verifiedSessionId: string | null;
  consumed: boolean;
  consumedAt: string | null;
  profileRef: string | null;
  /** Plain reason code of the latest session, only for requires_input and canceled. */
  reason: Reason | null;
  attemptsToday: number;
}

async function readState(env: Env, email: string, now: Date): Promise<State> {
  const db = env.DB;
  const [manual, sessions, consumption, attempts] = await Promise.all([
    db.prepare('SELECT approved_at FROM manual_approvals WHERE email = ?').bind(email).first<{ approved_at: string }>(),
    db
      .prepare(
        'SELECT session_id, status, verified_at, reason FROM sessions WHERE email = ? ORDER BY created_at DESC, rowid DESC'
      )
      .bind(email)
      .all<{ session_id: string; status: string; verified_at: string | null; reason: string | null }>(),
    db
      .prepare('SELECT profile_ref, consumed_at FROM consumptions WHERE email = ?')
      .bind(email)
      .first<{ profile_ref: string; consumed_at: string }>(),
    db
      .prepare('SELECT COUNT(*) AS n FROM attempts WHERE email = ? AND day = ?')
      .bind(email, utcDay(now))
      .first<{ n: number }>()
  ]);

  const rows = sessions.results ?? [];
  const verifiedRow = rows.find((r) => r.status === 'verified');
  let status: Status = 'none';
  let method: Method | null = null;
  let verifiedAt: string | null = null;
  let verifiedSessionId: string | null = null;
  let reason: Reason | null = null;
  if (manual) {
    status = 'verified';
    method = 'manual';
    verifiedAt = manual.approved_at;
  } else if (verifiedRow) {
    status = 'verified';
    method = 'stripe';
    verifiedAt = verifiedRow.verified_at;
    verifiedSessionId = verifiedRow.session_id;
  } else if (rows[0] && SESSION_STATUSES.has(rows[0].status)) {
    status = rows[0].status as Status;
    if (status === 'requires_input' || status === 'canceled') reason = plainReason(rows[0].reason);
  }
  return {
    status,
    method,
    verifiedAt,
    verifiedSessionId,
    consumed: Boolean(consumption),
    consumedAt: consumption?.consumed_at ?? null,
    profileRef: consumption?.profile_ref ?? null,
    reason,
    attemptsToday: attempts?.n ?? 0
  };
}

function statusBody(
  env: Env,
  email: string,
  state: State,
  now: Date,
  nameMatch: NameMatch | 'not_checked',
  checkedName: boolean
) {
  let pass = false;
  if (state.status === 'verified') {
    if (state.method === 'manual') pass = true;
    else if (checkedName) pass = nameMatch === 'match';
    else pass = state.consumed;
  }
  return {
    status: state.status,
    pass,
    method: state.method,
    name_match: state.method === 'manual' ? 'not_checked' : nameMatch,
    verified_at: state.verifiedAt,
    consumed: state.consumed,
    consumed_at: state.consumedAt,
    profile_ref: state.profileRef,
    reason: state.reason,
    attempts_today: state.attemptsToday,
    attempts_left: Math.max(0, MAX_ATTEMPTS_PER_DAY - state.attemptsToday),
    mode: getMode(env),
    enforced: isEnforced(env, email),
    checked_at: now.toISOString()
  };
}

/** Reads the verified name from Stripe at this moment, applies the name rule, stores nothing. */
async function checkName(env: Env, deps: Deps, state: State, legalName: string): Promise<NameMatch> {
  if (!state.verifiedSessionId) return 'unavailable';
  const session = await readVerificationSession(deps.fetch, env.STRIPE_SECRET_KEY, state.verifiedSessionId, true);
  return matchLegalName(legalName, session.verified_outputs?.first_name, session.verified_outputs?.last_name);
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

async function handleStatus(body: Record<string, unknown>, env: Env, deps: Deps): Promise<Response> {
  const email = normalizeEmail(body.email);
  const now = deps.now();
  const state = await readState(env, email, now);
  const hasName = body.legal_name !== undefined && body.legal_name !== null;
  if (hasName) requireString(body.legal_name, 'legal_name');
  let nameMatch: NameMatch | 'not_checked' = 'not_checked';
  if (hasName && state.status === 'verified' && state.method === 'stripe') {
    nameMatch = await checkName(env, deps, state, body.legal_name as string);
  }
  return json(statusBody(env, email, state, now, nameMatch, hasName));
}

async function handleSessions(body: Record<string, unknown>, env: Env, deps: Deps): Promise<Response> {
  const email = normalizeEmail(body.email);
  const returnUrl = validReturnUrl(body.return_url, env);
  const now = deps.now();
  if (!isEnforced(env, email)) {
    throw new HttpError(409, 'not_enforced', 'Verification is not enforced for this email');
  }

  const state = await readState(env, email, now);
  if (state.status === 'verified') return json(statusBody(env, email, state, now, 'not_checked', false));

  const day = utcDay(now);
  const limit = () =>
    new HttpError(429, 'attempt_limit', 'Session limit reached for today', {
      retry_after: nextUtcMidnight(now)
    });
  if (state.attemptsToday >= MAX_ATTEMPTS_PER_DAY) throw limit();

  // Take the first free slot (1..3). The primary key (email, day, attempt) makes the
  // reservation atomic, and a slot that a failed request gave back is free again.
  let attempt = 0;
  for (let slot = 1; slot <= MAX_ATTEMPTS_PER_DAY && !attempt; slot++) {
    const reserved = await env.DB
      .prepare('INSERT OR IGNORE INTO attempts (email, day, attempt, created_at) VALUES (?, ?, ?, ?)')
      .bind(email, day, slot, now.toISOString())
      .run();
    if (reserved.meta?.changes) attempt = slot;
  }
  if (!attempt) throw limit();

  try {
    const idempotencyKey = await sha256Hex(`${email}|${day}|${attempt}`);
    const session = await createVerificationSession(deps.fetch, env.STRIPE_SECRET_KEY, returnUrl, idempotencyKey);
    if (!session.url) throw new StripeError('Stripe returned no url');
    const stamp = now.toISOString();
    await env.DB
      .prepare(
        'INSERT OR IGNORE INTO sessions (session_id, email, status, verified_at, created_at, updated_at) VALUES (?, ?, ?, NULL, ?, ?)'
      )
      .bind(session.id, email, 'pending', stamp, stamp)
      .run();
    await env.DB
      .prepare('UPDATE attempts SET session_id = ? WHERE email = ? AND day = ? AND attempt = ?')
      .bind(session.id, email, day, attempt)
      .run();
    return json(
      {
        status: 'pending',
        session_id: session.id,
        url: session.url,
        attempts_today: state.attemptsToday + 1,
        attempts_left: Math.max(0, MAX_ATTEMPTS_PER_DAY - state.attemptsToday - 1),
        mode: getMode(env),
        enforced: true
      },
      201
    );
  } catch (error) {
    // Stripe saves its answer for an idempotency key, errors included. So the slot is given back
    // only when Stripe did not answer at all (a retry with the same key is then right). After
    // an error answer the attempt stays used: a retry would get the same error for the whole day.
    if (!(error instanceof StripeError) || !error.transport) throw error;
    await env.DB
      .prepare('DELETE FROM attempts WHERE email = ? AND day = ? AND attempt = ? AND session_id IS NULL')
      .bind(email, day, attempt)
      .run();
    throw error;
  }
}

async function handleConsume(body: Record<string, unknown>, env: Env, deps: Deps): Promise<Response> {
  const email = normalizeEmail(body.email);
  const legalName = requireString(body.legal_name, 'legal_name');
  const profileRef = requireString(body.profile_ref, 'profile_ref', 200);
  const now = deps.now();

  let state = await readState(env, email, now);
  if (state.consumed) {
    if (state.profileRef === profileRef) return json(statusBody(env, email, state, now, 'not_checked', false));
    throw new HttpError(409, 'already_consumed', 'This verification already made a profile');
  }
  if (state.status !== 'verified') throw new HttpError(409, 'not_verified', 'This email is not verified');

  let nameMatch: NameMatch | 'not_checked' = 'not_checked';
  if (state.method === 'stripe') {
    nameMatch = await checkName(env, deps, state, legalName);
    if (nameMatch === 'mismatch') throw new HttpError(409, 'name_mismatch', 'The name does not match the ID');
    if (nameMatch === 'unavailable') throw new HttpError(409, 'name_unavailable', 'No name could be read from the ID');
  }

  const inserted = await env.DB
    .prepare('INSERT OR IGNORE INTO consumptions (email, profile_ref, method, consumed_at) VALUES (?, ?, ?, ?)')
    .bind(email, profileRef, state.method, now.toISOString())
    .run();
  state = await readState(env, email, now);
  if (!inserted.meta?.changes && state.profileRef !== profileRef) {
    throw new HttpError(409, 'already_consumed', 'This verification already made a profile');
  }
  return json(statusBody(env, email, state, now, nameMatch, true));
}

async function handleWebhook(request: Request, env: Env, deps: Deps): Promise<Response> {
  const payload = await request.text();
  const nowSeconds = Math.floor(deps.now().getTime() / 1000);
  const valid = await verifyStripeSignature(
    payload,
    request.headers.get('Stripe-Signature'),
    env.STRIPE_WEBHOOK_SECRET,
    nowSeconds
  );
  if (!valid) throw new HttpError(401, 'unauthorized', 'Invalid signature');

  let event: { id?: unknown; type?: unknown; data?: { object?: { id?: unknown } } };
  try {
    event = JSON.parse(payload);
  } catch {
    throw new HttpError(400, 'bad_request', 'Invalid JSON');
  }
  const eventId = event.id;
  const sessionId = event.data?.object?.id;
  if (typeof eventId !== 'string' || typeof event.type !== 'string') {
    throw new HttpError(400, 'bad_request', 'Not a Stripe event');
  }
  if (!(event.type in STRIPE_EVENT_STATUS) || typeof sessionId !== 'string') {
    return json({ received: true, ignored: true });
  }

  // One time: a repeat of a handled event id is a no-op. The id is recorded in the same
  // batch as the session update (one transaction), never before it. So an event that was
  // cut off before the update is handled again when Stripe sends it again.
  const seen = await env.DB
    .prepare('SELECT event_id FROM stripe_events WHERE event_id = ?')
    .bind(eventId)
    .first();
  if (seen) return json({ received: true, duplicate: true });
  const markHandled = env.DB
    .prepare('INSERT OR IGNORE INTO stripe_events (event_id, received_at) VALUES (?, ?)')
    .bind(eventId, deps.now().toISOString());

  const known = await env.DB
    .prepare('SELECT session_id FROM sessions WHERE session_id = ?')
    .bind(sessionId)
    .first();
  if (!known) {
    await markHandled.run();
    return json({ received: true, ignored: true });
  }

  // The status comes from this read, never from the event body. A failed read throws
  // before anything is recorded, so Stripe sends the event again.
  // A verified session is final: a later write of an older read cannot move it back.
  const session = await readVerificationSession(deps.fetch, env.STRIPE_SECRET_KEY, sessionId);
  if (!SESSION_STATUSES.has(session.status)) {
    await markHandled.run();
    return json({ received: true, ignored: true });
  }
  const stamp = deps.now().toISOString();
  await env.DB.batch([
    env.DB
      .prepare(
        `UPDATE sessions SET status = ?1, updated_at = ?2,
           verified_at = CASE WHEN ?1 = 'verified' THEN COALESCE(verified_at, ?2) ELSE NULL END,
           reason = ?4
         WHERE session_id = ?3 AND (status != 'verified' OR ?1 = 'verified')`
      )
      .bind(
        session.status,
        stamp,
        sessionId,
        // Only the plain code is stored, never Stripe's text.
        session.status === 'requires_input' || session.status === 'canceled'
          ? mapStripeReason(session.last_error?.code)
          : null
      ),
    markHandled
  ]);
  return json({ received: true });
}

// ---------------------------------------------------------------------------
// Entry
// ---------------------------------------------------------------------------

export async function handleRequest(
  request: Request,
  env: Env,
  deps: Partial<Deps> = {}
): Promise<Response> {
  const d: Deps = {
    now: deps.now ?? (() => new Date()),
    fetch: deps.fetch ?? ((input, init) => fetch(input, init))
  };
  const path = new URL(request.url).pathname;

  if (path === '/' || path === '/health') {
    return json({ name: 'creator-verification', ok: true });
  }
  if (request.method !== 'POST') return json({ error: 'not_found', message: 'Not found' }, 404);

  try {
    if (path === '/v1/stripe/webhook') return await handleWebhook(request, env, d);

    if (!['/v1/status', '/v1/sessions', '/v1/consume'].includes(path)) {
      return json({ error: 'not_found', message: 'Not found' }, 404);
    }
    const header = request.headers.get('Authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!env.CREATOR_VERIFICATION_KEY || !token || !(await safeEqual(token, env.CREATOR_VERIFICATION_KEY))) {
      throw new HttpError(401, 'unauthorized', 'Missing or wrong key');
    }

    let body: Record<string, unknown>;
    try {
      const parsed = await request.json();
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      body = parsed as Record<string, unknown>;
    } catch {
      throw new HttpError(400, 'bad_request', 'Body must be a JSON object');
    }

    if (path === '/v1/status') return await handleStatus(body, env, d);
    if (path === '/v1/sessions') return await handleSessions(body, env, d);
    return await handleConsume(body, env, d);
  } catch (error) {
    if (error instanceof HttpError) return errorResponse(error);
    if (error instanceof StripeError) {
      console.error('[creator-verification] stripe', error.message);
      return json({ error: 'stripe_unavailable', message: 'Stripe is not available' }, 502);
    }
    // Never log the request: it holds an email.
    console.error('[creator-verification] internal', error instanceof Error ? error.name : 'unknown');
    return json({ error: 'internal', message: 'Internal error' }, 500);
  }
}

export default {
  fetch: (request: Request, env: Env) => handleRequest(request, env)
};
