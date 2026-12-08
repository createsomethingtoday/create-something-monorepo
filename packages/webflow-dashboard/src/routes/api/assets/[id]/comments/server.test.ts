import { beforeEach, describe, expect, it, vi } from 'vitest';

const getAssetForOwner = vi.fn();
const getReviewRounds = vi.fn();
const markRoundResponded = vi.fn();

vi.mock('$lib/server/airtable', () => ({
  getAirtableClient: () => ({ getAssetForOwner, getReviewRounds, markRoundResponded })
}));

const workerFetch = vi.fn();
vi.stubGlobal('fetch', workerFetch);

const { GET, POST } = await import('./+server');

const ORIGIN = 'https://dashboard.example';
const grantRead = vi.fn().mockResolvedValue(null);
const ENV = {
  SESSIONS: {},
  DB: { prepare: vi.fn(() => ({ bind: vi.fn(() => ({ first: grantRead })) })) },
  REVIEW_COMMENTS_URL: 'https://comments.example/',
  REVIEW_COMMENTS_API_KEY: 'service-key'
};

function event(method: 'GET' | 'POST', body?: unknown, env: Record<string, unknown> = ENV) {
  return {
    params: { id: 'recAsset1' },
    url: new URL(`${ORIGIN}/api/assets/recAsset1/comments`),
    request: new Request(`${ORIGIN}/api/assets/recAsset1/comments`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    }),
    locals: { user: { email: 'creator@example.com' } },
    platform: { env }
  } as never;
}

function workerReply(data: unknown, status = 200) {
  const success = status < 400;
  return new Response(JSON.stringify(success ? { success, data } : { success, error: data }), {
    status
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  getReviewRounds.mockReset();
  grantRead.mockResolvedValue(null);
  getAssetForOwner.mockResolvedValue({ asset: { id: 'recAsset1', type: 'App' }, isOwner: true });
  getReviewRounds.mockResolvedValue([
    {
      id: 'recVer2',
      versionNumber: 2,
      reviewType: 'Meta Update',
      submittedAt: '2026-11-10T15:00:00.000Z',
      rawStatus: '📤Changes Requested'
    },
    { id: 'recVer1', versionNumber: 1, reviewType: 'New Asset', rawStatus: '👀Admin Feedback Review' }
  ]);
  markRoundResponded.mockResolvedValue(true);
});

describe('GET /api/assets/[id]/comments', () => {
  it('calls the Worker as the creator, hides author emails and internal statuses', async () => {
    workerFetch.mockResolvedValue(
      workerReply([
        {
          id: 'c1',
          versionRef: 'recVer2',
          authorEmail: 'reviewer@example.com',
          mongoResourceId: 'internal-id',
          body: 'Fix 404',
          visibility: 'released'
        },
        // A Worker fault must not put a draft in front of a creator.
        { id: 'c0', versionRef: 'recVer2', authorEmail: 'reviewer@example.com', body: 'Unsent', visibility: 'draft' }
      ])
    );

    const response = await GET(event('GET'));
    const body = (await response.json()) as { comments: unknown[]; versions: unknown[] };

    expect(body.comments).toEqual([{ id: 'c1', versionRef: 'recVer2', body: 'Fix 404', visibility: 'released' }]);
    expect(JSON.stringify(body)).not.toMatch(/reviewer@example\.com|internal-id|Unsent/);
    expect(body.versions).toEqual([
      {
        id: 'recVer2',
        versionNumber: 2,
        reviewType: 'Meta Update',
        submittedAt: '2026-11-10T15:00:00.000Z',
        status: 'Changes Requested'
      },
      { id: 'recVer1', versionNumber: 1, reviewType: 'New Asset', submittedAt: null, status: 'In Review' }
    ]);
    expect(JSON.stringify(body)).not.toContain('Admin Feedback Review');

    const [url, init] = workerFetch.mock.calls[0];
    expect(url).toBe('https://comments.example/v1/assets/recAsset1/comments');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer service-key',
      'X-Actor-Email': 'creator@example.com',
      'X-Actor-Role': 'creator'
    });
  });

  it('hides the comments of a round moved to a "(No Notification)" status, and takes no reply on it', async () => {
    getReviewRounds.mockResolvedValue([
      { id: 'recVer2', versionNumber: 2, reviewType: 'Meta Update', rawStatus: '📤Changes Requested (No Notification)' },
      { id: 'recVer1', versionNumber: 1, reviewType: 'New Asset', rawStatus: '✅Approved' }
    ]);
    workerFetch.mockResolvedValue(
      workerReply([
        { id: 'c2', versionRef: 'recVer2', body: 'Released before the shield', visibility: 'released' },
        { id: 'c1', versionRef: 'recVer1', body: 'Earlier round', visibility: 'released' }
      ])
    );

    const body = (await (await GET(event('GET'))).json()) as {
      comments: Array<{ id: string }>;
      versions: Array<{ id: string; status: string }>;
    };
    expect(body.comments.map((comment) => comment.id)).toEqual(['c1']);
    expect(body.versions[0]).toMatchObject({ id: 'recVer2', status: 'In Review' });

    workerFetch.mockClear();
    await expect(POST(event('POST', { versionId: 'recVer2', body: 'hello?' }))).rejects.toMatchObject({ status: 404 });
    expect(workerFetch).not.toHaveBeenCalled();
    expect(markRoundResponded).not.toHaveBeenCalled();
  });

  it('adds the decision summary of each round and hides it for a "(No Notification)" round', async () => {
    getReviewRounds.mockResolvedValue([
      { id: 'recVer2', versionNumber: 2, reviewType: 'Meta Update', rawStatus: '📤Changes Requested (No Notification)' },
      { id: 'recVer1', versionNumber: 1, reviewType: 'New Asset', rawStatus: '📤Changes Requested' }
    ]);
    const summary = (versionRef: string) => ({
      versionRef,
      assetRef: 'recAsset1',
      setAt: '2026-11-18T10:00:00.000Z',
      outcome: 'changes_requested',
      qualityRating: '🥇Exceptional',
      improvementAreas: [],
      creatorTrustLevel: 3,
      assetType: 'Template',
      text: { before: ['We have reviewed your Template.'], areasLabel: null, areas: [], after: [], links: [] }
    });
    workerFetch.mockImplementation(async (url: string) =>
      String(url).endsWith('/summaries')
        ? workerReply([summary('recVer2'), summary('recVer1')])
        : workerReply([{ id: 'c1', versionRef: 'recVer1', body: 'Fix 404', visibility: 'released' }])
    );

    const body = (await (await GET(event('GET'))).json()) as { summaries: Array<{ versionRef: string }> };
    expect(body.summaries.map((entry) => entry.versionRef)).toEqual(['recVer1']);
    expect(JSON.stringify(body)).not.toMatch(/creatorTrustLevel|assetType/);
    expect(workerFetch.mock.calls.map(([url]) => url)).toContain(
      'https://comments.example/v1/assets/recAsset1/summaries'
    );
  });

  it('adds when the review of each round started, hides it for a "(No Notification)" round, and survives a failed read', async () => {
    getReviewRounds.mockResolvedValue([
      { id: 'recVer2', versionNumber: 2, reviewType: 'Asset Update', rawStatus: '📤Changes Requested (No Notification)' },
      { id: 'recVer1', versionNumber: 1, reviewType: 'New Asset', rawStatus: '🏃🏾In Review' }
    ]);
    const started = (versionRef: string) => ({ id: `e-${versionRef}`, versionRef, assetRef: 'recAsset1', kind: 'review_started', occurredAt: '2026-11-24T20:00:00.000Z' });
    workerFetch.mockImplementation(async (url: string) =>
      String(url).endsWith('/events') ? workerReply([started('recVer2'), started('recVer1')]) : workerReply([])
    );

    const body = (await (await GET(event('GET'))).json()) as { events: unknown[] };
    expect(body.events).toEqual([{ versionRef: 'recVer1', kind: 'review_started', occurredAt: '2026-11-24T20:00:00.000Z' }]);
    expect(workerFetch.mock.calls.map(([url]) => url)).toContain('https://comments.example/v1/assets/recAsset1/events');

    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    workerFetch.mockImplementation(async (url: string) =>
      String(url).endsWith('/events') ? workerReply('internal error', 500) : workerReply([])
    );
    const response = await GET(event('GET'));
    expect(response.status).toBe(200);
    expect(((await response.json()) as { events: unknown[] }).events).toEqual([]);
    log.mockRestore();
  });

  it('keeps the thread when the summaries call fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    workerFetch.mockImplementation(async (url: string) =>
      String(url).endsWith('/summaries')
        ? workerReply('internal error', 500)
        : workerReply([{ id: 'c1', versionRef: 'recVer2', body: 'Fix 404', visibility: 'released' }])
    );
    const response = await GET(event('GET'));
    const body = (await response.json()) as { comments: unknown[]; summaries: unknown[] };
    expect(response.status).toBe(200);
    expect(body.comments).toHaveLength(1);
    expect(body.summaries).toEqual([]);
    log.mockRestore();
  });

  it('is off when the Worker is not configured', async () => {
    await expect(GET(event('GET', undefined, { SESSIONS: {} }))).rejects.toMatchObject({ status: 404 });
    expect(getAssetForOwner).not.toHaveBeenCalled();
    expect(workerFetch).not.toHaveBeenCalled();
  });

  it('is off for asset types outside REVIEW_COMMENTS_ASSET_TYPES', async () => {
    const env = { ...ENV, REVIEW_COMMENTS_ASSET_TYPES: 'Template' };
    await expect(GET(event('GET', undefined, env))).rejects.toMatchObject({ status: 404 });
    expect(workerFetch).not.toHaveBeenCalled();

    workerFetch.mockResolvedValue(workerReply([]));
    const allowed = await GET(event('GET', undefined, { ...ENV, REVIEW_COMMENTS_ASSET_TYPES: 'template, app' }));
    expect(allowed.status).toBe(200);
  });

  it('rejects non-owners before calling the Worker', async () => {
    getAssetForOwner.mockResolvedValue({ asset: { id: 'recAsset1', type: 'App' }, isOwner: false });
    await expect(GET(event('GET'))).rejects.toMatchObject({ status: 403 });
    expect(workerFetch).not.toHaveBeenCalled();
  });

  it('maps a Worker outage to 502', async () => {
    workerFetch.mockResolvedValue(workerReply('internal error', 500));
    await expect(GET(event('GET'))).rejects.toMatchObject({ status: 502 });
  });
});

describe('POST /api/assets/[id]/comments', () => {
  it('posts a reply on a round of the asset and returns it to the reviewer queue', async () => {
    workerFetch.mockResolvedValue(workerReply({ id: 'c2', body: 'Fixed it' }, 201));

    const response = await POST(event('POST', { versionId: 'recVer2', body: '  Fixed it  ' }));
    expect(response.status).toBe(201);

    const [url, init] = workerFetch.mock.calls[0];
    expect(url).toBe('https://comments.example/v1/versions/recVer2/comments');
    expect(JSON.parse(init.body)).toEqual({ assetRef: 'recAsset1', body: 'Fixed it', parentId: null });

    expect(markRoundResponded).toHaveBeenCalledWith('recVer2');
    const body = (await response.json()) as { version: { status: string } };
    expect(body.version.status).toBe('Response Received');
  });

  it('leaves the status alone unless the round is in Changes Requested', async () => {
    workerFetch.mockResolvedValue(workerReply({ id: 'c3', body: 'A question' }, 201));

    const response = await POST(event('POST', { versionId: 'recVer1', body: 'A question' }));
    expect(response.status).toBe(201);
    expect(markRoundResponded).not.toHaveBeenCalled();
    expect(((await response.json()) as { version: { status: string } }).version.status).toBe('In Review');
  });

  it('does not reopen a superseded round', async () => {
    getReviewRounds.mockResolvedValue([
      { id: 'recVer3', versionNumber: 3, reviewType: 'Meta Update', rawStatus: '🆕Ready for Review' },
      { id: 'recVer2', versionNumber: 2, reviewType: 'Meta Update', rawStatus: '📤Changes Requested' }
    ]);
    workerFetch.mockResolvedValue(workerReply({ id: 'c4', body: 'See version 3' }, 201));

    const response = await POST(event('POST', { versionId: 'recVer2', body: 'See version 3' }));
    expect(response.status).toBe(201);
    expect(markRoundResponded).not.toHaveBeenCalled();
  });

  it('keeps the reply when the status update fails', async () => {
    workerFetch.mockResolvedValue(workerReply({ id: 'c2', body: 'Fixed it' }, 201));
    markRoundResponded.mockResolvedValue(false);

    const response = await POST(event('POST', { versionId: 'recVer2', body: 'Fixed it' }));
    expect(response.status).toBe(201);
    expect(((await response.json()) as { version: { status: string } }).version.status).toBe('Changes Requested');
  });

  it('does not change the status when the Worker refuses the reply', async () => {
    workerFetch.mockResolvedValue(workerReply('no review thread on this version', 404));
    await expect(POST(event('POST', { versionId: 'recVer2', body: 'hi' }))).rejects.toMatchObject({ status: 404 });
    expect(markRoundResponded).not.toHaveBeenCalled();
  });

  it('rejects a version that is not a review round of this asset', async () => {
    await expect(POST(event('POST', { versionId: 'recVerX', body: 'hi' }))).rejects.toMatchObject({
      status: 404
    });
    expect(workerFetch).not.toHaveBeenCalled();
  });

  it('validates input before any lookup', async () => {
    await expect(POST(event('POST', { versionId: 'recVer2', body: '   ' }))).rejects.toMatchObject({ status: 400 });
    await expect(POST(event('POST', { body: 'hi' }))).rejects.toMatchObject({ status: 400 });
    await expect(
      POST(event('POST', { versionId: 'recVer2', body: 'x'.repeat(20_001) }))
    ).rejects.toMatchObject({ status: 400 });
    expect(getAssetForOwner).not.toHaveBeenCalled();
  });
});

const silentStatus = '📤Changes Requested (No Notification)';
const statusModifiedAt = '2026-11-30T22:06:17.000Z';
const releasedThrough = '2026-11-29T20:00:00.000Z';
function supportGrant() {
  getReviewRounds.mockResolvedValue([
    { id: 'recVer2', versionNumber: 2, rawStatus: silentStatus, statusModifiedAt }
  ]);
  grantRead.mockResolvedValue({
    assetId: 'recAsset1',
    versionId: 'recVer2',
    statusModifiedAt,
    releasedThrough
  });
}
describe('bounded support restoration', () => {
  beforeEach(() => grantRead.mockResolvedValue(null));
  it('restores only the authorized released conversation through the real GET', async () => {
    supportGrant();
    workerFetch.mockImplementation(async (url: string) =>
      workerReply(
        url.endsWith('/comments')
          ? [
              {
                id: 'old',
                assetRef: 'recAsset1',
                versionRef: 'recVer2',
                authorRole: 'reviewer',
                visibility: 'released',
                releasedAt: releasedThrough,
                createdAt: releasedThrough
              },
              {
                id: 'new',
                assetRef: 'recAsset1',
                versionRef: 'recVer2',
                authorRole: 'reviewer',
                visibility: 'released',
                releasedAt: '2026-12-01T00:00:00Z',
                createdAt: releasedThrough
              }
            ]
          : []
      )
    );
    const result = (await (await GET(event('GET'))).json()) as {
      comments: Array<{ id: string }>;
      versions: Array<{ status: string }>;
    };
    expect(result.comments.map((c: { id: string }) => c.id)).toEqual(['old']);
    expect(result.versions[0].status).toBe('Changes Requested');
  });
  it('accepts an owner reply through the real POST and requeues the granted round', async () => {
    supportGrant();
    workerFetch.mockImplementation(async (_url: string, init: RequestInit) =>
      workerReply(
        init.method === 'POST' ? { id: 'reply', body: 'Fixed' } : [],
        init.method === 'POST' ? 201 : 200
      )
    );
    expect((await POST(event('POST', { versionId: 'recVer2', body: 'Fixed' }))).status).toBe(201);
    expect(markRoundResponded).toHaveBeenCalledWith('recVer2', {
      rawStatus: silentStatus,
      statusModifiedAt
    });
  });
  it('acknowledges a saved reply when the final queue read fails', async () => {
    supportGrant();
    const current = [{ id: 'recVer2', versionNumber: 2, rawStatus: silentStatus, statusModifiedAt }];
    getReviewRounds
      .mockResolvedValueOnce(current)
      .mockResolvedValueOnce(current)
      .mockRejectedValueOnce(new Error('queue temporarily unavailable'));
    workerFetch.mockImplementation(async (_url: string, init: RequestInit) =>
      workerReply(init.method === 'POST' ? { id: 'stored-reply', body: 'Ready' } : [])
    );
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const saved = await POST(event('POST', { versionId: 'recVer2', body: 'Ready' }));
      expect(saved.status).toBe(201);
      expect(await saved.json()).toMatchObject({ comment: { id: 'stored-reply' } });
      expect(markRoundResponded).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });
  it.each([
    { assetId: 'other' },
    { versionId: 'other' },
    { statusModifiedAt: '2026-12-01T00:00:00Z' },
    { releasedThrough: 'invalid' },
    { releasedThrough: '2026-12-01T00:00:00Z' }
  ])('fails closed for mismatched or malformed grant %j', async (change) => {
    supportGrant();
    grantRead.mockResolvedValue({
      assetId: 'recAsset1',
      versionId: 'recVer2',
      statusModifiedAt,
      releasedThrough,
      ...change
    });
    await expect(POST(event('POST', { versionId: 'recVer2', body: 'Fixed' }))).rejects.toMatchObject({
      status: 404
    });
    expect(workerFetch).not.toHaveBeenCalled();
  });
  it('keeps newer released reviewer feedback held when a creator tries to reply', async () => {
    supportGrant();
    workerFetch.mockImplementation(async (url: string) =>
      workerReply(
        url.endsWith('/comments')
          ? [
              {
                id: 'new',
                assetRef: 'recAsset1',
                versionRef: 'recVer2',
                authorRole: 'reviewer',
                visibility: 'released',
                releasedAt: '2026-12-01T00:00:00Z',
                createdAt: releasedThrough
              }
            ]
          : []
      )
    );
    await expect(POST(event('POST', { versionId: 'recVer2', body: 'Fixed' }))).rejects.toMatchObject({
      status: 409
    });
    expect(workerFetch.mock.calls.every(([, init]) => init.method !== 'POST')).toBe(true);
    expect(markRoundResponded).not.toHaveBeenCalled();
  });
  it('rejects an unseen parent and a newly superseded round', async () => {
    supportGrant();
    workerFetch.mockImplementation(async () => workerReply([]));
    await expect(
      POST(event('POST', { versionId: 'recVer2', body: 'Fixed', parentId: 'hidden' }))
    ).rejects.toMatchObject({ status: 404 });
    getReviewRounds
      .mockResolvedValueOnce([
        { id: 'recVer2', versionNumber: 2, rawStatus: silentStatus, statusModifiedAt }
      ])
      .mockResolvedValueOnce([{ id: 'recVer3', versionNumber: 3, rawStatus: '🏃🏾In Review' }]);
    await expect(POST(event('POST', { versionId: 'recVer2', body: 'Fixed' }))).rejects.toMatchObject({
      status: 409
    });
    expect(markRoundResponded).not.toHaveBeenCalled();
  });
  it('shows only this owner’s replies while restricting summaries and events to the cutoff', async () => {
    supportGrant();
    const reply = (id: string, authorEmail: string) => ({
      id,
      assetRef: 'recAsset1',
      versionRef: 'recVer2',
      authorRole: 'creator',
      authorEmail,
      visibility: 'released',
      releasedAt: '2026-12-01T00:00:00Z',
      createdAt: '2026-12-01T00:00:00Z'
    });
    workerFetch.mockImplementation(async (url: string) =>
      workerReply(
        url.endsWith('/comments')
          ? [reply('mine', 'creator@example.com'), reply('other', 'other@example.com')]
          : url.endsWith('/events')
            ? [{ versionRef: 'recVer2', kind: 'review_started', occurredAt: '2026-12-01T00:00:00Z' }]
            : [{ versionRef: 'recVer2', assetRef: 'recAsset1', setAt: '2026-12-01T00:00:00Z', text: {} }]
      )
    );
    const result = (await (await GET(event('GET'))).json()) as {
      comments: Array<{ id: string }>;
      summaries: unknown[];
      events: unknown[];
    };
    expect(result.comments.map((c) => c.id)).toEqual(['mine']);
    expect(result.summaries).toEqual([]);
    expect(result.events).toEqual([]);
    expect(JSON.stringify(result)).not.toContain('@example.com');
  });
});
