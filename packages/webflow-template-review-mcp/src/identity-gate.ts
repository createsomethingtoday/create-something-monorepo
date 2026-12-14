/**
 * Identity-pass approval gate.
 *
 * Refuses approval when the creator profile was made on or after a start date AND the verification service
 * says the profile's email has no pass. All settings default to a state that changes nothing:
 * mode `off`, no start date. The service contract is not final (see the PR body, "Assumptions pending the
 * service contract"); the client below is one small interface so the contract can change in one place.
 *
 * No secret, email or record id is written to a log line.
 */

import { AirtableClientError } from './airtable.js';

export type IdentityGateMode = 'off' | 'shadow' | 'enforce';
export type IdentityServiceDownPolicy = 'allow_and_log' | 'refuse';

export interface IdentityGateSettings {
  mode: IdentityGateMode;
  /** ISO date or date-time. Undefined: the gate never applies. */
  startDate?: string;
  /** Service errors or times out. Default refuse (owner ruling). */
  serviceDown: IdentityServiceDownPolicy;
}

export const DEFAULT_IDENTITY_GATE_SETTINGS: IdentityGateSettings = { mode: 'off', serviceDown: 'refuse' };

export interface IdentityGateEnv {
  IDENTITY_GATE_MODE?: string;
  IDENTITY_GATE_START_DATE?: string;
  IDENTITY_GATE_SERVICE_DOWN?: string;
}

/** Unknown or empty values fall back to the defaults: mode off, service-down refuse, no start date. */
export function parseIdentityGateSettings(env: IdentityGateEnv): IdentityGateSettings {
  const mode = env.IDENTITY_GATE_MODE?.trim().toLowerCase();
  const serviceDown = env.IDENTITY_GATE_SERVICE_DOWN?.trim().toLowerCase();
  const startDate = env.IDENTITY_GATE_START_DATE?.trim();
  return {
    mode: mode === 'shadow' || mode === 'enforce' ? mode : 'off',
    serviceDown: serviceDown === 'allow_and_log' ? 'allow_and_log' : 'refuse',
    ...(startDate && Number.isFinite(Date.parse(startDate)) ? { startDate } : {}),
  };
}

// ---- service client interface (contract v1, draft) ---------------------------------------------------

export type CreatorVerificationStatus = 'none' | 'pending' | 'processing' | 'requires_input' | 'canceled' | 'verified';

export interface CreatorVerificationResult {
  status: CreatorVerificationStatus;
  pass: boolean;
  method: 'stripe' | 'manual' | null;
  nameMatch: 'match' | 'mismatch' | 'unavailable' | 'not_checked';
  verifiedAt: string | null;
  consumed: boolean;
  /** ISO or null. Audit value, shown only. */
  consumedAt: string | null;
  /** Opaque audit value (the form submission id). No layer compares it. */
  profileRef: string | null;
  mode: 'off' | 'test' | 'live';
  /** The service's own switch. When false, the gate does not refuse. */
  enforced: boolean;
  checkedAt: string;
}

/**
 * `down`: timeout, 5xx after a retry, network error, unreadable answer.
 * `config`: any 4xx (caller configuration fault: bad key, bad request, wrong URL). It is a service failure for
 * the decision, but under enforce it always refuses, and it is logged at error level.
 */
export class IdentityServiceError extends Error {
  constructor(
    readonly kind: 'down' | 'config',
    message: string,
    readonly httpStatus?: number,
  ) {
    super(message);
  }
}

export interface IdentityVerifier {
  /** Throws IdentityServiceError. The email goes in the request body only (lowercased). */
  checkEmail(email: string): Promise<CreatorVerificationResult>;
}

export interface HttpIdentityVerifierConfig {
  /** Base URL (HTTPS). Draft default https://creator-verification.webflow-inc.workers.dev, not final. Call: POST {baseUrl}/v1/status. */
  baseUrl?: string;
  /** Worker secret CREATOR_VERIFICATION_KEY, sent as a bearer token. Never logged. */
  secret?: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
}

export const DEFAULT_VERIFICATION_URL = 'https://creator-verification.webflow-inc.workers.dev';
const DEFAULT_TIMEOUT_MS = 5000;
const STATUSES = new Set(['none', 'pending', 'processing', 'requires_input', 'canceled', 'verified']);
const NAME_MATCHES = new Set(['match', 'mismatch', 'unavailable', 'not_checked']);
const MODES = new Set(['off', 'test', 'live']);

/**
 * The decision needs a boolean `pass` and a boolean `enforced`; without them the answer is unreadable (service
 * down). Every other field is audit information and falls back to a neutral value when it is missing or odd.
 */
function parseResult(body: unknown): CreatorVerificationResult {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== 'object' || typeof b.pass !== 'boolean' || typeof b.enforced !== 'boolean') {
    throw new IdentityServiceError('down', 'identity verification service gave an unreadable answer');
  }
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  const pick = <T extends string>(v: unknown, allowed: Set<string>, fallback: T) => (typeof v === 'string' && allowed.has(v) ? (v as T) : fallback);
  return {
    status: pick<CreatorVerificationStatus>(b.status, STATUSES, 'none'),
    pass: b.pass,
    method: b.method === 'stripe' || b.method === 'manual' ? b.method : null,
    nameMatch: pick<CreatorVerificationResult['nameMatch']>(b.name_match, NAME_MATCHES, 'not_checked'),
    verifiedAt: str(b.verified_at),
    consumed: b.consumed === true,
    consumedAt: str(b.consumed_at),
    profileRef: str(b.profile_ref),
    mode: pick<CreatorVerificationResult['mode']>(b.mode, MODES, 'off'),
    enforced: b.enforced,
    checkedAt: str(b.checked_at) ?? '',
  };
}

/**
 * Timeout 5 s, no retry. A network error or a 5xx is retried once, then the service counts as down. Any 4xx is
 * not retried and is a caller configuration fault. A 200 with an unreadable body is service down.
 */
export function createHttpIdentityVerifier(config: HttpIdentityVerifierConfig): IdentityVerifier {
  return {
    async checkEmail(email: string): Promise<CreatorVerificationResult> {
      const baseUrl = config.baseUrl?.trim() || DEFAULT_VERIFICATION_URL;
      if (!config.secret) throw new IdentityServiceError('config', 'identity verification key is not configured');
      if (!baseUrl.startsWith('https://')) throw new IdentityServiceError('config', 'identity verification URL must be HTTPS');
      const fetcher = config.fetcher ?? fetch;
      let lastFailure = 'no attempt';
      for (let attempt = 0; attempt < 2; attempt += 1) {
        let response: Response;
        try {
          response = await fetcher(`${baseUrl.replace(/\/+$/, '')}/v1/status`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${config.secret}` },
            body: JSON.stringify({ email: email.trim().toLowerCase() }),
            signal: AbortSignal.timeout(config.timeoutMs ?? DEFAULT_TIMEOUT_MS),
          });
        } catch (error) {
          if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
            throw new IdentityServiceError('down', 'identity verification service timed out');
          }
          lastFailure = 'network error';
          continue;
        }
        if (response.status >= 400 && response.status < 500) {
          throw new IdentityServiceError('config', `identity verification service rejected the request (HTTP ${response.status})`, response.status);
        }
        if (response.status >= 500) {
          lastFailure = `HTTP ${response.status}`;
          continue;
        }
        if (response.status !== 200) throw new IdentityServiceError('down', `identity verification service answered HTTP ${response.status}`);
        try {
          return parseResult(await response.json());
        } catch (error) {
          if (error instanceof IdentityServiceError) throw error;
          throw new IdentityServiceError('down', 'identity verification service gave an unreadable answer');
        }
      }
      throw new IdentityServiceError('down', `identity verification service failed twice (${lastFailure})`);
    },
  };
}

/** A service answer for tests: a pass for one profile, unless overridden. */
export function verificationFixture(overrides: Partial<CreatorVerificationResult> = {}): CreatorVerificationResult {
  return {
    status: 'verified',
    pass: true,
    method: 'stripe',
    nameMatch: 'not_checked',
    verifiedAt: '2026-04-01T00:00:00Z',
    consumed: true,
    consumedAt: '2026-04-01T00:00:00Z',
    profileRef: 'audit-ref-a',
    mode: 'live',
    enforced: true,
    checkedAt: '2026-04-02T00:00:00Z',
    ...overrides,
  };
}

/** Test double: a fixed answer per email, or an IdentityServiceError kind. No network. */
export function createMockIdentityVerifier(answers: Record<string, CreatorVerificationResult | 'down' | 'config'>): IdentityVerifier & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async checkEmail(email: string) {
      calls.push(email);
      const answer = answers[email];
      if (answer === undefined || answer === 'down') throw new IdentityServiceError('down', 'mock identity verification service down');
      if (answer === 'config') throw new IdentityServiceError('config', 'mock identity verification service rejected the key');
      return answer;
    },
  };
}

// ---- decision --------------------------------------------------------------------------------------

export type IdentityStatus =
  | 'gate_off'
  | 'not_required'
  | 'verified'
  | 'not_verified'
  | 'service_not_enforcing'
  | 'unknown_service_down'
  | 'unknown_config_error'
  | 'unknown_no_creator'
  | 'no_primary_email_new_creator'
  | 'no_primary_email_before_start'
  | 'unknown_creator_lookup_failed';

export interface IdentityEvaluation {
  status: IdentityStatus;
  /** One line for the reviewer. */
  line: string;
  mode: IdentityGateMode;
  /** True when the approval must be refused under the mode and settings (always false in off and shadow). */
  refuse: boolean;
  /** True when enforce would refuse. Shadow logs this. */
  wouldRefuse: boolean;
  /** Set when a call was a 4xx: a caller configuration fault, logged at error level. */
  configFault?: { httpStatus?: number };
  /** How many emails were checked (after normalizing). */
  emailsChecked?: number;
  /** Service fields, when the service answered. profileRef is an audit value, not compared. */
  service?: {
    status: CreatorVerificationStatus;
    pass: boolean;
    method: 'stripe' | 'manual' | null;
    verifiedAt: string | null;
    consumed: boolean;
    consumedAt: string | null;
    profileRef: string | null;
    mode: 'off' | 'test' | 'live';
    enforced: boolean;
    checkedAt: string;
  };
}

export const IDENTITY_STATUS_LINES: Record<IdentityStatus, string> = {
  gate_off: 'Identity pass: gate off',
  not_required: 'Identity pass: not required (before start date, or no start date set)',
  verified: 'Identity pass: verified',
  not_verified: 'Identity pass: not verified',
  service_not_enforcing: 'Identity pass: service not enforcing',
  unknown_service_down: 'Identity pass: unknown (service down)',
  unknown_config_error: 'Identity pass: unknown (service configuration problem: key or request rejected)',
  unknown_no_creator: 'Identity pass: unknown (no creator record)',
  no_primary_email_new_creator: 'Identity pass: no primary email (new creator)',
  no_primary_email_before_start: 'Identity pass: no primary email (before start date)',
  unknown_creator_lookup_failed: 'Identity pass: unknown (creator record could not be read)',
};

/** The linked creator record. Null: the asset has no creator link (so no createdTime). */
export interface IdentityCreatorRecord {
  /** Airtable createdTime of the creator record. UNVERIFIED as the time the profile was made. */
  createdTime?: string;
  /** Values of the creator record "📧Email" (raw; normalized by the gate: lowercase, trimmed, unique, at most 5). */
  emails?: string[];
}

export const MAX_EMAILS_CHECKED = 5;

/** Lowercase, trim, drop empties and repeats, keep the first 5. Values may be comma-joined. */
export function normalizeEmails(values: readonly string[] | undefined): string[] {
  const seen = new Set<string>();
  for (const value of values ?? []) {
    for (const part of value.split(',')) {
      const email = part.trim().toLowerCase();
      if (email) seen.add(email);
    }
  }
  return [...seen].slice(0, MAX_EMAILS_CHECKED);
}

export interface IdentityGateInput {
  settings: IdentityGateSettings;
  verifier: IdentityVerifier | null;
  /** Reads the linked creator record. Called only when the gate is on and a start date is set. */
  getCreator: () => Promise<IdentityCreatorRecord | null>;
}

export async function evaluateIdentityGate(input: IdentityGateInput): Promise<IdentityEvaluation> {
  const { settings } = input;
  const done = (status: IdentityStatus, wouldRefuse: boolean, result?: CreatorVerificationResult): IdentityEvaluation => {
    const line = IDENTITY_STATUS_LINES[status];
    const base = { status, mode: settings.mode, wouldRefuse, refuse: wouldRefuse && settings.mode === 'enforce' };
    if (!result) return { ...base, line };
    const detail = `status ${result.status}, pass ${result.pass}, method ${result.method ?? 'none'}, verified_at ${result.verifiedAt ?? 'none'}, consumed ${result.consumed}, consumed_at ${result.consumedAt ?? 'none'}, profile_ref ${result.profileRef ?? 'none'}, service mode ${result.mode}, enforced ${result.enforced}`;
    const shown = status === 'service_not_enforcing' ? `Identity pass: service not enforcing (mode=${result.mode})` : line;
    return {
      ...base,
      line: `${shown} [${detail}]`,
      service: {
        status: result.status,
        pass: result.pass,
        method: result.method,
        verifiedAt: result.verifiedAt,
        consumed: result.consumed,
        consumedAt: result.consumedAt,
        profileRef: result.profileRef,
        mode: result.mode,
        enforced: result.enforced,
        checkedAt: result.checkedAt,
      },
    };
  };

  if (settings.mode === 'off') return done('gate_off', false);
  if (!settings.startDate) return done('not_required', false);

  let creator: IdentityCreatorRecord | null;
  try {
    creator = await input.getCreator();
  } catch {
    // Fail closed under enforce; shadow logs a would-refuse line and refuses nothing.
    return done('unknown_creator_lookup_failed', true);
  }
  // No creator link: allow and log (owner ruling). Such an asset has no createdTime to date.
  const created = creator?.createdTime ? Date.parse(creator.createdTime) : Number.NaN;
  if (!creator || !Number.isFinite(created)) return done('unknown_no_creator', false);
  const emails = normalizeEmails(creator.emails);
  if (created < Date.parse(settings.startDate)) return done(emails.length === 0 ? 'no_primary_email_before_start' : 'not_required', false);
  // A new creator with no primary email: refused under enforce, before any service call (so also during an outage).
  if (emails.length === 0) return done('no_primary_email_new_creator', true);

  // One call per email, one by one. A pass on any email is a pass; the loop stops at the first pass.
  const answers: CreatorVerificationResult[] = [];
  let down = false;
  let configFault: IdentityServiceError | null = null;
  let checked = 0;
  for (const email of emails) {
    checked += 1;
    try {
      if (!input.verifier) throw new IdentityServiceError('config', 'no verifier');
      const answer = await input.verifier.checkEmail(email);
      answers.push(answer);
      if (answer.pass) break;
    } catch (error) {
      if (error instanceof IdentityServiceError && error.kind === 'config') configFault ??= error;
      else down = true;
    }
  }
  const withChecked = (e: IdentityEvaluation): IdentityEvaluation => ({ ...e, emailsChecked: checked });

  const passed = answers.find((a) => a.pass);
  if (passed) return withChecked(done('verified', false, passed));
  // No pass anywhere. An unanswered call decides first: the outage rule, or a refusal for a configuration fault.
  if (configFault) return withChecked({ ...done('unknown_config_error', true), configFault: { httpStatus: configFault.httpStatus } });
  if (down) return withChecked(done('unknown_service_down', settings.serviceDown === 'refuse'));
  const enforcing = answers.find((a) => a.enforced);
  if (enforcing) return withChecked(done('not_verified', true, enforcing));
  return withChecked(done('service_not_enforcing', false, answers[0]));
}

export interface IdentityGateLogger {
  warn(line: string): void;
  /** Falls back to warn when absent. */
  error?(line: string): void;
}

/**
 * Run the gate for an approval. Throws a refusal in enforce mode; in shadow mode logs a structured
 * "would refuse" line and refuses nothing. Returns the evaluation for the answer.
 */
export async function assertIdentityGate(input: IdentityGateInput & { versionId: string; logger?: IdentityGateLogger }): Promise<IdentityEvaluation> {
  const evaluation = await evaluateIdentityGate(input);
  const logger = input.logger ?? console;
  const log = (event: string, extra: Record<string, unknown> = {}) =>
    logger.warn(JSON.stringify({ event, mode: input.settings.mode, status: evaluation.status, version_id: input.versionId, ...extra }));
  if (evaluation.configFault) {
    (logger.error ?? logger.warn).call(
      logger,
      JSON.stringify({ event: 'identity_gate_caller_config_fault', http_status: evaluation.configFault.httpStatus ?? null, mode: input.settings.mode, version_id: input.versionId }),
    );
  }
  if (input.settings.mode === 'shadow' && evaluation.wouldRefuse) {
    log('identity_gate_would_refuse', {
      ...(evaluation.status === 'no_primary_email_new_creator' ? { reason: 'no-primary-email' } : {}),
      service_down_policy: input.settings.serviceDown,
    });
  } else if (!evaluation.refuse && !evaluation.wouldRefuse && input.settings.mode !== 'off') {
    if (evaluation.status === 'unknown_service_down') log('identity_gate_service_down_allowed', { service_down_policy: 'allow_and_log' });
    if (evaluation.status === 'unknown_no_creator') log('identity_gate_no_creator_allowed');
  }
  if (evaluation.refuse) {
    const details = { version_id: input.versionId, status: evaluation.status };
    switch (evaluation.status) {
      case 'unknown_service_down':
        throw new AirtableClientError('IDENTITY_SERVICE_DOWN', 'The identity verification service is down. Nothing was written. Try again later.', 503, details);
      case 'unknown_config_error':
        throw new AirtableClientError('IDENTITY_SERVICE_CONFIG_ERROR', 'The identity verification service rejected the key or request of this server. This is a configuration problem, not an outage. Nothing was written. Tell the MCP owner.', 503, details);
      case 'unknown_creator_lookup_failed':
        throw new AirtableClientError('IDENTITY_CREATOR_LOOKUP_FAILED', 'The creator record could not be read from Airtable, so the identity pass cannot be checked. Nothing was written. Try again later.', 503, details);
      case 'no_primary_email_new_creator':
        throw new AirtableClientError(
          'IDENTITY_NO_PRIMARY_EMAIL',
          'This creator has no primary email, so the identity pass cannot be checked. Nothing was written. Staff must link a Primary 📧Emails record that belongs to this creator only (the 📧Email rollup also leaves out a Primary email that is linked to more than one creator). After that, the creator verifies, or the owner runs the manual approval.',
          409,
          details,
        );
      default:
        throw new AirtableClientError('IDENTITY_PASS_REQUIRED', 'This creator profile was made on or after the identity gate start date and its email has no identity pass. Nothing was written.', 409, details);
    }
  }
  return evaluation;
}
