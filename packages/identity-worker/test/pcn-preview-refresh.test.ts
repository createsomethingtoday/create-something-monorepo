import assert from 'node:assert/strict';
import test from 'node:test';
import worker, {
  PCN_PREVIEW_OAUTH_RESOURCE as resource,
  PCN_PREVIEW_OAUTH_CLIENT as clientId,
  validateOAuthApplicationGrantPolicy,
  validatePcnRegisteredGrant,
  pcnRefreshDeadline
} from '../src/index';
import { createSignedToken } from '../src/services/tokens';
const issuer = 'https://id.createsomething.space';
const scope = 'openid email mcp offline_access';
const client = {
  client_id: clientId,
  token_endpoint_auth_method: 'none',
  grant_types_json: '["authorization_code","refresh_token"]',
  redirect_uris_json: '["https://chatgpt.com/connector/oauth/MmMH9aWJsJZm"]',
  scope
} as any;
function fixture() {
  let key: any = null;
  const families = new Map<string, { client: string; user: string; revoked: boolean }>();
  const grants = new Set<string>();
  const user = {
    id: 'synthetic-user',
    email: 'synthetic@example.test',
    email_verified: 1,
    deleted_at: null,
    tier: 'free',
    source: 'io'
  };
  const db = {
    prepare(sql: string) {
      let values: any[] = [];
      return {
        bind(...v: any[]) {
          values = v;
          return this;
        },
        async first() {
          if (sql.includes('FROM oauth_clients')) return values[0] === clientId ? client : null;
          if (sql.includes('FROM users')) return user;
          if (sql.includes('FROM signing_keys')) return key;
          if (sql.includes('FROM oauth_refresh_families')) {
            const f = families.get(values[0]);
            return f && !f.revoked && f.client === values[1] && f.user === values[2]
              ? { family_id: values[0] }
              : null;
          }
          return null;
        },
        async all() {
          return { results: key ? [key] : [] };
        },
        async run() {
          let changes = 1;
          if (sql.includes('INSERT INTO signing_keys'))
            key = {
              id: values[0],
              private_key: values[1],
              public_key: values[2],
              algorithm: values[3],
              active: 1
            };
          if (sql.includes('INSERT INTO oauth_refresh_families'))
            families.set(values[0], { client: values[1], user: values[2], revoked: false });
          if (sql.includes('UPDATE oauth_refresh_families')) {
            const f = families.get(values[0]);
            if (f) f.revoked = true;
          }
          if (sql.includes('INSERT OR IGNORE INTO oauth_grant_consumptions')) {
            changes = grants.has(values[0]) ? 0 : 1;
            grants.add(values[0]);
          }
          return { meta: { changes }, success: true };
        }
      };
    }
  } as any;
  const env = { DB: db, ENVIRONMENT: 'test' } as any;
  const jwt = (data: any) =>
    createSignedToken(db, {
      sub: user.id,
      email: user.email,
      tier: 'free',
      source: 'io',
      iss: issuer,
      aud: ['oauth'],
      iat: Math.floor(Date.now() / 1000),
      ...data
    });
  const token = async (refresh: string) =>
    worker.fetch(
      new Request(issuer + '/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          grant_type: 'refresh_token',
          refresh_token: refresh
        })
      }),
      env
    );
  const info = async (access: string) =>
    worker.fetch(
      new Request(issuer + '/oauth/userinfo', { headers: { Authorization: 'Bearer ' + access } }),
      env
    );
  const revoke = async (token: string, extra: any = {}) =>
    worker.fetch(
      new Request(issuer + '/oauth/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: clientId, token, ...extra })
      }),
      env
    );
  return { db, env, jwt, token, info, revoke, families };
}
const decode = (token: string) =>
  JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
test('only exact approved client/resource refreshes within registered scopes and grant types', () => {
  assert.equal(
    validateOAuthApplicationGrantPolicy(resource, scope, 'refresh_token', clientId),
    null
  );
  assert.equal(
    validateOAuthApplicationGrantPolicy(resource, scope, 'refresh_token', 'other-client'),
    'unauthorized_client'
  );
  assert.equal(
    validateOAuthApplicationGrantPolicy(
      'https://createsomething.agency',
      scope,
      'authorization_code',
      clientId
    ),
    'invalid_target'
  );
  assert.equal(
    validateOAuthApplicationGrantPolicy(resource, scope, 'authorization_code', 'other-client'),
    'invalid_scope'
  );
  assert.equal(
    validatePcnRegisteredGrant({ ...client, scope: 'mcp' }, resource, scope, 'refresh_token'),
    'invalid_scope'
  );
  assert.equal(
    validatePcnRegisteredGrant(
      { ...client, grant_types_json: '["authorization_code"]' },
      resource,
      scope,
      'refresh_token'
    ),
    'unauthorized_client'
  );
  assert.equal(pcnRefreshDeadline(900, 1000), 1000);
  assert.equal(pcnRefreshDeadline(900), 87300);
});
test('signed refresh rotates once with fixed deadline; replay invalidates previously issued access', async () => {
  const f = fixture();
  const now = Math.floor(Date.now() / 1000);
  const deadline = now + 86400;
  f.families.set('family', { client: clientId, user: 'synthetic-user', revoked: false });
  const original = await f.jwt({
    kind: 'oauth_refresh_token',
    jti: 'refresh-original',
    family_id: 'family',
    family_expires_at: deadline,
    client_id: clientId,
    resource,
    scope,
    exp: deadline
  });
  const response = await f.token(original);
  assert.equal(response.status, 200);
  const first: any = await response.json();
  assert.equal(decode(first.refresh_token).exp, deadline);
  assert.equal(decode(first.access_token).family_expires_at, deadline);
  assert.equal(first.expires_in, 3600);
  assert.equal((await f.info(first.access_token)).status, 200);
  const secondResponse = await f.token(first.refresh_token);
  assert.equal(secondResponse.status, 200);
  const second: any = await secondResponse.json();
  assert.equal(decode(second.refresh_token).exp, deadline);
  assert.equal((await f.token(original)).status, 400);
  assert.equal((await f.info(first.access_token)).status, 401);
  assert.equal((await f.info(second.access_token)).status, 401);
  assert.equal((await f.token(second.refresh_token)).status, 400);
});
test('signed absolute family expiry and missing access family fail closed; revocation validates token possession', async () => {
  const f = fixture();
  const now = Math.floor(Date.now() / 1000);
  f.families.set('family', { client: clientId, user: 'synthetic-user', revoked: false });
  const access = await f.jwt({
    kind: 'oauth_access_token',
    client_id: clientId,
    resource,
    scope,
    aud: [resource],
    exp: now + 3600,
    family_id: 'family',
    family_expires_at: now + 100
  });
  assert.equal((await f.info(access)).status, 200);
  const onlineOnly = await f.jwt({ ...decode(access), scope: 'mcp' });
  assert.equal((await f.info(onlineOnly)).status, 200);
  const historical = await f.jwt({ ...decode(onlineOnly), family_id: undefined });
  assert.equal((await f.info(historical)).status, 401);
  const expiredRefresh = await f.jwt({
    kind: 'oauth_refresh_token',
    jti: 'expired-family-refresh',
    family_id: 'family',
    family_expires_at: now - 1,
    client_id: clientId,
    resource,
    scope,
    exp: now + 100
  });
  assert.equal((await f.token(expiredRefresh)).status, 400);
  const expiredFamily = await f.jwt({ ...decode(access), family_expires_at: now - 1 });
  assert.equal((await f.info(expiredFamily)).status, 401);
  const missingFamily = await f.jwt({ ...decode(access), family_id: undefined });
  assert.equal((await f.info(missingFamily)).status, 401);
  const wrongToken = await f.jwt({ ...decode(access), client_id: 'other-client' });
  assert.equal((await f.revoke(wrongToken)).status, 200);
  assert.equal((await f.info(access)).status, 200);
  assert.equal((await f.revoke(access, { client_secret: 'forbidden' })).status, 400);
  assert.equal((await f.info(access)).status, 200);
  assert.equal((await f.revoke(access)).status, 200);
  assert.equal((await f.info(access)).status, 401);
  assert.equal((await f.info(onlineOnly)).status, 401);
  assert.equal((await f.revoke(access)).status, 200);
});
test('initial signed PKCE code creates one 24-hour family before issuing access and revocation is bounded', async () => {
  const f = fixture();
  const now = Math.floor(Date.now() / 1000);
  const verifier = 'synthetic-pkce-verifier';
  const challenge = Buffer.from(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  ).toString('base64url');
  const code = await f.jwt({
    kind: 'oauth_authorization_code',
    jti: 'code-first',
    client_id: clientId,
    resource,
    scope,
    exp: now + 300,
    redirect_uri: 'https://chatgpt.com/connector/oauth/MmMH9aWJsJZm',
    code_challenge: challenge,
    code_challenge_method: 'S256'
  });
  const response = await worker.fetch(
    new Request(issuer + '/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        grant_type: 'authorization_code',
        code,
        redirect_uri: 'https://chatgpt.com/connector/oauth/MmMH9aWJsJZm',
        code_verifier: verifier
      })
    }),
    f.env
  );
  assert.equal(response.status, 200);
  const tokens: any = await response.json();
  const access = decode(tokens.access_token),
    refresh = decode(tokens.refresh_token);
  assert.ok(f.families.has(access.family_id));
  assert.equal(access.family_id, refresh.family_id);
  assert.equal(refresh.exp, access.family_expires_at);
  assert.ok(refresh.exp >= now + 86400 && refresh.exp <= now + 86402);
  assert.equal((await f.info(tokens.access_token)).status, 200);
  assert.equal((await f.revoke(tokens.refresh_token)).status, 200);
  assert.equal((await f.info(tokens.access_token)).status, 401);
  const oversized = await worker.fetch(
    new Request(issuer + '/oauth/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'x'.repeat(16385)
    }),
    f.env
  );
  assert.equal(oversized.status, 413);
  const wrongType = await worker.fetch(
    new Request(issuer + '/oauth/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    }),
    f.env
  );
  assert.equal(wrongType.status, 415);
});
test('online-only exact-pair access is revocable without issuing refresh and discovery stays scoped', async () => {
  const f = fixture();
  const now = Math.floor(Date.now() / 1000),
    verifier = 'online-only-verifier';
  const challenge = Buffer.from(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  ).toString('base64url');
  const code = await f.jwt({
    kind: 'oauth_authorization_code',
    jti: 'online-code',
    client_id: clientId,
    resource,
    scope: 'mcp',
    exp: now + 300,
    redirect_uri: 'https://chatgpt.com/connector/oauth/MmMH9aWJsJZm',
    code_challenge: challenge,
    code_challenge_method: 'S256'
  });
  const response = await worker.fetch(
    new Request(issuer + '/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        grant_type: 'authorization_code',
        code,
        redirect_uri: 'https://chatgpt.com/connector/oauth/MmMH9aWJsJZm',
        code_verifier: verifier
      })
    }),
    f.env
  );
  assert.equal(response.status, 200);
  const tokens: any = await response.json();
  assert.equal(tokens.refresh_token, undefined);
  assert.ok(decode(tokens.access_token).family_id);
  assert.equal((await f.info(tokens.access_token)).status, 200);
  assert.equal((await f.revoke(tokens.access_token)).status, 200);
  assert.equal((await f.info(tokens.access_token)).status, 401);
  const defaultMetadata: any = await (
    await worker.fetch(new Request(issuer + '/.well-known/oauth-authorization-server'), f.env)
  ).json();
  assert.equal(defaultMetadata.revocation_endpoint, undefined);
  const scopedMetadata: any = await (
    await worker.fetch(
      new Request(
        issuer + '/.well-known/oauth-authorization-server?resource=' + encodeURIComponent(resource)
      ),
      f.env
    )
  ).json();
  assert.equal(scopedMetadata.revocation_endpoint, issuer + '/oauth/revoke');
});
