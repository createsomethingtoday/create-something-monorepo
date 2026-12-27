import assert from 'node:assert/strict';
import test from 'node:test';
import { IdentityVerifier, validateRelayAuthConfig } from '../src/auth/identity.js';
import type { RelayEnv } from '../src/cloudflare-types.js';
import { createTestEs256Issuer } from './helpers.js';

const ISSUER = 'https://id.createsomething.space';
const AUDIENCE = 'substrate-blood';

function baseClaims(nowSec: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    iss: ISSUER,
    aud: AUDIENCE,
    sub: 'usr_owner_1',
    email: 'micah@createsomething.io',
    email_verified: true,
    kind: 'identity_access_token',
    session_version: 2,
    iat: nowSec - 10,
    exp: nowSec + 900,
    ...overrides,
  };
}

function jwksFetch(jwk: JsonWebKey, calls?: RequestInit[]): typeof fetch {
  return async (_input, init) => {
    if (calls && init) calls.push(init);
    return new Response(JSON.stringify({ keys: [jwk] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}

test('validateRelayAuthConfig fails closed without explicit allow policy', () => {
  const result = validateRelayAuthConfig({
    IDENTITY_ISSUER: ISSUER,
    IDENTITY_AUDIENCE: AUDIENCE,
    ALLOW_ANY_AUTHENTICATED: 'false',
  });
  assert.equal(result.status, 'blocked');
  assert.ok(result.errors.includes('access_policy_unconfigured'));
});

test('accepts valid ES256 Identity JWT for ALLOWED_EMAILS, ALLOWED_SUBJECTS, and ALLOWED_EMAIL_DOMAINS', async () => {
  const issuer = await createTestEs256Issuer();
  const nowMs = 1_800_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);
  const token = await issuer.mintJwt(baseClaims(nowSec));
  const fetchCalls: RequestInit[] = [];
  const verifier = new IdentityVerifier({
    fetchFn: jwksFetch(issuer.jwk, fetchCalls),
    nowFn: () => nowMs,
  });

  const envVariants: Array<Partial<RelayEnv>> = [
    { IDENTITY_ISSUER: ISSUER, IDENTITY_AUDIENCE: AUDIENCE, ALLOWED_EMAILS: 'micah@createsomething.io' },
    { IDENTITY_ISSUER: ISSUER, IDENTITY_AUDIENCE: AUDIENCE, ALLOWED_SUBJECTS: 'usr_owner_1' },
    { IDENTITY_ISSUER: ISSUER, IDENTITY_AUDIENCE: AUDIENCE, ALLOWED_EMAIL_DOMAINS: 'createsomething.io' },
  ];

  for (const env of envVariants) {
    const res = await verifier.verifyBearerToken(token, env);
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.identity.sub, 'usr_owner_1');
      assert.equal(res.identity.email, 'micah@createsomething.io');
    }
  }

  assert.equal(fetchCalls[0]?.redirect, 'manual');
});

test('rejects wrong issuer, wrong audience, expired token, wrong session_version, and unverified email', async () => {
  const issuer = await createTestEs256Issuer();
  const nowMs = 1_800_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);
  const verifier = new IdentityVerifier({ fetchFn: jwksFetch(issuer.jwk), nowFn: () => nowMs });
  const env: Partial<RelayEnv> = {
    IDENTITY_ISSUER: ISSUER,
    IDENTITY_AUDIENCE: AUDIENCE,
    ALLOWED_EMAILS: 'micah@createsomething.io',
  };

  const cases: Array<{ name: string; claims: Record<string, unknown>; expectedError: string }> = [
    { name: 'wrong iss', claims: baseClaims(nowSec, { iss: 'https://evil.example' }), expectedError: 'invalid_issuer' },
    { name: 'wrong aud', claims: baseClaims(nowSec, { aud: 'other-app' }), expectedError: 'invalid_audience' },
    { name: 'expired', claims: baseClaims(nowSec, { exp: nowSec - 1 }), expectedError: 'token_expired' },
    { name: 'old session_version', claims: baseClaims(nowSec, { session_version: 1 }), expectedError: 'invalid_session_version' },
    { name: 'unverified email', claims: baseClaims(nowSec, { email_verified: false }), expectedError: 'email_not_verified' },
    { name: 'wrong kind', claims: baseClaims(nowSec, { kind: 'refresh_token' }), expectedError: 'invalid_token_kind' },
  ];

  for (const tc of cases) {
    const token = await issuer.mintJwt(tc.claims);
    const res = await verifier.verifyBearerToken(token, env);
    assert.equal(res.ok, false, tc.name);
    if (!res.ok) {
      assert.equal(res.status, 401, tc.name);
      assert.equal(res.error, tc.expectedError, tc.name);
    }
  }
});

test('rejects tampered signature and disallowed identity', async () => {
  const issuer = await createTestEs256Issuer();
  const nowMs = 1_800_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);
  const verifier = new IdentityVerifier({ fetchFn: jwksFetch(issuer.jwk), nowFn: () => nowMs });
  const env: Partial<RelayEnv> = {
    IDENTITY_ISSUER: ISSUER,
    IDENTITY_AUDIENCE: AUDIENCE,
    ALLOWED_EMAILS: 'micah@createsomething.io',
  };

  const valid = await issuer.mintJwt(baseClaims(nowSec));
  const parts = valid.split('.');
  // Change a full data character, avoiding the partial final base64 group.
  const firstChar = parts[2]!.startsWith('A') ? 'B' : 'A';
  const tampered = `${parts[0]}.${parts[1]}.${firstChar}${parts[2]!.slice(1)}`;
  const tamperedRes = await verifier.verifyBearerToken(tampered, env);
  assert.equal(tamperedRes.ok, false);
  if (!tamperedRes.ok) {
    assert.equal(tamperedRes.status, 401);
    assert.equal(tamperedRes.error, 'invalid_signature');
  }

  const wrongUser = await issuer.mintJwt(baseClaims(nowSec, { sub: 'usr_other', email: 'other@example.com' }));
  const deniedRes = await verifier.verifyBearerToken(wrongUser, env);
  assert.equal(deniedRes.ok, false);
  if (!deniedRes.ok) {
    assert.equal(deniedRes.status, 403);
    assert.equal(deniedRes.error, 'identity_not_allowed');
  }
});

test('fails closed on JWKS 302 redirect and non-200 status and enforces redirect manual', async () => {
  const issuer = await createTestEs256Issuer();
  const nowMs = 1_800_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);
  const token = await issuer.mintJwt(baseClaims(nowSec));
  const env: Partial<RelayEnv> = {
    IDENTITY_ISSUER: ISSUER,
    IDENTITY_AUDIENCE: AUDIENCE,
    ALLOWED_EMAILS: 'micah@createsomething.io',
  };

  let redirectMode: RequestRedirect | undefined;
  const redirectVerifier = new IdentityVerifier({
    fetchFn: async (_url, init) => {
      redirectMode = init?.redirect;
      return new Response(null, { status: 302, headers: { Location: 'https://attacker.example/jwks.json' } });
    },
    nowFn: () => nowMs,
  });
  const redirectRes = await redirectVerifier.verifyBearerToken(token, env);
  assert.equal(redirectMode, 'manual');
  assert.equal(redirectRes.ok, false);
  if (!redirectRes.ok) {
    assert.equal(redirectRes.status, 503);
    assert.equal(redirectRes.error, 'jwks_unavailable');
  }

  const errorVerifier = new IdentityVerifier({
    fetchFn: async () => new Response('down', { status: 500 }),
    nowFn: () => nowMs,
  });
  const errorRes = await errorVerifier.verifyBearerToken(token, env);
  assert.equal(errorRes.ok, false);
  if (!errorRes.ok) {
    assert.equal(errorRes.status, 503);
    assert.equal(errorRes.error, 'jwks_unavailable');
  }
});

test('fails closed when allow policy is unconfigured', async () => {
  const issuer = await createTestEs256Issuer();
  const nowMs = 1_800_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);
  const token = await issuer.mintJwt(baseClaims(nowSec));
  const verifier = new IdentityVerifier({ fetchFn: jwksFetch(issuer.jwk), nowFn: () => nowMs });
  const res = await verifier.verifyBearerToken(token, {
    IDENTITY_ISSUER: ISSUER,
    IDENTITY_AUDIENCE: AUDIENCE,
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.status, 403);
    assert.equal(res.error, 'access_policy_unconfigured');
  }
});
