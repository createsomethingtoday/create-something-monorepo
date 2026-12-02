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
// Round 1: bot-decide equals bot-draft. Decision tools are never allowed directly.
const BOT_DRAFT: readonly ToolClass[] = ['read', 'script', 'draft'];

const BOT_CLASSES: Record<Exclude<AccessProfile, 'reviewer'>, readonly ToolClass[]> = {
  'bot-read': BOT_READ,
  'bot-draft': BOT_DRAFT,
  'bot-decide': BOT_DRAFT,
};

export function isBotProfile(profile: AccessProfile): boolean {
  return profile !== 'reviewer';
}

export function isToolAllowed(profile: AccessProfile, toolName: string): boolean {
  if (profile === 'reviewer') return true;
  const toolClass = Object.hasOwn(TOOL_CLASS, toolName) ? TOOL_CLASS[toolName] : undefined;
  return toolClass !== undefined && BOT_CLASSES[profile].includes(toolClass);
}

const BOT_PROFILES = ['bot-read', 'bot-draft', 'bot-decide'] as const;

/** Maps a Cloudflare Access path to its profile; null when the path is not an Access MCP path. */
export function profileFromAccessPath(pathname: string): AccessProfile | null {
  const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`);
  if (under('/access/mcp') || under('/access/sse')) return 'reviewer';
  for (const profile of BOT_PROFILES) {
    if (under(`/access/${profile}/mcp`) || under(`/access/${profile}/sse`)) return profile;
  }
  return null;
}
