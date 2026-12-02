import { maskResourceResult } from './credentials-mask.js';

/**
 * Access profiles: which tools a caller gets, chosen by the URL path the caller connected to.
 * `reviewer` is every tool (the behavior before profiles). The bot profiles are an allow list by
 * tool class. A tool with no entry in TOOL_CLASS is refused for every bot profile (default deny).
 */
export type AccessProfile = 'reviewer' | 'bot-read' | 'bot-draft' | 'bot-decide';

export type ToolClass =
  | 'read'
  | 'script'
  | 'draft'
  | 'decision'
  | 'proposal'
  | 'approval'
  | 'record-write'
  | 'ticket-write'
  | 'exception-write'
  | 'governance-write'
  | 'comment-write'
  | 'listing-write';

/**
 * Classified from what each handler does. A tool that reads and writes is a write class.
 * `script` tools read the live listing and return a console script; they write nothing.
 * set_review_status is `decision` (it can set Approved or Rejected), the stricter class.
 */
export const TOOL_CLASS: Record<string, ToolClass> = {
  app_review_session: 'read',
  app_review_health: 'read',
  app_review_list_queue: 'read',
  app_review_queue_stats: 'read',
  app_review_get_asset: 'read',
  app_review_list_versions: 'read',
  app_review_get_version: 'read',
  app_review_get_field_map: 'read',
  governance_database_health: 'read',
  app_review_list_governance_findings: 'read',
  governance_database_list_findings: 'read',
  app_review_get_governance_finding: 'read',
  governance_database_get_finding: 'read',
  app_review_get_review_context: 'read',
  app_review_list_comments: 'read',
  app_review_get_ticket_thread: 'read',
  app_review_search_tickets: 'read',
  app_review_list_exceptions: 'read',
  app_review_list_exception_queue: 'read',
  app_review_list_exception_items: 'read',
  app_review_list_asset_exceptions: 'read',
  app_review_get_live_listing: 'read',
  app_review_search_developer_docs: 'read',

  app_review_prepare_admin_listing_verify: 'script',
  app_review_prepare_admin_listing_update_execute: 'script',
  app_review_prepare_admin_listing_fill: 'script',

  app_review_save_draft_feedback: 'draft',

  app_review_approve_version: 'decision',
  app_review_reject_version: 'decision',
  app_review_request_changes: 'decision',
  app_review_release_feedback: 'decision',
  app_review_set_review_status: 'decision',

  // A bot can store, read and run its own proposals; only a person (reviewer profile) can approve lines of one.
  app_review_get_proposal: 'proposal',
  app_review_list_proposals: 'proposal',
  app_review_propose_decisions: 'proposal',
  app_review_execute_proposal: 'proposal',
  app_review_approve_proposal: 'approval',
  app_review_reject_proposal: 'approval',

  app_review_update_version_review: 'record-write',
  app_review_update_asset_metadata: 'record-write',
  app_review_set_marketplace_status: 'record-write',

  app_review_create_ticket: 'ticket-write',
  app_review_link_version_ticket: 'ticket-write',
  app_review_update_ticket_status: 'ticket-write',
  app_review_send_ticket_followup: 'ticket-write',

  app_review_create_exception_item: 'exception-write',
  app_review_update_exception_item: 'exception-write',
  app_review_resolve_exception_item: 'exception-write',

  app_review_create_governance_finding: 'governance-write',
  governance_database_create_finding: 'governance-write',
  app_review_update_governance_finding: 'governance-write',
  governance_database_update_finding: 'governance-write',

  app_review_add_comment: 'comment-write',
  app_review_edit_comment: 'comment-write',
  app_review_delete_comment: 'comment-write',
  app_review_resolve_comment: 'comment-write',

  app_review_set_live_listing: 'listing-write',
};

const BOT_READ: readonly ToolClass[] = ['read'];
const BOT_DRAFT: readonly ToolClass[] = ['read', 'script', 'draft'];
// Decision tools are never allowed directly; bot-decide may only propose and run approved proposals.
const BOT_DECIDE: readonly ToolClass[] = [...BOT_DRAFT, 'proposal'];

const BOT_CLASSES: Record<Exclude<AccessProfile, 'reviewer'>, readonly ToolClass[]> = {
  'bot-read': BOT_READ,
  'bot-draft': BOT_DRAFT,
  'bot-decide': BOT_DECIDE,
};

/** The class of a tool for the call record; a tool with no class reads as `unclassified`. */
export function toolClassOf(toolName: string): ToolClass | 'unclassified' {
  return Object.hasOwn(TOOL_CLASS, toolName) ? TOOL_CLASS[toolName]! : 'unclassified';
}

export function isBotProfile(profile: AccessProfile): boolean {
  return profile !== 'reviewer';
}

export function isToolAllowed(profile: AccessProfile, toolName: string): boolean {
  if (profile === 'reviewer') return true;
  const toolClass = Object.hasOwn(TOOL_CLASS, toolName) ? TOOL_CLASS[toolName] : undefined;
  return toolClass !== undefined && BOT_CLASSES[profile].includes(toolClass);
}

const BOT_PROFILES = ['bot-read', 'bot-draft', 'bot-decide'] as const;

/** Rank of a bot profile: a bot identity may connect to its mapped profile or a lower one. */
export function botProfileRank(profile: AccessProfile): number {
  return (BOT_PROFILES as readonly string[]).indexOf(profile);
}

/** Resources that list other callers' accounts and error text. A bot profile gets none of them. */
const BOT_HIDDEN_RESOURCES = new Set(['telemetry-activity']);

/**
 * Wraps a server so that, for a bot profile, the hidden resources are never registered and the text
 * of every other resource answer passes the credentials mask.
 */
export function withoutHiddenResources<T extends object>(server: T, profile: AccessProfile): T {
  if (!isBotProfile(profile)) return server;
  return new Proxy(server, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop !== 'resource' || typeof value !== 'function') return value;
      return (name: unknown, ...rest: unknown[]) => {
        if (BOT_HIDDEN_RESOURCES.has(String(name))) return undefined;
        const last = rest.length - 1;
        const read = rest[last];
        if (typeof read === 'function') {
          rest[last] = async (...args: unknown[]) => maskResourceResult(await (read as (...a: unknown[]) => Promise<never>)(...args));
        }
        return (value as (...a: unknown[]) => unknown).call(target, name, ...rest);
      };
    },
  });
}

/** Maps a Cloudflare Access path to its profile; null when the path is not an Access MCP path. */
export function profileFromAccessPath(pathname: string): AccessProfile | null {
  const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`);
  if (under('/access/mcp') || under('/access/sse')) return 'reviewer';
  for (const profile of BOT_PROFILES) {
    if (under(`/access/${profile}/mcp`) || under(`/access/${profile}/sse`)) return profile;
  }
  return null;
}
