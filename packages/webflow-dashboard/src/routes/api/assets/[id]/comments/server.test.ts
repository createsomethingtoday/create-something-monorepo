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
  getAssetForOwner.mockResolvedValue({
    asset: { id: 'recAsset1', type: 'Template', websiteUrl: 'https://creator-site.webflow.io' },
    isOwner: true
  });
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
    getAssetForOwner.mockResolvedValue({ asset: { id: 'recAsset1', type: 'App' }, isOwner: true });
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

describe('POST /api/assets/[id]/comments reply gate', () => {
  const GATE_ENV = {
    ...ENV,
    REPLY_GATE_URL: 'https://validation.example',
    REPLY_GATE_TOKEN: 'gate-secret',
    REPLY_GATE_POLICY: 'enforce'
  };
  const reply = () => workerReply({ id: 'c2', body: 'Fixed it' }, 201);
  const gateAnswer = (answer: Record<string, unknown>, status = 200) =>
    new Response(JSON.stringify(answer), { status });
  const gateCalls = () =>
    workerFetch.mock.calls.filter(([url]) => String(url).includes('/app-validator/reply-gate'));
  function route(gate: () => Response | Promise<Response>) {
    workerFetch.mockImplementation(async (url: unknown) =>
      String(url).includes('/app-validator/reply-gate') ? gate() : reply()
    );
  }
  const send = (env: Record<string, unknown> = GATE_ENV) =>
    POST(event('POST', { versionId: 'recVer2', body: 'Fixed it' }, env));

  it('allows: marks the round responded, sends the asset URL, site ID and categories, and adds no gate field', async () => {
    getReviewRounds.mockResolvedValue([
      {
        id: 'recVer2',
        versionNumber: 2,
        rawStatus: '📤Changes Requested',
        requestedCategories: ['licenses', 'links'],
        firstSubmittedSiteId: 'site_abc'
      }
    ]);
    route(() => gateAnswer({ status: 'pass', decision: 'allow', blocking: [] }));

    const response = await send();
    const body = (await response.json()) as { version: { status: string }; gate?: unknown };
    expect(response.status).toBe(201);
    expect(markRoundResponded).toHaveBeenCalledWith('recVer2');
    expect(body.version.status).toBe('Response Received');
    expect(body.gate).toBeUndefined();

    const [url, init] = gateCalls()[0] as [URL, RequestInit];
    expect(url.pathname).toBe('/app-validator/reply-gate');
    expect(url.searchParams.get('publishedUrl')).toBe('https://creator-site.webflow.io');
    expect(url.searchParams.get('expectedSiteId')).toBe('site_abc');
    expect(url.searchParams.get('categories')).toBe('licenses,links');
    expect(init.headers).toMatchObject({ 'X-Reply-Gate-Token': 'gate-secret' });
  });

  it('holds: saves the reply, skips markRoundResponded, keeps the status and returns the gate', async () => {
    getReviewRounds.mockResolvedValue([
      { id: 'recVer2', versionNumber: 2, rawStatus: '📤Changes Requested', requestedCategories: ['licenses'] }
    ]);
    const blocking = [{ id: 'licenses-ai-not-identified', category: 'licenses', message: 'AI images are not labeled', pages: ['/licenses'] }];
    route(() => gateAnswer({ status: 'fail', decision: 'hold', blocking }));

    const response = await send();
    const body = (await response.json()) as {
      comment: { id: string };
      version: { status: string };
      gate: { status: string; blocking: unknown[]; message: string };
    };
    expect(response.status).toBe(201);
    expect(body.comment.id).toBe('c2');
    expect(markRoundResponded).not.toHaveBeenCalled();
    expect(body.version.status).toBe('Changes Requested');
    expect(body.gate.status).toBe('fail');
    expect(body.gate.blocking).toEqual(blocking);
    expect(body.gate.message).toMatch(/^Your reply is saved\./);
  });

  it('fail text: the tagged text names the items the reviewer asked about', async () => {
    getReviewRounds.mockResolvedValue([
      { id: 'recVer2', versionNumber: 2, rawStatus: '📤Changes Requested', requestedCategories: ['links'] }
    ]);
    route(() => gateAnswer({ status: 'fail', decision: 'hold', tagged: true, blocking: [] }));
    const body = (await (await send()).json()) as { gate: { message: string } };
    expect(body.gate.message).toContain('for the items the reviewer asked about');
    expect(body.gate.message).not.toContain('with no errors');
  });

  it('fail text: the untagged text asks for a pass with no errors and lists every error', async () => {
    const blocking = [
      { id: 'a', category: 'links', message: 'Link one', pages: ['/'] },
      { id: 'b', category: 'seo-title', message: 'Title two', pages: [] }
    ];
    // The worker says untagged. A version with no categories and no "tagged" field in the answer is untagged too.
    for (const answer of [{ tagged: false }, {}]) {
      route(() => gateAnswer({ status: 'fail', decision: 'hold', blocking, ...answer }));
      const body = (await (await send()).json()) as { gate: { message: string; blocking: unknown[] } };
      expect(body.gate.message).toBe(
        'Your reply is saved. Before we review your template again, the Webflow Way Validator must pass on your published site with no errors. Fix the items below, publish your site, run the Validator again, then send a short reply here.'
      );
      expect(body.gate.blocking).toEqual(blocking);
    }
  });

  it('stale text: a run below the minimum ruleset has its own text; a publish after the run keeps the time text', async () => {
    route(() => gateAnswer({ status: 'stale', decision: 'hold', reason: 'ruleset_below_minimum', blocking: [] }));
    const rules = (await (await send()).json()) as { gate: { message: string; reason: string } };
    expect(rules.gate.reason).toBe('ruleset_below_minimum');
    expect(rules.gate.message).toBe('Your reply is saved. Your last Validator run is older than the current rules. Run the Validator again on the published site, then send a short reply here.');
    route(() => gateAnswer({ status: 'stale', decision: 'hold', reason: 'published_after_run', blocking: [] }));
    const time = (await (await send()).json()) as { gate: { message: string } };
    expect(time.gate.message).toContain('Your site was published after your last Validator run.');
  });

  it('holds with status unavailable when the gate is down and the policy is enforce', async () => {
    for (const down of [
      () => Promise.reject(new Error('network')),
      () => gateAnswer({ error: 'x' }, 500),
      () => gateAnswer({ error: 'no token' }, 401),
      () => gateAnswer({ nonsense: true })
    ]) {
      markRoundResponded.mockClear();
      route(down);
      const response = await send();
      const body = (await response.json()) as { gate: { status: string; message: string }; version: { status: string } };
      expect(response.status).toBe(201);
      expect(body.gate.status).toBe('unavailable');
      expect(body.gate.message).toBe(
        'Your reply is saved. We could not check your Validator result just now. Try again in a few minutes by sending a short reply here.'
      );
      expect(body.version.status).toBe('Changes Requested');
      expect(markRoundResponded).not.toHaveBeenCalled();
    }
  });

  it('treats a malformed REPLY_GATE_URL as no answer: holds under enforce, goes on under shadow', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    route(() => gateAnswer({ status: 'pass', decision: 'allow', blocking: [] }));
    const held = await send({ ...GATE_ENV, REPLY_GATE_URL: 'validation.example' });
    expect(held.status).toBe(201);
    expect(((await held.json()) as { gate: { status: string } }).gate.status).toBe('unavailable');
    expect(markRoundResponded).not.toHaveBeenCalled();
    const shadow = await send({ ...GATE_ENV, REPLY_GATE_URL: 'validation.example', REPLY_GATE_POLICY: 'shadow' });
    expect(shadow.status).toBe(201);
    expect(markRoundResponded).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });

  it('a gate setting error never fails or changes a reply under off or shadow, and holds as unavailable under enforce', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    route(() => gateAnswer({ status: 'pass', decision: 'allow', blocking: [] }));
    // A malformed URL, and a setting of the wrong type that throws when it is read.
    const broken = [{ REPLY_GATE_URL: 'not a url' }, { REPLY_GATE_URL: { toString: () => { throw new Error('bad'); } } }];
    for (const bad of broken) {
      for (const policy of ['off', 'shadow']) {
        markRoundResponded.mockClear();
        const response = await send({ ...GATE_ENV, ...bad, REPLY_GATE_POLICY: policy } as never);
        const body = (await response.json()) as { gate?: unknown; comment: { id: string } };
        expect(response.status, policy).toBe(201);
        expect(body.comment.id).toBe('c2');
        expect(body.gate).toBeUndefined();
        expect(markRoundResponded).toHaveBeenCalledTimes(1);
      }
      markRoundResponded.mockClear();
      const held = await send({ ...GATE_ENV, ...bad, REPLY_GATE_POLICY: 'enforce' } as never);
      expect(held.status).toBe(201);
      expect(((await held.json()) as { gate: { status: string } }).gate.status).toBe('unavailable');
      expect(markRoundResponded).not.toHaveBeenCalled();
    }
    log.mockRestore();
    err.mockRestore();
  });

  it('holds when the gate is not configured and the policy is enforce', async () => {
    route(() => gateAnswer({ status: 'pass', decision: 'allow', blocking: [] }));
    const response = await send({ ...ENV, REPLY_GATE_POLICY: 'enforce' });
    expect(((await response.json()) as { gate: { status: string } }).gate.status).toBe('unavailable');
    expect(gateCalls()).toHaveLength(0);
    expect(markRoundResponded).not.toHaveBeenCalled();
  });

  it('with the policy off (unset or "off"), makes no gate call and marks the round as before', async () => {
    route(() => Promise.reject(new Error('gate is down')));
    for (const env of [ENV, { ...GATE_ENV, REPLY_GATE_POLICY: 'off' }, { ...GATE_ENV, REPLY_GATE_POLICY: 'typo' }]) {
      markRoundResponded.mockClear();
      const response = await send(env);
      expect(((await response.json()) as { gate?: unknown }).gate).toBeUndefined();
      expect(markRoundResponded).toHaveBeenCalledWith('recVer2');
    }
    expect(gateCalls()).toHaveLength(0);
  });

  it('with the policy shadow, calls the gate and still marks the round, even when the gate holds or is down', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    route(() => gateAnswer({ status: 'fail', decision: 'hold', blocking: [] }));
    const held = await send({ ...GATE_ENV, REPLY_GATE_POLICY: 'shadow' });
    expect(((await held.json()) as { gate?: unknown }).gate).toBeUndefined();
    expect(markRoundResponded).toHaveBeenCalledTimes(1);
    route(() => Promise.reject(new Error('down')));
    await send({ ...GATE_ENV, REPLY_GATE_POLICY: 'shadow' });
    expect(markRoundResponded).toHaveBeenCalledTimes(2);
    expect(gateCalls()).toHaveLength(2);
    log.mockRestore();
  });

  it('REPLY_GATE_ENFORCE_ASSETS: a listed asset is held under shadow, an unlisted one is not, and off stays off', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    route(() => gateAnswer({ status: 'fail', decision: 'allow', blocking: [] })); // the worker is in shadow too
    const shadow = { ...GATE_ENV, REPLY_GATE_POLICY: 'shadow' };

    const listed = await send({ ...shadow, REPLY_GATE_ENFORCE_ASSETS: 'recOther, recAsset1' });
    expect(((await listed.json()) as { gate: { status: string } }).gate.status).toBe('fail');
    expect(markRoundResponded).not.toHaveBeenCalled();

    const unlisted = await send({ ...shadow, REPLY_GATE_ENFORCE_ASSETS: 'recOther' });
    expect(((await unlisted.json()) as { gate?: unknown }).gate).toBeUndefined();
    expect(markRoundResponded).toHaveBeenCalledTimes(1);

    // The listed asset passes when the Validator passes.
    markRoundResponded.mockClear();
    route(() => gateAnswer({ status: 'pass', decision: 'allow', blocking: [] }));
    await send({ ...shadow, REPLY_GATE_ENFORCE_ASSETS: 'recAsset1' });
    expect(markRoundResponded).toHaveBeenCalledWith('recVer2');

    // The listed asset is held when the gate cannot answer.
    markRoundResponded.mockClear();
    route(() => Promise.reject(new Error('down')));
    const down = await send({ ...shadow, REPLY_GATE_ENFORCE_ASSETS: 'recAsset1' });
    expect(((await down.json()) as { gate: { status: string } }).gate.status).toBe('unavailable');

    // Policy off: no call, even for a listed asset.
    workerFetch.mockClear();
    route(() => Promise.reject(new Error('down')));
    markRoundResponded.mockClear();
    await send({ ...GATE_ENV, REPLY_GATE_POLICY: 'off', REPLY_GATE_ENFORCE_ASSETS: 'recAsset1' });
    expect(gateCalls()).toHaveLength(0);
    expect(markRoundResponded).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });

  it('omits the optional query parameters for an untagged version with no known site', async () => {
    route(() => gateAnswer({ status: 'pass', decision: 'allow', blocking: [] }));
    await send();
    const [url] = gateCalls()[0] as [URL];
    expect(url.searchParams.has('categories')).toBe(false);
    expect(url.searchParams.has('expectedSiteId')).toBe(false);
  });

  it('does not call the gate for a round that would not return to the queue', async () => {
    getReviewRounds.mockResolvedValue([
      { id: 'recVer2', versionNumber: 2, rawStatus: '🏃🏾In Review' },
      { id: 'recVer1', versionNumber: 1, rawStatus: '📤Changes Requested' }
    ]);
    route(() => gateAnswer({ status: 'fail', decision: 'hold', blocking: [] }));
    await POST(event('POST', { versionId: 'recVer1', body: 'older round' }, GATE_ENV));
    await POST(event('POST', { versionId: 'recVer2', body: 'in review' }, GATE_ENV));
    expect(gateCalls()).toHaveLength(0);
    expect(markRoundResponded).not.toHaveBeenCalled();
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

describe('reply gate on a reply in a restored conversation', () => {
  const GATE_ENV = {
    ...ENV,
    REPLY_GATE_URL: 'https://validation.example',
    REPLY_GATE_TOKEN: 'gate-secret',
    REPLY_GATE_POLICY: 'enforce'
  };
  const gateCalls = () =>
    workerFetch.mock.calls.filter(([url]) => String(url).includes('/app-validator/reply-gate'));
  function route(gate: Record<string, unknown>) {
    workerFetch.mockImplementation(async (url: unknown, init?: RequestInit) =>
      String(url).includes('/app-validator/reply-gate')
        ? new Response(JSON.stringify(gate), { status: 200 })
        : workerReply(init?.method === 'POST' ? { id: 'reply', body: 'Fixed' } : [], init?.method === 'POST' ? 201 : 200)
    );
  }
  const send = (env: Record<string, unknown>) => POST(event('POST', { versionId: 'recVer2', body: 'Fixed' }, env));

  it('a held reply is saved, the round is not requeued, and the answer carries the gate', async () => {
    supportGrant();
    route({ status: 'stale', decision: 'hold', blocking: [] });
    const response = await send(GATE_ENV);
    const body = (await response.json()) as { comment: { id: string }; gate: { status: string; message: string } };
    expect(response.status).toBe(201);
    expect(body.comment.id).toBe('reply');
    expect(body.gate.status).toBe('stale');
    expect(body.gate.message).toMatch(/^Your reply is saved\. /);
    expect(markRoundResponded).not.toHaveBeenCalled();
  });

  it('a passed reply requeues the round with the restoration guard and sends no gate field', async () => {
    supportGrant();
    route({ status: 'pass', decision: 'allow', blocking: [] });
    const response = await send(GATE_ENV);
    expect(response.status).toBe(201);
    expect(await response.json()).not.toHaveProperty('gate');
    expect(gateCalls()).toHaveLength(1);
    expect(markRoundResponded).toHaveBeenCalledWith('recVer2', { rawStatus: silentStatus, statusModifiedAt });
  });

  it('policy off and shadow: no hold, the round is requeued as before', async () => {
    for (const REPLY_GATE_POLICY of ['off', 'shadow']) {
      vi.clearAllMocks();
      supportGrant();
      markRoundResponded.mockResolvedValue(true);
      route({ status: 'fail', decision: 'hold', blocking: [] });
      const response = await send({ ...GATE_ENV, REPLY_GATE_POLICY });
      expect(response.status).toBe(201);
      expect(await response.json()).not.toHaveProperty('gate');
      expect(markRoundResponded).toHaveBeenCalledWith('recVer2', { rawStatus: silentStatus, statusModifiedAt });
    }
  });

  it('an App listing is not gated, in a restored conversation or not: the reply requeues as before', async () => {
    for (const restored of [true, false]) {
      vi.clearAllMocks();
      getAssetForOwner.mockResolvedValue({
        asset: { id: 'recAsset1', type: 'App', websiteUrl: 'https://app.example' },
        isOwner: true
      });
      if (restored) supportGrant();
      else getReviewRounds.mockResolvedValue([{ id: 'recVer2', versionNumber: 2, rawStatus: '📤Changes Requested' }]);
      markRoundResponded.mockResolvedValue(true);
      route({ status: 'fail', decision: 'hold', blocking: [] });
      const response = await send(GATE_ENV);
      expect(response.status).toBe(201);
      expect(await response.json()).not.toHaveProperty('gate');
      expect(gateCalls()).toHaveLength(0);
      expect(markRoundResponded).toHaveBeenCalled();
    }
  });
});
