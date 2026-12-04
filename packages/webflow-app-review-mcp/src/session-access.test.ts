import { createHash } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it, vi } from 'vitest';

import type { AirtableClient } from './airtable.js';
import { createMemoryAuditStore, RATE_LIMIT_CALLS } from './audit.js';
import { parseBotServiceTokens, type CloudflareAccessRequestResult } from './cloudflare-access.js';
import type { AccessProfile } from './profiles.js';
import { FIELD_IDS } from './schema.js';
import { TOOL_CLASS } from './profiles.js';
import { createMemoryProposalStore } from './proposals.js';
import type { ReviewCommentsClient } from './review-comments.js';
import {
  checkSessionBinding,
  isLegacyTokenPath,
  legacyPathIsOff,
  legacyProps,
  pathProfile,
  registerSession,
  registrationOptions,
  resolveSessionAccess,
  sessionBindingMatches,
  sessionObjectNames,
  sessionProfile,
  telemetryActor,
  type SessionDeps,
  type SessionProps,
} from './session-access.js';

const MARKER = 'S3CRET-MARK-9431';
const botMap = parseBotServiceTokens(JSON.stringify({ 'client-id-one': { bot: 'reviewbot', profile: 'bot-decide', onBehalfOf: 'acct_example' }, 'client-id-low': { bot: 'scout', profile: 'bot-read', onBehalfOf: 'acct_example' } }));
const AUDIT = { auditAvailable: true };

const person: CloudflareAccessRequestResult = { ok: true, subject: 'sub-1', accountId: 'acct_example', email: 'reviewer@example.test', name: 'A Reviewer' };
const service = (commonName = 'client-id-one', bot = 'reviewbot'): CloudflareAccessRequestResult => ({
  ok: true, subject: commonName, accountId: `bot:${bot}`, email: 'reviewer@example.test', name: 'A Reviewer', identity: 'service-token', botName: bot, onBehalfOf: 'acct_example',
});

describe('resolveSessionAccess', () => {
  it('gives a person the profile of the path and the person identity', () => {
    expect(resolveSessionAccess('/access/mcp', person, botMap, AUDIT)).toEqual({
      ok: true,
      props: { authMode: 'cloudflare-access', accountId: 'acct_example', email: 'reviewer@example.test', name: 'A Reviewer', profile: 'reviewer', identity: 'person' },
    });
    expect(resolveSessionAccess('/access/sse/message', person, botMap, AUDIT)).toMatchObject({ ok: true, props: { profile: 'reviewer', identity: 'person' } });
  });

  it.each([
    ['/access/bot-read/mcp', 'bot-read'],
    ['/access/bot-draft/mcp', 'bot-draft'],
    ['/access/bot-decide/sse', 'bot-decide'],
    ['/access/bot-decide/mcp/messages', 'bot-decide'],
  ])('gives a bot on %s the profile %s, the service-token identity and the reviewer it acts for', (path, profile) => {
    expect(resolveSessionAccess(path, service(), botMap, AUDIT)).toEqual({
      ok: true,
      props: { authMode: 'cloudflare-access', accountId: 'bot:reviewbot', email: 'reviewer@example.test', name: 'A Reviewer', profile, identity: 'service-token', botName: 'reviewbot', onBehalfOf: 'acct_example' },
    });
  });

  it('never gives a service token the reviewer profile', () => {
    for (const path of ['/access/mcp', '/access/sse', '/access/mcp/x']) {
      expect(resolveSessionAccess(path, service(), botMap, AUDIT)).toMatchObject({ ok: false, status: 403, code: 'FORBIDDEN' });
    }
  });

  it('refuses a service token above its mapped profile, one that is not in the map and one under another bot name', () => {
    expect(resolveSessionAccess('/access/bot-draft/mcp', service('client-id-low', 'scout'), botMap, AUDIT)).toMatchObject({ ok: false, status: 403 });
    expect(resolveSessionAccess('/access/bot-read/mcp', service('client-id-low', 'scout'), botMap, AUDIT)).toMatchObject({ ok: true });
    expect(resolveSessionAccess('/access/bot-read/mcp', service('client-id-unknown', 'reviewbot'), botMap, AUDIT)).toMatchObject({ ok: false, status: 403 });
    expect(resolveSessionAccess('/access/bot-read/mcp', service('client-id-one', 'someone-else'), botMap, AUDIT)).toMatchObject({ ok: false, status: 403 });
    expect(resolveSessionAccess('/access/bot-read/mcp', service(), new Map(), AUDIT)).toMatchObject({ ok: false, status: 403 });
  });

  it('passes an Access refusal through with its status and an upper-case code', () => {
    const refusals: Array<[CloudflareAccessRequestResult, number, string]> = [
      [{ ok: false, status: 401, code: 'unauthorized', message: 'no' }, 401, 'UNAUTHORIZED'],
      [{ ok: false, status: 403, code: 'forbidden', message: 'no' }, 403, 'FORBIDDEN'],
      [{ ok: false, status: 500, code: 'misconfigured', message: 'no' }, 500, 'MISCONFIGURED'],
    ];
    for (const [result, status, code] of refusals) {
      expect(resolveSessionAccess('/access/mcp', result, botMap, AUDIT)).toEqual({ ok: false, status, code, message: 'no' });
    }
  });

  it('refuses a path that is not an Access path', () => {
    for (const path of ['/mcp', '/sse', '/access', '/access/bot-admin/mcp']) {
      expect(resolveSessionAccess(path, person, botMap, AUDIT)).toMatchObject({ ok: false, status: 403 });
    }
  });
});

describe('a bot never runs with no call record', () => {
  it.each(['/access/bot-read/mcp', '/access/bot-draft/sse', '/access/bot-decide/mcp'])('refuses %s with 503 AUDIT_UNAVAILABLE when the telemetry database is not bound', (path) => {
    const refusal = { ok: false, status: 503, code: 'AUDIT_UNAVAILABLE' };
    expect(resolveSessionAccess(path, service(), botMap, { auditAvailable: false })).toMatchObject(refusal);
    // A person who runs a bot profile under their own sign-in is a bot call too.
    expect(resolveSessionAccess(path, person, botMap, { auditAvailable: false })).toMatchObject(refusal);
  });

  it('leaves the reviewer profile alone without a call record, as before', () => {
    expect(resolveSessionAccess('/access/mcp', person, botMap, { auditAvailable: false })).toMatchObject({ ok: true });
  });
});

describe('sessionProfile fails closed', () => {
  it('gives bot-read to Access props that hold no profile, and to no props at all', () => {
    expect(sessionProfile({ authMode: 'cloudflare-access', accountId: 'acct_example', email: 'reviewer@example.test' })).toBe('bot-read');
    expect(sessionProfile({ authMode: 'cloudflare-access', identity: 'person' })).toBe('bot-read');
    expect(sessionProfile({})).toBe('bot-read');
    expect(sessionProfile(undefined)).toBe('bot-read');
  });

  it('gives reviewer only to a legacy session or to props that say so', () => {
    expect(sessionProfile(legacyProps('acct_example'))).toBe('reviewer');
    expect(sessionProfile({ authMode: 'legacy' })).toBe('reviewer');
    expect(sessionProfile({ authMode: 'cloudflare-access', profile: 'reviewer', identity: 'person' })).toBe('reviewer');
  });

  it('keeps the profile the props name', () => {
    for (const profile of ['bot-read', 'bot-draft', 'bot-decide'] as const) {
      expect(sessionProfile({ authMode: 'cloudflare-access', profile, identity: 'service-token' })).toBe(profile);
    }
  });

  it('never lets a service token run as reviewer, whatever the props say', () => {
    expect(sessionProfile({ authMode: 'cloudflare-access', profile: 'reviewer', identity: 'service-token' })).toBe('bot-read');
    expect(sessionProfile({ authMode: 'legacy', profile: 'reviewer', identity: 'service-token' })).toBe('bot-read');
    expect(sessionProfile({ authMode: 'cloudflare-access', identity: 'service-token' })).toBe('bot-read');
  });

  it('takes the lowest profile for a path that is not an Access path', () => {
    expect(pathProfile('/access/mcp')).toBe('reviewer');
    expect(pathProfile('/access/bot-decide/mcp')).toBe('bot-decide');
    expect(pathProfile('/mcp')).toBe('bot-read');
  });
});

describe('legacy props', () => {
  it('are the full reviewer profile with no identity, no bot name and no mask', () => {
    expect(legacyProps('acct_example')).toEqual({ authMode: 'legacy', profile: 'reviewer', accountId: 'acct_example' });
    expect(legacyProps(undefined)).toEqual({ authMode: 'legacy', profile: 'reviewer' });
    expect(legacyProps('  ')).toEqual({ authMode: 'legacy', profile: 'reviewer' });
    expect(registrationOptions(legacyProps(), { telemetryBound: true })).toMatchObject({ profile: 'reviewer', maskCredentialsForReviewers: false });
  });
});

describe('telemetryActor', () => {
  it('marks a bot call with the profile and leaves a person alone', () => {
    expect(telemetryActor({ authMode: 'cloudflare-access', profile: 'bot-draft', identity: 'service-token', accountId: 'bot:reviewbot' }, 'operator')).toBe('bot:reviewbot#bot-draft');
    expect(telemetryActor({ authMode: 'cloudflare-access', profile: 'reviewer', identity: 'person', accountId: 'acct_example' }, 'operator')).toBe('acct_example');
  });

  it('marks a person on a bot path and props with no profile', () => {
    expect(telemetryActor({ authMode: 'cloudflare-access', profile: 'bot-read', identity: 'person', accountId: 'acct_example' }, 'operator')).toBe('acct_example#bot-read');
    expect(telemetryActor({ authMode: 'cloudflare-access', accountId: 'acct_example' }, 'operator')).toBe('acct_example#bot-read');
  });

  it('falls back when the props hold no account, and marks that too', () => {
    expect(telemetryActor(legacyProps(), 'operator')).toBe('operator');
    expect(telemetryActor({ authMode: 'cloudflare-access', profile: 'bot-read', identity: 'service-token' }, 'fallback')).toBe('fallback#bot-read');
  });
});

describe('registrationOptions', () => {
  it('hands registerTools the profile, the identity, the actor and the mask flag', () => {
    expect(registrationOptions({ authMode: 'cloudflare-access', profile: 'bot-decide', identity: 'service-token', accountId: 'bot:reviewbot' }, { telemetryBound: true, maskCredentialsForReviewers: '1' })).toEqual({
      profile: 'bot-decide', maskCredentialsForReviewers: true, identity: 'service-token', actor: 'bot:reviewbot#bot-decide', proposalsEnabled: true,
    });
    expect(registrationOptions({ authMode: 'cloudflare-access', profile: 'reviewer', identity: 'person', accountId: 'acct_example' }, { telemetryBound: false })).toEqual({
      profile: 'reviewer', maskCredentialsForReviewers: false, identity: 'person', actor: 'acct_example', proposalsEnabled: false,
    });
  });

  it('takes the mask flag only when it is "1"', () => {
    for (const [flag, expected] of [['1', true], [' 1 ', true], ['0', false], ['', false], [undefined, false]] as const) {
      expect(registrationOptions(legacyProps(), { telemetryBound: true, maskCredentialsForReviewers: flag }).maskCredentialsForReviewers).toBe(expected);
    }
  });

  it('keeps the identity a service token has, and gives bot-read to Access props with no profile', () => {
    expect(registrationOptions({ authMode: 'cloudflare-access', identity: 'service-token' }, { telemetryBound: true })).toMatchObject({ profile: 'bot-read', identity: 'service-token' });
    expect(registrationOptions({ authMode: 'cloudflare-access', accountId: 'acct_example' }, { telemetryBound: true }).profile).toBe('bot-read');
  });
});

// --- What the Worker builds, without the Workers runtime --------------------------------------

const asset = { assetId: 'recAsset', appName: 'Example App', credentials: MARKER, notes: `password: ${MARKER}` };

function deps(extra: Partial<SessionDeps> = {}) {
  const actors: string[] = [];
  const client = {
    getAssetById: vi.fn().mockResolvedValue(asset),
    getVersionById: vi.fn().mockResolvedValue({ versionId: 'recV1', assetId: 'recAsset', reviewStatus: '🏃🏾In Review' }),
    listAssetQueueDetailed: vi.fn().mockResolvedValue({ sortApplied: 'submissionDatetime_desc', items: [asset] }),
  } as unknown as AirtableClient;
  const value: SessionDeps = {
    env: { fallbackActor: undefined },
    getClient: () => client,
    getZendesk: () => null,
    // The comment tools exist only while the comments service is configured.
    getReviewComments: () => ({ listVersion: vi.fn().mockResolvedValue([]) }) as unknown as ReviewCommentsClient,
    getLiveListing: () => ({}),
    getDeveloperDocs: () => ({}),
    // Stands in for enableTelemetry: it registers the three telemetry resources on the server it is given.
    telemetry: (server, actor) => {
      actors.push(actor());
      for (const name of ['usage', 'health', 'activity']) {
        server.resource(`telemetry-${name}`, `telemetry://${name}`, async (uri: URL) => ({ contents: [{ uri: uri.href, text: `password: ${MARKER}` }] }));
      }
    },
    proposals: createMemoryProposalStore(),
    audit: createMemoryAuditStore(),
    ...extra,
  };
  return { value, actors };
}

async function connect(props: SessionProps | undefined, extra: Partial<SessionDeps> = {}) {
  const server = new McpServer({ name: 'test', version: '1.0.0' });
  const built = deps(extra);
  registerSession(server, props, built.value);
  const client = new Client({ name: 'caller', version: '1.0.0' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  const tools = (await client.listTools()).tools.map((tool) => tool.name);
  const resources = (await client.listResources()).resources.map((resource) => resource.name);
  const prompts = (await client.listPrompts().catch(() => ({ prompts: [] }))).prompts.map((prompt) => prompt.name);
  return { client, tools, resources, prompts, actors: built.actors };
}

const botProps = (profile: AccessProfile): SessionProps => {
  const resolved = resolveSessionAccess(`/access/${profile}/mcp`, service(), botMap, AUDIT);
  if (!resolved.ok) throw new Error('setup');
  return resolved.props;
};
const toolsOfClass = (classes: string[]) => Object.keys(TOOL_CLASS).filter((name) => classes.includes(TOOL_CLASS[name]!) && name !== 'app_review_session');

describe('the session the Worker builds for a bot path with a service token', () => {
  it('lists only the tools of the profile, no activity resource, no prompt, and a session answer that names the bot', async () => {
    const session = await connect(botProps('bot-read'));
    expect(session.tools.sort()).toEqual([...toolsOfClass(['read']), 'app_review_session'].sort());
    expect(session.resources).not.toContain('telemetry-activity');
    expect(session.resources).toEqual(expect.arrayContaining(['telemetry-usage', 'telemetry-health']));
    expect(session.prompts).toEqual([]);

    const answer = await session.client.callTool({ name: 'app_review_session', arguments: {} });
    const body = JSON.parse((answer.content as Array<{ text: string }>)[0]!.text);
    expect(body).toMatchObject({ ok: true, profile: 'bot-read', data: { accountId: 'bot:reviewbot', identity: 'service-token', botName: 'reviewbot', onBehalfOf: 'acct_example', authMode: 'cloudflare-access' } });
  });

  it('marks the call record actor with the profile', async () => {
    const session = await connect(botProps('bot-draft'));
    expect(session.actors).toEqual(['bot:reviewbot#bot-draft']);
  });

  it('gives bot-decide the proposal tools and no decision or approval tool', async () => {
    const session = await connect(botProps('bot-decide'));
    expect(session.tools).toEqual(expect.arrayContaining(['app_review_propose_decisions', 'app_review_execute_proposal', 'app_review_get_proposal', 'app_review_list_proposals']));
    for (const name of ['app_review_approve_version', 'app_review_approve_proposal', 'app_review_set_review_status']) expect(session.tools).not.toContain(name);
  });

  it('masks what a tool answers and what a resource answers', async () => {
    const session = await connect(botProps('bot-read'));
    const tool = await session.client.callTool({ name: 'app_review_get_asset', arguments: { asset_id: 'recAsset' } });
    expect(JSON.stringify(tool)).not.toContain(MARKER);
    const resource = await session.client.readResource({ uri: 'telemetry://usage' });
    expect(JSON.stringify(resource)).not.toContain(MARKER);
    expect(JSON.stringify(resource)).toContain('password: [masked]');
  });

  it('masks the resources the Worker registers itself, such as the field map', async () => {
    const read = async (props: SessionProps) => JSON.stringify(await (await connect(props)).client.readResource({ uri: 'app-review://field-map' }));
    expect(await read(botProps('bot-read'))).not.toContain(FIELD_IDS.assets.credentials);
    expect(await read(legacyProps('acct_example'))).toContain(FIELD_IDS.assets.credentials);
  });

  it('never shows a bot the email or name of the reviewer it acts for; the reviewer sees both', async () => {
    const ask = async (props: SessionProps) => {
      const session = await connect(props);
      const answer = await session.client.callTool({ name: 'app_review_session', arguments: {} });
      return (answer.content as Array<{ text: string }>)[0]!.text;
    };
    const name = `password: ${MARKER}`;
    for (const profile of ['bot-read', 'bot-draft', 'bot-decide'] as const) {
      const bot = await ask({ ...botProps(profile), name });
      expect(bot).not.toContain(MARKER);
      expect(bot).not.toContain('reviewer@example.test');
      expect(JSON.parse(bot).data).not.toHaveProperty('email');
      expect(JSON.parse(bot).data).not.toHaveProperty('name');
    }
    const reviewer = await ask({ authMode: 'cloudflare-access', accountId: 'acct_example', email: 'reviewer@example.test', name, profile: 'reviewer', identity: 'person' });
    expect(reviewer).toContain(MARKER);
  });

  it('shows a bot an account id with no email in it: acct_ and 12 hex of the SHA-256', async () => {
    const email = 'oauth:person@example.test';
    const hash = `acct_${createHash('sha256').update(email).digest('hex').slice(0, 12)}`;
    const ask = async (props: SessionProps) => JSON.parse(((await (await connect(props)).client.callTool({ name: 'app_review_session', arguments: {} })).content as Array<{ text: string }>)[0]!.text);
    const bot = await ask({ ...botProps('bot-read'), accountId: email, onBehalfOf: email });
    expect(bot.data.accountId).toBe(hash);
    expect(bot.data.onBehalfOf).toBe(hash);
    expect(JSON.stringify(bot.data.accountId)).not.toContain('@');
    const reviewer = await ask({ authMode: 'cloudflare-access', accountId: email, email: 'person@example.test', profile: 'reviewer', identity: 'person' });
    expect(reviewer.data.accountId).toBe(email);
  });

  it('records a call to a tool outside the profile, and a call whose arguments fail the schema, as refused', async () => {
    const audit = createMemoryAuditStore();
    const session = await connect(botProps('bot-read'), { audit });
    const longName = `app_review_${'x'.repeat(100)}`;
    for (const name of ['app_review_approve_version', longName]) {
      const answer = await session.client.callTool({ name, arguments: { version_id: 'recV1' } });
      expect(answer.isError).toBe(true);
    }
    const invalid = await session.client.callTool({ name: 'app_review_get_asset', arguments: { asset_id: 42 } });
    expect(invalid.isError).toBe(true);
    const refused = audit.rows.filter((row) => row.outcome === 'refused');
    expect(refused.map((row) => [row.tool, row.errorCode])).toEqual([
      ['app_review_approve_version', 'TOOL_NOT_IN_PROFILE'],
      [longName.slice(0, 64), 'TOOL_NOT_IN_PROFILE'],
      ['app_review_get_asset', 'INVALID_ARGUMENTS'],
    ]);
    expect(refused.every((row) => row.actor === 'bot:reviewbot#bot-read' && row.profile === 'bot-read')).toBe(true);
    // The rows count toward the rate limit of the bot account.
    expect(await audit.countSince('bot:reviewbot', new Date(0).toISOString())).toBe(3);
  });

  it.each(['bot-read', 'bot-draft', 'bot-decide'] as const)('%s: records a call to the session tool before it runs, like every other tool', async (profile) => {
    const audit = createMemoryAuditStore();
    const session = await connect(botProps(profile), { audit });
    const answer = await session.client.callTool({ name: 'app_review_session', arguments: {} });
    expect(JSON.parse((answer.content as Array<{ text: string }>)[0]!.text)).toMatchObject({ ok: true, profile });
    expect(audit.rows).toMatchObject([{ tool: 'app_review_session', toolClass: 'read', profile, actor: `bot:reviewbot#${profile}`, outcome: 'ok', errorCode: null }]);
    expect(await audit.countSince('bot:reviewbot', new Date(0).toISOString())).toBe(1);
  });

  it('does not run the session tool for a bot when its call record cannot be written', async () => {
    const audit = createMemoryAuditStore();
    audit.insert = async () => {
      throw new Error('the call record store is down');
    };
    const session = await connect(botProps('bot-read'), { audit });
    const body = JSON.parse(((await session.client.callTool({ name: 'app_review_session', arguments: {} })).content as Array<{ text: string }>)[0]!.text);
    expect(body).toMatchObject({ ok: false, error: { code: 'AUDIT_WRITE_FAILED' } });
    expect(body).not.toHaveProperty('data');
    expect(body).not.toHaveProperty('profile');
  });

  it('counts the session tool toward the rate limit of the bot account', async () => {
    const audit = createMemoryAuditStore();
    const session = await connect(botProps('bot-read'), { audit });
    const call = async () => JSON.parse(((await session.client.callTool({ name: 'app_review_session', arguments: {} })).content as Array<{ text: string }>)[0]!.text);
    for (let made = 0; made < RATE_LIMIT_CALLS; made += 1) expect((await call()).ok).toBe(true);
    expect(await call()).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    expect(audit.rows.filter((row) => row.tool === 'app_review_session')).toHaveLength(RATE_LIMIT_CALLS);
  });

  it('writes no call record for the session tool under the reviewer profile', async () => {
    const audit = createMemoryAuditStore();
    const session = await connect({ authMode: 'cloudflare-access', accountId: 'acct_example', email: 'reviewer@example.test', profile: 'reviewer', identity: 'person' }, { audit });
    const answer = await session.client.callTool({ name: 'app_review_session', arguments: {} });
    expect(JSON.parse((answer.content as Array<{ text: string }>)[0]!.text)).toMatchObject({ ok: true, profile: 'reviewer' });
    expect(audit.rows).toEqual([]);
  });

  it('writes no such row for the reviewer profile', async () => {
    const audit = createMemoryAuditStore();
    const session = await connect({ authMode: 'cloudflare-access', accountId: 'acct_example', email: 'reviewer@example.test', profile: 'reviewer', identity: 'person' }, { audit });
    await session.client.callTool({ name: 'app_review_not_a_tool', arguments: {} });
    expect(audit.rows).toEqual([]);
  });

  it('leaves the proposal tools without a store off, never in memory', async () => {
    const session = await connect(botProps('bot-decide'), { proposals: null, telemetry: null });
    const answer = await session.client.callTool({ name: 'app_review_list_proposals', arguments: {} });
    expect(JSON.parse((answer.content as Array<{ text: string }>)[0]!.text)).toMatchObject({ ok: false, error: { code: 'PROPOSALS_UNAVAILABLE' } });
  });
});

describe('the session the Worker builds for a person on the reviewer path', () => {
  const props = (): SessionProps => {
    const resolved = resolveSessionAccess('/access/mcp', person, botMap, AUDIT);
    if (!resolved.ok) throw new Error('setup');
    return resolved.props;
  };

  it('gets every tool, the activity resource, the prompts and no mark', async () => {
    const session = await connect(props());
    expect(session.tools.sort()).toEqual([...Object.keys(TOOL_CLASS)].sort());
    expect(session.resources).toContain('telemetry-activity');
    expect(session.prompts).toContain('app_review_decision_support');
    expect(session.actors).toEqual(['acct_example']);
    const answer = await session.client.callTool({ name: 'app_review_session', arguments: {} });
    const body = JSON.parse((answer.content as Array<{ text: string }>)[0]!.text);
    expect(body).toMatchObject({ profile: 'reviewer', data: { identity: 'person' } });
    expect(body.data).not.toHaveProperty('botName');
  });

  it('reads the resource unmasked, as before', async () => {
    const session = await connect(props());
    expect(JSON.stringify(await session.client.readResource({ uri: 'telemetry://usage' }))).toContain(MARKER);
  });
});

describe('the session the Worker builds when the props hold no profile', () => {
  it('runs as bot-read, not as reviewer', async () => {
    const session = await connect({ authMode: 'cloudflare-access', accountId: 'acct_example', email: 'reviewer@example.test' });
    expect(session.tools.sort()).toEqual([...toolsOfClass(['read']), 'app_review_session'].sort());
    expect(session.resources).not.toContain('telemetry-activity');
    expect(session.actors).toEqual(['acct_example#bot-read']);
    const answer = await session.client.callTool({ name: 'app_review_session', arguments: {} });
    expect(JSON.parse((answer.content as Array<{ text: string }>)[0]!.text).profile).toBe('bot-read');
  });

  it('runs a service token with the reviewer profile in its props as bot-read', async () => {
    const session = await connect({ authMode: 'cloudflare-access', profile: 'reviewer', identity: 'service-token', accountId: 'bot:reviewbot' });
    expect(session.tools).not.toContain('app_review_approve_version');
    expect(session.actors).toEqual(['bot:reviewbot#bot-read']);
  });

  it('runs a legacy session as the full reviewer profile', async () => {
    const session = await connect(legacyProps('acct_example'));
    expect(session.tools.sort()).toEqual([...Object.keys(TOOL_CLASS)].sort());
    expect(session.actors).toEqual(['acct_example']);
  });
});

// --- A session keeps the profile it started with ----------------------------------------------

describe('session binding', () => {
  const reviewerProps = (): SessionProps => ({ authMode: 'cloudflare-access', accountId: 'acct_example', email: 'reviewer@example.test', profile: 'reviewer', identity: 'person' });
  const botOne = (): SessionProps => ({ authMode: 'cloudflare-access', accountId: 'bot:reviewbot', email: 'reviewer@example.test', profile: 'bot-read', identity: 'service-token', botName: 'reviewbot', onBehalfOf: 'acct_example' });

  it('names the session object as the agents package does, for every path form', () => {
    expect(sessionObjectNames('/access/mcp', 'abc', null)).toEqual(['streamable-http:abc']);
    expect(sessionObjectNames('/access/bot-read/mcp', 'abc', null)).toEqual(['streamable-http:abc']);
    expect(sessionObjectNames('/access/sse/message', null, 'xyz')).toEqual(['sse:xyz']);
    expect(sessionObjectNames('/access/bot-draft/sse', null, 'xyz')).toEqual(['sse:xyz']);
    // A session id in the other carrier is checked too, with the transport of the path.
    expect(sessionObjectNames('/access/bot-draft/sse', 'hdr', 'xyz')).toEqual(['sse:hdr', 'sse:xyz']);
    expect(sessionObjectNames('/access/bot-read/mcp', 'abc', 'q')).toEqual(['streamable-http:abc', 'streamable-http:q']);
    expect(sessionObjectNames('/access/bot-read/mcp/', null, 'q')).toEqual(['streamable-http:q']);
    // A path with the sse segment after mcp still reads as SSE, and a header id on it is bound.
    expect(sessionObjectNames('/access/bot-read/mcp/sse', 'abc', null)).toEqual(['sse:abc']);
    expect(sessionObjectNames('/access/bot-read/sse/message', 'abc', null)).toEqual(['sse:abc']);
    expect(sessionObjectNames('/access/mcp', null, null)).toEqual([]);
    expect(sessionObjectNames('/access/bot-read/sse', null, null)).toEqual([]);
    expect(sessionObjectNames('/access/mcp', '', '')).toEqual([]);
  });

  it('cannot derive a name for a path with no transport, and says so with null', () => {
    expect(sessionObjectNames('/access/bot-read', 'abc', null)).toBeNull();
    expect(sessionObjectNames('/elsewhere', null, 'xyz')).toBeNull();
  });

  it('matches a session with the same profile, identity and account, and a new one', () => {
    expect(sessionBindingMatches(reviewerProps(), { ...reviewerProps() })).toBe(true);
  });

  it('fails closed: props that cannot be read, or hold no profile, never match', () => {
    expect(sessionBindingMatches(undefined, reviewerProps())).toBe(false);
    expect(sessionBindingMatches(null, reviewerProps())).toBe(false);
    expect(sessionBindingMatches({}, reviewerProps())).toBe(false);
    expect(sessionBindingMatches({ accountId: 'acct_example', identity: 'person' }, reviewerProps())).toBe(false);
  });

  it.each([
    ['another profile', { ...reviewerProps(), profile: 'bot-read' as const }],
    ['another identity', { ...reviewerProps(), identity: 'service-token' as const }],
    ['another account', { ...reviewerProps(), accountId: 'acct_other' }],
  ])('does not match %s', (_label, incoming) => {
    expect(sessionBindingMatches(reviewerProps(), incoming)).toBe(false);
  });

  it('does not match a binding that differs only in the identity, or only in the reviewer the bot acts for', () => {
    const person = { ...botOne(), identity: 'person' as const };
    expect(sessionProfile(person)).toBe(sessionProfile(botOne()));
    expect(sessionBindingMatches(botOne(), person)).toBe(false);
    expect(sessionBindingMatches(person, botOne())).toBe(false);
    expect(sessionBindingMatches(botOne(), { ...botOne(), onBehalfOf: 'acct_other' })).toBe(false);
    expect(sessionBindingMatches(botOne(), { ...botOne() })).toBe(true);
  });

  it('does not match a bot session used under another bot name or a higher profile', () => {
    expect(sessionBindingMatches(botOne(), { ...botOne(), botName: 'scout' })).toBe(false);
    expect(sessionBindingMatches(botOne(), { ...botOne(), profile: 'bot-decide' })).toBe(false);
  });

  it('refuses a request with 403 SESSION_PROFILE_MISMATCH for both transports', async () => {
    const readStored = vi.fn(async () => reviewerProps());
    const mismatch = { ok: false, status: 403, code: 'SESSION_PROFILE_MISMATCH' };
    expect(await checkSessionBinding({ pathname: '/access/bot-read/mcp', sessionHeader: 'abc', sessionQuery: null }, botOne(), readStored)).toMatchObject(mismatch);
    expect(readStored).toHaveBeenCalledWith('streamable-http:abc');
    expect(await checkSessionBinding({ pathname: '/access/bot-read/sse/message', sessionHeader: null, sessionQuery: 'xyz' }, botOne(), readStored)).toMatchObject(mismatch);
    expect(readStored).toHaveBeenCalledWith('sse:xyz');
  });

  it('lets a request through that matches, or that starts a session (no session id)', async () => {
    const readStored = vi.fn(async () => botOne());
    expect(await checkSessionBinding({ pathname: '/access/bot-read/mcp', sessionHeader: 'abc', sessionQuery: null }, botOne(), readStored)).toBeNull();
    expect(await checkSessionBinding({ pathname: '/access/bot-read/mcp', sessionHeader: null, sessionQuery: null }, botOne(), readStored)).toBeNull();
    expect(readStored).toHaveBeenCalledTimes(1);
  });

  it('refuses a request that names a session whose props cannot be read: nothing stored, a read that fails, or no profile', async () => {
    const mismatch = { ok: false, status: 403, code: 'SESSION_PROFILE_MISMATCH' };
    const named = { pathname: '/access/mcp', sessionHeader: 'abc', sessionQuery: null };
    expect(await checkSessionBinding(named, reviewerProps(), async () => undefined)).toMatchObject(mismatch);
    expect(await checkSessionBinding(named, reviewerProps(), async () => null)).toMatchObject(mismatch);
    expect(await checkSessionBinding(named, reviewerProps(), async () => ({}))).toMatchObject(mismatch);
    expect(await checkSessionBinding(named, reviewerProps(), async () => { throw new Error('storage down'); })).toMatchObject(mismatch);
    expect(await checkSessionBinding({ pathname: '/access/sse', sessionHeader: null, sessionQuery: 'xyz' }, reviewerProps(), async () => undefined)).toMatchObject(mismatch);
  });

  it('checks the session id of the header and of the query on every path form', async () => {
    const readStored = vi.fn(async () => reviewerProps());
    const mismatch = { ok: false, status: 403, code: 'SESSION_PROFILE_MISMATCH' };
    expect(await checkSessionBinding({ pathname: '/access/bot-read/mcp/sse', sessionHeader: 'abc', sessionQuery: null }, botOne(), readStored)).toMatchObject(mismatch);
    expect(readStored).toHaveBeenCalledWith('sse:abc');
    expect(await checkSessionBinding({ pathname: '/access/bot-read/mcp', sessionHeader: null, sessionQuery: 'q1' }, botOne(), readStored)).toMatchObject(mismatch);
    expect(readStored).toHaveBeenCalledWith('streamable-http:q1');
    expect(await checkSessionBinding({ pathname: '/access/bot-read/sse/message', sessionHeader: 'h1', sessionQuery: null }, botOne(), readStored)).toMatchObject(mismatch);
    // Both carriers: one matching id does not excuse the other.
    const mixed = vi.fn(async (name: string) => (name === 'streamable-http:good' ? botOne() : reviewerProps()));
    expect(await checkSessionBinding({ pathname: '/access/bot-read/mcp', sessionHeader: 'good', sessionQuery: 'other' }, botOne(), mixed)).toMatchObject(mismatch);
    expect(await checkSessionBinding({ pathname: '/access/bot-read/mcp', sessionHeader: 'good', sessionQuery: null }, botOne(), mixed)).toBeNull();
  });

  it('fails closed when a request names a session id and no name can be derived', async () => {
    const readStored = vi.fn(async () => botOne());
    const mismatch = { ok: false, status: 403, code: 'SESSION_PROFILE_MISMATCH' };
    expect(await checkSessionBinding({ pathname: '/access/bot-read', sessionHeader: 'abc', sessionQuery: null }, botOne(), readStored)).toMatchObject(mismatch);
    expect(await checkSessionBinding({ pathname: '/access/bot-read', sessionHeader: null, sessionQuery: 'abc' }, botOne(), readStored)).toMatchObject(mismatch);
    expect(readStored).not.toHaveBeenCalled();
  });

  it('does not read the stored props for a request with no session id', async () => {
    const readStored = vi.fn(async () => undefined);
    expect(await checkSessionBinding({ pathname: '/access/mcp', sessionHeader: null, sessionQuery: null }, reviewerProps(), readStored)).toBeNull();
    expect(readStored).not.toHaveBeenCalled();
  });
});

describe('the switch for the legacy shared-token paths', () => {
  it('knows the paths that use the shared token, and no other', () => {
    for (const path of ['/mcp', '/mcp/', '/mcp/x', '/sse', '/sse/message']) expect(isLegacyTokenPath(path)).toBe(true);
    for (const path of ['/access/mcp', '/access/bot-read/mcp', '/access/sse', '/mcpx', '/ssee', '/', '/health', '/webhooks/airtable/process']) expect(isLegacyTokenPath(path)).toBe(false);
  });

  it('answers 404 on those paths only when the value is off', () => {
    for (const setting of ['off', 'OFF', ' off ']) {
      expect(legacyPathIsOff('/mcp', setting)).toBe(true);
      expect(legacyPathIsOff('/sse', setting)).toBe(true);
      expect(legacyPathIsOff('/access/mcp', setting)).toBe(false);
      expect(legacyPathIsOff('/health', setting)).toBe(false);
    }
  });

  it('keeps today\'s behaviour when the value is unset or anything else', () => {
    for (const setting of [undefined, '', 'on', '0', 'false']) {
      expect(legacyPathIsOff('/mcp', setting)).toBe(false);
      expect(legacyPathIsOff('/sse', setting)).toBe(false);
    }
  });
});
