import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { describe, expect, it, vi } from 'vitest';

import type { AirtableClient } from './airtable.js';
import { buildHostedExtensionUrl } from './hosted-extension.js';
import { APP_REVIEW_FIELD_MAP, FIELD_IDS } from './schema.js';
import { registerTools } from './tools.js';

// Invented ids: 24 lower-case hex characters each.
const APP = 'a1b2c3d4e5f60718293a4b5c';
const EXT = '0123456789abcdef01234567';

describe('buildHostedExtensionUrl', () => {
  it('builds the address from two valid ids', () => {
    expect(buildHostedExtensionUrl(APP, EXT)).toBe(`https://${APP}.webflow-ext.com/${EXT}/`);
  });

  it.each([
    ['a missing app id', undefined, EXT],
    ['a missing extension version id', APP, undefined],
    ['null ids', null, null],
    ['an empty id', '', EXT],
    ['upper-case hex', APP.toUpperCase(), EXT],
    ['an id that is too short', APP.slice(1), EXT],
    ['an id that is too long', APP, `${EXT}0`],
    ['an id with other characters', 'evil.example/../x'.padEnd(24, 'a'), EXT],
    ['an id with a trailing new line', `${APP}\n`, EXT],
    ['free text in place of an id', 'my app / v1', 'second id'],
    ['a host in the id', `${APP}.evil.test`, EXT],
  ])('gives null for %s, never a URL made from free text', (_label, app, ext) => {
    expect(buildHostedExtensionUrl(app as string, ext as string)).toBeNull();
  });
});

describe('the two read-only version fields', () => {
  it('are in the field ids and in the read-only map, and in no writable map', () => {
    expect(FIELD_IDS.versions.adminAppId).toBe('fldypmytG4DpK8a8h');
    expect(FIELD_IDS.versions.extensionVersionId).toBe('fld7OTRT3A9ado4MF');
    expect(APP_REVIEW_FIELD_MAP.versions.readOnly).toMatchObject({ admin_app_id: 'fldypmytG4DpK8a8h', extension_version_id: 'fld7OTRT3A9ado4MF' });
    expect(Object.values(APP_REVIEW_FIELD_MAP.versions.writable)).not.toContain('fldypmytG4DpK8a8h');
    expect(Object.values(APP_REVIEW_FIELD_MAP.versions.writable)).not.toContain('fld7OTRT3A9ado4MF');
  });
});

describe('app_review_get_version', () => {
  async function get(version: Record<string, unknown>) {
    let handler: ((args: Record<string, unknown>) => Promise<{ content: Array<{ text: string }> }>) | undefined;
    const server = { tool: (name: string, _d: string, _s: unknown, h: typeof handler) => { if (name === 'app_review_get_version') handler = h; } } as unknown as McpServer;
    const client = {
      getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset' }),
      getVersionById: vi.fn().mockResolvedValue({ versionId: 'recV1', assetId: 'recAsset', ...version }),
    } as unknown as AirtableClient;
    registerTools(server, () => client);
    return JSON.parse((await handler!({ version_id: 'recV1' })).content[0]!.text) as { ok: boolean; data: Record<string, unknown> };
  }

  it('returns the two ids and the derived address', async () => {
    const answer = await get({ adminAppId: APP, extensionVersionId: EXT });
    expect(answer.data).toMatchObject({ webflow_app_id: APP, extension_version_id: EXT, hosted_extension_url: `https://${APP}.webflow-ext.com/${EXT}/` });
  });

  it('gives a null address when an id is missing or has other characters', async () => {
    expect((await get({ adminAppId: APP })).data).toMatchObject({ webflow_app_id: APP, extension_version_id: null, hosted_extension_url: null });
    expect((await get({ adminAppId: 'not hex', extensionVersionId: EXT })).data.hosted_extension_url).toBeNull();
    expect((await get({})).data).toMatchObject({ webflow_app_id: null, extension_version_id: null, hosted_extension_url: null });
  });
});
