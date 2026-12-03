import { createHash } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { describe, expect, it, vi } from 'vitest';

import type { AirtableClient } from './airtable.js';
import { RATE_LIMIT_CALLS, createMemoryAuditStore, newAuditId, type AuditStore } from './audit.js';
import {
  accountIdForProfile,
  isBotProfile,
  isToolAllowed,
  profileFromAccessPath,
  transportFromAccessPath,
  TOOL_CLASS,
  withoutHiddenResources,
  type AccessProfile,
  type ToolClass,
} from './profiles.js';
import type { ReviewCommentsClient } from './review-comments.js';
import { registerPrompts } from './prompts.js';
import { registerTools } from './tools.js';
import { reviewerSession } from './session-identity.js';

/** Names that registerTools registers for a profile, with every optional part switched on. */
function registeredNames(profile: AccessProfile): string[] {
  const names: string[] = [];
  const server = {
    tool(name: string) {
      names.push(name);
    },
  } as unknown as McpServer;
  registerTools(
    server,
    () => ({}) as AirtableClient,
    () => null,
    () => null,
    () => ({}) as ReviewCommentsClient,
    () => ({}),
    () => ({}),
    { profile, audit: createMemoryAuditStore() },
  );
  return names;
}

const classOf = (name: string): ToolClass | undefined => TOOL_CLASS[name];
const BOT_PROFILES: AccessProfile[] = ['bot-read', 'bot-draft', 'bot-decide'];

describe('tool classes', () => {
  it('give every registered tool a class (a new tool without one fails here)', () => {
    const unclassified = registeredNames('reviewer').filter((name) => classOf(name) === undefined);
    expect(unclassified).toEqual([]);
  });

  it('have no entry for a tool that is not registered (app_review_session lives in the Worker)', () => {
    const registered = new Set(registeredNames('reviewer'));
    const stale = Object.keys(TOOL_CLASS).filter((name) => name !== 'app_review_session' && !registered.has(name));
    expect(stale).toEqual([]);
  });
});

describe('registration by profile', () => {
  const reviewerNames = registeredNames('reviewer');

  it('gives the reviewer profile every tool', () => {
    expect(reviewerNames.length).toBe(Object.keys(TOOL_CLASS).length - 1);
    expect(reviewerNames).toContain('app_review_approve_version');
    expect(reviewerNames).toContain('app_review_set_live_listing');
  });

  it('registers only read tools for bot-read', () => {
    const names = registeredNames('bot-read');
    expect(names.length).toBeGreaterThan(0);
    expect(names.every((name) => classOf(name) === 'read')).toBe(true);
    expect(names.sort()).toEqual(reviewerNames.filter((name) => classOf(name) === 'read').sort());
  });

  it('adds exactly script and draft tools for bot-draft', () => {
    const names = registeredNames('bot-draft');
    const expected = reviewerNames.filter((name) => ['read', 'script', 'draft'].includes(classOf(name) as string));
    expect(names.sort()).toEqual(expected.sort());
    expect(names).toContain('app_review_save_draft_feedback');
    expect(names).toContain('app_review_prepare_admin_listing_verify');
  });

  it('gives no bot profile a script that changes a listing', () => {
    for (const name of ['app_review_prepare_admin_listing_fill', 'app_review_prepare_admin_listing_update_execute']) {
      expect(classOf(name)).toBe('listing-script');
      for (const profile of ['bot-read', 'bot-draft', 'bot-decide'] as const) expect(registeredNames(profile)).not.toContain(name);
      expect(reviewerNames).toContain(name);
    }
    expect(classOf('app_review_prepare_admin_listing_verify')).toBe('script');
  });

  it('adds only the proposal tools to bot-decide, and not approve or reject', () => {
    const names = registeredNames('bot-decide');
    const expected = reviewerNames.filter((name) => ['read', 'script', 'draft', 'proposal'].includes(classOf(name) as string));
    expect(names.sort()).toEqual(expected.sort());
    for (const name of ['app_review_propose_decisions', 'app_review_execute_proposal', 'app_review_get_proposal', 'app_review_list_proposals']) {
      expect(names).toContain(name);
    }
    expect(names).not.toContain('app_review_approve_proposal');
    expect(names).not.toContain('app_review_reject_proposal');
  });

  it('keeps every proposal tool off bot-read and bot-draft (get and list are class proposal, not read), and gives the reviewer all of them', () => {
    expect(classOf('app_review_get_proposal')).toBe('proposal');
    expect(classOf('app_review_list_proposals')).toBe('proposal');
    for (const profile of ['bot-read', 'bot-draft'] as const) {
      const names = registeredNames(profile);
      expect(names).not.toContain('app_review_get_proposal');
      expect(names).not.toContain('app_review_list_proposals');
      expect(names).not.toContain('app_review_propose_decisions');
      expect(names).not.toContain('app_review_execute_proposal');
      expect(names).not.toContain('app_review_approve_proposal');
      expect(names).not.toContain('app_review_reject_proposal');
    }
    expect(reviewerNames).toEqual(expect.arrayContaining([
      'app_review_propose_decisions', 'app_review_execute_proposal', 'app_review_get_proposal',
      'app_review_list_proposals', 'app_review_approve_proposal', 'app_review_reject_proposal',
    ]));
  });

  it('gives no bot profile a tool that writes a listing; the reviewer has both', () => {
    for (const name of ['app_review_set_live_listing', 'app_review_set_listing_private_approved']) {
      expect(classOf(name)).toBe('listing-write');
      for (const profile of BOT_PROFILES) expect(registeredNames(profile)).not.toContain(name);
      expect(reviewerNames).toContain(name);
    }
  });

  it.each(BOT_PROFILES)('registers no decision tool for %s, even though bot-decide can propose', (profile) => {
    const names = registeredNames(profile);
    for (const name of Object.keys(TOOL_CLASS).filter((n) => classOf(n) === 'decision')) {
      expect(names).not.toContain(name);
      expect(isToolAllowed(profile, name)).toBe(false);
    }
    for (const name of ['app_review_approve_proposal', 'app_review_reject_proposal']) {
      expect(isToolAllowed(profile, name)).toBe(false);
    }
  });

  it('refuses a tool name with no class for every bot profile and allows it for the reviewer', () => {
    for (const profile of BOT_PROFILES) {
      expect(isToolAllowed(profile, 'app_review_new_tool_without_class')).toBe(false);
      expect(isToolAllowed(profile, 'constructor')).toBe(false);
      expect(isToolAllowed(profile, '__proto__')).toBe(false);
    }
    expect(isToolAllowed('reviewer', 'app_review_new_tool_without_class')).toBe(true);
  });

  it('marks only bot profiles as bots', () => {
    expect(isBotProfile('reviewer')).toBe(false);
    expect(BOT_PROFILES.every(isBotProfile)).toBe(true);
  });
});

describe('profileFromAccessPath', () => {
  it.each([
    ['/access/mcp', 'reviewer'],
    ['/access/mcp/messages', 'reviewer'],
    ['/access/sse', 'reviewer'],
    ['/access/sse/message', 'reviewer'],
    ['/access/bot-read/mcp', 'bot-read'],
    ['/access/bot-read/sse', 'bot-read'],
    ['/access/bot-draft/mcp', 'bot-draft'],
    ['/access/bot-draft/sse/message', 'bot-draft'],
    ['/access/bot-decide/mcp', 'bot-decide'],
    ['/access/bot-decide/mcp/messages', 'bot-decide'],
  ])('maps %s to %s', (path, profile) => {
    expect(profileFromAccessPath(path)).toBe(profile);
  });

  it.each(['/', '/mcp', '/sse', '/access', '/access/bot-read', '/access/bot-admin/mcp', '/access/bot-read/mcpx', '/access/mcpx', '/x/access/mcp'])(
    'returns null for %s',
    (path) => {
      expect(profileFromAccessPath(path)).toBeNull();
    },
  );
});

describe('transportFromAccessPath', () => {
  it.each([
    ['/access/mcp', 'streamable-http'],
    ['/access/bot-read/mcp', 'streamable-http'],
    ['/access/bot-read/mcp/messages', 'streamable-http'],
    ['/access/sse', 'sse'],
    ['/access/bot-draft/sse/message', 'sse'],
    ['/access/bot-read/mcp/sse', 'sse'],
  ])('reads %s as %s', (path, transport) => {
    expect(transportFromAccessPath(path)).toBe(transport);
  });
  it.each(['/mcp', '/sse', '/access', '/access/bot-read', '/x'])('reads %s as no transport', (path) => {
    expect(transportFromAccessPath(path)).toBeNull();
  });
});

describe('accountIdForProfile', () => {
  it('replaces an account id that holds an @ with acct_ and 12 hex of its SHA-256, for a bot only', () => {
    const id = 'oauth:person@example.test';
    const hash = `acct_${createHash('sha256').update(id).digest('hex').slice(0, 12)}`;
    expect(accountIdForProfile('bot-read', id)).toBe(hash);
    expect(accountIdForProfile('bot-decide', id)).toBe(hash);
    expect(accountIdForProfile('bot-decide', `${id}#bot-decide`)).toBe(`${hash}#bot-decide`);
    expect(accountIdForProfile('bot-read', id)).toMatch(/^acct_[0-9a-f]{12}$/);
    expect(accountIdForProfile('reviewer', id)).toBe(id);
  });
  it('leaves an id with no @, null and undefined as they are', () => {
    expect(accountIdForProfile('bot-read', 'acct_example')).toBe('acct_example');
    expect(accountIdForProfile('bot-read', 'bot:reviewbot#bot-read')).toBe('bot:reviewbot#bot-read');
    expect(accountIdForProfile('bot-read', null)).toBeNull();
    expect(accountIdForProfile('bot-read', undefined)).toBeUndefined();
  });
});

describe('withoutHiddenResources', () => {
  function fakeServer() {
    const names: string[] = [];
    const server = { resource: (name: string) => void names.push(name), tool: () => 'tool' };
    return { server, names };
  }

  it('drops the activity resource for a bot profile and keeps the others', () => {
    for (const profile of BOT_PROFILES) {
      const { server, names } = fakeServer();
      const wrapped = withoutHiddenResources(server, profile, { audit: createMemoryAuditStore(), actor: 'bot:x#' + profile });
      for (const name of ['telemetry-usage', 'telemetry-health', 'telemetry-activity']) wrapped.resource(name);
      expect(names).toEqual(['telemetry-usage', 'telemetry-health']);
      expect(wrapped.tool()).toBe('tool');
    }
  });

  it('masks the text of every resource answer for a bot profile and leaves the reviewer profile alone', async () => {
    const MARKER = 'S3CRET-MARK-9431';
    for (const profile of BOT_PROFILES) {
      const callbacks: Array<(...args: unknown[]) => Promise<unknown>> = [];
      const server = { resource: (_name: string, ...rest: unknown[]) => void callbacks.push(rest[rest.length - 1] as never) };
      const wrapped = withoutHiddenResources(server, profile, { audit: createMemoryAuditStore(), actor: 'bot:x#' + profile });
      wrapped.resource('plain', 'a://b', async () => ({ contents: [{ uri: 'a://b', text: `password: ${MARKER}` }] }));
      wrapped.resource('with-metadata', 'a://c', { mimeType: 'application/json' }, async () => ({ contents: [{ uri: 'a://c', text: JSON.stringify({ credentials: MARKER }) }] }));
      expect(callbacks).toHaveLength(2);
      for (const callback of callbacks) expect(JSON.stringify(await callback())).not.toContain(MARKER);
    }
    const reviewer: Array<(...args: unknown[]) => Promise<unknown>> = [];
    withoutHiddenResources({ resource: (_n: string, ...rest: unknown[]) => void reviewer.push(rest[rest.length - 1] as never) }, 'reviewer').resource('plain', 'a://b', async () => ({ contents: [{ text: MARKER }] }));
    expect(JSON.stringify(await reviewer[0]!())).toContain(MARKER);
  });

  it('writes a call row (resource:<uri>, class read) before the callback runs, for a bot', async () => {
    const audit = createMemoryAuditStore();
    let rowsWhenRead = -1;
    const callbacks: Array<(...args: unknown[]) => Promise<unknown>> = [];
    const server = { resource: (_n: string, ...rest: unknown[]) => void callbacks.push(rest[rest.length - 1] as never) };
    withoutHiddenResources(server, 'bot-draft', { audit, actor: 'bot:x#bot-draft' }).resource('field-map', 'app-review://field-map', async () => {
      rowsWhenRead = audit.rows.length;
      return { contents: [{ text: 'ok' }] };
    });
    await callbacks[0]!(new URL('app-review://field-map'));
    expect(rowsWhenRead).toBe(1);
    expect(audit.rows[0]).toMatchObject({ tool: 'resource:app-review://field-map', toolClass: 'read', actor: 'bot:x#bot-draft', profile: 'bot-draft', outcome: 'ok' });
  });

  it('masks the message of an error a bot read throws, and keeps the error type and code', async () => {
    const MARKER = 'S3CRET-MARK-9431';
    class CodedError extends Error {
      code = 'E_CODED';
    }
    for (const profile of BOT_PROFILES) {
      const callbacks: Array<(...args: unknown[]) => Promise<unknown>> = [];
      const server = { resource: (_n: string, ...rest: unknown[]) => void callbacks.push(rest[rest.length - 1] as never) };
      withoutHiddenResources(server, profile, { audit: createMemoryAuditStore(), actor: 'bot:x#' + profile }).resource('plain', 'a://b', async () => {
        throw new CodedError(`upstream said password: ${MARKER}`);
      });
      const error = await callbacks[0]!(new URL('a://b')).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(CodedError);
      expect((error as CodedError).code).toBe('E_CODED');
      expect((error as CodedError).message).not.toContain(MARKER);
      expect((error as CodedError).message).toContain('password: [masked]');
    }
  });

  it('counts a bot read toward the per-bot rate limit, and refuses it at the limit without reading', async () => {
    const audit = createMemoryAuditStore();
    const read = vi.fn(async () => ({ contents: [{ text: 'data' }] }));
    const callbacks: Array<(...args: unknown[]) => Promise<unknown>> = [];
    const server = { resource: (_n: string, ...rest: unknown[]) => void callbacks.push(rest[rest.length - 1] as never) };
    withoutHiddenResources(server, 'bot-read', { audit, actor: 'bot:x#bot-read' }).resource('plain', 'a://b', read);
    // Another profile of the same bot counts too; the limit is per account.
    for (let i = 0; i < RATE_LIMIT_CALLS; i += 1) {
      await audit.insert({ id: newAuditId(), at: new Date().toISOString(), actor: 'bot:x#bot-draft', profile: 'bot-draft', tool: 'app_review_health', toolClass: 'read', versionIds: [], argsHash: 'h', outcome: 'ok', errorCode: null, approver: null });
    }
    await expect(callbacks[0]!(new URL('a://b'))).rejects.toThrow('RATE_LIMITED');
    expect(read).not.toHaveBeenCalled();
    expect(audit.rows).toHaveLength(RATE_LIMIT_CALLS);
    // A read under the limit is recorded and answered.
    const fresh = createMemoryAuditStore();
    const ok: Array<(...args: unknown[]) => Promise<unknown>> = [];
    withoutHiddenResources({ resource: (_n: string, ...rest: unknown[]) => void ok.push(rest[rest.length - 1] as never) }, 'bot-read', { audit: fresh, actor: 'bot:y#bot-read' }).resource('plain', 'a://b', read);
    await ok[0]!(new URL('a://b'));
    expect(fresh.rows).toHaveLength(1);
  });

  it('refuses a bot read, and never runs the callback, when the row cannot be stored or there is no call record', async () => {
    const failing: AuditStore = { insert: async () => { throw new Error('db down'); }, setOutcome: async () => undefined, countSince: async () => 0, lastDraftHash: async () => null, saveDraftHash: async () => undefined };
    for (const record of [{ audit: failing, actor: 'bot:x#bot-read' }, { audit: null, actor: 'bot:x#bot-read' }, undefined]) {
      const read = vi.fn(async () => ({ contents: [{ text: 'data' }] }));
      const callbacks: Array<(...args: unknown[]) => Promise<unknown>> = [];
      const server = { resource: (_n: string, ...rest: unknown[]) => void callbacks.push(rest[rest.length - 1] as never) };
      withoutHiddenResources(server, 'bot-read', record).resource('plain', 'a://b', read);
      await expect(callbacks[0]!(new URL('a://b'))).rejects.toThrow('AUDIT_WRITE_FAILED');
      expect(read).not.toHaveBeenCalled();
    }
  });

  it('writes no row for the reviewer profile', async () => {
    const audit = createMemoryAuditStore();
    const callbacks: Array<(...args: unknown[]) => Promise<unknown>> = [];
    withoutHiddenResources({ resource: (_n: string, ...rest: unknown[]) => void callbacks.push(rest[rest.length - 1] as never) }, 'reviewer', { audit, actor: 'a' }).resource('plain', 'a://b', async () => ({ contents: [] }));
    await callbacks[0]!(new URL('a://b'));
    expect(audit.rows).toHaveLength(0);
  });

  it('leaves the reviewer profile untouched', () => {
    const { server, names } = fakeServer();
    expect(withoutHiddenResources(server, 'reviewer')).toBe(server);
    server.resource('telemetry-activity');
    expect(names).toEqual(['telemetry-activity']);
  });
});

describe('app_review_session', () => {
  it('returns identity, bot name and the reviewer a bot acts for, only when set', () => {
    const bot = reviewerSession({ authMode: 'cloudflare-access', accountId: 'bot:reviewbot', email: 'reviewer@example.test', name: null, identity: 'service-token', botName: 'reviewbot', onBehalfOf: 'acct_example' });
    expect(bot).toMatchObject({ ok: true, data: { accountId: 'bot:reviewbot', identity: 'service-token', botName: 'reviewbot', onBehalfOf: 'acct_example' } });
    const person = reviewerSession({ authMode: 'cloudflare-access', accountId: 'acct_example', email: 'reviewer@example.test', identity: 'person' }) as { data: Record<string, unknown> };
    expect(person.data.identity).toBe('person');
    expect(person.data).not.toHaveProperty('botName');
    expect(person.data).not.toHaveProperty('onBehalfOf');
  });
});

describe('prompts', () => {
  const names = (profile: AccessProfile) => {
    const prompts: string[] = [];
    registerPrompts({ prompt: (name: string) => void prompts.push(name) } as unknown as McpServer, profile);
    return prompts;
  };

  it('registers none for a bot profile, because they tell the reader to call tools outside it', () => {
    for (const profile of BOT_PROFILES) expect(names(profile)).toEqual([]);
  });

  it('registers them for the reviewer profile', () => {
    expect(names('reviewer')).toContain('app_review_decision_support');
  });
});
