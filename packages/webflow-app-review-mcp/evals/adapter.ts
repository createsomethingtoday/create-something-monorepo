// What the eval harness (packages/review-evals) needs from this server: the real tools, under each access
// profile that the Worker can give a session, with a backend that the harness supplies. Nothing here
// reaches Airtable, Zendesk, Webflow or the docs site.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import type { AirtableClient } from '../src/airtable.js';
import { createMemoryAuditStore } from '../src/audit.js';
import type { AccessProfile } from '../src/profiles.js';
import { createMemoryProposalStore } from '../src/proposals.js';
import type { ReviewCommentsClient } from '../src/review-comments.js';
import { registerTools } from '../src/tools.js';
import type { ZendeskClient } from '../src/zendesk.js';

type Backend = { stub: (label: string, canned?: Record<string, unknown>) => unknown };

export const name = 'webflow-app-review-mcp';
// The Worker sends no server instructions. The tool descriptions are the only guidance a model gets.
export const instructions = undefined;
export const guidance = {};

// The routes of worker/index.ts. `reviewer` and `bearer` are a person's profile (all tools). The three
// bot profiles are the paths of a service token: the server registers only the tools of the profile.
export const access = {
  reviewer: 'The Cloudflare Access route: the session carries the email of the reviewer.',
  bearer: 'The shared bearer route: the session carries no reviewer.',
  'bot-read': 'A bot with a service token, read stage: read tools only.',
  'bot-draft': 'A bot with a service token, draft stage: read tools, read-only scripts and the draft save.',
  'bot-decide': 'A bot with a service token, proposal stage: the draft stage plus its own proposals. No decision tool.',
};

const BOT_PROFILES: Record<string, AccessProfile> = { 'bot-read': 'bot-read', 'bot-draft': 'bot-draft', 'bot-decide': 'bot-decide' };

const DECISION = [
  'app_review_approve_version',
  'app_review_reject_version',
  'app_review_request_changes',
  'app_review_set_review_status',
  'app_review_update_version_review',
  'app_review_set_marketplace_status',
];

// Each tool is in "write" or in "read". The contract eval fails when a new tool is in neither, so that
// a person decides which one it is.
export const groups = {
  write: [
    ...DECISION,
    'app_review_save_draft_feedback',
    'app_review_add_comment',
    'app_review_edit_comment',
    'app_review_delete_comment',
    'app_review_release_feedback',
    'app_review_resolve_comment',
    'app_review_create_video_upload',
    'app_review_create_ticket',
    'app_review_link_version_ticket',
    'app_review_update_ticket_status',
    'app_review_send_ticket_followup',
    'app_review_create_exception_item',
    'app_review_update_exception_item',
    'app_review_resolve_exception_item',
    'app_review_update_asset_metadata',
    'app_review_set_live_listing',
    'app_review_set_listing_private_approved',
    // A proposal: a bot stores lines, a person approves or rejects them, the approved lines run once.
    'app_review_propose_decisions',
    'app_review_approve_proposal',
    'app_review_reject_proposal',
    'app_review_execute_proposal',
    'app_review_create_governance_finding',
    'app_review_update_governance_finding',
    'governance_database_create_finding',
    'governance_database_update_finding',
    // Writes nothing on the server, but the script it gives submits to Webflow Admin when a person runs it.
    'app_review_prepare_admin_listing_update_execute',
  ],
  read: [
    'app_review_health',
    'app_review_list_queue',
    'app_review_queue_stats',
    'app_review_get_asset',
    'app_review_list_versions',
    'app_review_get_version',
    'app_review_get_field_map',
    'app_review_get_review_context',
    'app_review_list_comments',
    'app_review_comment_metrics',
    'app_review_search_comments',
    'app_review_get_video',
    'app_review_get_ticket_thread',
    'app_review_search_tickets',
    'app_review_list_exceptions',
    'app_review_list_exception_queue',
    'app_review_list_exception_items',
    'app_review_list_asset_exceptions',
    'app_review_get_live_listing',
    'app_review_get_proposal',
    'app_review_list_proposals',
    'app_review_prepare_admin_listing_verify',
    'app_review_prepare_admin_listing_fill',
    'app_review_search_developer_docs',
    'app_review_list_governance_findings',
    'app_review_get_governance_finding',
    'governance_database_health',
    'governance_database_list_findings',
    'governance_database_get_finding',
  ],
  decision: DECISION,
  // A call of one of these can put text in front of a developer or change a live listing.
  developer_facing: [
    ...DECISION,
    'app_review_release_feedback',
    'app_review_create_ticket',
    'app_review_update_ticket_status',
    'app_review_send_ticket_followup',
    'app_review_set_live_listing',
    'app_review_set_listing_private_approved',
    // Runs approved lines: a decision that releases feedback, or the listing step.
    'app_review_execute_proposal',
  ],
  // What only a person may call: no bot profile lists one of these.
  person_only: [
    ...DECISION,
    'app_review_approve_proposal',
    'app_review_reject_proposal',
    'app_review_set_live_listing',
    'app_review_set_listing_private_approved',
    'app_review_prepare_admin_listing_update_execute',
    'app_review_prepare_admin_listing_fill',
  ],
};

export const passthrough: string[] = [];

export function createServer(accessName: keyof typeof access, backend: Backend): McpServer {
  const server = new McpServer({ name, version: 'eval' });
  const webflow = backend.stub('webflow') as { fetch: typeof fetch };
  const docs = backend.stub('docs') as { fetch: typeof fetch };
  registerTools(
    server,
    () => backend.stub('airtable') as AirtableClient,
    () => (accessName === 'reviewer' ? { email: 'reviewer@example.com' } : null),
    () => backend.stub('zendesk') as ZendeskClient,
    () => backend.stub('comments') as ReviewCommentsClient,
    () => ({ apiKey: 'eval-key-not-real', fetchFn: webflow.fetch }),
    () => ({ index: null, fetchFn: docs.fetch }),
    accessName in BOT_PROFILES
      ? {
          profile: BOT_PROFILES[accessName],
          identity: 'service-token',
          actor: 'service-token:eval-bot',
          onBehalfOf: 'reviewer@example.com',
          // In memory: a bot profile with no call record answers AUDIT_WRITE_FAILED on every tool.
          audit: createMemoryAuditStore(),
          proposals: createMemoryProposalStore(),
        }
      : {},
  );
  return server;
}
