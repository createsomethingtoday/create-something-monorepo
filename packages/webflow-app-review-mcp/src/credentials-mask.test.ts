import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { describe, expect, it, vi } from 'vitest';

import type { AirtableClient } from './airtable.js';
import { CREDENTIAL_KEYS, MASKED_VALUE, maskCredentialText, maskCredentials, maskToolResult } from './credentials-mask.js';
import { FIELD_IDS } from './schema.js';
import type { AccessProfile } from './profiles.js';
import type { ReviewCommentsClient } from './review-comments.js';
import { registerTools } from './tools.js';

const MARKER = 'S3CRET-MARK-9431';

describe('maskCredentials', () => {
  it('lists the credentials output key and the Airtable field id', () => {
    expect(CREDENTIAL_KEYS).toEqual(['credentials', FIELD_IDS.assets.credentials]);
  });

  it.each(CREDENTIAL_KEYS)('masks a value under %s, in any letter case', (key) => {
    expect(maskCredentials({ [key]: MARKER })).toEqual({ [key]: MASKED_VALUE });
    expect(maskCredentials({ [key.toUpperCase()]: MARKER })).toEqual({ [key.toUpperCase()]: MASKED_VALUE });
  });

  it('walks nested objects and arrays', () => {
    const masked = maskCredentials({
      data: { asset: { credentials: MARKER }, list: [{ a: 1, credentials: MARKER }, [{ credentials: MARKER }]] },
    });
    expect(JSON.stringify(masked)).not.toContain(MARKER);
    expect(masked.data.list[0]).toEqual({ a: 1, credentials: MASKED_VALUE });
  });

  it('turns an empty value into null so a caller can tell that nothing is stored', () => {
    expect(maskCredentials({ credentials: '' })).toEqual({ credentials: null });
    expect(maskCredentials({ credentials: null })).toEqual({ credentials: null });
    expect(maskCredentials({ credentials: undefined })).toEqual({ credentials: null });
  });

  it('masks an object or array value as one present value', () => {
    expect(maskCredentials({ credentials: { user: MARKER } })).toEqual({ credentials: MASKED_VALUE });
  });

  it('leaves every other key and value unchanged', () => {
    const input = { notes: 'plain', count: 2, flag: false, nothing: null, list: ['a', 1], nested: { name: 'x' } };
    expect(maskCredentials(input)).toEqual(input);
    expect(maskCredentials('text')).toBe('text');
    expect(maskCredentials(null)).toBeNull();
  });

  it('does not change its input', () => {
    const input = { credentials: MARKER };
    maskCredentials(input);
    expect(input.credentials).toBe(MARKER);
  });
});

describe('maskToolResult', () => {
  it('masks JSON text and keeps the spacing', () => {
    const pretty = maskToolResult({ content: [{ type: 'text', text: JSON.stringify({ credentials: MARKER }, null, 2) }] });
    expect(pretty.content?.[0]?.text).toBe(JSON.stringify({ credentials: MASKED_VALUE }, null, 2));
    const compact = maskToolResult({ content: [{ type: 'text', text: JSON.stringify({ credentials: MARKER }) }] });
    expect(compact.content?.[0]?.text).toBe(JSON.stringify({ credentials: MASKED_VALUE }));
  });

  it('keeps other result fields and passes non-text and non-JSON items through', () => {
    const result = { isError: true, content: [{ type: 'image', data: 'x' }, { type: 'text', text: 'not json' }] };
    expect(maskToolResult(result)).toEqual(result);
  });
});

const asset = {
  assetId: 'recAsset',
  appName: 'Example App',
  credentials: MARKER,
  notes: `plain note, password: ${MARKER}`,
};
const version = {
  versionId: 'recVersion',
  assetId: 'recAsset',
  versionNumber: 3,
  reviewFeedback: `Log in with password: ${MARKER} and check the scopes.`,
  credentials: MARKER,
  [FIELD_IDS.assets.credentials]: MARKER,
};

function createClient() {
  const known = {
    getAssetById: vi.fn().mockResolvedValue(asset),
    getAssetByAppId: vi.fn().mockResolvedValue(asset),
    getVersionById: vi.fn().mockResolvedValue(version),
    listVersionsForAsset: vi.fn().mockResolvedValue([version]),
    getReviewContext: vi.fn().mockResolvedValue({ versionId: 'recVersion', asset, version }),
    listAssetQueueDetailed: vi.fn().mockResolvedValue({ sortApplied: 'submissionDatetime_desc', items: [asset] }),
  };
  // Any other client method answers with every shape that holds asset or version data, so a tool added
  // later that passes such data through is caught here.
  const everything = { ...asset, asset, version, versions: [version], items: [asset, version], records: [asset, version] };
  return new Proxy(known, {
    get: (target, prop) =>
      prop in target ? target[prop as keyof typeof target] : vi.fn().mockResolvedValue(prop === 'then' ? undefined : everything),
  }) as unknown as AirtableClient;
}

type Handler = (args: Record<string, unknown>) => Promise<{ content: Array<{ text: string }> }>;

function register(options: { profile?: AccessProfile; maskCredentialsForReviewers?: boolean }) {
  const handlers = new Map<string, Handler>();
  const server = {
    tool(name: string, _description: string, _schema: unknown, handler: Handler) {
      handlers.set(name, handler);
    },
  } as unknown as McpServer;
  const client = createClient();
  registerTools(server, () => client, () => ({ email: 'reviewer@example.test' }), () => null, () => ({}) as ReviewCommentsClient, () => ({}), () => ({}), options);
  return handlers;
}

const ARGS = {
  version_id: 'recVersion',
  asset_id: 'recAsset',
  app_id: 'appExample',
  finding_id: 'recFinding',
  exception_item_id: 'recException',
  ticket_id: '123',
  comment_id: 'comment-1',
  query: 'example query',
};

const READ_TOOLS: Array<[string, Record<string, unknown>]> = [
  ['app_review_get_asset', { asset_id: 'recAsset' }],
  ['app_review_get_review_context', { version_id: 'recVersion' }],
  ['app_review_get_version', { version_id: 'recVersion' }],
  ['app_review_list_versions', { asset_id: 'recAsset' }],
  ['app_review_list_queue', {}],
];

describe('credentials never leave under a bot profile', () => {
  it.each(['bot-read', 'bot-draft', 'bot-decide'] as const)('%s: asset and version reads hold no credential value', async (profile) => {
    const handlers = register({ profile });
    for (const [name, args] of READ_TOOLS) {
      const text = (await handlers.get(name)!(args)).content[0]!.text;
      expect(JSON.parse(text).ok, name).toBe(true);
      expect(text, name).not.toContain(MARKER);
    }
    const asset = JSON.parse((await handlers.get('app_review_get_asset')!({ asset_id: 'recAsset' })).content[0]!.text);
    expect(asset.data.asset.credentials).toBe(MASKED_VALUE);
  });

  it.each(['bot-read', 'bot-draft', 'bot-decide'] as const)(
    '%s: no registered tool answers with a credential value, and every answer is JSON',
    async (profile) => {
      const handlers = register({ profile });
      expect(handlers.size).toBeGreaterThan(0);
      for (const [name, handler] of handlers) {
        const text = (await handler(ARGS)).content[0]!.text;
        expect(() => JSON.parse(text), `${name} must answer with JSON, the mask cannot read other text`).not.toThrow();
        expect(text, name).not.toContain(MARKER);
      }
    },
  );

  it('reviewer without the flag still gets the value (behavior before profiles)', async () => {
    const handlers = register({});
    const text = (await handlers.get('app_review_get_asset')!({ asset_id: 'recAsset' })).content[0]!.text;
    expect(text).toContain(MARKER);
  });

  it('reviewer with the flag gets no value', async () => {
    const handlers = register({ maskCredentialsForReviewers: true });
    for (const [name, args] of READ_TOOLS) {
      const text = (await handlers.get(name)!(args)).content[0]!.text;
      expect(text, name).not.toContain(MARKER);
    }
  });
});

describe('call mark for the draft tool', () => {
  it('adds via for a bot profile and nothing for the reviewer', async () => {
    const bot = await register({ profile: 'bot-draft' }).get('app_review_save_draft_feedback')!({ version_id: 'recVersion', review_feedback: 'Draft text' });
    expect(JSON.parse(bot.content[0]!.text).data.via).toBe('bot-draft');
    const person = await register({}).get('app_review_save_draft_feedback')!({ version_id: 'recVersion', review_feedback: 'Draft text' });
    expect(JSON.parse(person.content[0]!.text).data).not.toHaveProperty('via');
  });
});

describe('maskCredentialText', () => {
  it.each(['password', 'passwd', 'pwd', 'passcode', 'pass', 'pin', 'Password', 'PIN'])('hides the value after %s and keeps the label', (label) => {
    expect(maskCredentialText(`${label}: hunter2`)).toBe(`${label}: [masked]`);
    expect(maskCredentialText(`${label}=hunter2`)).toBe(`${label}=[masked]`);
    expect(maskCredentialText(`${label} : hunter2 then more text`)).toBe(`${label} : [masked] then more text`);
    expect(maskCredentialText(`${label}= 1234`)).toBe(`${label}= [masked]`);
  });

  it.each(['api key', 'api-key', 'apikey', 'secret', 'client secret', 'token', 'access token', 'otp', '2fa code', 'API_KEY', 'Access Token'])('hides a value of 6 or more characters after %s', (label) => {
    expect(maskCredentialText(`${label}: Ab3_-.~+/=xyz`)).toBe(`${label}: [masked]`);
    expect(maskCredentialText(`${label}=abcdef`)).toBe(`${label}=[masked]`);
    expect(maskCredentialText(`${label} : abcdef, then text`)).toBe(`${label} : [masked], then text`);
  });

  it('keeps a short value after the secret-type labels', () => {
    expect(maskCredentialText('token: abc12')).toBe('token: abc12');
    expect(maskCredentialText('otp: 123')).toBe('otp: 123');
  });

  it('handles a quoted value and a JSON-like fragment', () => {
    expect(maskCredentialText('password: "my pass phrase" next')).toBe('password: [masked] next');
    expect(maskCredentialText('{"password": "hunter2"}')).toBe('{"password": [masked]}');
  });

  it.each([
    'tokens in URLs are a risk',
    'store the token in memory, not in localStorage',
    'the token is stored in localStorage',
    'password field is not masked',
    'tokens: see section 3',
    'the secret is rotated every week',
    'Pinned the version and passed review',
    'Use bypass: yes only in tests',
    'The API key must be sent in a header',
    'passwords and pins are listed in the credentials field',
  ])('does not change prose: %s', (text) => {
    expect(maskCredentialText(text)).toBe(text);
  });

  it('masks every occurrence and never leaves the marker', () => {
    const text = `a password: ${MARKER}\nb pin=${MARKER} c token: ${MARKER}`;
    expect(maskCredentialText(text)).toBe('a password: [masked]\nb pin=[masked] c token: [masked]');
  });

  it('masks inside nested objects and arrays, but leaves keys, numbers and flags', () => {
    const masked = maskCredentials({ data: { list: [{ note: `password: ${MARKER}` }, [`secret=${MARKER}`]], count: 2, ok: true, key: 'plain' } });
    expect(JSON.stringify(masked)).not.toContain(MARKER);
    expect(masked.data).toMatchObject({ count: 2, ok: true, key: 'plain' });
  });
});

describe('free text in answers under a bot profile', () => {
  const zendesk = {
    getTicketThread: vi.fn().mockResolvedValue({ comments: [{ author: 'developer', body: `Our login is password: ${MARKER}` }] }),
  };
  const reviewComments = {
    listVersion: vi.fn().mockResolvedValue([{ id: 'c1', visibility: 'internal', authorEmail: 'reviewer@example.test', body: `Use pin: ${MARKER}`, editedAt: null }]),
  } as unknown as ReviewCommentsClient;

  function registerWithThread(profile: AccessProfile) {
    const handlers = new Map<string, Handler>();
    const server = { tool: (name: string, _d: string, _s: unknown, handler: Handler) => void handlers.set(name, handler) } as unknown as McpServer;
    const client = createClient();
    (client as unknown as { getVersionById: unknown }).getVersionById = vi.fn().mockResolvedValue({ ...version, zendeskTicketId: '42' });
    registerTools(server, () => client, () => ({ email: 'reviewer@example.test' }), () => zendesk as never, () => reviewComments, () => ({}), () => ({}), { profile });
    return handlers;
  }

  it.each(['bot-read', 'bot-draft', 'bot-decide'] as const)('%s: notes, version feedback and thread comments hold no marker', async (profile) => {
    const handlers = registerWithThread(profile);
    const reads: Array<[string, Record<string, unknown>]> = [
      ['app_review_get_asset', { asset_id: 'recAsset' }],
      ['app_review_get_version', { version_id: 'recVersion' }],
      ['app_review_list_versions', { asset_id: 'recAsset' }],
      ['app_review_get_ticket_thread', { version_id: 'recVersion', include_internal_notes: true }],
    ];
    for (const [name, args] of reads) {
      const text = (await handlers.get(name)!(args)).content[0]!.text;
      expect(JSON.parse(text).ok, `${name}: ${text}`).toBe(true);
      expect(text, name).not.toContain(MARKER);
    }
    const thread = (await handlers.get('app_review_get_ticket_thread')!({ version_id: 'recVersion', include_internal_notes: true })).content[0]!.text;
    expect(thread).toContain('password: [masked]');
    expect(thread).toContain('pin: [masked]');
  });

  it('the reviewer without the flag still reads the text as before', async () => {
    const handlers = registerWithThread('reviewer');
    const text = (await handlers.get('app_review_get_ticket_thread')!({ version_id: 'recVersion', include_internal_notes: true })).content[0]!.text;
    expect(text).toContain(MARKER);
  });
});
