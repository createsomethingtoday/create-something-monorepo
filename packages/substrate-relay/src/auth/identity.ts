import { base64UrlDecode, utf8ToBytes, verifyEs256Jwk } from '../crypto/webcrypto.js';
import type { RelayEnv } from '../cloudflare-types.js';

export const DEFAULT_IDENTITY_ISSUER = 'https://id.createsomething.space';
export const DEFAULT_IDENTITY_AUDIENCE = 'substrate-blood';
export const REQUIRED_SESSION_VERSION = 2;

export interface IdentityClaims {
  readonly sub: string;
  readonly email: string;
  readonly email_verified: true;
  readonly kind: 'identity_access_token';
  readonly session_version: 2;
  readonly iss: string;
  readonly aud: string | readonly string[];
  readonly iat: number;
  readonly exp: number;
}

export interface VerifiedIdentity {
  readonly sub: string;
  readonly email: string;
  readonly issuer: string;
  readonly audience: string;
  readonly issuedAt: number;
  readonly expiresAt: number;
}

export interface RelayAuthPolicy {
  readonly issuer: string;
  readonly audience: string;
  readonly allowedSubjects: ReadonlySet<string>;
  readonly allowedEmails: ReadonlySet<string>;
  readonly allowedEmailDomains: ReadonlySet<string>;
  readonly allowAnyAuthenticated: boolean;
}

export interface RelayAuthConfigValidation {
  readonly status: 'ready' | 'blocked';
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

export type IdentityVerificationResult =
  | { readonly ok: true; readonly identity: VerifiedIdentity }
  | { readonly ok: false; readonly status: 401 | 403 | 503; readonly error: string };

interface JwksDocument {
  readonly keys?: unknown;
}

interface JwkRecord extends JsonWebKey {
  readonly kid?: string;
  readonly use?: string;
  readonly alg?: string;
}

function parseCsvSet(value: string | undefined, lowercase = false): Set<string> {
  const out = new Set<string>();
  if (!value) return out;
  for (const part of value.split(',')) {
    const trimmed = part.trim();
    if (trimmed.length === 0) continue;
    out.add(lowercase ? trimmed.toLowerCase() : trimmed);
  }
  return out;
}

function normalizeIssuer(raw: string | undefined): string {
  const candidate = (raw ?? DEFAULT_IDENTITY_ISSUER).trim().replace(/\/+$/, '');
  return candidate;
}

function hasExplicitAllowRule(policy: RelayAuthPolicy): boolean {
  return (
    policy.allowedSubjects.size > 0 ||
    policy.allowedEmails.size > 0 ||
    policy.allowedEmailDomains.size > 0 ||
    policy.allowAnyAuthenticated
  );
}

export function resolveRelayAuthPolicy(env: Partial<RelayEnv>): RelayAuthPolicy {
  return {
    issuer: normalizeIssuer(env.IDENTITY_ISSUER),
    audience: (env.IDENTITY_AUDIENCE ?? DEFAULT_IDENTITY_AUDIENCE).trim(),
    allowedSubjects: parseCsvSet(env.ALLOWED_SUBJECTS, false),
    allowedEmails: parseCsvSet(env.ALLOWED_EMAILS, true),
    allowedEmailDomains: parseCsvSet(env.ALLOWED_EMAIL_DOMAINS, true),
    allowAnyAuthenticated: env.ALLOW_ANY_AUTHENTICATED === 'true',
  };
}

export function validateRelayAuthConfig(env: Partial<RelayEnv>): RelayAuthConfigValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const policy = resolveRelayAuthPolicy(env);

  try {
    const parsed = new URL(policy.issuer);
    if (parsed.protocol !== 'https:') {
      errors.push('issuer_must_be_https');
    }
    if (parsed.search || parsed.hash) {
      errors.push('issuer_must_not_contain_query_or_hash');
    }
  } catch {
    errors.push('issuer_invalid_url');
  }

  if (policy.audience.length === 0) {
    errors.push('audience_required');
  }

  if (!hasExplicitAllowRule(policy)) {
    errors.push('access_policy_unconfigured');
  } else if (policy.allowAnyAuthenticated && env.ENVIRONMENT === 'production') {
    warnings.push('allow_any_authenticated_enabled_in_production');
  }

  return {
    status: errors.length === 0 ? 'ready' : 'blocked',
    errors,
    warnings,
  };
}

function isAllowedByPolicy(policy: RelayAuthPolicy, sub: string, email: string): boolean {
  if (policy.allowAnyAuthenticated) return true;
  if (policy.allowedSubjects.has(sub)) return true;
  const lowerEmail = email.toLowerCase();
  if (policy.allowedEmails.has(lowerEmail)) return true;
  const atIndex = lowerEmail.lastIndexOf('@');
  if (atIndex > 0) {
    const domain = lowerEmail.slice(atIndex + 1);
    if (policy.allowedEmailDomains.has(domain)) return true;
  }
  return false;
}

function audienceMatches(aud: unknown, expected: string): boolean {
  if (typeof aud === 'string') return aud === expected;
  if (Array.isArray(aud)) {
    return aud.length > 0 && aud.every((entry) => typeof entry === 'string') && aud.includes(expected);
  }
  return false;
}

function decodeJsonObject(b64url: string): Record<string, unknown> | null {
  try {
    const bytes = base64UrlDecode(b64url);
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export interface IdentityVerifierOptions {
  readonly fetchFn?: typeof fetch;
  readonly nowFn?: () => number;
  readonly jwksCacheTtlMs?: number;
}

export class IdentityVerifier {
  private readonly fetchFn: typeof fetch;
  private readonly nowFn: () => number;
  private readonly jwksCacheTtlMs: number;
  private cachedKeys: JwkRecord[] | null = null;
  private cachedIssuer: string | null = null;
  private cachedAtMs = 0;

  constructor(options: IdentityVerifierOptions = {}) {
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.jwksCacheTtlMs = options.jwksCacheTtlMs ?? 300_000;
  }

  private async fetchJwks(issuer: string, forceRefresh: boolean): Promise<JwkRecord[] | null> {
    const nowMs = this.nowFn();
    if (
      !forceRefresh &&
      this.cachedKeys !== null &&
      this.cachedIssuer === issuer &&
      nowMs - this.cachedAtMs < this.jwksCacheTtlMs
    ) {
      return this.cachedKeys;
    }

    const jwksUrl = `${issuer}/.well-known/jwks.json`;
    let response: Response;
    try {
      // Workers do not support redirect: 'error'; always use 'manual' and fail closed on non-200.
      response = await this.fetchFn(jwksUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept: 'application/json',
        },
      });
    } catch {
      return null;
    }

    if (response.status !== 200) {
      return null;
    }

    let doc: JwksDocument;
    try {
      const parsed: unknown = await response.json();
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return null;
      }
      doc = parsed as JwksDocument;
    } catch {
      return null;
    }

    if (!Array.isArray(doc.keys) || doc.keys.length === 0) {
      return null;
    }

    const usable: JwkRecord[] = [];
    for (const raw of doc.keys) {
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) continue;
      const key = raw as JwkRecord;
      if (key.kty !== 'EC' || key.crv !== 'P-256') continue;
      if (key.use !== undefined && key.use !== 'sig') continue;
      if (key.alg !== undefined && key.alg !== 'ES256') continue;
      if (typeof key.x !== 'string' || typeof key.y !== 'string') continue;
      usable.push(key);
    }

    if (usable.length === 0) {
      return null;
    }

    this.cachedKeys = usable;
    this.cachedIssuer = issuer;
    this.cachedAtMs = nowMs;
    return usable;
  }

  private selectCandidateKeys(keys: readonly JwkRecord[], kid: string | undefined): readonly JwkRecord[] {
    if (kid !== undefined) {
      return keys.filter((k) => k.kid === kid);
    }
    if (keys.length === 1) {
      return keys;
    }
    return [];
  }

  async verifyBearerToken(token: string, env: Partial<RelayEnv>): Promise<IdentityVerificationResult> {
    const configCheck = validateRelayAuthConfig(env);
    if (configCheck.status !== 'ready') {
      return {
        ok: false,
        status: 403,
        error: configCheck.errors[0] ?? 'access_policy_unconfigured',
      };
    }

    const policy = resolveRelayAuthPolicy(env);
    if (token.length === 0 || token.length > 8192) {
      return { ok: false, status: 401, error: 'invalid_token' };
    }

    const parts = token.split('.');
    if (parts.length !== 3) {
      return { ok: false, status: 401, error: 'malformed_jwt' };
    }

    const [encodedHeader, encodedPayload, encodedSignature] = parts as [string, string, string];
    const header = decodeJsonObject(encodedHeader);
    const payload = decodeJsonObject(encodedPayload);
    if (!header || !payload) {
      return { ok: false, status: 401, error: 'malformed_jwt' };
    }

    if (header.alg !== 'ES256') {
      return { ok: false, status: 401, error: 'unsupported_alg' };
    }
    if (header.kid !== undefined && typeof header.kid !== 'string') {
      return { ok: false, status: 401, error: 'invalid_kid' };
    }
    const kid = typeof header.kid === 'string' && header.kid.length > 0 ? header.kid : undefined;

    let signatureBytes: Uint8Array;
    try {
      signatureBytes = base64UrlDecode(encodedSignature);
    } catch {
      return { ok: false, status: 401, error: 'invalid_signature_encoding' };
    }
    if (signatureBytes.byteLength !== 64) {
      return { ok: false, status: 401, error: 'invalid_signature_length' };
    }

    const nowSec = Math.floor(this.nowFn() / 1000);
    const iss = payload.iss;
    const sub = payload.sub;
    const email = payload.email;
    const iat = payload.iat;
    const exp = payload.exp;

    if (iss !== policy.issuer) {
      return { ok: false, status: 401, error: 'invalid_issuer' };
    }
    if (!audienceMatches(payload.aud, policy.audience)) {
      return { ok: false, status: 401, error: 'invalid_audience' };
    }
    if (payload.kind !== 'identity_access_token') {
      return { ok: false, status: 401, error: 'invalid_token_kind' };
    }
    if (payload.session_version !== REQUIRED_SESSION_VERSION) {
      return { ok: false, status: 401, error: 'invalid_session_version' };
    }
    if (payload.email_verified !== true) {
      return { ok: false, status: 401, error: 'email_not_verified' };
    }
    if (typeof sub !== 'string' || sub.length === 0 || sub.length > 128) {
      return { ok: false, status: 401, error: 'invalid_subject' };
    }
    if (typeof email !== 'string' || !email.includes('@') || email.length > 320) {
      return { ok: false, status: 401, error: 'invalid_email' };
    }
    if (typeof iat !== 'number' || !Number.isFinite(iat) || iat <= 0 || iat > nowSec + 30) {
      return { ok: false, status: 401, error: 'invalid_iat' };
    }
    if (typeof exp !== 'number' || !Number.isFinite(exp) || exp <= nowSec) {
      return { ok: false, status: 401, error: 'token_expired' };
    }

    const signingInput = utf8ToBytes(`${encodedHeader}.${encodedPayload}`);

    let jwks = await this.fetchJwks(policy.issuer, false);
    if (!jwks) {
      return { ok: false, status: 503, error: 'jwks_unavailable' };
    }

    let candidates = this.selectCandidateKeys(jwks, kid);
    if (candidates.length === 0 && kid !== undefined) {
      // Single refresh on unknown kid to handle key rotation safely.
      jwks = await this.fetchJwks(policy.issuer, true);
      if (!jwks) {
        return { ok: false, status: 503, error: 'jwks_unavailable' };
      }
      candidates = this.selectCandidateKeys(jwks, kid);
    }

    if (candidates.length === 0) {
      return { ok: false, status: 401, error: 'signing_key_not_found' };
    }

    let signatureValid = false;
    for (const candidate of candidates) {
      if (await verifyEs256Jwk(candidate, signingInput, signatureBytes)) {
        signatureValid = true;
        break;
      }
    }

    if (!signatureValid) {
      return { ok: false, status: 401, error: 'invalid_signature' };
    }

    if (!isAllowedByPolicy(policy, sub, email)) {
      return { ok: false, status: 403, error: 'identity_not_allowed' };
    }

    return {
      ok: true,
      identity: {
        sub,
        email,
        issuer: iss,
        audience: policy.audience,
        issuedAt: iat,
        expiresAt: exp,
      },
    };
  }

  async verifyRequest(request: Request, env: Partial<RelayEnv>): Promise<IdentityVerificationResult> {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader) {
      return { ok: false, status: 401, error: 'missing_authorization' };
    }
    const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
    if (!match || !match[1]) {
      return { ok: false, status: 401, error: 'invalid_authorization_header' };
    }
    return this.verifyBearerToken(match[1], env);
  }
}
