/**
 * Creator identity check: second layer at template submission (eligibility path).
 *
 * A creator profile made on or after VERIFICATION_START_DATE needs a pass from the
 * creator verification service (contract v1.1, POST /v1/status). The profile date is
 * the Airtable createdTime of the creator record. A profile made before the start
 * date is never gated and never calls the service.
 *
 * The creator record can hold several emails; each is asked one by one (at most 5).
 * Pass if any has a pass. A call that is down with no pass applies the outage mode.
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
  | { action: 'refuse'; reason: 'no-pass' | 'outage-refused' | 'no-primary-email' };

export interface GateInput {
  /** Airtable createdTime of the creator record. */
  createdTime: string | undefined;
  /** The raw "📧Email" value of the creator record: a string (maybe comma-joined) or an array. */
  emails: unknown;
  /** For the log only. */
  creatorRecordId: string;
}

export interface GateDeps {
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  log?: (message: string, detail: Record<string, unknown>) => void;
  /** Error-level log (a 4xx from the service). */
  logError?: (message: string, detail: Record<string, unknown>) => void;
  timeoutMs?: number;
}

export const GATE_TIMEOUT_MS = 5000;
export const MAX_EMAILS = 5;

/**
 * "📧Email" is empty when the creator record was made by hand with only a WF Account email,
 * or when its Primary "📧Emails" record is linked to more than one creator ("Multiple Creators").
 */
export const NO_PRIMARY_EMAIL_FIX = 'link a Primary 📧Emails record that belongs to this creator only';

/** Lowercase, split comma-joined values, remove repeats, keep at most MAX_EMAILS. */
export function parseEmails(value: unknown): string[] {
  const parts = (Array.isArray(value) ? value : [value]).flatMap((item) =>
    typeof item === 'string' ? item.split(',') : []
  );
  const seen = new Set<string>();
  for (const part of parts) {
    const email = part.trim().toLowerCase();
    if (email) seen.add(email);
  }
  return [...seen].slice(0, MAX_EMAILS);
}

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

type ServiceAnswer = { ok: true; enforced: boolean; pass: boolean } | { ok: false; why: string; level: 'warn' | 'error' };

async function askService(
  env: VerificationGateEnv,
  email: string,
  deps: GateDeps,
  deadline: number
): Promise<ServiceAnswer> {
  const base = env.VERIFICATION_SERVICE_URL?.trim().replace(/\/+$/, '');
  const key = env.CREATOR_VERIFICATION_KEY;
  if (!base || !key) return { ok: false, why: 'not-configured', level: 'error' };
  const doFetch = deps.fetch ?? ((input, init) => fetch(input, init));

  // One retry on a network error or a 5xx. No retry on a timeout (down at once) or a 4xx.
  let last = 'unknown';
  for (let attempt = 0; attempt < 2; attempt++) {
    // One deadline for all calls and retries, so the gate never holds the eligibility answer
    // longer than the callers wait for it.
    const remaining = deadline - Date.now();
    if (remaining <= 0) return { ok: false, why: 'timeout', level: 'warn' };
    try {
      const response = await doFetch(`${base}/v1/status`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
        signal: AbortSignal.timeout(remaining)
      });
      if (response.status >= 500) {
        last = `http-${response.status}`;
        continue;
      }
      if (!response.ok) return { ok: false, why: `http-${response.status}`, level: 'error' };
      const body = (await response.json()) as { enforced?: unknown; pass?: unknown };
      if (typeof body?.enforced !== 'boolean' || typeof body?.pass !== 'boolean') {
        return { ok: false, why: 'unreadable-body', level: 'warn' };
      }
      return { ok: true, enforced: body.enforced, pass: body.pass };
    } catch (error) {
      if (error instanceof Error && error.name === 'TimeoutError') {
        return { ok: false, why: 'timeout', level: 'warn' };
      }
      last = 'network';
    }
  }
  return { ok: false, why: last, level: 'warn' };
}

export async function evaluateVerificationGate(
  env: VerificationGateEnv,
  input: GateInput,
  deps: GateDeps = {}
): Promise<GateDecision> {
  const log =
    deps.log ?? ((message, detail) => console.log(`[verification-gate] ${message}`, JSON.stringify(detail)));
  const logError =
    deps.logError ?? ((message, detail) => console.error(`[verification-gate] ${message}`, JSON.stringify(detail)));
  const start = parseStartDate(env);
  if (start === null) return { action: 'allow', reason: 'off' };

  const created = input.createdTime ? Date.parse(input.createdTime) : NaN;
  if (Number.isNaN(created)) {
    log('no created time', { creator: input.creatorRecordId });
    return { action: 'allow', reason: 'no-created-time' };
  }
  if (created < start) return { action: 'allow', reason: 'before-start-date' };

  const shadow = isShadow(env);
  const emails = parseEmails(input.emails);
  const detail = { creator: input.creatorRecordId };
  const refuseOrShadow = (reason: 'no-pass' | 'outage-refused' | 'no-primary-email'): GateDecision => {
    const fix = reason === 'no-primary-email' ? `: ${NO_PRIMARY_EMAIL_FIX}` : '';
    if (shadow) {
      log(`would refuse${fix}`, { ...detail, reason });
      return { action: 'allow', reason: 'shadow-would-refuse' };
    }
    if (reason !== 'outage-refused') log(`refused${fix}`, { ...detail, reason });
    return { action: 'refuse', reason };
  };

  // An empty email value means no pass. A service outage does not change this: there is no email to ask about.
  if (emails.length === 0) return refuseOrShadow('no-primary-email');

  // Ask for each email, one by one. Stop at the first pass.
  const deadline = Date.now() + (deps.timeoutMs ?? GATE_TIMEOUT_MS);
  let anyEnforced = false;
  let down: { why: string; level: 'warn' | 'error' } | null = null;
  for (const email of emails) {
    const answer = await askService(env, email, deps, deadline);
    if (!answer.ok) {
      down ??= answer;
      if (answer.level === 'error') down = answer;
      continue;
    }
    if (answer.pass) return { action: 'allow', reason: 'pass' };
    if (answer.enforced) anyEnforced = true;
  }

  if (down) {
    const mode = outageMode(env);
    (down.level === 'error' ? logError : log)('service down', {
      ...detail,
      why: down.why,
      outageMode: mode,
      shadow
    });
    if (mode === 'allow_and_log') return { action: 'allow', reason: 'outage-allowed' };
    return refuseOrShadow('outage-refused');
  }
  if (!anyEnforced) return { action: 'allow', reason: 'not-enforced' };
  return refuseOrShadow('no-pass');
}

export function verificationRefusalMessage(
  reason: 'no-pass' | 'outage-refused' | 'no-primary-email'
): string {
  if (reason === 'no-primary-email') {
    return 'We could not find a primary email on your creator record. Please contact Support.';
  }
  return reason === 'outage-refused'
    ? 'We could not check your identity verification right now. Please try again in a few minutes.'
    : 'Your identity check is not complete. Please finish the identity check on the creator form, or contact Support.';
}
