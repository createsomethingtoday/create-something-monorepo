import { readFileSync } from 'node:fs';

import {
  SignJWT,
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
} from 'jose';
import { describe, expect, it } from 'vitest';

import type { AccessProfile } from './profiles.js';

import {
  cloudflareAccessServePath,
  isCloudflareAccessMcpPath,
  parseAllowedEmails,
  parseBotServiceTokens,
  parseReviewerDirectory,
  resolveCloudflareAccessRequest,
} from './cloudflare-access.js';

const TEAM_DOMAIN = 'https://create-something.cloudflareaccess.com';
const POLICY_AUD = 'app-review-access-audience';
const KEY_ID = 'test-access-key';

const directory = parseReviewerDirectory(JSON.stringify({
  acct_wf_pablo: {
    airtableCollaboratorId: 'usrPablo',
    email: 'pablo.miranda@webflow.com',
    name: 'Pablo Miranda',
  },
}));

async function signer() {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = KEY_ID;
  publicJwk.alg = 'RS256';

  return {
    jwks: createLocalJWKSet({ keys: [publicJwk] }),
    /** An Access service token assertion: no email, an empty `sub`, the client id in `common_name`. */
    signService: (commonName: string, extra: Record<string, unknown> = {}) => new SignJWT({
      type: 'app',
      sub: '',
      common_name: commonName,
      ...extra,
    })
      .setProtectedHeader({ alg: 'RS256', kid: KEY_ID })
      .setIssuer(TEAM_DOMAIN)
      .setAudience(POLICY_AUD)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey),
    sign: (input: {
      email?: string;
      issuer?: string;
      audience?: string;
      type?: string;
      expiration?: number | string;
    } = {}) => new SignJWT({
      email: input.email ?? 'pablo.miranda@webflow.com',
      type: input.type ?? 'app',
    })
      .setProtectedHeader({ alg: 'RS256', kid: KEY_ID })
      .setIssuer(input.issuer ?? TEAM_DOMAIN)
      .setAudience(input.audience ?? POLICY_AUD)
      .setSubject('access-user-pablo')
      .setIssuedAt()
      .setNotBefore(Math.floor(Date.now() / 1000) - 1)
      .setExpirationTime(input.expiration ?? '5m')
      .sign(privateKey),
  };
}

describe('Cloudflare Access boundary', () => {
  it('pins the provisioned Access config in wrangler.toml so deploys cannot clobber it', () => {
    const wranglerConfig = readFileSync(new URL('../worker/wrangler.toml', import.meta.url), 'utf8');

    expect(wranglerConfig).toMatch(/CF_ACCESS_TEAM_DOMAIN = "https:\/\/webflow\.cloudflareaccess\.com"/);
    // Access app provisioned 2026-07 (app-review-mcp-access.wf.app). Deploys replace
    // [vars] wholesale — an empty AUD here would ship 503 MISCONFIGURED to /access/*.
    // One audience for each Access application in front of /access/*, separated by commas.
    expect(wranglerConfig).toMatch(/CF_ACCESS_AUD = "[0-9a-f]{64}(,[0-9a-f]{64})*"/);
    expect(wranglerConfig).toMatch(/OAUTH_ALLOWED_EMAILS = "pablo\.miranda@webflow\.com,shea\.sisco@webflow\.com,micah@webflow\.com,micah@createsomething\.io"/);
  });

  it('uses a dedicated Access surface without changing the existing bearer endpoint', () => {
    expect(isCloudflareAccessMcpPath('/access/mcp')).toBe(true);
    expect(isCloudflareAccessMcpPath('/access/mcp/messages')).toBe(true);
    expect(isCloudflareAccessMcpPath('/access/sse')).toBe(true);
    expect(isCloudflareAccessMcpPath('/mcp')).toBe(false);
    expect(cloudflareAccessServePath('/access/mcp/messages')).toBe('/access/mcp');
    expect(cloudflareAccessServePath('/access/sse/messages')).toBe('/access/sse');
  });

  it('puts the bot profile paths behind the same Access check and serves each under its own base path', async () => {
    for (const profile of ['bot-read', 'bot-draft', 'bot-decide']) {
      expect(isCloudflareAccessMcpPath(`/access/${profile}/mcp`)).toBe(true);
      expect(isCloudflareAccessMcpPath(`/access/${profile}/sse/message`)).toBe(true);
      expect(cloudflareAccessServePath(`/access/${profile}/mcp/messages`)).toBe(`/access/${profile}/mcp`);
      expect(cloudflareAccessServePath(`/access/${profile}/sse/message`)).toBe(`/access/${profile}/sse`);
    }
    expect(isCloudflareAccessMcpPath('/access/bot-admin/mcp')).toBe(false);

    const result = await resolveCloudflareAccessRequest({
      request: new Request('https://app-review.example.test/access/bot-read/mcp'),
      teamDomain: TEAM_DOMAIN,
      audience: POLICY_AUD,
      allowedDomain: 'webflow.com',
      allowedEmails: new Set(),
      directory: new Map(),
    });
    expect(result).toMatchObject({ ok: false, status: 401, code: 'unauthorized' });
  });

  it('fails closed when Access configuration or the signed assertion is missing', async () => {
    const base = {
      request: new Request('https://app-review.example.test/access/mcp'),
      teamDomain: TEAM_DOMAIN,
      audience: POLICY_AUD,
      allowedDomain: 'webflow.com',
      allowedEmails: parseAllowedEmails('pablo.miranda@webflow.com'),
      directory,
    };

    await expect(resolveCloudflareAccessRequest({ ...base, teamDomain: '' })).resolves.toEqual({
      ok: false,
      status: 500,
      code: 'misconfigured',
      message: 'Cloudflare Access authentication is not configured.',
    });
    await expect(resolveCloudflareAccessRequest({
      ...base,
      teamDomain: 'https://attacker.example.com',
    })).resolves.toEqual({
      ok: false,
      status: 500,
      code: 'misconfigured',
      message: 'Cloudflare Access authentication is not configured.',
    });
    await expect(resolveCloudflareAccessRequest(base)).resolves.toEqual({
      ok: false,
      status: 401,
      code: 'unauthorized',
      message: 'Missing Cloudflare Access application assertion.',
    });
  });

  it('maps a valid signed assertion to the canonical app-review account', async () => {
    const { jwks, sign } = await signer();
    const assertion = await sign();

    await expect(resolveCloudflareAccessRequest({
      request: new Request('https://app-review.example.test/access/mcp', {
        headers: { 'Cf-Access-Jwt-Assertion': assertion },
      }),
      teamDomain: TEAM_DOMAIN,
      audience: POLICY_AUD,
      allowedDomain: 'webflow.com',
      allowedEmails: parseAllowedEmails('pablo.miranda@webflow.com'),
      directory,
      jwks,
    })).resolves.toEqual({
      ok: true,
      subject: 'access-user-pablo',
      accountId: 'acct_wf_pablo',
      email: 'pablo.miranda@webflow.com',
      name: 'Pablo Miranda',
    });
  });

  it('accepts each audience of a comma-separated list and no other audience', async () => {
    const { jwks, sign } = await signer();
    const resolve = async (assertion: string) => resolveCloudflareAccessRequest({
      request: new Request('https://app-review.example.test/access/mcp', {
        headers: { 'Cf-Access-Jwt-Assertion': assertion },
      }),
      teamDomain: TEAM_DOMAIN,
      audience: ` ${POLICY_AUD}, second-access-application ,`,
      allowedDomain: 'webflow.com',
      allowedEmails: parseAllowedEmails('pablo.miranda@webflow.com'),
      directory,
      jwks,
    });

    expect(await resolve(await sign({}))).toMatchObject({ ok: true });
    expect(await resolve(await sign({ audience: 'second-access-application' }))).toMatchObject({ ok: true });
    expect(await resolve(await sign({ audience: 'another-access-application' }))).toMatchObject({ ok: false, status: 401 });
    expect(await resolve(await sign({ audience: `${POLICY_AUD}, second-access-application` }))).toMatchObject({ ok: false, status: 401 });
  });

  it('rejects assertions outside the exact issuer, audience, algorithm, lifetime, and app-token boundary', async () => {
    const { jwks, sign } = await signer();
    const now = Math.floor(Date.now() / 1000);
    const assertions = [
      await sign({ issuer: 'https://another-team.cloudflareaccess.com' }),
      await sign({ audience: 'another-access-application' }),
      await sign({ expiration: now - 1 }),
      await sign({ type: 'service' }),
    ];

    for (const assertion of assertions) {
      const result = await resolveCloudflareAccessRequest({
        request: new Request('https://app-review.example.test/access/mcp', {
          headers: { 'Cf-Access-Jwt-Assertion': assertion },
        }),
        teamDomain: TEAM_DOMAIN,
        audience: POLICY_AUD,
        allowedDomain: 'webflow.com',
        allowedEmails: parseAllowedEmails('pablo.miranda@webflow.com'),
        directory,
        jwks,
      });

      expect(result).toEqual({
        ok: false,
        status: 401,
        code: 'unauthorized',
        message: assertion === assertions[3]
          ? 'Cloudflare Access application assertion is missing required identity claims.'
          : 'Invalid Cloudflare Access application assertion.',
      });
    }
  });

  it('preserves the explicit app-review allowlist after signature verification', async () => {
    const { jwks, sign } = await signer();
    const assertion = await sign({ email: 'someone.else@webflow.com' });

    await expect(resolveCloudflareAccessRequest({
      request: new Request('https://app-review.example.test/access/mcp', {
        headers: { 'Cf-Access-Jwt-Assertion': assertion },
      }),
      teamDomain: TEAM_DOMAIN,
      audience: POLICY_AUD,
      allowedDomain: 'webflow.com',
      allowedEmails: parseAllowedEmails('pablo.miranda@webflow.com'),
      directory,
      jwks,
    })).resolves.toEqual({
      ok: false,
      status: 403,
      code: 'forbidden',
      message: 'You are not on the App Review access list. Ask the review team lead to add you.',
    });
  });
});

describe('bot identity by Access service token', () => {
  const botTokens = parseBotServiceTokens(JSON.stringify({
    'read-client.access': { bot: 'reviewbot', profile: 'bot-read', onBehalfOf: 'acct_wf_pablo' },
    'draft-client.access': { bot: 'reviewbot', profile: 'bot-draft', onBehalfOf: 'acct_wf_pablo' },
    'decide-client.access': { bot: 'reviewbot', profile: 'bot-decide', onBehalfOf: 'acct_wf_pablo' },
    'orphan-client.access': { bot: 'reviewbot', profile: 'bot-read', onBehalfOf: 'acct_not_in_directory' },
  }));

  async function resolve(assertion: string, profile: AccessProfile, tokens = botTokens) {
    const { jwks } = await keys;
    return resolveCloudflareAccessRequest({
      request: new Request('https://app-review.example.test/access/mcp', { headers: { 'Cf-Access-Jwt-Assertion': assertion } }),
      teamDomain: TEAM_DOMAIN,
      audience: POLICY_AUD,
      allowedDomain: 'webflow.com',
      allowedEmails: parseAllowedEmails('pablo.miranda@webflow.com'),
      directory,
      botTokens: tokens,
      profile,
      jwks,
    });
  }
  const keys = signer();

  it('quotes the claims of a service token: type app, empty sub, no email, client id in common_name', async () => {
    const { signService } = await keys;
    const result = await resolve(await signService('draft-client.access'), 'bot-draft');
    expect(result).toEqual({
      ok: true,
      subject: 'draft-client.access',
      accountId: 'bot:reviewbot',
      email: 'pablo.miranda@webflow.com',
      name: 'Pablo Miranda',
      identity: 'service-token',
      botName: 'reviewbot',
      onBehalfOf: 'acct_wf_pablo',
    });
  });

  it('accepts a token on its own bot path and on a lower one', async () => {
    const { signService } = await keys;
    for (const [client, paths] of [
      ['read-client.access', ['bot-read']],
      ['draft-client.access', ['bot-read', 'bot-draft']],
      ['decide-client.access', ['bot-read', 'bot-draft', 'bot-decide']],
    ] as const) {
      for (const path of paths) {
        expect(await resolve(await signService(client), path), `${client} on ${path}`).toMatchObject({ ok: true, accountId: 'bot:reviewbot' });
      }
    }
  });

  it('refuses a token on a higher bot path', async () => {
    const { signService } = await keys;
    expect(await resolve(await signService('read-client.access'), 'bot-draft')).toMatchObject({ ok: false, status: 403, code: 'forbidden' });
    expect(await resolve(await signService('read-client.access'), 'bot-decide')).toMatchObject({ ok: false, status: 403 });
    expect(await resolve(await signService('draft-client.access'), 'bot-decide')).toMatchObject({ ok: false, status: 403 });
  });

  it('refuses a token on the reviewer path, whatever its profile', async () => {
    const { signService } = await keys;
    for (const client of ['read-client.access', 'draft-client.access', 'decide-client.access']) {
      expect(await resolve(await signService(client), 'reviewer')).toMatchObject({ ok: false, status: 403, code: 'forbidden' });
    }
    // A call that names no path profile is the reviewer path too.
    const { jwks } = await keys;
    expect(await resolveCloudflareAccessRequest({
      request: new Request('https://app-review.example.test/access/mcp', { headers: { 'Cf-Access-Jwt-Assertion': await signService('decide-client.access') } }),
      teamDomain: TEAM_DOMAIN, audience: POLICY_AUD, allowedDomain: 'webflow.com', allowedEmails: new Set(), directory, botTokens, jwks,
    })).toMatchObject({ ok: false, status: 403 });
  });

  it('refuses a service token that is not in the map, or when no map is set', async () => {
    const { signService } = await keys;
    expect(await resolve(await signService('unknown-client.access'), 'bot-read')).toMatchObject({ ok: false, status: 401, code: 'unauthorized' });
    expect(await resolve(await signService('read-client.access'), 'bot-read', new Map())).toMatchObject({ ok: false, status: 401 });
    expect(await resolve(await signService('read-client.access'), 'bot-read', parseBotServiceTokens(undefined))).toMatchObject({ ok: false, status: 401 });
    expect(await resolve(await signService('read-client.access'), 'bot-read', parseBotServiceTokens('not json'))).toMatchObject({ ok: false, status: 401 });
    expect(await resolve(await signService('constructor'), 'bot-read')).toMatchObject({ ok: false, status: 401 });
  });

  it('refuses a token whose reviewer is not in the directory', async () => {
    const { signService } = await keys;
    expect(await resolve(await signService('orphan-client.access'), 'bot-read')).toMatchObject({ ok: false, status: 403 });
  });

  it('does not treat a token as a bot when it carries an email or a subject', async () => {
    const { signService } = await keys;
    // An email with an empty subject is neither a bot nor a person.
    expect(await resolve(await signService('read-client.access', { email: 'pablo.miranda@webflow.com' }), 'bot-read')).toMatchObject({ ok: false, status: 401 });
    // A person whose token also names a mapped client id stays a person, with no bot fields.
    const person = await resolve(await signService('decide-client.access', { email: 'pablo.miranda@webflow.com', sub: 'access-user-pablo' }), 'bot-decide');
    expect(person).toEqual({ ok: true, subject: 'access-user-pablo', accountId: 'acct_wf_pablo', email: 'pablo.miranda@webflow.com', name: 'Pablo Miranda' });
    expect(await resolve(await signService('decide-client.access', { email: 'someone.else@webflow.com', sub: 'x' }), 'bot-decide')).toMatchObject({ ok: false, status: 403 });
    // A subject without an email is not a service token.
    expect(await resolve(await signService('read-client.access', { sub: 'some-user' }), 'bot-read')).toMatchObject({ ok: false, status: 401 });
    // Only an app token counts.
    expect(await resolve(await signService('read-client.access', { type: 'service' }), 'bot-read')).toMatchObject({ ok: false, status: 401 });
  });

  it('keeps a person working on every path, with no bot fields', async () => {
    const { sign } = await keys;
    for (const profile of ['reviewer', 'bot-read', 'bot-draft', 'bot-decide'] as const) {
      const result = await resolve(await sign(), profile);
      expect(result).toEqual({ ok: true, subject: 'access-user-pablo', accountId: 'acct_wf_pablo', email: 'pablo.miranda@webflow.com', name: 'Pablo Miranda' });
    }
  });

  it('ignores a malformed entry and keeps the good ones', () => {
    const tokens = parseBotServiceTokens(JSON.stringify({
      good: { bot: 'reviewbot', profile: 'bot-read', onBehalfOf: 'acct_wf_pablo' },
      reviewerProfile: { bot: 'reviewbot', profile: 'reviewer', onBehalfOf: 'acct_wf_pablo' },
      unknownProfile: { bot: 'reviewbot', profile: 'bot-admin', onBehalfOf: 'acct_wf_pablo' },
      noBot: { profile: 'bot-read', onBehalfOf: 'acct_wf_pablo' },
      emptyBot: { bot: ' ', profile: 'bot-read', onBehalfOf: 'acct_wf_pablo' },
      noReviewer: { bot: 'reviewbot', profile: 'bot-read' },
      notAnObject: 'bot-read',
      nothing: null,
      list: [],
    }));
    expect([...tokens.keys()]).toEqual(['good']);
    expect(parseBotServiceTokens('[]').size).toBe(0);
    expect(parseBotServiceTokens('')).toEqual(new Map());
  });

  it('rejects a bot name with #, : or whitespace, or longer than 40 characters', () => {
    const entry = (bot: string) => ({ bot, profile: 'bot-read', onBehalfOf: 'acct_wf_pablo' });
    const tokens = parseBotServiceTokens(JSON.stringify({
      hash: entry('bot#decide'),
      colon: entry('bot:one'),
      space: entry('bot one'),
      tab: entry('bot\tone'),
      long: entry('b'.repeat(41)),
      limit: entry('b'.repeat(40)),
      padded: entry(' reviewbot '),
    }));
    expect([...tokens.keys()].sort()).toEqual(['limit', 'padded']);
    expect(tokens.get('padded')?.bot).toBe('reviewbot');
  });
});

