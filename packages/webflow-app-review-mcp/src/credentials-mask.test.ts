import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { describe, expect, it, vi } from 'vitest';

import type { AirtableClient } from './airtable.js';
import { CREDENTIAL_KEYS, MASKED_VALUE, maskCredentials, maskToolResult } from './credentials-mask.js';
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
  notes: 'plain note',
};
const version = {
  versionId: 'recVersion',
  assetId: 'recAsset',
  versionNumber: 3,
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
