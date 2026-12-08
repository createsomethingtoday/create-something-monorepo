import { beforeEach, describe, expect, it, vi } from 'vitest';

const getAssetForOwner = vi.fn();
const getAssetVersion = vi.fn();
const rollbackAssetToVersion = vi.fn();
const getReviewRounds = vi.fn();

vi.mock('$lib/server/airtable', () => ({
  getAirtableClient: () => ({ getAssetForOwner, getAssetVersion, rollbackAssetToVersion, getReviewRounds })
}));
vi.mock('$lib/server/assets-cache', () => ({
  invalidateAssetsCache: vi.fn().mockResolvedValue(undefined)
}));

const { POST } = await import('./+server');

const call = (env: Record<string, unknown> = { SESSIONS: {} }) =>
  POST({
    params: { id: 'rec123', versionId: 'recVer1' },
    locals: { user: { email: 'creator@example.com' } },
    platform: { env }
  } as unknown as Parameters<typeof POST>[0]);

beforeEach(() => {
  vi.clearAllMocks();
  rollbackAssetToVersion.mockResolvedValue({ id: 'rec123' });
  getAssetVersion.mockResolvedValue({ id: 'recVer1', assetId: 'rec123', snapshot: { name: 'Old' } });
});

describe('POST rollback', () => {
  it('refuses to roll back an app listing', async () => {
    getAssetForOwner.mockResolvedValue({ asset: { id: 'rec123', type: 'App' }, isOwner: true });
    await expect(call()).rejects.toMatchObject({ status: 409 });
    expect(rollbackAssetToVersion).not.toHaveBeenCalled();
  });

  it('refuses a non-owner, and rolls back a template for its owner', async () => {
    getAssetForOwner.mockResolvedValue({ asset: { id: 'rec123', type: 'Template' }, isOwner: false });
    await expect(call()).rejects.toMatchObject({ status: 403 });

    getAssetForOwner.mockResolvedValue({ asset: { id: 'rec123', type: 'Template' }, isOwner: true });
    expect((await call()).status).toBe(200);
    expect(rollbackAssetToVersion).toHaveBeenCalledWith('rec123', 'recVer1', 'creator@example.com');
  });

  it('refuses a version with no stored snapshot, or one of another asset, before anything is written', async () => {
    getAssetForOwner.mockResolvedValue({ asset: { id: 'rec123', type: 'Template' }, isOwner: true });

    getAssetVersion.mockResolvedValue({ id: 'recVer1', assetId: 'rec123', snapshot: null });
    await expect(call()).rejects.toMatchObject({ status: 409 });

    getAssetVersion.mockResolvedValue({ id: 'recVer1', assetId: 'recOther', snapshot: { name: 'x' } });
    await expect(call()).rejects.toMatchObject({ status: 404 });

    expect(rollbackAssetToVersion).not.toHaveBeenCalled();
  });
});

describe('POST rollback reply gate on the snapshot URL', () => {
  const ENV = {
    SESSIONS: {},
    REPLY_GATE_URL: 'https://validation.example',
    REPLY_GATE_TOKEN: 'gate-secret',
    REPLY_GATE_POLICY: 'enforce'
  };
  const gateFetch = vi.fn();
  const answer = (body: Record<string, unknown>) => new Response(JSON.stringify(body), { status: 200 });

  beforeEach(() => {
    vi.stubGlobal('fetch', gateFetch);
    gateFetch.mockReset();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    getAssetForOwner.mockResolvedValue({
      asset: { id: 'rec123', type: 'Template', websiteUrl: 'https://current.webflow.io' },
      isOwner: true
    });
    getAssetVersion.mockResolvedValue({
      id: 'recVer1',
      assetId: 'rec123',
      snapshot: { name: 'Old', websiteUrl: 'https://old.webflow.io' }
    });
    getReviewRounds.mockResolvedValue([{ id: 'recVer2', versionNumber: 2, rawStatus: '📤Changes Requested', requestedCategories: [] }]);
    gateFetch.mockResolvedValue(answer({ status: 'stale', decision: 'hold', blocking: [] }));
  });

  it('enforce: answers 409 with the gate text and rolls nothing back', async () => {
    const response = await call(ENV);
    const body = (await response.json()) as { message: string; gate: { status: string } };
    expect(response.status).toBe(409);
    expect(body.gate.status).toBe('stale');
    expect(body.message).toMatch(/^Your change was not saved\. /);
    expect(rollbackAssetToVersion).not.toHaveBeenCalled();
  });

  it('enforce: a null snapshot URL clears the site, so it is held as a cleared URL', async () => {
    getAssetVersion.mockResolvedValue({ id: 'recVer1', assetId: 'rec123', snapshot: { name: 'Old', websiteUrl: null } });
    const response = await call(ENV);
    expect(response.status).toBe(409);
    const body = (await response.json()) as { message: string; gate: { message: string } };
    expect(body.message).toBe(
      'Your change was not saved. That saved version has no site URL, so restoring it cannot change your published site URL while your template is in review. Enter the URL of your published site in the listing form, then restore the version again.'
    );
    expect(body.gate.message).toBe(body.message);
    expect(rollbackAssetToVersion).not.toHaveBeenCalled();
  });

  it('per-asset enforce under shadow holds a listed asset, and shadow and off roll back', async () => {
    const shadow = { ...ENV, REPLY_GATE_POLICY: 'shadow' };
    expect((await call({ ...shadow, REPLY_GATE_ENFORCE_ASSETS: 'rec123' })).status).toBe(409);
    expect(rollbackAssetToVersion).not.toHaveBeenCalled();
    expect((await call({ ...shadow, REPLY_GATE_ENFORCE_ASSETS: 'recOther' })).status).toBe(200);
    expect((await call(shadow)).status).toBe(200);
    gateFetch.mockClear();
    getReviewRounds.mockClear();
    expect((await call({ ...ENV, REPLY_GATE_POLICY: undefined })).status).toBe(200);
    expect(gateFetch).not.toHaveBeenCalled();
    expect(getReviewRounds).not.toHaveBeenCalled();
  });

  it('enforce: rolls back when the gate passes, or the snapshot URL equals the current one, or has no URL', async () => {
    gateFetch.mockResolvedValue(answer({ status: 'pass', decision: 'allow', blocking: [] }));
    expect((await call(ENV)).status).toBe(200);
    gateFetch.mockResolvedValue(answer({ status: 'fail', decision: 'hold', blocking: [] }));
    getAssetVersion.mockResolvedValue({ id: 'recVer1', assetId: 'rec123', snapshot: { name: 'Old', websiteUrl: 'https://current.webflow.io/' } });
    expect((await call(ENV)).status).toBe(200);
    getAssetVersion.mockResolvedValue({ id: 'recVer1', assetId: 'rec123', snapshot: { name: 'Old' } });
    expect((await call(ENV)).status).toBe(200);
    expect(gateFetch).toHaveBeenCalledTimes(1);
  });
});
