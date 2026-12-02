import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { describe, expect, it, vi } from 'vitest';

import { createMemoryAuditStore } from './audit.js';
import type { AirtableClient } from './airtable.js';
import { CREDENTIAL_KEYS, MASKED_VALUE, maskCredentialText, maskCredentials, maskedError, maskResourceResult, maskTextItem, maskToolResult } from './credentials-mask.js';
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
  registerTools(server, () => client, () => ({ email: 'reviewer@example.test' }), () => null, () => ({}) as ReviewCommentsClient, () => ({}), () => ({}), { ...options, audit: createMemoryAuditStore() });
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

describe('maskCredentialText', () => {
  it.each(['password', 'passwd', 'pwd', 'passcode', 'pass', 'pin', 'Password', 'PIN'])('hides the value after %s and keeps the label', (label) => {
    expect(maskCredentialText(`${label}: hunter2`)).toBe(`${label}: [masked]`);
    expect(maskCredentialText(`${label}=hunter2`)).toBe(`${label}=[masked]`);
    expect(maskCredentialText(`${label}= 1234`)).toBe(`${label}= [masked]`);
  });

  // A password label hides a password of several words: the rest of a short line (60 characters or less) goes with it.
  it.each(['password', 'passwd', 'pwd', 'passcode', 'Password'])('%s: hides a short rest of the line, as a password can be several words', (label) => {
    expect(maskCredentialText(`${label} : hunter2 then more text`)).toBe(`${label} : [masked]`);
    expect(maskCredentialText(`${label}: correct horse battery staple\nnext line`)).toBe(`${label}: [masked]\nnext line`);
    expect(maskCredentialText(`${label}: "my pass phrase" next`)).toBe(`${label}: [masked]`);
  });

  it('keeps everything after the first word when the rest of the line is longer than 60 characters', () => {
    const rest = 'then a long explanation that goes on and on for well over sixty characters';
    expect(maskCredentialText(`password: hunter2 ${rest}`)).toBe(`password: [masked] ${rest}`);
  });

  it.each(['pass', 'pin', 'PIN'])('%s: hides only the first word', (label) => {
    expect(maskCredentialText(`${label} : hunter2 then more text`)).toBe(`${label} : [masked] then more text`);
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
    expect(maskCredentialText('password: "my pass phrase" next')).toBe('password: [masked]');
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
    registerTools(server, () => client, () => ({ email: 'reviewer@example.test' }), () => zendesk as never, () => reviewComments, () => ({}), () => ({}), { profile, audit: createMemoryAuditStore() });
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
    // The comment of the developer is withheld whole (private-text.ts). The comment of a reviewer goes through the mask.
    expect(thread).toContain('[withheld from a bot profile: text is present, ');
    expect(thread).not.toContain('Our login is');
    expect(thread).toContain('pin: [masked]');
  });

  it.each(['bot-read', 'bot-draft', 'bot-decide'] as const)('%s: ticket and comment answers hold no marker in a credentials-like key or in password text', async (profile) => {
    const keyed = { testCredentials: MARKER, '🔑Credentials': MARKER, credentials_note: MARKER, text: `password: ${MARKER}`, login: `admin / ${MARKER}` };
    zendesk.getTicketThread.mockResolvedValueOnce({ comments: [{ author: 'developer', body: `Our login is password: ${MARKER}`, ...keyed }], ...keyed });
    (reviewComments.listVersion as ReturnType<typeof vi.fn>).mockResolvedValueOnce([{ id: 'c1', visibility: 'internal', authorEmail: 'reviewer@example.test', body: `credentials: ${MARKER}`, editedAt: null, ...keyed }]);
    const handlers = registerWithThread(profile);
    for (const name of ['app_review_get_ticket_thread', 'app_review_list_comments']) {
      const text = (await handlers.get(name)!({ version_id: 'recVersion', asset_id: 'recAsset', include_internal_notes: true })).content[0]!.text;
      expect(JSON.parse(text).ok, `${name}: ${text}`).toBe(true);
      expect(text, name).not.toContain(MARKER);
    }
  });

  it('the reviewer without the flag still reads the text as before', async () => {
    const handlers = registerWithThread('reviewer');
    const text = (await handlers.get('app_review_get_ticket_thread')!({ version_id: 'recVersion', include_internal_notes: true })).content[0]!.text;
    expect(text).toContain(MARKER);
  });
});

describe('credential keys beyond the field id', () => {
  it.each([
    'credential', 'Credentials', 'testCredentials', 'test_credentials', 'Test Credentials', 'test-credentials', 'credentialsNote', 'credentials_note',
    'credentials note', '🔑Credentials', '🔐 Credentials Note', '🔑 Test Credentials', 'credentials\u200B',
  ])('masks a value under the key %j', (key) => {
    expect(maskCredentials({ [key]: MARKER })).toEqual({ [key]: MASKED_VALUE });
    expect(maskCredentials({ data: [{ [key]: { user: MARKER } }] })).toEqual({ data: [{ [key]: MASKED_VALUE }] });
  });

  // A key that holds the word "credential" is a credentials key, whatever is around it.
  it.each(['credentialsX', 'noncredentials', 'testcredentialsnotes', 'my credentials', 'credentials list'])('masks a value under the key %j (it holds the word credential)', (key) => {
    expect(maskCredentials({ [key]: 'plain' })).toEqual({ [key]: MASKED_VALUE });
  });

  it.each(['credits', 'test'])('leaves the key %j alone', (key) => {
    expect(maskCredentials({ [key]: 'plain' })).toEqual({ [key]: 'plain' });
  });
});

describe('keys that are secret labels', () => {
  it.each(['password', 'Passwd', 'pwd', 'passcode', 'passwort', 'pw', 'pin', 'secret', 'client_secret', 'secretKey', 'secret key', 'api_key', 'apiKey', 'access_token', 'token', 'otp', '2fa_code', '🔑 Password'])(
    'masks a string under the key %j',
    (key) => {
      expect(maskCredentials({ [key]: MARKER })).toEqual({ [key]: MASKED_VALUE });
    },
  );

  it('masks the part after the slash of a value under login, and leaves a value with no pair', () => {
    expect(maskCredentials({ login: `admin / ${MARKER}` })).toEqual({ login: 'admin / [masked]' });
    expect(maskCredentials({ login: 'admin' })).toEqual({ login: 'admin' });
  });

  it('leaves a flag, a number, an empty string and a similar key alone', () => {
    expect(maskCredentials({ pin: true, token: 3, password: '', pass: 'yes', login_url: 'https://example.test' })).toEqual({
      pin: true, token: 3, password: '', pass: 'yes', login_url: 'https://example.test',
    });
  });
});

describe('strings that are JSON', () => {
  it('parses, masks by key and writes again', () => {
    const masked = maskCredentials({ blob: JSON.stringify({ a: 1, testCredentials: MARKER, list: [{ credentials: MARKER }] }) });
    expect(masked.blob).not.toContain(MARKER);
    expect(JSON.parse(masked.blob)).toEqual({ a: 1, testCredentials: MASKED_VALUE, list: [{ credentials: MASKED_VALUE }] });
  });

  it('masks labels inside JSON strings, and JSON inside JSON', () => {
    const inner = JSON.stringify({ note: `password: ${MARKER}`, deeper: JSON.stringify({ credentials: MARKER }) });
    const masked = maskCredentials({ blob: ` ${inner}` });
    expect(masked.blob).not.toContain(MARKER);
  });

  it('keeps JSON that holds nothing to hide as it was written', () => {
    expect(maskCredentials({ a: '[1, 2,  3]', b: '{"x": 1}' })).toEqual({ a: '[1, 2,  3]', b: '{"x": 1}' });
  });

  it('treats text that only starts like JSON as text', () => {
    expect(maskCredentials({ a: `{ not json, password: ${MARKER}` }).a).not.toContain(MARKER);
    expect(maskCredentials({ a: '[draft] fix the scopes' }).a).toBe('[draft] fix the scopes');
  });

  it('hides a structure deeper than any real answer instead of failing open', () => {
    let deep: unknown = { credentials: MARKER, text: `password: ${MARKER}` };
    for (let i = 0; i < 200; i += 1) deep = { next: deep };
    expect(JSON.stringify(maskCredentials(deep))).not.toContain(MARKER);
    const asText = '['.repeat(100_000) + `"password: ${MARKER}"` + ']'.repeat(100_000);
    expect(maskToolResult({ content: [{ type: 'text', text: asText }] }).content?.[0]?.text).not.toContain(MARKER);
  });
});

describe('more labels and separators in free text', () => {
  it.each(['pw', 'passwort', 'creds', 'credentials', 'Passwort', 'PW'])('hides the value after %s and keeps the label', (label) => {
    expect(maskCredentialText(`${label}: hunter2`)).toBe(`${label}: [masked]`);
    // passwort is a password label: a short rest of the line goes too. The others keep the rest.
    const keeps = ['passwort', 'Passwort'].includes(label) ? `${label}=[masked]` : `${label}=[masked] and more`;
    expect(maskCredentialText(`${label}=hunter2 and more`)).toBe(keeps);
  });

  it('hides both parts of a user / secret pair after credentials, creds and password', () => {
    expect(maskCredentialText('credentials: admin / hunter2 then text')).toBe('credentials: [masked] then text');
    expect(maskCredentialText('creds: admin/hunter2')).toBe('creds: [masked]');
    expect(maskCredentialText('password: admin / hunter2')).toBe('password: [masked]');
  });

  it('hides the part after the slash of a login pair and keeps the user name', () => {
    expect(maskCredentialText('login: admin / hunter2 on the test site')).toBe('login: admin / [masked] on the test site');
    expect(maskCredentialText('Login=admin/hunter2')).toBe('Login=admin/[masked]');
    expect(maskCredentialText('login: required before checkout')).toBe('login: required before checkout');
    expect(maskCredentialText('login: admin only')).toBe('login: admin only');
  });

  it.each(['secret_key', 'secret key', 'secret-key', 'SECRET_KEY'])('hides a value of 6 or more characters after %s', (label) => {
    expect(maskCredentialText(`${label}: Ab3_-.~+/=xyz`)).toBe(`${label}: [masked]`);
    expect(maskCredentialText(`${label}: abc12`)).toBe(`${label}: abc12`);
  });

  it.each(['password', 'passwort', 'passwd', 'pwd', 'passcode', 'Password'])('hides the value after "%s is" and "%s -"', (label) => {
    expect(maskCredentialText(`${label} is hunter2 for the test site`)).toBe(`${label} is [masked]`);
    expect(maskCredentialText(`${label} - hunter2`)).toBe(`${label} - [masked]`);
  });

  it('does not take " is " or " - " for the other labels', () => {
    expect(maskCredentialText('pin is stored in the Keychain')).toBe('pin is stored in the Keychain');
    expect(maskCredentialText('token - rotated weekly')).toBe('token - rotated weekly');
    expect(maskCredentialText('secret is rotated')).toBe('secret is rotated');
  });

  it('takes the full-width colon as a separator', () => {
    expect(maskCredentialText(`password\uFF1A${MARKER}`)).toBe('password\uFF1A[masked]');
    expect(maskCredentialText(`token\uFF1A ${MARKER}`)).toBe('token\uFF1A [masked]');
    expect(maskCredentialText(`login\uFF1A admin / ${MARKER}`)).toBe('login\uFF1A admin / [masked]');
  });

  it('sees through zero-width characters inside a label or between label and value', () => {
    expect(maskCredentialText(`pass\u200Bword: ${MARKER}`)).not.toContain(MARKER);
    expect(maskCredentialText(`pass\u200Dword:\u2060 ${MARKER}`)).not.toContain(MARKER);
    expect(maskCredentialText(`api\uFEFFkey=${MARKER}`)).not.toContain(MARKER);
  });

  it('returns text with a zero-width character unchanged when nothing matched', () => {
    expect(maskCredentialText('a family 👩\u200D💻 reviewed it')).toBe('a family 👩\u200D💻 reviewed it');
  });

  it.each([
    'The login page redirects to the dashboard',
    'Use creds from the test account in the notes',
    'The credentials field is empty for this app',
    'Rotating the secret key is documented in the guide',
    'pw manager support is missing on the sign-in screen',
    'Login: required before checkout',
  ])('does not change prose: %s', (text) => {
    expect(maskCredentialText(text)).toBe(text);
  });
});

describe('the rest of a tool result', () => {
  it('masks structuredContent like content', () => {
    const masked = maskToolResult({
      content: [{ type: 'text', text: '{}' }],
      structuredContent: { data: { testCredentials: MARKER, note: `password: ${MARKER}` } },
    });
    expect(JSON.stringify(masked)).not.toContain(MARKER);
    expect(masked.structuredContent).toEqual({ data: { testCredentials: MASKED_VALUE, note: 'password: [masked]' } });
  });

  it('runs the text mask over a text item that is not JSON', () => {
    const masked = maskToolResult({ content: [{ type: 'text', text: `Log in: password: ${MARKER}\nthen go on` }] });
    expect(masked.content?.[0]?.text).toBe('Log in: password: [masked]\nthen go on');
  });

  it('masks the text of an embedded resource and leaves other items', () => {
    const image = { type: 'image', data: 'x' };
    const masked = maskToolResult({ content: [image, { type: 'resource', resource: { uri: 'a://b', text: `pin: ${MARKER}` } }] });
    expect(masked.content?.[0]).toBe(image);
    expect(JSON.stringify(masked)).not.toContain(MARKER);
  });

  it('masks the text of every part of a resource answer', () => {
    const masked = maskResourceResult({ contents: [{ uri: 'a://b', text: JSON.stringify({ credentials: MARKER }) }, { uri: 'a://c', text: `password: ${MARKER}` }, { uri: 'a://d', blob: 'AAAA' }] });
    expect(JSON.stringify(masked)).not.toContain(MARKER);
    expect(masked.contents?.[2]).toEqual({ uri: 'a://d', blob: 'AAAA' });
  });
});

// Fake values, built from parts so that no scanner reads them as a live key.
const X = 'Zq7' + '-fake-' + 'value9';
const FAKE = {
  sk: 'sk-' + 'x'.repeat(24),
  skLive: 'sk_' + 'live_' + 'x'.repeat(24),
  skTest: 'sk_' + 'test_' + 'x'.repeat(24),
  rkLive: 'rk_' + 'live_' + 'x'.repeat(24),
  ghp: 'gh' + 'p_' + 'x'.repeat(30),
  gho: 'gh' + 'o_' + 'x'.repeat(30),
  pat: 'github_' + 'pat_' + 'x'.repeat(30),
  xoxb: 'xox' + 'b-' + '1234567890-' + 'x'.repeat(12),
  xoxp: 'xox' + 'p-' + '1234567890-' + 'x'.repeat(12),
  xoxa: 'xox' + 'a-' + '1234567890-' + 'x'.repeat(12),
  akia: 'AK' + 'IA' + 'X'.repeat(16),
  aiza: 'AI' + 'za' + 'x'.repeat(35),
  jwt: ['ey' + 'J' + 'x'.repeat(12), 'ey' + 'J' + 'y'.repeat(12), 'z'.repeat(14)].join('.'),
};

describe('free-text shapes found by the second review', () => {
  const MASKED = '[masked]';
  it.each([
    ['**Password:** X', `**Password:** ${X}`],
    ['__password__: X', `__password__: ${X}`],
    ['<b>password:</b> X', `<b>password:</b> ${X}`],
    ['<strong>Password</strong>: X', `<strong>Password</strong>: ${X}`],
    ['`password`: X', `\`password\`: ${X}`],
    ['a table row', `| Password | ${X} |`],
    ['a table row with markup', `| **Password** | ${X} |`],
    ['label and value on two lines', `Password\n${X}`],
    ['pass is X', `pass is ${X}`],
    ['pw X', `pw ${X}`],
    ['password for demo is X', `password for demo is ${X}`],
    ['password for the test account: X', `password for the test account: ${X}`],
    ['CLIENT_SECRET=X', `CLIENT_SECRET=${X}`],
    ['STRIPE_SECRET_KEY=X', `STRIPE_SECRET_KEY=${X}`],
    ['API_TOKEN: X', `API_TOKEN: ${X}`],
    ['DB_PASSWD=X', `DB_PASSWD=${X}`],
    ['AWS_SECRET_ACCESS_KEY=X', `AWS_SECRET_ACCESS_KEY=${X}`],
    ['SERVICE_TOKEN_PROD: X', `SERVICE_TOKEN_PROD: ${X}`],
    ['DB_PASSWORD_ADMIN=X', `DB_PASSWORD_ADMIN=${X}`],
    ['URL user information', `https://demo:${X}@host.example.test/path`],
    ['Authorization: Bearer X', `Authorization: Bearer ${X}${X}`],
    ['Bearer X', `send Bearer ${X}${X} in the header`],
    ['Authorization: Basic', `Authorization: Basic ${'dGVzdDp0ZXN0'.repeat(2)}`],
    ['login line pair with a slash', `Test login:\ndemo@example.test / ${X}`],
    ['credentials line pair with a colon', `Credentials\ndemo:${X}`],
    ['account line pair', `Test account\n- demo / ${X}`],
    ['test user line pair', `test user\ndemo: ${X}`],
    ...Object.entries(FAKE).map(([name, value]) => [`the token shape ${name}`, `see ${value} here`] as [string, string]),
    ['a private key block', `-----BEGIN ${'RSA '}PRIVATE KEY-----\nQUJDREVGRw==\nSElKS0w=\n-----END ${'RSA '}PRIVATE KEY-----`],
  ])('masks %s', (_label, text) => {
    const masked = maskCredentialText(text);
    expect(masked).toContain(MASKED);
    for (const secret of [X, ...Object.values(FAKE), 'QUJDREVGRw', 'dGVzdDp0ZXN0']) expect(masked).not.toContain(secret);
  });

  it('keeps the label and the structure around the value', () => {
    expect(maskCredentialText(`**Password:** ${X}`)).toBe('**Password:** [masked]');
    expect(maskCredentialText(`| Password | ${X} |`)).toBe('| Password | [masked] |');
    expect(maskCredentialText(`Password\n${X}`)).toBe('Password\n[masked]');
    expect(maskCredentialText(`https://demo:${X}@host.example.test`)).toBe('https://demo:[masked]@host.example.test');
    expect(maskCredentialText(`Authorization: Bearer ${X}${X}`)).toBe('Authorization: Bearer [masked]');
    expect(maskCredentialText(`Test login:\ndemo@example.test / ${X}`)).toBe('Test login:\ndemo@example.test / [masked]');
  });

  it('masks the same text the same way a second time', () => {
    for (const text of [`**Password:** ${X}`, `Authorization: Bearer ${X}${X}`, `Password\n${X}`, `STRIPE_SECRET_KEY=${X}`]) {
      const once = maskCredentialText(text);
      expect(maskCredentialText(once)).toBe(once);
    }
  });

  it.each([
    'the password field is not masked',
    'token in the URL',
    'we use Bearer authentication',
    'the secret is never sent to the client',
    'pass the id as a query parameter',
    'pw reset flow is broken',
    'The PASSWORD column is hidden in the export',
    'Authorization header is missing from the request',
    'See https://example.test/login for the sign-in page',
    'The test account list is in the sheet\nSee the notes below for more',
    'Password\n\nThe sign-in flow is described below',
    'pwd of the project is documented',
    'a table | Setting | Value |\n| Mode | dark |',
  ])('does not change prose: %s', (text) => {
    expect(maskCredentialText(text)).toBe(text);
  });
});

describe('shapes found by the third review', () => {
  const S = 'Zq7' + '-fake-' + 'value9';
  const gone = (text: string) => {
    const masked = maskCredentialText(text);
    expect(masked, text).toContain('[masked]');
    expect(masked, text).not.toContain(S);
    return masked;
  };

  it.each(['adminPassword', 'testPassword', 'userPass', 'apiToken', 'admin_password', 'db-password', 'clientSecret', 'privateKey', 'userPin', 'stripe_secret_key'])('masks the value after the identifier %s', (label) => {
    gone(`${label}: ${S}`);
    gone(`${label}=${S}`);
    gone(`see ${label} : "${S}" for the site`);
  });

  it('keeps the identifier and the structure', () => {
    expect(maskCredentialText(`adminPassword: ${S}`)).toBe('adminPassword: [masked]');
    expect(maskCredentialText(`a testPassword=${S}\nb: 1`)).toBe('a testPassword=[masked]\nb: 1');
  });

  it.each([
    ['a table header and the next row', `| User | Password |\n| --- | --- |\n| demo | ${S} |`],
    ['a table header and the next row with no rule', `| User | Password |\n| demo | ${S} |`],
    ['a header cell with markup', `| **User** | **Token** |\n|:--|:--|\n| demo | ${S} |`],
    ['a table with no outer pipes', `User | Password\n--- | ---\ndemo | ${S}`],
    ['a label with words in parentheses', `Password (admin): ${S}`],
    ['a label with a dash', `Password \u2014 ${S}`],
    ['a label with an en dash', `Password \u2013 ${S}`],
    ['password was X', `password was ${S}`],
    ['passphrase', `passphrase: ${S}`],
    ['client secret with no separator', `client secret ${S}`],
    ['French', `Mot de passe: ${S}`],
    ['Spanish', `Contrase\u00f1a: ${S}`],
    ['German', `Passwort: ${S}`],
    ['Portuguese', `senha: ${S}`],
    ['a query: auth', `https://example.test/a?auth=${S}`],
    ['a query: token', `https://example.test/a?x=1&token=${S}`],
    ['a query: key', `https://example.test/a?x=1&key=${S}`],
    ['a query: secret', `https://example.test/a?x=1&secret=${S}`],
    ['a query: password', `https://example.test/a?x=1&password=${S}`],
    ['a query: access_token', `https://example.test/a?x=1&access_token=${S}`],
    ['a query: api_key', `https://example.test/a?x=1&api_key=${S}`],
    ['a whsec_ value', `signing ${'whsec' + '_'}${'x'.repeat(24)} here`],
    ['a shpat_ value', `admin ${'shp' + 'at_'}${'x'.repeat(32)} here`],
    ['a Slack webhook address', `post to ${'https://hooks.slack' + '.com/services/'}T00000000/B00000000/${'x'.repeat(24)} now`],
  ])('masks %s', (_label, text) => {
    const masked = maskCredentialText(text);
    expect(masked).toContain('[masked]');
    for (const secret of [S, 'x'.repeat(24), 'xxxxxxxxxxxxxxxx']) expect(masked).not.toContain(secret);
  });

  it('keeps the header row and the other cells of a horizontal table', () => {
    expect(maskCredentialText(`| User | Password |\n| --- | --- |\n| demo | ${S} |`)).toBe('| User | Password |\n| --- | --- |\n| demo | [masked] |');
  });

  it('hides a password of several words to the end of a short line, and keeps the next line', () => {
    expect(maskCredentialText('Password (admin): correct horse battery staple\nNext line stays')).toBe('Password (admin): [masked]\nNext line stays');
    expect(maskCredentialText('Mot de passe: un deux trois')).toBe('Mot de passe: [masked]');
  });

  it('masks a camel-case JSON key by substring, and keeps the descriptors', () => {
    const masked = maskCredentials({ testPassword: S, adminPassword: S, apiToken: S, passphrase: S, authToken: S, 'x-api-key': S, clientSecret: { a: S } });
    expect(JSON.stringify(masked)).not.toContain(S);
    expect(masked).toMatchObject({ testPassword: MASKED_VALUE, passphrase: MASKED_VALUE, clientSecret: { a: MASKED_VALUE } });
    const kept = { tokenType: 'Bearer', tokenEndpoint: 'https://example.test/oauth', passwordPolicy: 'strict', secretRequired: 'yes', tokenExpiresIn: '3600' };
    expect(maskCredentials(kept)).toEqual(kept);
  });

  it('keeps a fetch option in a console script', () => {
    const script = "fetch(path, { headers: {}, credentials: 'same-origin', cache: 'no-store' })";
    expect(maskCredentialText(script)).toBe(script);
  });

  it.each([
    'The test password policy needs 12 characters',
    'Token type: Bearer, as in the OAuth section',
    'passwordPolicy: strict',
    'The api key was rotated last week',
    'See ?page=2&sort=name&limit=50 for the list',
    'Hash the password on the server and never log it',
    'The Contrase\u00f1a field label is translated',
    'https://hooks.example.test/services/abc is a webhook of ours',
    'Table | Name | Description |\n| --- | --- | --- |\n| a | b | c |',
    'The secret santa channel posted a link to client_id=abc12345',
    'userId: abc123456 and sortKey: createdAt',
    'Boarding bypass: yes, compass: north',
    'A password manager is supported',
  ])('does not change prose: %s', (text) => {
    expect(maskCredentialText(text)).toBe(text);
  });
});

describe('shapes found by the fourth review', () => {
  const S = 'Qx4' + '-fake-' + 'secret8';
  const T = 'x'.repeat(24);
  const gone = (text: string, secret = S) => {
    const masked = maskCredentialText(text);
    expect(masked, text).toContain('[masked]');
    expect(masked, text).not.toContain(secret);
    return masked;
  };

  it.each([
    ['password X', `password ${S}`],
    ['Passcode 482913', 'Passcode ' + '4829' + '13'],
    ['pwd with two spaces', `pwd  ${S}`],
  ])('masks a password label and a token with no separator: %s', (_label, text) => {
    const masked = gone(text, text.split(/ +/)[1]);
    expect(masked).toMatch(/^(?:password|Passcode|pwd) +\[masked\]$/);
  });

  it.each([
    ['password -> X', `password -> ${S}`],
    ['password → X', `password → ${S}`],
    ['password | X', `password | ${S}`],
    ['Password | X on a line of its own', `Login\nPassword | ${S}\nNext line`],
  ])('masks an arrow or a pipe after a password label: %s', (_label, text) => {
    gone(text);
  });

  it('keeps the label, the arrow and the pipe', () => {
    expect(maskCredentialText(`password -> ${S}`)).toBe('password -> [masked]');
    expect(maskCredentialText(`password | ${S}`)).toBe('password | [masked]');
  });

  it.each([
    ['a pair in parentheses after a label', `Demo account (demo@example.test / ${S})`],
    ['a pair in parentheses with no spaces', `Test login (demo@example.test/${S})`],
    ['a pipe pair after a label', `Credentials: demo@example.test | ${S}`],
    ['a pair in parentheses after a line', `Use this account:\n(demo@example.test / ${S})`],
    ['a pipe pair after a line', `Test login\ndemo@example.test | ${S}`],
  ])('masks %s', (_label, text) => {
    gone(text);
  });

  it('keeps the user and the brackets of a pair', () => {
    expect(maskCredentialText(`Demo account (demo@example.test / ${S})`)).toBe('Demo account (demo@example.test / [masked])');
    expect(maskCredentialText(`Test login\ndemo@example.test | ${S}`)).toBe('Test login\ndemo@example.test | [masked]');
  });

  it.each([
    ['curl -u', `curl -u demo:${S} https://example.test/api`],
    ['--user', `curl --user demo:${S} https://example.test/api`],
    ['--user= with quotes', `curl --user="demo:${S}" https://example.test/api`],
  ])('masks the part after the colon: %s', (_label, text) => {
    expect(gone(text)).toContain('demo:[masked]');
  });

  it('masks URL user information with an empty user', () => {
    expect(maskCredentialText(`redis://:${S}@cache.example.test:6379`)).toBe('redis://:[masked]@cache.example.test:6379');
  });

  it.each([
    ['Cookie:', `Cookie: session=${S}; theme=dark`],
    ['Set-Cookie:', `Set-Cookie: sid=${S}; Path=/; HttpOnly`],
    ['a header in a curl line', `curl -H "Cookie: sid=${S}" https://example.test`],
  ])('masks the value of a %s header', (_label, text) => {
    gone(text);
  });

  it('keeps the header name and the closing quote', () => {
    expect(maskCredentialText(`Set-Cookie: sid=${S}; Path=/`)).toBe('Set-Cookie: [masked]');
    expect(maskCredentialText(`curl -H "Cookie: sid=${S}" https://example.test`)).toBe('curl -H "Cookie: [masked]" https://example.test');
  });

  it.each([
    ['ya29.', 'ya' + '29.' + T],
    ['SG.', 'S' + 'G.' + T + '.' + T],
    ['npm_', 'np' + 'm_' + T],
  ])('masks a token with the prefix %s', (_label, token) => {
    expect(maskCredentialText(`use ${token} here`)).toBe('use [masked] here');
  });

  it.each([
    ['Polish', `Hasło: ${S}`],
    ['Turkish', `Şifre: ${S}`],
    ['Italian', `parola: ${S}`],
    ['Dutch', `wachtwoord: ${S}`],
    ['Swedish', `lösenord: ${S}`],
    ['Japanese', `パスワード：${S}`],
    ['Chinese (simplified)', `密码: ${S}`],
    ['Chinese (traditional)', `密碼: ${S}`],
    ['Korean', `비밀번호: ${S}`],
    ['Spanish clave', `Clave: ${S}`],
    ['Spanish with words', `Contraseña de prueba: ${S}`],
    ['French with words', `Mot de passe de test: ${S}`],
    ['Portuguese with words', `Senha de teste: ${S}`],
    ['German', `Kennwort: ${S}`],
    ['Russian', `пароль: ${S}`],
    ['three words', `Clave de la cuenta: ${S}`],
  ])('masks a password label in %s', (_label, text) => {
    gone(text);
  });

  it('keeps the words between the label and the separator', () => {
    expect(maskCredentialText(`Contraseña de prueba: ${S}`)).toBe('Contraseña de prueba: [masked]');
  });

  it('masks the JSON keys pass, authorization, cookie, set-cookie and _authToken', () => {
    const masked = maskCredentials({ pass: S, authorization: `Basic ${S}`, cookie: `sid=${S}`, 'set-cookie': [`sid=${S}`], _authToken: S });
    expect(JSON.stringify(masked)).not.toContain(S);
    expect(masked).toEqual({ pass: MASKED_VALUE, authorization: MASKED_VALUE, cookie: MASKED_VALUE, 'set-cookie': [MASKED_VALUE], _authToken: MASKED_VALUE });
    expect(maskTextItem(JSON.stringify({ Authorization: 'Bearer abc', Cookie: 'a=1' }))).not.toMatch(/abc|a=1/);
  });

  it('masks _authToken in an npm config line', () => {
    expect(maskCredentialText(`//registry.example.test/:_authToken=${S}`)).toBe('//registry.example.test/:_authToken=[masked]');
  });

  it('leaves a flag or a result under pass', () => {
    expect(maskCredentials({ pass: 'yes', other: { pass: 'failed' }, list: [{ pass: 'N/A' }] })).toEqual({ pass: 'yes', other: { pass: 'failed' }, list: [{ pass: 'N/A' }] });
  });

  it('leaves tables and URLs that look like the new shapes', () => {
    // A header cell with a pipe: the table mask reads the column, the pipe pattern leaves the header.
    expect(maskCredentialText('Password | Hint\n--- | ---\nabc | def')).toBe('Password | Hint\n--- | ---\n[masked] | def');
    for (const text of [
      '| User | Password |\n| --- | --- |',
      'Test the page at https://demo@example.test/app',
      'Owner: admin@example.test | Role: owner',
      'Password (8 characters or more) must hold a digit',
      'docker run -u 1000 image',
    ]) {
      expect(maskCredentialText(text), text).toBe(text);
    }
  });

  it.each([
    'Passcode screens are not supported',
    'password reset works',
    'pass the test before review',
    'cookie banner is missing',
    'authorization flow fails',
  ])('does not change prose: %s', (text) => {
    expect(maskCredentialText(text)).toBe(text);
  });
});

describe('shapes found by the fifth review', () => {
  const S = 'Rv5' + '-fake-' + 'secret2';
  const LONG = 'abcd' + '1234' + 'efgh' + '5678' + 'ij';
  const T = 'x'.repeat(24);
  const gone = (text: string, secret = S) => {
    const masked = maskCredentialText(text);
    expect(masked, text).toContain('[masked]');
    expect(masked, text).not.toContain(secret);
    return masked;
  };

  it('masks a value after a tab', () => {
    expect(maskCredentialText(`Password\t${S}`)).toBe('Password\t[masked]');
    gone(`user\treviewbot\npassword \t${S}`);
  });

  it.each([
    ['type first', `<input type="password" value="${S}">`, '<input type="password" value="[masked]">'],
    ['value first', `<input value="${S}" type="password" name="pw">`, '<input value="[masked]" type="password" name="pw">'],
    ['single quotes', `<input type='password' value='${S}' />`, `<input type='password' value="[masked]" />`],
  ])('masks the value of a password input: %s', (_label, text, expected) => {
    expect(maskCredentialText(text)).toBe(expected);
  });

  it('leaves the value of an input that is not a password', () => {
    const text = `<input type="text" value="reviewbot"> <input type="passwordless" value="abc">`;
    expect(maskCredentialText(text)).toBe(text);
  });

  it.each([
    ['token', `token ${LONG}`],
    ['secret', `Secret ${LONG}`],
    ['api key', `api key ${LONG}`],
  ])('masks %s and a long token with a digit, with no separator', (_label, text) => {
    gone(text, LONG);
  });

  it('leaves a label and a short token, or a long token with no digit', () => {
    for (const text of ['token abc123', `secret ${'abcdefgh'.repeat(3)}`]) expect(maskCredentialText(text), text).toBe(text);
  });

  it('masks AccountKey in a connection string', () => {
    const key = 'Zm9v' + 'YmFy'.repeat(6) + '==';
    expect(maskCredentialText(`DefaultEndpointsProtocol=https;AccountName=reviewbot;AccountKey=${key};EndpointSuffix=core.example.test`)).toBe(
      'DefaultEndpointsProtocol=https;AccountName=reviewbot;AccountKey=[masked];EndpointSuffix=core.example.test',
    );
  });

  it.each([
    ['glpat-', 'glp' + 'at-' + T],
    ['hf_', 'h' + 'f_' + T],
    ['dop_v1_', 'dop' + '_v1_' + T],
  ])('masks a token with the prefix %s', (_label, token) => {
    expect(maskCredentialText(`use ${token} here`)).toBe('use [masked] here');
  });

  it('leaves a prefix with a short token', () => {
    const text = 'hf_model and glpat-short';
    expect(maskCredentialText(text)).toBe(text);
  });

  it.each([
    ['access code', `Access code: ${S}`],
    ['recovery code', `recovery code: ${S}`],
    ['backup code', `Backup code = ${S}`],
    ['backup codes', `backup codes: ${S}`],
    ['p/w', `p/w: ${S}`],
  ])('masks the label %s', (_label, text) => {
    gone(text);
  });

  it.each([
    'token based sign-in is supported',
    'the secret santa feature',
    'api key rotation is planned',
    'access code field is missing',
  ])('does not change prose: %s', (text) => {
    expect(maskCredentialText(text)).toBe(text);
  });
});

describe('credential keys that hold objects and arrays', () => {
  it('masks every string inside, and keeps numbers, flags and the shape', () => {
    expect(maskCredentials({ password: { value: X, hint: 'a', n: 2, ok: true } })).toEqual({ password: { value: MASKED_VALUE, hint: MASKED_VALUE, n: 2, ok: true } });
    expect(maskCredentials({ pass: [X, [X]] })).toEqual({ pass: [MASKED_VALUE, [MASKED_VALUE]] });
    expect(maskCredentials({ login: { user: 'demo', password: X } })).toEqual({ login: { user: MASKED_VALUE, password: MASKED_VALUE } });
  });

  it.each(['refreshToken', 'refresh_token', 'accessToken', 'access_token', 'clientSecret', 'client_secret', 'privateKey', 'private_key', 'test login', 'testLogin', 'STRIPE_SECRET_KEY'])('masks a string under the key %s', (key) => {
    expect(maskCredentials({ [key]: X })).toEqual({ [key]: MASKED_VALUE });
    expect(maskCredentials({ [key]: { inner: [X] } })).toEqual({ [key]: { inner: [MASKED_VALUE] } });
  });

  it('masks a login that holds a slash pair or a colon pair, and leaves a plain login and a URL', () => {
    expect(maskCredentials({ login: `demo:${X}` })).toEqual({ login: 'demo:[masked]' });
    expect(maskCredentials({ login: `demo / ${X}` })).toEqual({ login: 'demo / [masked]' });
    expect(maskCredentials({ login: 'demo' })).toEqual({ login: 'demo' });
    expect(maskCredentials({ login: 'https://example.test/login' })).toEqual({ login: 'https://example.test/login' });
  });

  it('still leaves pass with a string, a flag and a number', () => {
    expect(maskCredentials({ pass: 'yes', token: 3 })).toEqual({ pass: 'yes', token: 3 });
  });
});

describe('shapes found by the security review of the bot profiles', () => {
  const S = 'Rv6' + '-fake-' + 'secret3';
  const hex = (n: number) => 'ab12'.repeat(Math.ceil(n / 4)).slice(0, n);
  const alnum = (n: number) => 'Ab1Cd2Ef3Gh4'.repeat(Math.ceil(n / 12)).slice(0, n);
  const gone = (text: string, secret = S) => {
    const masked = maskCredentialText(text);
    expect(masked, text).toContain('[masked]');
    expect(masked, text).not.toContain(secret);
    return masked;
  };

  it.each([
    ['PIN code', `PIN code: ${S}`],
    ['PIN', `PIN: ${S}`],
    ['PIN with digits', 'PIN = 48' + '2913'],
    ['TOTP secret', `TOTP secret: ${S}`],
    ['TOTP seed', `TOTP seed = ${S}`],
    ['2FA secret', `2FA secret: ${S}`],
    ['2FA seed', `2FA seed: ${S}`],
    ['2FA code', `2FA code: ${S}`],
    ['OTP', `OTP: ${S}`],
    ['MFA code', `MFA code = ${S}`],
    ['backup code', `Backup code: ${S}`],
  ])('masks the label %s', (_label, text) => {
    gone(text, text.replace(/^[^:=]*[:=]\s*/, ''));
  });

  it('masks the secret after a comma pair and keeps the label', () => {
    const masked = gone(`Credentials: demo@example.test, ${S}`);
    expect(masked.startsWith('Credentials:')).toBe(true);
    gone(`creds = demo@example.test,  ${S} and more`);
  });

  it.each([
    ['Airtable personal access token', 'pat' + alnum(14) + '.' + hex(64)],
    ['Notion secret_', 'secret_' + alnum(43)],
    ['Notion ntn_', 'ntn_' + alnum(46)],
    ['Linear', 'lin_api_' + alnum(36)],
    ['Twilio', 'SK' + hex(32)],
    ['Mailgun', 'key-' + hex(32)],
    ['Discord bot', 'M' + alnum(23) + '.' + alnum(6) + '.' + alnum(30)],
  ])('masks a %s token with no label', (_label, token) => {
    gone(`Use ${token} for the test run`, token);
    gone(token, token);
  });

  it.each([
    'enter the PIN on the device',
    'the OTP flow is broken',
    '2FA is required for admins',
    'use the pattern for a key-value store',
    'a secret_ prefix is a naming convention',
    'the TOTP seed is shown once at setup',
    'MFA code entry fails on the second screen',
    'the credentials, as noted, are in the ticket',
    'the backup code list is on the account page',
    'a token such as pat or lin_api_ is described in the docs',
  ])('does not change prose: %s', (text) => {
    expect(maskCredentialText(text)).toBe(text);
  });
});

describe('shapes added after the second security review', () => {
  const b64 = (n: number) => 'Ab1-Cd2_Ef3Gh4'.repeat(Math.ceil(n / 14)).slice(0, n);
  const gone = (text: string, secret: string) => {
    const masked = maskCredentialText(text);
    expect(masked, text).toContain('[masked]');
    expect(masked, text).not.toContain(secret);
    return masked;
  };

  it.each([
    ['Figma', 'figd' + '_' + b64(40)],
    ['Atlassian', 'ATA' + 'TT' + b64(50)],
    ['GitLab runner', 'glrt' + '-' + b64(20)],
  ])('masks a %s token with no label', (_label, token) => {
    gone(`Use ${token} for the test run`, token);
    gone(token, token);
  });

  it.each([
    ['Figma, 39 characters', 'figd' + '_' + b64(39)],
    ['Atlassian, 49 characters', 'ATA' + 'TT' + b64(49)],
    ['GitLab runner, 19 characters', 'glrt' + '-' + b64(19)],
  ])('keeps a %s token that is too short', (_label, token) => {
    expect(maskCredentialText(`Use ${token} here`)).toBe(`Use ${token} here`);
  });

  it.each([
    ['pass phrase', 'Pass phrase: hunter-two-fake'],
    ['security answer', 'Security answer: blue-fake-dog'],
    ['security answer with is', 'security answer is blue-fake-dog'],
  ])('masks the label %s', (_label, text) => {
    const masked = maskCredentialText(text);
    expect(masked).toContain('[masked]');
    expect(masked).not.toMatch(/hunter|blue-fake/);
  });

  it.each(['sig', 'signature', 'X-Amz-Signature'])('masks the value of a signed URL key %s of 16 characters and keeps the key', (key) => {
    const value = 'a1b2c3d4e5f6a7b8';
    const masked = maskCredentialText(`https://files.example.test/a.png?x=1&${key}=${value}&y=2`);
    expect(masked).toContain(`${key}=[masked]`);
    expect(masked).not.toContain(value);
    expect(masked).toContain('&y=2');
  });

  it('masks a token, api_key and key value of 16 characters in a URL and keeps the key', () => {
    for (const key of ['token', 'access_token', 'api_key', 'apikey', 'key']) {
      const masked = maskCredentialText(`https://api.example.test/v1?${key}=a1b2c3d4e5f6a7b8`);
      expect(masked).toBe(`https://api.example.test/v1?${key}=[masked]`);
    }
  });

  it.each([
    'https://site.example.test/page?key=home',
    'https://site.example.test/page?token=1&tab=2',
    'https://site.example.test/page?sig=ok',
    'https://site.example.test/page?signature=short#top',
  ])('does not change the URL %s', (url) => {
    expect(maskCredentialText(url)).toBe(url);
  });

  it.each([
    'The figd prefix and the ATATT prefix are named in the guide.',
    'A runner token starts with glrt in the docs, with nothing after it.',
    'The pass phrase field is a text box on the sign-up form.',
    'Please add a security answer field to the form mockup.',
    'The signature in the PDF was drawn by the creator and the sig line is blank.',
  ])('does not change prose: %s', (text) => {
    expect(maskCredentialText(text)).toBe(text);
  });
});

describe('shapes added after the third security review', () => {
  // Fake values, built from parts so that no scanner reads a real secret in the source.
  const body = (length: number) => 'aB3'.repeat(Math.ceil(length / 3)).slice(0, length);

  it.each([
    ['a PyPI token', 'pypi' + '-' + body(50), 'pypi-'],
    ['a Docker personal access token', 'dckr' + '_pat_' + body(20), 'dckr_pat_'],
    ['an AWS temporary key id', 'ASI' + 'A' + 'ABCDEFGH12345678', 'ASIA'],
  ])('masks %s with no label', (_label, token, prefix) => {
    expect(maskCredentialText(`Use ${token} in the script.`)).toBe('Use [masked] in the script.');
    expect(maskCredentialText(`Use ${token} in the script.`)).not.toContain(prefix);
  });

  it.each([
    'pypi-' + 'a'.repeat(49),
    'dckr_pat_' + 'a'.repeat(19),
    'ASIA' + 'ABCDEFGH1234567',
  ])('keeps a prefix that is too short: %s', (text) => {
    expect(maskCredentialText(text)).toBe(text);
  });

  it('masks the value of X-Goog-Signature of 16 characters and keeps the key and a short value', () => {
    expect(maskCredentialText('https://files.example.test/a.png?X-Goog-Signature=a1b2c3d4e5f6a7b8&y=2')).toBe('https://files.example.test/a.png?X-Goog-Signature=[masked]&y=2');
    const short = 'https://files.example.test/a.png?X-Goog-Signature=ok';
    expect(maskCredentialText(short)).toBe(short);
  });

  it.each([
    ['pass code: ' + 'hunter' + '2xyz', 'pass code: [masked]'],
    ['Passkey = ' + 'blue' + '-fake-77', 'Passkey = [masked]'],
    ['passkey is ' + 'hunter' + '2x', 'passkey is [masked]'],
  ])('masks the labels pass code and passkey: %s', (text, expected) => {
    expect(maskCredentialText(text)).toBe(expected);
  });

  it('masks "password is X" and keeps a plain word after "is" or "was"', () => {
    expect(maskCredentialText('The password is ' + 'hunter' + '2x for the demo.')).toContain('password is [masked]');
    expect(maskCredentialText('password was ' + 'hunter' + '2x')).toBe('password was [masked]');
    expect(maskCredentialText('password is stored123')).toBe('password is [masked]');
    for (const word of ['stored', 'saved', 'kept', 'shown', 'visible', 'hidden', 'shared', 'used', 'checked', 'logged', 'exposed', 'sent', 'known', 'given', 'entered']) {
      const text = `The password is ${word} in the app, and the pass is ${word} too.`;
      expect(maskCredentialText(text)).toBe(text);
    }
  });

  it('still masks a value when a separator follows the plain word', () => {
    const secret = 'Zx9' + 'q'.repeat(9) + '!7';
    for (const text of [`The password is given: ${secret}`, `password is stored = ${secret}`, `Password was sent: ${secret}`]) {
      expect(maskCredentialText(text)).not.toContain(secret);
    }
    expect(maskCredentialText('We state that no password is stored.')).toBe('We state that no password is stored.');
  });

  it('masks the body of a private key whose line ends are written as text', () => {
    const body = 'MIIEvQ' + 'A1b2C3d4'.repeat(12);
    const text = `{"note": "-----BEGIN PRIVATE KEY-----\\n${body}\\n${body}\\n-----END PRIVATE KEY-----\\n"}`;
    expect(maskCredentialText(text)).not.toContain(body);
  });

  it.each([
    'We state that no password is stored.',
    'The password was shown to the reviewer once.',
    'Sign in with a passkey or a pass code sent by email.',
    'The X-Goog-Signature header is checked by the server, and ASIA is a region name.',
    'A pypi package and a dckr tool are named here.',
  ])('does not change prose: %s', (text) => {
    expect(maskCredentialText(text)).toBe(text);
  });
});

describe('a value after a lead word and a linking phrase', () => {
  const V = 'Zq7pLm2xV9';
  const long = ' and then a long explanation that goes on for well over sixty characters in total';
  it.each([
    `password is given: ${V}`,
    `password is given: ${V}${long}`,
    `password is given:\n${V}`,
    `password is given:\n\n  ${V}\nnext line`,
    `password given - ${V}`,
    `password sent -> ${V}`,
    `password provided: ${V}`,
    `the password is as follows: ${V}`,
    `pass is given: ${V}`,
    `pass is given: ${V}${long}`,
    `password given => ${V}`,
    `password set to: ${V}`,
    `password is given \u2014 ${V}`,
    `**Password is given:** ${V}`,
    `pwd given is ${V}`,
    `passphrase provided below: ${V}`,
    `The password is stored: ${V}`,
    `{"note": "password is given: ${V}"}`,
  ])('hides the value in %j', (text) => {
    const masked = maskCredentialText(text);
    expect(masked).not.toContain(V);
    expect(masked).toContain('[masked]');
    expect(maskCredentialText(masked)).toBe(masked);
  });

  it('keeps the lead word and the linking phrase', () => {
    expect(maskCredentialText(`password is given: ${V}`)).toBe('password is given: [masked]');
    expect(maskCredentialText(`password given - ${V}`)).toBe('password given - [masked]');
    expect(maskCredentialText(`password sent -> ${V}`)).toBe('password sent -> [masked]');
    expect(maskCredentialText(`password provided: ${V}`)).toBe('password provided: [masked]');
    expect(maskCredentialText(`the password is as follows: ${V}`)).toBe('the password is as follows: [masked]');
    expect(maskCredentialText(`pass is given: ${V}`)).toBe('pass is given: [masked]');
    expect(maskCredentialText(`password is given:\n${V}\nnext`)).toBe('password is given:\n[masked]\nnext');
  });

  it('masks the value of a note inside JSON text and keeps the JSON valid', () => {
    const masked = maskTextItem(JSON.stringify({ note: `password is given: ${V}`, other: 'x' }));
    expect(masked).not.toContain(V);
    expect(JSON.parse(masked)).toEqual({ note: 'password is given: [masked]', other: 'x' });
  });

  it.each([
    'The password field is required.',
    'The password is not shown to the reviewer.',
    'The password reset email arrives within a minute.',
    'A password manager is supported, and the password policy is documented.',
  ])('keeps the meaning of the sentence: %s', (text) => {
    expect(maskCredentialText(text)).toBe(text);
  });

  it('may hide more than the value when the line is prose with a separator', () => {
    expect(maskCredentialText('password is stored: hashed with bcrypt')).not.toContain('bcrypt');
  });
});

describe('a private key block', () => {
  const B = 'MIIEvQ' + 'A1b2C3d4'.repeat(6);
  const BEGIN = '-----BEGIN ' + 'PRIVATE KEY-----';
  const END = '-----END ' + 'PRIVATE KEY-----';
  it.each([
    ['real newlines', `${BEGIN}\n${B}\n${B}\n${END}`],
    ['literal \\n', `${BEGIN}\\n${B}\\n${B}\\n${END}`],
    ['<br>', `${BEGIN}<br>${B}<br>${B}<br>${END}`],
    ['<br/>', `${BEGIN}<br/>${B}<br/>${B}<br/>${END}`],
    ['quoted mail', `> ${BEGIN}\n> ${B}\n> ${B}\n> ${END}`],
    ['header lines', `${BEGIN}\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,0123456789ABCDEF\n\n${B}\n${END}`],
    ['a dash in the body', `${BEGIN}\n${B}-${B}\n${B}\n${END}`],
    ['\\r\\n', `${BEGIN}\\r\\n${B}\\r\\n${END}`],
    ['no END line', `${BEGIN}\n${B}\n> ${B}-${B}`],
  ])('is hidden with %s', (_label, text) => {
    const masked = maskCredentialText(`before ${text}`);
    expect(masked).not.toContain(B);
    expect(masked).not.toContain('Proc-Type');
    expect(masked).not.toContain('DEK-Info');
    expect(masked).toMatch(/^before (> )?\[masked\]/);
  });

  it('keeps the text after the END line and masks a second block', () => {
    expect(maskCredentialText(`${BEGIN}<br>${B}<br>${END} after ${BEGIN}\n${B}\n${END}!`)).toBe('[masked] after [masked]!');
  });
});

describe('maskedError', () => {
  const V = 'Zq7pLm2xV9';
  it('masks message, stack, body, details and the other own strings, and keeps the type and code', () => {
    class ApiError extends Error {
      code = 'E_API';
      body = `password: ${V}`;
      details = { note: `pin: ${V}` };
    }
    const error = new ApiError(`password: ${V}`);
    const copy = maskedError(error) as ApiError;
    expect(copy).toBeInstanceOf(ApiError);
    expect(copy.code).toBe('E_API');
    expect(JSON.stringify([copy.message, copy.stack, copy.body, copy.details])).not.toContain(V);
    expect(error.body).toContain(V);
  });

  it('survives a cycle in cause and in errors', () => {
    const a = new Error(`password: ${V}`);
    const b = new Error(`token: ${V}${V}`, { cause: a });
    (a as Error & { cause?: unknown }).cause = b;
    const copy = maskedError(a);
    expect(copy.message).not.toContain(V);
    expect((copy.cause as Error).message).not.toContain(V);
    const agg = new AggregateError([a, `secret=${V}${V}`], `pin: ${V}`);
    (agg.errors as unknown[]).push(agg);
    const copyAgg = maskedError(agg) as AggregateError;
    expect(copyAgg.message).not.toContain(V);
    expect((copyAgg.errors[0] as Error).message).not.toContain(V);
    expect(String(copyAgg.errors[1])).not.toContain(V);
  });

  it('stops a very long cause chain', () => {
    let error = new Error(`password: ${V}`);
    for (let i = 0; i < 500; i += 1) error = new Error(`e${i}`, { cause: error });
    expect(() => maskedError(error)).not.toThrow();
  });

  it('turns a value that is not an error into a masked error', () => {
    expect(maskedError(`password: ${V}`).message).toBe('password: [masked]');
  });
});

describe('gaps of the third safety pass', () => {
  const V = 'Zq7mK2vXw9Lp';

  it('gap 1: masks a plural label, and keeps prose about passwords', () => {
    expect(maskCredentialText(`Passwords: ${V}`)).not.toContain(V);
    expect(maskCredentialText('Passwords are stored hashed')).toBe('Passwords are stored hashed');
  });

  it('gap 2: masks a value after a no-break space, and keeps prose around it', () => {
    expect(maskCredentialText(`Password ${V}`)).not.toContain(V);
    expect(maskCredentialText(`Password: ${V}`)).not.toContain(V);
    expect(maskCredentialText('Password policy applies')).toBe('Password policy applies');
  });

  it('gap 3: masks a label that holds a Cyrillic look-alike letter, and keeps Cyrillic prose', () => {
    expect(maskCredentialText(`pаssword: ${V}`)).not.toContain(V);
    expect(maskCredentialText('Привет, это обычный текст')).toBe('Привет, это обычный текст');
  });

  it('gap 4: masks Basic and base64 text with no label, and keeps prose', () => {
    expect(maskCredentialText(`Basic ${V}`)).not.toContain(V);
    expect(maskCredentialText(`Basic ${V}==`)).not.toContain(V);
    expect(maskCredentialText('Basic plan')).toBe('Basic plan');
    expect(maskCredentialText('Basic authentication is supported')).toBe('Basic authentication is supported');
  });

  it.each(['name', 'key', 'label', 'field'])('gap 5: masks the value of a pair whose %s is a secret label', (nameKey) => {
    for (const label of ['password', 'Password', 'api_key']) {
      const pair = { [nameKey]: label, value: V };
      expect(JSON.stringify(maskCredentials(pair))).not.toContain(V);
      expect(maskCredentialText(JSON.stringify(pair))).not.toContain(V);
    }
    const other = { [nameKey]: 'title', value: V };
    expect(maskCredentials(other)).toEqual(other);
    expect(maskCredentials({ [nameKey]: 'Password policy', value: 'strong' })).toEqual({ [nameKey]: 'Password policy', value: 'strong' });
  });

  it.each(['pass_code', 'session', 'jwt', 'cookies', 'creds'])('gap 6: masks a value under the key %s', (key) => {
    expect(maskCredentials({ [key]: V })).toEqual({ [key]: MASKED_VALUE });
    expect(maskCredentials({ [key]: [{ a: V }] })).toEqual({ [key]: [{ a: MASKED_VALUE }] });
  });

  it('gap 6: masks the bare key "key" only when the value has the shape of a token', () => {
    expect(maskCredentials({ key: `${V}${V}` })).toEqual({ key: MASKED_VALUE });
    expect(maskCredentials({ key: 'primary' })).toEqual({ key: 'primary' });
    expect(maskCredentials({ key: 'session notes' })).toEqual({ key: 'session notes' });
    expect(maskCredentials({ notes: 'session notes' })).toEqual({ notes: 'session notes' });
  });

  it.each(['code', 'session', 'sid', 'jwt', 'bearer'])('gap 7: masks the query value under %s', (key) => {
    expect(maskCredentialText(`https://app.example.test/cb?x=1&${key}=${V}&y=2`)).not.toContain(V);
    expect(maskCredentialText(`https://app.example.test/cb?${key}=${V}`)).toContain(`?${key}=[masked]`);
    expect(maskCredentialText(`https://app.example.test/cb?${key}=short1`)).toBe(`https://app.example.test/cb?${key}=short1`);
    expect(maskCredentialText(`https://app.example.test/cb?${key}=onlyletterswords`)).toBe(`https://app.example.test/cb?${key}=onlyletterswords`);
  });

  it('gap 7: keeps prose near the same words', () => {
    expect(maskCredentialText('the code of conduct and session notes')).toBe('the code of conduct and session notes');
  });

  it('gap 8: masks the text fields of a resource_link, and the strings of other non-text items', () => {
    const link = { type: 'resource_link', uri: `https://a.example.test/x?token=${V}`, name: `password: ${V}`, title: `pwd: ${V}`, description: `Password: ${V}`, mimeType: 'text/plain' };
    const out = maskToolResult({ content: [link] }).content?.[0] as Record<string, string>;
    expect(JSON.stringify(out)).not.toContain(V);
    expect(out.mimeType).toBe('text/plain');
    const image = { type: 'image', data: `password: ${V}`, mimeType: 'image/png', note: `password: ${V}` };
    const kept = maskToolResult({ content: [image] }).content?.[0] as Record<string, string>;
    expect(kept.data).toBe(image.data);
    expect(kept.note).not.toContain(V);
    const plain = { type: 'resource_link', uri: 'https://a.example.test/docs', name: 'Docs', description: 'Basic plan' };
    expect(maskToolResult({ content: [plain] }).content?.[0]).toEqual(plain);
  });

  it('gap 9: masks "pass" and a value in the text of a value that is not an Error', () => {
    expect(maskedError({ toString: () => `obj pass ${V}` }).message).not.toContain(V);
    expect(maskedError({ toString: () => 'obj pass the review' }).message).toBe('obj pass the review');
    expect(maskedError({ toString: () => 'did not pass 2024' }).message).toBe('did not pass 2024');
  });
});

describe('shapes found by the fourth safety pass', () => {
  // A made-up value: 12 characters, letters and digits, no known prefix.
  const VALUE = 'Zq9xK2mP7vL4';

  it.each([
    // labels in other languages and short forms
    `Heslo: ${VALUE}`, `Jelszó: ${VALUE}`, `Salasana: ${VALUE}`, `Mdp: ${VALUE}`, `Psw: ${VALUE}`, `Pswd: ${VALUE}`, `Passw: ${VALUE}`,
    `Adgangskode: ${VALUE}`, `Kodeord: ${VALUE}`, `Lozinka: ${VALUE}`, `Kata sandi: ${VALUE}`, `Mật khẩu: ${VALUE}`,
    `كلمة المرور: ${VALUE}`, `סיסמה: ${VALUE}`, `รหัสผ่าน: ${VALUE}`, `Парола: ${VALUE}`,
    // characters that show nothing, inside the label
    `Pass­word: ${VALUE}`, `Pass‎word: ${VALUE}`, `Pass⁡word: ${VALUE}`, `Pass͏word: ${VALUE}`, `Pass᠎word: ${VALUE}`, `Pass⁢word: ${VALUE}`,
    // look-alike letters, other forms of a letter, an accent, a digit for a letter
    `Ｐａｓｓｗｏｒｄ: ${VALUE}`, `\u{1D40F}\u{1D41A}\u{1D42C}\u{1D42C}\u{1D430}\u{1D428}\u{1D42B}\u{1D41D}: ${VALUE}`, `Passwοrd: ${VALUE}`, `Passw0rd: ${VALUE}`, `Pasśword: ${VALUE}`,
    `Pasśword: ${VALUE}`, `P@ssword: ${VALUE}`,
    // HTML character references
    `Pass&#119;ord: ${VALUE}`, `Pass&#x77;ord: ${VALUE}`, `Password&#58; ${VALUE}`, `Password&colon; ${VALUE}`, `Password&nbsp;: ${VALUE}`, `Pass&shy;word: ${VALUE}`,
    // HTML cells and blocks
    `<td>Password</td><td>${VALUE}</td>`, `<tr><th>Password</th><td>${VALUE}</td></tr>`, `<dt>Password</dt><dd>${VALUE}</dd>`,
    `<strong>Password</strong><br>${VALUE}`, `<li>Password<br>${VALUE}</li>`, `<p>Password</p><p>${VALUE}</p>`, `<td class="k">Password</td><td class="v">${VALUE}</td>`,
    `<table><tr><th>User</th><th>Password</th></tr><tr><td>demo</td><td>${VALUE}</td></tr></table>`,
    `<table><tr><td>User</td><td>Password</td></tr><tr><td>demo</td><td>${VALUE}</td></tr><tr><td>admin</td><td>${VALUE}9</td></tr></table>`,
    // more separators, and the value first
    `Password ➜ ${VALUE}`, `Password » ${VALUE}`, `Password ... ${VALUE}`, `Password => ${VALUE}`, `${VALUE} is the password`, `${VALUE} is the test password`, `${VALUE} (password)`,
    // an address and a value
    `Login: demo@example.test, ${VALUE}`, `Test account: demo@example.test, ${VALUE}`, `demo@example.test - ${VALUE}`, `demo@example.test : ${VALUE}`,
    `demo@example.test:${VALUE}`, `(demo@example.test, ${VALUE})`, `demo@example.test → ${VALUE}`, `Login demo@example.test ${VALUE}`,
    `Access: demo@example.test // ${VALUE}`, `Credentials are demo@example.test and ${VALUE}`, `Test user demo@example.test (code ${VALUE})`,
    `demo@example.test with password ${VALUE}`,
    // query strings and paths
    `https://a.test/x?passw=${VALUE}`, `https://a.test/x?pass=${VALUE}`, `https://a.test/x?pw=${VALUE}`, `https://a.test/x?p=${VALUE}`, `https://a.test/x?access=${VALUE}`,
    `https://a.test/x?auth%3D${VALUE}`, `https://a.test/x?a=1%26token%3d${VALUE}`, `https://a.test/x?a=1&amp;token=${VALUE}`, `https://a.test/login/${VALUE}`, `https://a.test/reset/${VALUE}`,
  ])('hides the value in %j', (text) => {
    expect(maskCredentialText(text)).not.toContain(VALUE);
    expect(maskCredentials({ note: text }).note).not.toContain(VALUE);
  });

  // A second made-up value: one digit and one symbol, the shape of a password that a person types.
  const TYPED = 'Welcome1!';
  it.each([
    `The password for rev@example.test is ${TYPED}`, `the pw for rev@example.test is ${TYPED}`, `Reviewer password (temp) ${TYPED}`,
    `The demo user's password has been set to ${TYPED}`, `API key for testing: ${TYPED}`, `License key: ${TYPED}`, `Invite code: ${TYPED}`,
    `https://a.test/login?e=a@b.test&p=${TYPED}`, `https://a.test/x?s=${TYPED}`, `https://a.test/x?ott=${TYPED}`, `email rev@example.test, secret ${TYPED}`,
    `Cred: ${TYPED}`, `password hint: ${TYPED}`, `Password (case-sensitive): ${TYPED}`,
  ])('hides a typed password in %j', (text) => {
    expect(maskCredentialText(text)).not.toContain('Welcome1');
  });

  it.each([{ auth: TYPED }, { auth_code: TYPED }, { totp: TYPED }, { bearer: TYPED }, { licenseKey: TYPED }, { inviteCode: TYPED }, { magicLink: TYPED }, { recovery: TYPED }])(
    'hides the value under the key of %j',
    (record) => {
      expect(JSON.stringify(maskCredentials(record))).not.toContain('Welcome1');
    },
  );

  it.each([
    'Open https://a.test/list?p=2&s=shoes to see page 2.', 'The API key for testing is stored in the vault.', 'The license key is sent by email.',
    'Use the invite code from the email.',
  ])('leaves %j as it is', (text) => {
    expect(maskCredentialText(text)).toBe(text);
  });

  it.each([{ author: 'Sam Reviewer' }, { authorized: true }, { recovery_email_sent: true }, { tokens_used: 42 }])('keeps the plain value under the key of %j', (record) => {
    expect(maskCredentials(record)).toEqual(record);
  });

  // A third made-up value: a plain word with no digit and no symbol.
  const WORD = 'sunshinecat';
  it.each([
    `Sign in with demo/${WORD}`, `Log in as rev with ${WORD}`, `Log in as rev with the password ${WORD}`, `The sign in code is ${WORD}`,
    `We reset the password to ${WORD}`, `Credentials\n\nrev@example.test\n\n${WORD}`, `Test credentials: rev@example.test and ${WORD}`,
    `Test credentials: rev@example.test; ${WORD}`, `Test credentials: rev@example.test // ${WORD}`, `Test credentials: rev@example.test + ${WORD}`,
  ])('hides a plain-word password in %j', (text) => {
    expect(maskCredentialText(text)).not.toContain(WORD);
  });

  it.each([
    'Sign in to the dashboard and open the Apps panel.', 'The login page loads in two seconds.', 'Sign in with your Webflow account.',
    'The password is [masked] and the next step is the Apps panel.', 'Reset the panel to its first state.',
    'Write to rev@example.test and include the name of the app.',
  ])('leaves the sentence %j as it is', (text) => {
    expect(maskCredentialText(text)).toBe(text);
  });

  it('hides a plain word after an address and a comma only with an intro word', () => {
    expect(maskCredentialText('Login: demo@example.test, correcthorse')).toBe('Login: demo@example.test, [masked]');
    expect(maskCredentialText('Write to help@example.test, weekdays only')).toBe('Write to help@example.test, weekdays only');
  });

  it.each([
    { kennwort: VALUE }, { mot_de_passe: VALUE }, { psw: VALUE }, { heslo: VALUE }, { contrasena: VALUE }, { demo_pass: VALUE }, { user_pass: VALUE },
    { userPass: VALUE }, { pwd_txt: VALUE }, { access: VALUE }, { loginInfo: `demo ${VALUE}` }, { login: `demo ${VALUE}` }, { zugang: `demo@example.test / ${VALUE}` },
    { 'pass­word': VALUE }, { test_pin: VALUE },
  ])('hides the value under the key of %j', (record) => {
    expect(JSON.stringify(maskCredentials(record))).not.toContain(VALUE);
  });

  it.each([
    'This is the password policy for the test account.',
    '<b>Password</b> is required to open the app.',
    'Open https://a.test/auth/oauth2callback after the install.',
    `https://a.test/authorize?client_id=${'0123456789abcdef'.repeat(4)}&scope=sites%3Aread&state=ab12cd34ef56`,
    'The app shows a pass or fail mark for each page.',
    'Write to help@example.test and ask for the weekday team.',
    'Naïve café text with a résumé keeps its accents.',
    'Tom &amp; Jerry &lt;3 &quot;quoted&quot;',
    'https://user@host.example.test:8080/path',
  ])('leaves %j as it is', (text) => {
    expect(maskCredentialText(text)).toBe(text);
  });

  it.each([
    { approved_by_account: 'acct_33d2ea1495e4' }, { accessMode: 'readonly1' }, { loginUrl: 'https://a.test/login1234' }, { passRate: '95%' }, { pass_fail: 'pass' },
    { pass: 'yes' }, { hasLocation: 'yes123456' }, { compass: 'north1234' }, { login: 'tester2024' }, { findPassages: 'chapter12345' },
  ])('leaves the value under the key of %j as it is', (record) => {
    expect(maskCredentials(record)).toEqual(record);
  });

  it('keeps JSON text valid when a reference or a full-width form could close a string', () => {
    const inner = JSON.stringify({ note: `a &quot;b&quot; &#34;c&#34; &#92; ＂d＂ ＼ Password&colon; ${VALUE}` });
    const masked = maskCredentials({ raw: inner }).raw;
    expect(masked).not.toContain(VALUE);
    expect(() => JSON.parse(masked)).not.toThrow();
    expect(maskCredentialText(`&quot; &#34; &#10; \uFF02 \uFF3C Password: ${VALUE}`)).toBe('&quot; &#34; &#10; \uFF02 \uFF3C Password: [masked]');
  });

  it('keeps the accents of the other words when it folds the accent of a label', () => {
    expect(maskCredentialText(`Café login. Pasśword: ${VALUE}`)).toBe('Café login. Password: [masked]');
  });
});

describe('cost of the mask', () => {
  const MEGABYTE = 1024 * 1024;
  const repeat = (unit: string) => unit.repeat(Math.ceil(MEGABYTE / unit.length)).slice(0, MEGABYTE);
  it.each([
    ['labels with no value', repeat('password ')],
    ['labels, separators and open quotes', repeat('password:"')],
    ['one label and a long value', `password: ${'a'.repeat(MEGABYTE)}`],
    ['one label and long white space', `password${' '.repeat(MEGABYTE)}x`],
    ['logins with slashes', repeat('login: a / ')],
    ['a long token with no slash', `login:${'a'.repeat(MEGABYTE)}`],
    ['near-matches of every label', repeat('secret key api-key token otp 2fa code pin pw creds is - ')],
    ['zero-width characters', repeat('pass\u200Bword\u200B')],
    ['an opening brace and no end', `{${repeat('"a": [')}`],
    ['markup around labels', repeat('**password**__ <b>pw</b> ')],
    ['table pipes', repeat('| password | ')],
    ['a label alone on many lines', repeat('Password\n')],
    ['login intros with pair lines', repeat('Test login:\na / ')],
    ['upper-case names with no separator', repeat('SECRET_TOKEN_')],
    ['url user information with no at sign', repeat('https://user:pass')],
    ['bearer and authorization with no value', repeat('Bearer Authorization: ')],
    ['token prefixes that never end', repeat('sk-sk_live_ghp_eyJ_eyJ.')],
    ['private key headers with no end', repeat('-----BEGIN PRIVATE KEY-----')],
    ['password for with many words', repeat('password for a b c d e f g ')],
    ['pw with short tokens', repeat('pw abc pwd 12 ')],
    ['camel-case identifiers and separators', repeat('adminPassword: ab_cd testToken= ')],
    ['one long identifier', `${'a'.repeat(MEGABYTE)}:x`],
    ['identifiers with no separator', repeat('adminPassword ')],
    ['table headers with no rows', repeat('| User | Password |\n')],
    ['a table header and a long row', `| User | Password |\n| a | ${'b'.repeat(MEGABYTE)} |`],
    ['password labels with short lines', repeat('password: a b c d e f g h i j k l m n o p q r s t u v w x y z\n')],
    ['password labels with long lines', repeat('password: a b c d e f g h i j k l m n o p q r s t u v w x y z a b c d e f g h i j k l m n o p q r s t u v w x y z\n')],
    ['query strings with no value', repeat('?token=&key=')],
    ['foreign labels', repeat('senha: mot de passe: contraseña ')],
    ['client secret with no digit', repeat('client secret abcdefghijkl ')],
    ['slack webhook prefixes that never end', repeat('hooks.slack.com/services/')],
    ['password labels with short tokens', repeat('password a1 Passcode 12 pw  ')],
    ['arrows and pipes with no value', repeat('password -> password | ')],
    ['pipe labels on lines over a rule', repeat('password | a\n--- | ---\n')],
    ['pairs with no intro', repeat('a@b | c (a@b / c) ')],
    ['pairs on short lines after an intro', repeat('Demo login (a@b / c)\na@b | c\n')],
    ['user names with no at sign', repeat('Test login ' + 'a'.repeat(250) + '\n')],
    ['curl users with no colon', repeat('curl -u a --user b ')],
    ['url user information with an empty user and no at sign', repeat('redis://:')],
    ['cookie headers with no value', repeat('Cookie: Set-Cookie:')],
    ['cookie headers on short lines', repeat('Set-Cookie: a=1\n')],
    ['token prefixes that are too short', repeat('ya29.SG.npm_')],
    ['foreign labels with words', repeat('hasło şifre clave de la cuenta パスワード 密码 ')],
    ['foreign labels and white space', `clave${' '.repeat(MEGABYTE)}x`],
    ['identifiers that start with an underscore', repeat('_authToken _a: ')],
    ['password labels and tabs with no value', repeat('password\t\t')],
    ['one label and long tabs', `password${'\t'.repeat(MEGABYTE)}x`],
    ['token labels and long tokens with no digit', repeat(`token ${'a'.repeat(40)} `)],
    ['one token label and a long run with no digit', `token ${'a'.repeat(MEGABYTE)}`],
    ['input tags with no end', repeat('<input type="password" value="a" ')],
    ['password input tags', repeat('<input type="password" value="a">')],
    ['new token prefixes that are too short', repeat('glpat-hf_dop_v1_')],
    ['new labels with no value', repeat('access code backup codes p/w ')],
    ['code labels with no value', repeat('PIN code TOTP secret 2FA seed MFA code OTP backup code ')],
    ['credentials with an at sign and commas', repeat('credentials: a@b, ')],
    ['one credentials label and a long user', `credentials: a${'b'.repeat(MEGABYTE)}`],
    ['new token prefixes that are too short', repeat('pat. secret_ ntn_ lin_api_ SK key- ')],
    ['dotted runs of base64 characters', repeat(`${'a'.repeat(24)}.${'b'.repeat(6)}.`)],
    ['one long run of base64 characters', 'a'.repeat(MEGABYTE)],
    ['new prefixes and labels that are too short', repeat('figd_ ATATT glrt- pass phrase security answer ')],
    ['signed URL keys with no value', repeat('?sig=&signature=&X-Amz-Signature=')],
    ['one long signed URL value', `?sig=${'a'.repeat(MEGABYTE)}`],
    ['one long run of prefix characters', `figd_${'a'.repeat(MEGABYTE)}`],
    ['one long PyPI prefix run', `pypi-${'a'.repeat(MEGABYTE)}`],
    ['lead words with linking phrases', repeat('password is given - pass set to: pw as follows ')],
    ['lead words and blank lines', repeat('password is given:\n \n')],
    ['private key headers and ends', repeat('-----BEGIN PRIVATE KEY----- -----END PRIVATE KEY-----')],
    ['short new prefixes and labels', repeat('pypi- dckr_pat_ ASIA pass code passkey is stored X-Goog-Signature= ')],
    ['third-pass gap patterns', repeat('Passwords Basic ?code= &sid=ab pass \u00A0 "name":"password","value": ')],
    ['one long Basic value', `Basic ${'a'.repeat(MEGABYTE)}`],
    ['one long query value under code', `?code=${'a'.repeat(MEGABYTE)}`],
    ['mixed Latin and Cyrillic letters', repeat('a\u0430')],
    ['pass and a long run', `pass ${'a'.repeat(MEGABYTE)}`],
    ['addresses and marks', repeat('demo@example.test, a@b.cc - x@y.zz and (code ')],
    ['HTML rows with no end', repeat('<tr><td>Password</td>')],
    ['character references', repeat('&amp;&#119;&colon;&bogus; ')],
    ['a value before a label word', repeat('abc123def is the abc123def (pass ')],
    ['sign-in words with no value', 'log in as sign in with login account demo test credentials [masked] and '.repeat(12000)],
    ['accents in words', repeat('pas\u015Bwor caf\u00E9 ')],
  ])('masks 1 MB of %s in linear time', async (_label, text) => {
    // Each case blocks the thread. One turn of the event loop between cases lets the test runner get its messages through;
    // with no pause, the whole block can pass the runner's 60 second message limit on a busy machine.
    await new Promise((resolve) => setTimeout(resolve, 0));
    // A pattern that backtracks takes many seconds on 1 MB. The slowest case here takes about
    // 150 ms on an idle machine and grows in step with the input (measured at 0.5, 1 and 2 MB).
    // The suite runs its files in parallel, so the limit leaves about ten times that. The best of
    // three runs and that margin keep a busy machine from failing the test; the limit still
    // catches any cost that is not linear.
    let best = Infinity;
    for (let run = 0; run < 3; run += 1) {
      const start = performance.now();
      maskCredentialText(text);
      maskToolResult({ content: [{ type: 'text', text }] });
      best = Math.min(best, performance.now() - start);
    }
    expect(best).toBeLessThan(1500);
  });
});
