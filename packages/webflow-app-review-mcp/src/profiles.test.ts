import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { describe, expect, it } from 'vitest';

import type { AirtableClient } from './airtable.js';
import {
  isBotProfile,
  isToolAllowed,
  profileFromAccessPath,
  TOOL_CLASS,
  type AccessProfile,
  type ToolClass,
} from './profiles.js';
import type { ReviewCommentsClient } from './review-comments.js';
import { registerTools } from './tools.js';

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
    { profile },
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

  it.each(['bot-draft', 'bot-decide'] as const)('adds exactly script and draft tools for %s', (profile) => {
    const names = registeredNames(profile);
    const expected = reviewerNames.filter((name) => ['read', 'script', 'draft'].includes(classOf(name) as string));
    expect(names.sort()).toEqual(expected.sort());
    expect(names).toContain('app_review_save_draft_feedback');
    expect(names).toContain('app_review_prepare_admin_listing_fill');
  });

  it.each(BOT_PROFILES)('registers no decision or write tool for %s', (profile) => {
    for (const name of registeredNames(profile)) {
      expect(['read', 'script', 'draft']).toContain(classOf(name));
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
