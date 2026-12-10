const STRIPE_API = 'https://api.stripe.com/v1';
const encoder = new TextEncoder();

export class StripeError extends Error {
  /**
   * True for a transport failure (no answer from Stripe): a retry with the same idempotency key is right.
   * False when Stripe answered with an error: Stripe saves that answer for the key, so a retry
   * with the same key gets the same error.
   */
  constructor(
    message: string,
    readonly transport = false
  ) {
    super(message);
  }
}

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface StripeSession {
  id: string;
  status: string;
  url?: string | null;
  last_error?: { code?: string | null } | null;
  verified_outputs?: { first_name?: string | null; last_name?: string | null } | null;
}

function bytesToHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(value: string): Promise<string> {
  return bytesToHex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}

/** Constant-time string comparison (both sides are hashed first, so length does not leak). */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([sha256Hex(a), sha256Hex(b)]);
  let diff = 0;
  for (let i = 0; i < ha.length; i++) diff |= ha.charCodeAt(i) ^ hb.charCodeAt(i);
  return diff === 0;
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return bytesToHex(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
}

export const WEBHOOK_TOLERANCE_SECONDS = 300;

/** Checks a `Stripe-Signature` header: `t=<unix>,v1=<hmac>[,v1=...]` over `<t>.<raw body>`. */
export async function verifyStripeSignature(
  payload: string,
  header: string | null,
  secret: string,
  nowSeconds: number
): Promise<boolean> {
  if (!header || !secret) return false;
  let timestamp = '';
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const [k, v] = part.split('=');
    if (k === 't') timestamp = v ?? '';
    else if (k === 'v1' && v) signatures.push(v);
  }
  const t = Number(timestamp);
  if (!timestamp || !Number.isFinite(t) || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - t) > WEBHOOK_TOLERANCE_SECONDS) return false;
  const expected = await hmacHex(secret, `${timestamp}.${payload}`);
  let ok = false;
  for (const signature of signatures) {
    if (await safeEqual(signature, expected)) ok = true;
  }
  return ok;
}

async function stripeRequest(
  fetchFn: FetchFn,
  secretKey: string,
  path: string,
  init: { method: 'GET' | 'POST'; body?: URLSearchParams; idempotencyKey?: string }
): Promise<StripeSession> {
  const headers: Record<string, string> = { Authorization: `Bearer ${secretKey}` };
  if (init.body) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  if (init.idempotencyKey) headers['Idempotency-Key'] = init.idempotencyKey;
  let response: Response;
  try {
    response = await fetchFn(`${STRIPE_API}${path}`, {
      method: init.method,
      headers,
      body: init.body?.toString(),
      signal: AbortSignal.timeout(8000)
    });
  } catch {
    throw new StripeError('Stripe request failed', true);
  }
  if (!response.ok) throw new StripeError(`Stripe returned ${response.status}`);
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new StripeError('Stripe returned an unreadable body');
  }
  const session = data as StripeSession;
  if (!session || typeof session.id !== 'string' || typeof session.status !== 'string') {
    throw new StripeError('Stripe returned an unexpected body');
  }
  return session;
}

export function createVerificationSession(
  fetchFn: FetchFn,
  secretKey: string,
  returnUrl: string,
  idempotencyKey: string
): Promise<StripeSession> {
  const body = new URLSearchParams({
    type: 'document',
    'options[document][require_matching_selfie]': 'true',
    return_url: returnUrl
  });
  return stripeRequest(fetchFn, secretKey, '/identity/verification_sessions', {
    method: 'POST',
    body,
    idempotencyKey
  });
}

export function readVerificationSession(
  fetchFn: FetchFn,
  secretKey: string,
  sessionId: string,
  withVerifiedOutputs = false
): Promise<StripeSession> {
  const query = withVerifiedOutputs ? '?expand[]=verified_outputs' : '';
  return stripeRequest(
    fetchFn,
    secretKey,
    `/identity/verification_sessions/${encodeURIComponent(sessionId)}${query}`,
    { method: 'GET' }
  );
}
