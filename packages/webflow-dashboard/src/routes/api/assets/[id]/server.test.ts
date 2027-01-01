import { beforeEach, describe, expect, it, vi } from 'vitest';

const updateAssetWithImages = vi.fn();
const getAssetForOwner = vi.fn();
const createAssetVersionFromAsset = vi.fn();
const getReviewRounds = vi.fn();

vi.mock('$lib/server/airtable', () => ({
  getAirtableClient: () => ({
    getAssetForOwner,
    updateAssetWithImages,
    checkAssetNameUniqueness: vi.fn().mockResolvedValue({ unique: true }),
    createAssetVersionFromAsset,
    getReviewRounds,
    updateAsset: updateAssetWithImages
  })
}));

vi.mock('$lib/server/assets-cache', () => ({
  invalidateAssetsCache: vi.fn().mockResolvedValue(undefined)
}));

const { PUT, PATCH } = await import('./+server');
const { CAROUSEL_IMAGES_CHANGE_KEY } = await import('$lib/utils/carousel-images');

const ORIGIN = 'https://dashboard.example';
const AIRTABLE_IMAGE =
  'https://v5.airtableusercontent.com/v3/u/55/55/1785794400000/r0LsDcUS2BxWEbdvhyDbmQ/UE_Z01UA21N2/mmHcRUPc7Isv';

function callPut(body: Record<string, unknown>, env: Record<string, unknown> = { SESSIONS: {}, CSRF_TRUSTED_ORIGINS: undefined }) {
  return PUT({
    params: { id: 'rec123' },
    url: new URL(`${ORIGIN}/api/assets/rec123`),
    request: new Request(`${ORIGIN}/api/assets/rec123`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }),
    locals: { user: { email: 'creator@example.com' } },
    platform: { env }
  } as unknown as Parameters<typeof PUT>[0]);
}

beforeEach(() => {
  vi.clearAllMocks();
  getAssetForOwner.mockResolvedValue({
    asset: { id: 'rec123', name: 'Template', thumbnailUrl: AIRTABLE_IMAGE, websiteUrl: 'https://old-site.webflow.io' },
    isOwner: true
  });
  updateAssetWithImages.mockResolvedValue({ id: 'rec123', name: 'Template' });
  createAssetVersionFromAsset.mockResolvedValue({ id: 'ver1' });
});

describe('PUT /api/assets/[id] image URL validation', () => {
  it('rejects a thumbnail pointing at an arbitrary remote host', async () => {
    await expect(callPut({ thumbnailUrl: 'https://evil.example/payload.webp' })).rejects.toMatchObject(
      { status: 400 }
    );
    // The write must not reach Airtable, which would fetch and re-host the file.
    expect(updateAssetWithImages).not.toHaveBeenCalled();
  });

  it('rejects a remote URL hidden among valid carousel images', async () => {
    await expect(
      callPut({ carouselImages: [AIRTABLE_IMAGE, 'https://evil.example/payload.webp'] })
    ).rejects.toMatchObject({ status: 400 });
    expect(updateAssetWithImages).not.toHaveBeenCalled();
  });

  it('rejects a remote secondary thumbnail', async () => {
    await expect(
      callPut({ secondaryThumbnails: ['https://evil.example/payload.webp'] })
    ).rejects.toMatchObject({ status: 400 });
    expect(updateAssetWithImages).not.toHaveBeenCalled();
  });

  it('accepts an unchanged Airtable-hosted image so ordinary edits still save', async () => {
    const response = await callPut({
      thumbnailUrl: AIRTABLE_IMAGE,
      carouselImages: [AIRTABLE_IMAGE]
    });

    expect(response.status).toBe(200);
    expect(updateAssetWithImages).toHaveBeenCalled();
  });

  it('saves other fields with no new upload and never re-checks the stored thumbnails', async () => {
    // The thumbnail limits (WebP, 750x995, 300 KB) apply in /api/upload only.
    // A stored image that is older and larger must not stop an edit: the save
    // path sees a URL, and must not fetch or measure the image behind it.
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const response = await callPut({
      descriptionShort: 'New short description',
      thumbnailUrl: AIRTABLE_IMAGE,
      secondaryThumbnailUrl: AIRTABLE_IMAGE,
      secondaryThumbnails: [AIRTABLE_IMAGE]
    });

    expect(response.status).toBe(200);
    expect(updateAssetWithImages).toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('accepts a freshly uploaded dashboard image', async () => {
    const response = await callPut({ thumbnailUrl: `${ORIGIN}/api/uploads/abc/thumb.webp` });

    expect(response.status).toBe(200);
    expect(updateAssetWithImages).toHaveBeenCalled();
  });

  it('accepts a null thumbnail, which clears the image', async () => {
    const response = await callPut({ thumbnailUrl: null });

    expect(response.status).toBe(200);
    expect(updateAssetWithImages).toHaveBeenCalled();
  });

  it('refuses a direct write to an app listing, by PUT or PATCH', async () => {
    // App updates go through the submission form, where the review checks run.
    getAssetForOwner.mockResolvedValue({ asset: { id: 'rec123', name: 'Example App', type: 'App' }, isOwner: true });

    await expect(callPut({ descriptionShort: 'New copy' })).rejects.toMatchObject({
      status: 409,
      body: { message: expect.stringContaining('submission form') }
    });
    const patch = PATCH({
      params: { id: 'rec123' },
      request: new Request(`${ORIGIN}/api/assets/rec123`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ descriptionShort: 'New copy' })
      }),
      locals: { user: { email: 'creator@example.com' } },
      platform: { env: { SESSIONS: {} } }
    } as unknown as Parameters<typeof PATCH>[0]);
    await expect(patch).rejects.toMatchObject({ status: 409 });
    expect(updateAssetWithImages).not.toHaveBeenCalled();
  });

  it('returns a clean failed-update response when Airtable returns no record', async () => {
    updateAssetWithImages.mockResolvedValue(null);

    await expect(callPut({ thumbnailUrl: `${ORIGIN}/api/uploads/abc/thumb.webp` })).rejects.toMatchObject(
      { status: 500 }
    );
  });
});

describe('PUT /api/assets/[id] carousel images by asset type', () => {
  const carouselChange = { added: [{ url: `${ORIGIN}/api/uploads/abc/slide.webp` }], removed: 0 };

  function ownedAsset(type: string) {
    getAssetForOwner.mockResolvedValue({
      asset: { id: 'rec123', name: 'Example', type, thumbnailUrl: AIRTABLE_IMAGE },
      isOwner: true
    });
  }

  it('does not write carousel images or make a version from them for a template', async () => {
    ownedAsset('Template');

    const response = await callPut({
      descriptionShort: 'New short description',
      carouselImages: [],
      assetVersionChanges: { [CAROUSEL_IMAGES_CHANGE_KEY]: carouselChange }
    });

    expect(response.status).toBe(200);
    const [, written] = updateAssetWithImages.mock.calls[0];
    expect(written).toEqual({ descriptionShort: 'New short description' });
    expect('carouselImages' in written).toBe(false);
    expect(createAssetVersionFromAsset).not.toHaveBeenCalled();
  });

  it('keeps the other changes of a template in the version record', async () => {
    ownedAsset('Template');

    await callPut({
      carouselImages: [`${ORIGIN}/api/uploads/abc/slide.webp`],
      assetVersionChanges: {
        [CAROUSEL_IMAGES_CHANGE_KEY]: carouselChange,
        'Short Description': { from: 'Old', to: 'New' }
      }
    });

    expect(createAssetVersionFromAsset).toHaveBeenCalledTimes(1);
    expect(createAssetVersionFromAsset.mock.calls[0][2]).toEqual({
      'Short Description': { from: 'Old', to: 'New' }
    });
  });

  it('still writes carousel images and the version for a library', async () => {
    ownedAsset('Library');

    await callPut({
      carouselImages: [`${ORIGIN}/api/uploads/abc/slide.webp`],
      assetVersionChanges: { [CAROUSEL_IMAGES_CHANGE_KEY]: carouselChange }
    });

    expect(updateAssetWithImages.mock.calls[0][1]).toEqual({
      carouselImages: [`${ORIGIN}/api/uploads/abc/slide.webp`]
    });
    expect(createAssetVersionFromAsset).toHaveBeenCalledTimes(1);
    expect(createAssetVersionFromAsset.mock.calls[0][2]).toEqual({
      [CAROUSEL_IMAGES_CHANGE_KEY]: carouselChange
    });
  });
});

describe('PUT and PATCH /api/assets/[id] reply gate on a changed websiteUrl', () => {
  const ENV = {
    SESSIONS: {},
    CSRF_TRUSTED_ORIGINS: undefined,
    REPLY_GATE_URL: 'https://validation.example',
    REPLY_GATE_TOKEN: 'gate-secret',
    REPLY_GATE_POLICY: 'enforce'
  };
  const gateFetch = vi.fn();
  const answer = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), { status });

  beforeEach(() => {
    vi.stubGlobal('fetch', gateFetch);
    gateFetch.mockReset();
    getReviewRounds.mockResolvedValue([
      { id: 'recVer1', versionNumber: 1, rawStatus: '📤Changes Requested', requestedCategories: ['links'], firstSubmittedSiteId: 'site_abc' }
    ]);
  });

  it('refuses with 409 and the gate message when the new URL is held, and writes nothing', async () => {
    gateFetch.mockResolvedValue(answer({ status: 'stale', decision: 'hold', blocking: [] }));
    const response = await callPut({ websiteUrl: 'https://new-site.webflow.io' }, ENV);
    const body = (await response.json()) as { message: string; gate: { status: string; message: string } };
    expect(response.status).toBe(409);
    expect(body.gate.status).toBe('stale');
    expect(body.message).toBe(body.gate.message);
    expect(body.message).toBe(
      'Your change was not saved. That site was published after its last Validator run. Run the Validator again on the published site, then send your change again.'
    );
    expect(updateAssetWithImages).not.toHaveBeenCalled();
    const [url] = gateFetch.mock.calls[0] as [URL];
    expect(url.searchParams.get('publishedUrl')).toBe('https://new-site.webflow.io');
    expect(url.searchParams.get('categories')).toBe('links');
    expect(url.searchParams.get('expectedSiteId')).toBe('site_abc');
  });

  it('REPLY_GATE_ENFORCE_ASSETS: holds a listed asset under shadow, and saves an unlisted one', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const shadow = { ...ENV, REPLY_GATE_POLICY: 'shadow' };
    gateFetch.mockResolvedValue(answer({ status: 'fail', decision: 'allow', blocking: [] }));
    const listed = await callPut({ websiteUrl: 'https://new-site.webflow.io' }, { ...shadow, REPLY_GATE_ENFORCE_ASSETS: 'rec123' });
    expect(listed.status).toBe(409);
    expect(updateAssetWithImages).not.toHaveBeenCalled();
    const unlisted = await callPut({ websiteUrl: 'https://new-site.webflow.io' }, { ...shadow, REPLY_GATE_ENFORCE_ASSETS: 'recOther' });
    expect(unlisted.status).toBe(200);
    log.mockRestore();
  });

  it('URL-change refusals say the change was not saved, never "Your reply is saved"', async () => {
    const cases: Array<[Record<string, unknown>, RegExp]> = [
      [{ status: 'fail', decision: 'hold', tagged: true, blocking: [] }, /^Your change was not saved\. Before we accept a new site URL, the Webflow Way Validator must pass on that published site\. Fix the items below, run the Validator again, then send your change again\.$/],
      [{ status: 'fail', decision: 'hold', tagged: false, blocking: [] }, /^Your change was not saved\. Before we accept a new site URL.*send your change again\.$/],
      [{ status: 'stale', decision: 'hold', reason: 'ruleset_below_minimum', blocking: [] }, /older than the current rules.*send your change again\.$/],
      [{ status: 'no_result', decision: 'hold', blocking: [] }, /no Validator run for that site/],
      [{ status: 'site_mismatch', decision: 'hold', blocking: [] }, /is not the site you submitted/]
    ];
    for (const [gate, pattern] of cases) {
      gateFetch.mockResolvedValue(answer(gate));
      const body = (await (await callPut({ websiteUrl: 'https://new-site.webflow.io' }, ENV)).json()) as { message: string };
      expect(body.message).toMatch(/^Your change was not saved\. /);
      expect(body.message).toMatch(pattern);
      expect(body.message).not.toContain('reply');
    }
    gateFetch.mockRejectedValue(new Error('network'));
    const down = (await (await callPut({ websiteUrl: 'https://new-site.webflow.io' }, ENV)).json()) as { message: string };
    expect(down.message).toBe('Your change was not saved. We could not check your Validator result just now. Try again in a few minutes.');
    const cleared = (await (await callPut({ websiteUrl: '' }, ENV)).json()) as { message: string };
    expect(cleared.message).toBe(
      'Your change was not saved. While your template is in review, the published site URL cannot be empty. Enter the URL of your published site, then send your change again.'
    );
  });

  it('saves the change when the gate allows it', async () => {
    gateFetch.mockResolvedValue(answer({ status: 'pass', decision: 'allow', blocking: [] }));
    const response = await callPut({ websiteUrl: 'https://new-site.webflow.io' }, ENV);
    expect(response.status).toBe(200);
    expect(updateAssetWithImages).toHaveBeenCalled();
  });

  it('refuses with 409 unavailable when the gate is down and the policy is enforce', async () => {
    gateFetch.mockRejectedValue(new Error('network'));
    const response = await callPut({ websiteUrl: 'https://new-site.webflow.io' }, ENV);
    expect(response.status).toBe(409);
    expect(((await response.json()) as { gate: { status: string } }).gate.status).toBe('unavailable');
    expect(updateAssetWithImages).not.toHaveBeenCalled();
  });

  it('changes nothing when the policy is off: no gate call, no review read', async () => {
    gateFetch.mockRejectedValue(new Error('network'));
    const response = await callPut({ websiteUrl: 'https://new-site.webflow.io' }, { ...ENV, REPLY_GATE_POLICY: undefined });
    expect(response.status).toBe(200);
    expect(gateFetch).not.toHaveBeenCalled();
    expect(getReviewRounds).not.toHaveBeenCalled();
  });

  it('does not gate an unchanged URL, a save without a URL, or an asset with no version in review', async () => {
    gateFetch.mockResolvedValue(answer({ status: 'fail', decision: 'hold', blocking: [] }));
    expect((await callPut({ websiteUrl: 'https://old-site.webflow.io/' }, ENV)).status).toBe(200);
    expect((await callPut({ name: 'Template' }, ENV)).status).toBe(200);
    getReviewRounds.mockResolvedValue([
      { id: 'recVer1', versionNumber: 1, rawStatus: '✅Approved' },
      { id: 'recVer0', versionNumber: 0, rawStatus: '☠️Archived' }
    ]);
    expect((await callPut({ websiteUrl: 'https://new-site.webflow.io' }, ENV)).status).toBe(200);
    expect(gateFetch).not.toHaveBeenCalled();
  });

  it('looks only at the newest round: an older open round does not gate the change', async () => {
    gateFetch.mockResolvedValue(answer({ status: 'fail', decision: 'hold', blocking: [] }));
    getReviewRounds.mockResolvedValue([
      { id: 'recVer2', versionNumber: 2, rawStatus: '✅Approved' },
      { id: 'recVer1', versionNumber: 1, rawStatus: '📤Changes Requested', requestedCategories: ['links'] }
    ]);
    expect((await callPut({ websiteUrl: 'https://new-site.webflow.io' }, ENV)).status).toBe(200);
    expect(gateFetch).not.toHaveBeenCalled();
  });

  it('refuses to clear the URL while the newest round is in review, and allows it otherwise', async () => {
    const response = await callPut({ websiteUrl: '  ' }, ENV);
    expect(response.status).toBe(409);
    expect(((await response.json()) as { gate: { status: string } }).gate.status).toBe('no_result');
    expect(updateAssetWithImages).not.toHaveBeenCalled();
    expect(gateFetch).not.toHaveBeenCalled();

    getReviewRounds.mockResolvedValue([{ id: 'recVer1', versionNumber: 1, rawStatus: '✅Approved' }]);
    expect((await callPut({ websiteUrl: '' }, ENV)).status).toBe(200);
    expect((await callPut({ websiteUrl: '' }, { ...ENV, REPLY_GATE_POLICY: undefined })).status).toBe(200);

    // Shadow only observes: clearing the URL is not refused.
    getReviewRounds.mockResolvedValue([{ id: 'recVer1', versionNumber: 1, rawStatus: '📤Changes Requested' }]);
    expect((await callPut({ websiteUrl: '' }, { ...ENV, REPLY_GATE_POLICY: 'shadow' })).status).toBe(200);
  });

  it('gates a version in Response to Review and in In Review', async () => {
    gateFetch.mockResolvedValue(answer({ status: 'fail', decision: 'hold', blocking: [] }));
    for (const rawStatus of ['🔁Response to Review', '🏃🏾In Review']) {
      getReviewRounds.mockResolvedValue([{ id: 'recVer1', versionNumber: 1, rawStatus }]);
      expect((await callPut({ websiteUrl: 'https://new-site.webflow.io' }, ENV)).status).toBe(409);
    }
  });

  it('holds a legacy PATCH of the URL the same way', async () => {
    gateFetch.mockResolvedValue(answer({ status: 'fail', decision: 'hold', blocking: [] }));
    const response = await PATCH({
      params: { id: 'rec123' },
      url: new URL(`${ORIGIN}/api/assets/rec123`),
      request: new Request(`${ORIGIN}/api/assets/rec123`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ websiteUrl: 'https://new-site.webflow.io' })
      }),
      locals: { user: { email: 'creator@example.com' } },
      platform: { env: ENV }
    } as unknown as Parameters<typeof PATCH>[0]);
    expect(response.status).toBe(409);
    expect(updateAssetWithImages).not.toHaveBeenCalled();
  });
});
