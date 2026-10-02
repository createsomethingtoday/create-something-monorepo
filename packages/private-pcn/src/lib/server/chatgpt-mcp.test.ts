import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('./chatgpt-auth', async (original) => ({
  ...(await original<object>()),
  connectorIdentity: vi.fn().mockResolvedValue({ subject: 'owner', email: 'owner@example.test' }),
  connectorLocals: vi.fn().mockResolvedValue({
    network: { id: 'tenant', slug: 'network', name: 'Network', owner_id: 'owner' },
    identity: { subject: 'owner', email: 'owner@example.test', role: 'admin' }
  })
}));
vi.mock('./creator-drafts', () => ({
  creatorDraftGet: vi.fn(),
  creatorDraftPost: vi
    .fn()
    .mockImplementation(async (_db, _locals, action) =>
      Response.json({ draft: { id: 'draft', status: action, approval_token: 'private-secret' } })
    )
}));
vi.mock('./playback', () => ({
  grantPlayback: vi.fn().mockResolvedValue(
    Response.json({
      hlsUrl: 'https://videodelivery.net/private-token/manifest/video.m3u8',
      expiresAt: 100
    })
  )
}));
vi.mock('./learning', () => ({
  learningPost: vi
    .fn()
    .mockResolvedValue(Response.json({ error: 'Lesson unavailable' }, { status: 404 }))
}));
import { mcpPost } from './chatgpt-mcp';
import { creatorDraftPost } from './creator-drafts';
import type { RequestEvent } from '@sveltejs/kit';
function event(method: string, params: unknown = {}) {
  return {
    request: new Request('https://pcn.example.test/mcp', {
      method: 'POST',
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
    }),
    platform: { env: { PCN_MCP_RESOURCE: 'https://pcn.example.test/mcp', DB: {} } },
    fetch
  } as unknown as RequestEvent;
}
describe('PCN MCP private app results', () => {
  beforeEach(() => vi.clearAllMocks());
  it('keeps signed playback URL out of model content and structured content', async () => {
    const body = await (
      await mcpPost(
        event('tools/call', {
          name: 'pcn_playback',
          arguments: { network_slug: 'network', id: 'lesson' }
        })
      )
    ).json();
    expect(
      JSON.stringify(body.result.content) + JSON.stringify(body.result.structuredContent)
    ).not.toContain('private-token');
    expect(body.result._meta.playback.hlsUrl).toContain('private-token');
  });
  it('keeps approval token private and routes cancellation without approval', async () => {
    const body = await (
      await mcpPost(
        event('tools/call', {
          name: 'pcn_cancel_draft',
          arguments: { network_slug: 'network', id: 'draft' }
        })
      )
    ).json();
    expect(creatorDraftPost).toHaveBeenCalledWith(
      {},
      expect.anything(),
      'cancel',
      expect.anything()
    );
    expect(
      JSON.stringify(body.result.content) + JSON.stringify(body.result.structuredContent)
    ).not.toContain('private-secret');
    expect(body.result._meta.approval_token).toBe('private-secret');
  });
  it('reports rejected progress as a tool error', async () => {
    const body = await (
      await mcpPost(
        event('tools/call', {
          name: 'pcn_progress',
          arguments: { network_slug: 'network', id: 'lesson', action: 'practice' }
        })
      )
    ).json();
    expect(body.result.isError).toBe(true);
  });
  it('marks playback and creator approval app-only', async () => {
    const body = await (await mcpPost(event('tools/list'))).json();
    for (const name of [
      'pcn_playback',
      'pcn_approve_draft',
      'pcn_cancel_draft',
      'pcn_review_draft'
    ])
      expect(
        body.result.tools.find((t: { name: string }) => t.name === name)._meta.ui.visibility
      ).toEqual(['app']);
  });
});
it('launches global workspace with empty arguments without querying tenant content', async () => {
  const launch = await (
    await mcpPost(event('tools/call', { name: 'pcn_open', arguments: {} }))
  ).json();
  expect(launch.result.structuredContent).toEqual({ workspace: 'PCN' });
  const listed = await (await mcpPost(event('tools/list'))).json();
  const open = listed.result.tools.find((tool: { name: string }) => tool.name === 'pcn_open');
  expect(open.inputSchema.required).toEqual([]);
  expect(open._meta['openai/ui'].entrypoints).toEqual([{ type: 'global' }, { type: 'thread' }]);
  expect(
    listed.result.tools.find((tool: { name: string }) => tool.name === 'pcn_browse')._meta[
      'openai/ui'
    ]
  ).toBeUndefined();
});
