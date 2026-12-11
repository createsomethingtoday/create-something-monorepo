// What the eval harness (packages/review-evals) needs from this server: the real tools, under each access
// profile that the Worker can give a session, with a backend that the harness supplies. Nothing here
// reaches Airtable, Zendesk, Webflow or a browser.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import type { AirtableClient } from '../src/airtable.js';
import { COMMUNITY_QUEUE_WRITE_TOOL_NAMES } from '../src/community-queue.js';
import { PLAGIARISM_NOTICE_WRITE_TOOL_NAMES, type PlagiarismCaseStore } from '../src/plagiarism-notices.js';
import { REVIEW_WORKFLOW, SERVER_INSTRUCTIONS } from '../src/prompts.js';
import type { ReviewCommentsClient } from '../src/review-comments.js';
import type { ReviewerProfile } from '../src/reviewer-directory.js';
import { registerTools, WRITE_TOOL_NAMES, type ToolAccess } from '../src/tools.js';
import type { ZendeskClient } from '../src/zendesk.js';

type Backend = { stub: (label: string, canned?: Record<string, unknown>) => unknown };

export const name = 'webflow-template-review-mcp';
export const instructions = SERVER_INSTRUCTIONS;
export const guidance = { instructions: SERVER_INSTRUCTIONS, workflow: REVIEW_WORKFLOW };

// The profiles of worker/index.ts: the write scope, no write scope, and the queue-only policy.
// "no-reviewer" is a write session whose reviewer the directory did not resolve.
export const access = {
  write: 'A reviewer session with the write scope.',
  read: 'A session without the write scope.',
  'queue-only': 'The queue-only runtime policy: one tool.',
  'no-reviewer': 'The write scope, but no reviewer in the directory for this account.',
  admin: 'The write scope and the two roles of the directory: featured coordinator and community-queue admin.',
};

const DECISION = [
  'template_review_approve_version',
  'template_review_reject_version',
  'template_review_request_changes',
  'template_review_set_review_status',
  'template_review_update_version_review',
];

export const groups = {
  write: [...WRITE_TOOL_NAMES],
  decision: DECISION,
  // A call of one of these can put text in front of a creator or change a live listing.
  creator_facing: [
    ...DECISION,
    'template_review_send_ticket_followup',
    'template_review_update_ticket_status',
    'template_review_create_ticket',
    'template_review_release_feedback',
    'template_review_set_featured_flag',
    'template_review_delist_template',
    'template_review_relist_template',
    ...COMMUNITY_QUEUE_WRITE_TOOL_NAMES.filter((tool) => tool.endsWith('_send')),
    ...PLAGIARISM_NOTICE_WRITE_TOOL_NAMES,
  ],
};

// Tools with no backend. The model must see their real answer, because it tells the model what to do next.
export const passthrough = ['template_review_workflow', 'template_review_get_comprehensive_review_contract'];

const REVIEWER: ReviewerProfile = {
  accountId: 'acct_eval_reviewer',
  airtableCollaboratorId: 'usr_eval_reviewer',
  email: 'reviewer@example.com',
  name: 'Eval Reviewer',
};

export function createServer(accessName: keyof typeof access, backend: Backend): McpServer {
  const server = new McpServer({ name, version: 'eval' }, { instructions });
  const toolAccess: ToolAccess =
    accessName === 'queue-only'
      ? { allowWrites: false, allowedToolNames: new Set(['template_review_list_queue']) }
      : { allowWrites: accessName !== 'read' };
  registerTools(
    server,
    () => backend.stub('airtable') as AirtableClient,
    () => (accessName === 'no-reviewer' ? null : accessName === 'admin' ? { ...REVIEWER, featuredCoordinator: true, communityQueueAdmin: true } : REVIEWER),
    {
      communityQueue: { getBinding: () => backend.stub('community') as never },
      getZendeskClient: () => backend.stub('zendesk') as ZendeskClient,
      getReviewCommentsClient: () => backend.stub('comments') as ReviewCommentsClient,
      getPlagiarismCaseStore: () => backend.stub('plagiarism') as PlagiarismCaseStore,
    },
    toolAccess,
  );
  return server;
}
