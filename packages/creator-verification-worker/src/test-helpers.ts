/**
 * Test helpers: a D1-shaped wrapper over node:sqlite (the real migration), a Stripe mock,
 * and Stripe signature fixtures. Test values only: no real key, secret, email or name.
 */
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { vi } from 'vitest';
import type { Deps, Env } from './worker.ts';

export const KEY = 'test-service-key';
export const WEBHOOK_SECRET = 'whsec_test_fixture';
export const STRIPE_KEY = 'sk_test_fixture';
export const EMAIL = 'creator@example.com';
export const NOW = new Date('2026-12-10T10:00:00.000Z');

export function createDb(): D1Database {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(join(import.meta.dirname, '../migrations/0001_init.sql'), 'utf8'));
  const prepare = (sql: string) => {
    let params: unknown[] = [];
    const stmt = {
      bind(...values: unknown[]) {
        params = values;
        return stmt;
      },
      async first() {
        return (sqlite.prepare(sql).get(...(params as never[])) as unknown) ?? null;
      },
      async all() {
        return { results: sqlite.prepare(sql).all(...(params as never[])) as unknown[] };
      },
      async run() {
        const r = sqlite.prepare(sql).run(...(params as never[]));
        return { success: true, meta: { changes: Number(r.changes) } };
      }
    };
    return stmt;
  };
  // Like D1: the statements of a batch run in one transaction, all or none.
  const batch = async (statements: { run(): Promise<unknown> }[]) => {
    sqlite.exec('BEGIN');
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      sqlite.exec('COMMIT');
      return results;
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  };
  return { prepare, batch, exec: async (sql: string) => sqlite.exec(sql) } as unknown as D1Database;
}

export function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    DB: createDb(),
    STRIPE_SECRET_KEY: STRIPE_KEY,
    STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    CREATOR_VERIFICATION_KEY: KEY,
    MODE: 'live',
    TEST_ALLOWLIST: '',
    RETURN_URL_HOSTS: 'forms.example.com',
    ...overrides
  };
}

export interface StripeMockState {
  /** Session id -> what a read from Stripe returns. */
  sessions: Record<
    string,
    { status: string; first_name?: string | null; last_name?: string | null; last_error?: { code: string; reason?: string } | null }
  >;
  created: number;
  idempotencyKeys: string[];
  failReads: boolean;
  failCreate: boolean;
  failCreateNetwork: boolean;
}

/** A fake Stripe: create and read of Identity sessions. Records every call. */
export function stripeMock(): { fetch: Deps['fetch']; state: StripeMockState; calls: string[] } {
  const state: StripeMockState = { sessions: {}, created: 0, idempotencyKeys: [], failReads: false, failCreate: false, failCreateNetwork: false };
  const calls: string[] = [];
  const fetchFn = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    calls.push(`${init?.method ?? 'GET'} ${url.pathname}${url.search}`);
    const headers = init?.headers as Record<string, string>;
    if (headers.Authorization !== `Bearer ${STRIPE_KEY}`) return new Response('{}', { status: 401 });
    if (init?.method === 'POST' && url.pathname === '/v1/identity/verification_sessions') {
      if (state.failCreateNetwork) throw new TypeError('network');
      if (state.failCreate) return new Response('{}', { status: 500 });
      const key = headers['Idempotency-Key'];
      state.idempotencyKeys.push(key);
      state.created += 1;
      const id = `vs_test_${state.created}`;
      state.sessions[id] = { status: 'requires_input' };
      return Response.json({ id, status: 'requires_input', url: `https://verify.stripe.com/start/test_${id}` });
    }
    const match = url.pathname.match(/^\/v1\/identity\/verification_sessions\/(.+)$/);
    if (match && (init?.method ?? 'GET') === 'GET') {
      if (state.failReads) return new Response('{}', { status: 503 });
      const s = state.sessions[match[1]];
      if (!s) return new Response('{}', { status: 404 });
      const expand = url.searchParams.getAll('expand[]').includes('verified_outputs');
      return Response.json({
        id: match[1],
        status: s.status,
        last_error: s.last_error ?? null,
        verified_outputs: expand && s.status === 'verified' ? { first_name: s.first_name ?? null, last_name: s.last_name ?? null } : null
      });
    }
    return new Response('{}', { status: 404 });
  });
  return { fetch: fetchFn as unknown as Deps['fetch'], state, calls };
}

export function call(path: string, body: unknown, key: string | null = KEY, method = 'POST'): Request {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key !== null) headers.Authorization = `Bearer ${key}`;
  return new Request(`https://creator-verification.example.test${path}`, {
    method,
    headers,
    body: method === 'POST' ? JSON.stringify(body) : undefined
  });
}

export function signedWebhook(event: unknown, opts: { secret?: string; timestamp?: number } = {}): Request {
  const payload = JSON.stringify(event);
  const t = opts.timestamp ?? Math.floor(NOW.getTime() / 1000);
  const v1 = createHmac('sha256', opts.secret ?? WEBHOOK_SECRET).update(`${t}.${payload}`).digest('hex');
  return new Request('https://creator-verification.example.test/v1/stripe/webhook', {
    method: 'POST',
    headers: { 'Stripe-Signature': `t=${t},v1=${v1}` },
    body: payload
  });
}

export function stripeEvent(id: string, type: string, sessionId: string, status = 'verified') {
  return { id, type, data: { object: { id: sessionId, object: 'identity.verification_session', status } } };
}
