import { describe, expect, it, vi } from 'vitest';

import { preflightModelKey, preflightModelRequest } from '../src/agent.js';
import type { Env } from '../src/types.js';

const env = {
  OPENROUTER_API_KEY: 'test-key',
  ANTHROPIC_MODEL: 'anthropic/claude-opus-4.8',
  SEARCH_API_BASE: 'https://search.test',
} as unknown as Env;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const message = {
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  content: [],
  model: 'anthropic/claude-opus-4.8',
  stop_reason: 'max_tokens',
  stop_sequence: null,
  usage: { input_tokens: 1, output_tokens: 1 },
};

describe('model request through OpenRouter', () => {
  it('sends the real request shape to the OpenRouter Messages route and keeps strict tools on', async () => {
    const fetcher = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => json(message));

    expect(await preflightModelRequest(env, fetcher as unknown as typeof fetch)).toEqual({ state: 'accepted' });

    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0];
    expect(String(url)).toBe('https://openrouter.ai/api/v1/messages');
    const headers = new Headers(init?.headers);
    expect(headers.get('x-api-key')).toBe('test-key');
    // Without this header OpenRouter removes `strict` from the tools and no
    // schema is checked.
    expect(headers.get('x-anthropic-beta')).toContain('structured-outputs-2025-11-13');
    const body = JSON.parse(String(init?.body));
    expect(body.model).toBe('anthropic/claude-opus-4.8');
    expect(body.tools.some((tool: { strict?: boolean }) => tool.strict === true)).toBe(true);
  });

  it('reports a rejected request with the reason, and an unreachable API as unknown', async () => {
    const rejected = await preflightModelRequest(env, (async () =>
      json({ type: 'error', error: { type: 'invalid_request_error', message: "For 'number' type, property 'minimum' is not supported" } }, 400)) as typeof fetch);
    expect(rejected).toMatchObject({ state: 'rejected', status: 400, detail: expect.stringContaining('minimum') });

    const unknown = await preflightModelRequest(env, (async () => json({}, 529)) as typeof fetch);
    expect(unknown).toEqual({ state: 'unknown', status: 529 });
  });
});

describe('model key check', () => {
  it('asks only the free key route', async () => {
    const fetcher = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => json({ data: { limit_remaining: 42.5 } }));

    expect(await preflightModelKey(env, fetcher as unknown as typeof fetch)).toEqual({ state: 'accepted' });

    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0];
    expect(String(url)).toBe('https://openrouter.ai/api/v1/key');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-key');
  });

  it('accepts a key that has no limit', async () => {
    expect(await preflightModelKey(env, (async () => json({ data: { limit_remaining: null } })) as typeof fetch)).toEqual({ state: 'accepted' });
  });

  it('rejects a key that OpenRouter refuses', async () => {
    expect(await preflightModelKey(env, (async () => json({ error: { message: 'No auth credentials found' } }, 401)) as typeof fetch)).toMatchObject({
      state: 'rejected',
      status: 401,
    });
  });

  it('rejects a key that has used its limit', async () => {
    expect(await preflightModelKey(env, (async () => json({ data: { limit_remaining: 0 } })) as typeof fetch)).toMatchObject({
      state: 'rejected',
      status: 402,
    });
  });

  it.each([429, 500])('says nothing when the check cannot run (HTTP %s)', async (status) => {
    expect(await preflightModelKey(env, (async () => json({}, status)) as typeof fetch)).toEqual({ state: 'unknown', status });
  });

  it('says nothing when the network fails', async () => {
    expect(await preflightModelKey(env, (async () => { throw new Error('network'); }) as typeof fetch)).toEqual({ state: 'unknown' });
  });
});
