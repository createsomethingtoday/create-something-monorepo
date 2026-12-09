/**
 * Creator identity check: second layer at template submission (eligibility path).
 *
 * A creator profile made on or after VERIFICATION_START_DATE needs a pass from the
 * creator verification service (contract v1.1, POST /v1/status). The profile date is
 * the Airtable createdTime of the creator record. A profile made before the start
 * date is never gated and never calls the service.
 *
 * Settings (vars): VERIFICATION_START_DATE (ISO, UTC; empty = layer off),
 * VERIFICATION_SERVICE_URL (base URL), VERIFICATION_SHADOW (default "true": log
 * "would refuse", refuse nothing), VERIFICATION_OUTAGE_MODE (allow_and_log default |
 * refuse). Secret: CREATOR_VERIFICATION_KEY.
 *
 * Owner ruling 2026-12-09: with the service down, the default allows the submit and
 * logs it, in enforce mode too. The log never holds an email.
 */

export interface VerificationGateEnv {
  VERIFICATION_START_DATE?: string;
  VERIFICATION_SERVICE_URL?: string;
  VERIFICATION_SHADOW?: string;
  VERIFICATION_OUTAGE_MODE?: string;
  CREATOR_VERIFICATION_KEY?: string;
}

export type GateDecision =
  | { action: 'allow'; reason: 'off' | 'before-start-date' | 'no-created-time' | 'not-enforced' | 'pass' }
  | { action: 'allow'; reason: 'outage-allowed' | 'shadow-would-refuse' }
  | { action: 'refuse'; reason: 'no-pass' | 'outage-refused' };

export interface GateInput {
  /** Airtable createdTime of the creator record. */
  createdTime: string | undefined;
  /** The primary email of the creator record. */
  email: string;
  /** For the log only. */
  creatorRecordId: string;
}

export interface GateDeps {
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  log?: (message: string, detail: Record<string, unknown>) => void;
  timeoutMs?: number;
}

export const GATE_TIMEOUT_MS = 5000;

export function parseStartDate(env: VerificationGateEnv): number | null {
  const raw = env.VERIFICATION_START_DATE?.trim();
  if (!raw) return null;
  const time = Date.parse(raw);
  return Number.isNaN(time) ? null : time;
}

/** Shadow is on unless the var is "false". */
export function isShadow(env: VerificationGateEnv): boolean {
  return (env.VERIFICATION_SHADOW ?? 'true').trim().toLowerCase() !== 'false';
}

export function outageMode(env: VerificationGateEnv): 'allow_and_log' | 'refuse' {
  return (env.VERIFICATION_OUTAGE_MODE ?? '').trim().toLowerCase() === 'refuse' ? 'refuse' : 'allow_and_log';
}

type ServiceAnswer = { ok: true; enforced: boolean; pass: boolean } | { ok: false; why: string };

async function askService(env: VerificationGateEnv, email: string, deps: GateDeps): Promise<ServiceAnswer> {
  const base = env.VERIFICATION_SERVICE_URL?.trim().replace(/\/+$/, '');
  const key = env.CREATOR_VERIFICATION_KEY;
  if (!base || !key) return { ok: false, why: 'not-configured' };
  const doFetch = deps.fetch ?? ((input, init) => fetch(input, init));

  // One retry on a network error or a 5xx.
  let last = 'unknown';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await doFetch(`${base}/v1/status`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
        signal: AbortSignal.timeout(deps.timeoutMs ?? GATE_TIMEOUT_MS)
      });
      if (response.status >= 500) {
        last = `http-${response.status}`;
        continue;
      }
      if (!response.ok) return { ok: false, why: `http-${response.status}` };
      const body = (await response.json()) as { enforced?: unknown; pass?: unknown };
      if (typeof body?.enforced !== 'boolean' || typeof body?.pass !== 'boolean') {
        return { ok: false, why: 'unreadable-body' };
      }
      return { ok: true, enforced: body.enforced, pass: body.pass };
    } catch (error) {
      last = error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'network';
    }
  }
  return { ok: false, why: last };
}

export async function evaluateVerificationGate(
  env: VerificationGateEnv,
  input: GateInput,
  deps: GateDeps = {}
): Promise<GateDecision> {
  const log =
    deps.log ?? ((message, detail) => console.log(`[verification-gate] ${message}`, JSON.stringify(detail)));
  const start = parseStartDate(env);
  if (start === null) return { action: 'allow', reason: 'off' };

  const created = input.createdTime ? Date.parse(input.createdTime) : NaN;
  if (Number.isNaN(created)) {
    log('no created time', { creator: input.creatorRecordId });
    return { action: 'allow', reason: 'no-created-time' };
  }
  if (created < start) return { action: 'allow', reason: 'before-start-date' };

  const shadow = isShadow(env);
  const answer = await askService(env, input.email, deps);

  if (!answer.ok) {
    const mode = outageMode(env);
    log('service down', { creator: input.creatorRecordId, why: answer.why, outageMode: mode, shadow });
    if (mode === 'allow_and_log') return { action: 'allow', reason: 'outage-allowed' };
    if (shadow) {
      log('would refuse', { creator: input.creatorRecordId, reason: 'outage-refused' });
      return { action: 'allow', reason: 'shadow-would-refuse' };
    }
    return { action: 'refuse', reason: 'outage-refused' };
  }

  if (!answer.enforced) return { action: 'allow', reason: 'not-enforced' };
  if (answer.pass) return { action: 'allow', reason: 'pass' };

  if (shadow) {
    log('would refuse', { creator: input.creatorRecordId, reason: 'no-pass' });
    return { action: 'allow', reason: 'shadow-would-refuse' };
  }
  log('refused', { creator: input.creatorRecordId, reason: 'no-pass' });
  return { action: 'refuse', reason: 'no-pass' };
}

export function verificationRefusalMessage(reason: 'no-pass' | 'outage-refused'): string {
  return reason === 'outage-refused'
    ? 'We could not check your identity verification right now. Please try again in a few minutes.'
    : 'Your identity check is not complete. Please finish the identity check on the creator form, or contact Support.';
}
